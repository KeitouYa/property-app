import { getPool } from "../db";
import type { Id } from "../importing/houses";
import { type ImportSummary, readImports } from "../importing/list";
import { countProblems, type HouseInFile, type Problem } from "./problems";
import type { ReadyCount } from "./readiness";

/** Rows from one source in one file. `bad` ones have a value that is missing, clearly wrong or can't be read. */
export interface SourceCount {
  rows: number;
  bad: number;
}

export interface SourceQuality {
  source: string;
  now: SourceCount;
  /** The last file before this one with rows from the source. */
  last: SourceCount | null;
}

export interface Report extends ImportSummary {
  newHouses: number;
  /** Houses we already had that got rows from this file. Both are counted as they arrived, before any merge by a person. */
  knownHouses: number;
  /** Rows without an address. They can't be matched to a house. */
  rowsLeftOut: number;
  /** All our houses just before this import. null if there were none, or if it is from before we saved this. */
  readyBefore: ReadyCount | null;
  /** Houses that need a new decision, because this file has a value nobody had seen when they were decided. */
  askedAgain: number;
  problems: Problem[];
  /** Worst first. */
  sources: SourceQuality[];
}

/** What one file brought and what is still open now. null if there is no such import. */
export async function readReport(id: Id): Promise<Report | null> {
  const [summary] = await readImports(id);
  if (!summary) return null;

  const [totals, readyBefore, askedAgain, houses, sources] = await Promise.all([
    readTotals(id),
    readReadyBefore(id),
    countAskedAgain(id),
    readHouses(id),
    readSources(id),
  ]);
  return { ...summary, ...totals, readyBefore, askedAgain, problems: countProblems(houses), sources };
}

async function readTotals(id: Id): Promise<Pick<Report, "newHouses" | "knownHouses" | "rowsLeftOut">> {
  const { rows } = await getPool().query(
    `SELECT (count(*) FILTER (WHERE first_import = $1))::int AS "newHouses",
       (count(*) FILTER (WHERE first_import < $1))::int AS "knownHouses",
       (SELECT count(*)::int FROM source_rows WHERE import_id = $1 AND outcome = 'reject') AS "rowsLeftOut"
     FROM (
       SELECT min(r.import_id) AS first_import
       FROM house_rows hr JOIN source_rows r ON r.id = hr.row_id
       GROUP BY coalesce(hr.merged_from, hr.house_id) HAVING bool_or(r.import_id = $1)
     ) h`,
    [id],
  );
  return rows[0];
}

async function readReadyBefore(id: Id): Promise<ReadyCount | null> {
  const { rows } = await getPool().query<{ before: ReadyCount | null }>(
    "SELECT old_value AS before FROM changes WHERE import_id = $1 AND action = 'import'",
    [id],
  );
  const before = rows[0]?.before;
  return before && before.total > 0 ? before : null;
}

async function countAskedAgain(id: Id): Promise<number> {
  const { rows } = await getPool().query<{ houses: number }>(
    `SELECT count(DISTINCT qh.house_id)::int AS houses
     FROM questions q JOIN question_houses qh ON qh.question_id = q.id JOIN imports i ON i.id = q.import_id
     WHERE q.import_id = $1 AND q.status = 'open' AND q.kind = 'value' AND EXISTS (
       SELECT FROM questions old JOIN question_houses oh ON oh.question_id = old.id
       WHERE oh.house_id IN (SELECT coalesce(merged_from, house_id) FROM house_rows WHERE house_id = qh.house_id) AND old.field = q.field AND old.status = 'answered' AND old.answered_at < i.imported_at
     )`,
    [id],
  );
  return rows[0].houses;
}

async function readHouses(id: Id): Promise<HouseInFile[]> {
  // A value question is about "value|house|field|rule". The others are named after their kind.
  // "matched" is the house as it arrived, and "house_id" is the one it is in now, after merges by a person.
  const { rows } = await getPool().query<HouseInFile>(
    `WITH file_houses AS (
       SELECT DISTINCT coalesce(hr.merged_from, hr.house_id) AS matched, hr.house_id
       FROM source_rows r JOIN house_rows hr ON hr.row_id = r.id WHERE r.import_id = $1
     ), found AS (
       SELECT coalesce(hr.merged_from, hr.house_id) AS matched, bool_or(c.action = 'merge') AS merged,
         jsonb_agg(DISTINCT jsonb_build_object('rule', c.actor, 'action', c.action, 'field', c.field,
           'emptied', c.new_value IS NULL)) FILTER (WHERE c.action <> 'merge') AS findings
       FROM changes c JOIN house_rows hr ON hr.row_id = c.row_id
       WHERE c.import_id = $1 AND c.action IN ('fix', 'flag', 'person', 'merge') GROUP BY 1
     ), asked AS (
       SELECT qh.house_id, q.status = 'open' AS open,
         CASE WHEN q.kind = 'value' THEN split_part(q.about, '|', 2)::bigint ELSE qh.house_id END AS matched,
         jsonb_build_object('field', q.field,
           'rule', CASE WHEN q.kind = 'value' THEN split_part(q.about, '|', 4) ELSE q.kind END) AS question,
         q.import_id <= i.id AND coalesce(q.answered_at > i.imported_at, true) AND NOT EXISTS (
           SELECT FROM changes c
           WHERE c.question_id = q.id AND c.action = 'close-question' AND c.changed_at <= i.imported_at
         ) AS from_file
       FROM questions q JOIN question_houses qh ON qh.question_id = q.id JOIN imports i ON i.id = $1
       WHERE q.kind <> 'look-alike'
     ), open AS (
       SELECT house_id, jsonb_agg(question) AS questions FROM asked WHERE open GROUP BY house_id
     ), from_file AS (
       SELECT matched, jsonb_agg(question) AS questions FROM asked WHERE from_file GROUP BY matched
     ), empty AS (
       SELECT house_id, jsonb_agg(field) AS fields FROM house_values WHERE status = 'empty' GROUP BY house_id
     )
     SELECT h.house_id AS "houseId",
       coalesce(f.merged, false) AS merged,
       coalesce(f.findings, '[]') AS findings,
       coalesce(e.fields, '[]') AS "emptyFields",
       coalesce(o.questions, '[]') AS "openQuestions",
       coalesce(ff.questions, '[]') AS "questionsFromFile"
     FROM file_houses h
     LEFT JOIN found f USING (matched)
     LEFT JOIN from_file ff USING (matched)
     LEFT JOIN open o USING (house_id)
     LEFT JOIN empty e USING (house_id)`,
    [id],
  );
  return rows;
}

async function readSources(id: Id): Promise<SourceQuality[]> {
  const { rows } = await getPool().query<SourceQuality>(
    `WITH files AS (
       SELECT r.import_id, coalesce(r.clean ->> 'source', 'No source') AS source, count(*) AS rows,
         count(*) FILTER (WHERE EXISTS (
           SELECT FROM changes c
           WHERE c.row_id = r.id AND c.action IN ('flag', 'person', 'reject') AND c.new_value IS NULL
         )) AS bad
       FROM source_rows r JOIN imports i ON i.id = r.import_id
       WHERE i.status = 'done' AND i.id <= $1 GROUP BY 1, 2
     ), compared AS (
       SELECT import_id, source, bad::float / rows AS share,
         jsonb_build_object('rows', rows, 'bad', bad) AS now,
         lag(jsonb_build_object('rows', rows, 'bad', bad)) OVER (PARTITION BY source ORDER BY import_id) AS last
       FROM files
     )
     SELECT source, now, last FROM compared WHERE import_id = $1 ORDER BY share DESC, source`,
    [id],
  );
  return rows;
}
