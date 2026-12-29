import { getPool } from "../db";
import type { Id } from "../importing/houses";
import { type FieldChoice, HOUSE_FIELDS, type HouseField, type Value } from "../merging/house";
import { type HouseState, readStates } from "./state";

/** A row of an uploaded file. */
export interface FileRow {
  source: string | null;
  fileName: string;
  /** As Excel shows it, so the header is row 1. */
  rowNumber: number;
}

export interface FieldDetails {
  field: HouseField;
  value: Value | null;
  status: FieldChoice["status"];
  /** Why the house has this value, and who decided if a person did. */
  reason: string;
  /** null if a person typed it, or there is no value. */
  from: FileRow | null;
  /** The question a person answered about it, so they can change that answer later. */
  answered: Id | null;
  /** What other rows said, as it arrived, and why we didn't use it. */
  unused: (FileRow & { original: string | null; reason: string })[];
}

export interface Listing extends FileRow {
  /** The address in this row, which differs from the house after a merge. */
  address: string | null;
  price: string | null;
  status: string | null;
  daysListed: number | null;
  listedDate: string | null;
  uploadedBy: string | null;
}

export interface HistoryLine {
  id: Id;
  at: Date;
  /** The person's name. null if a rule did it. */
  person: string | null;
  action: string;
  field: string | null;
  oldValue: Value | null;
  newValue: Value | null;
  reason: string;
  fileName: string | null;
  rowNumber: number | null;
}

export interface HouseDetails extends HouseState {
  id: Id;
  /** Open look-alike questions, with how many houses each one compares. */
  lookAlikes: { id: Id; houses: number }[];
  values: FieldDetails[];
  listings: Listing[];
  history: HistoryLine[];
}

/** The most history lines we show. */
export const MAX_HISTORY = 300;

/** Everything about one house. A merged house gives the id of the one it is in now. null if there is no such house. */
export async function readHouse(id: Id): Promise<HouseDetails | { mergedInto: Id } | null> {
  const db = getPool();
  // Compared as text, so an id that isn't a number is simply not found.
  const { rows: found } = await db.query<{ house_id: Id | null }>(
    `SELECT coalesce(
       (SELECT house_id FROM house_rows WHERE house_id::text = $1 LIMIT 1),
       (SELECT house_id FROM house_rows WHERE merged_from::text = $1 LIMIT 1)) AS house_id`,
    [id],
  );
  const { house_id } = found[0];
  if (house_id === null) return null;
  if (house_id !== id) return { mergedInto: house_id };

  const [states, lookAlikes, values, listings, history] = await Promise.all([
    readStates([id]),
    db.query<HouseDetails["lookAlikes"][number]>(
      `SELECT q.id, (SELECT count(*)::int FROM question_houses WHERE question_id = q.id) AS houses
       FROM questions q JOIN question_houses qh ON qh.question_id = q.id
       WHERE qh.house_id = $1 AND q.status = 'open' AND q.kind = 'look-alike' ORDER BY q.id`,
      [id],
    ),
    readValues(id),
    readListings(id),
    readHistory(id),
  ]);
  return { id, ...states.get(id)!, lookAlikes: lookAlikes.rows, values, listings, history };
}

const FILE_ROW = (row: string, file: string) =>
  `jsonb_build_object('source', ${row}.clean ->> 'source', 'fileName', ${file}.file_name, 'rowNumber', ${row}.row_number + 1)`;

async function readValues(id: Id): Promise<FieldDetails[]> {
  const { rows } = await getPool().query<FieldDetails>(
    `SELECT v.field, v.status, coalesce(v.entered_value, r.clean -> v.field) AS value, v.reason,
       CASE WHEN r.clean ->> v.field IS NOT NULL THEN ${FILE_ROW("r", "i")} END AS "from",
       (SELECT q.id::text FROM questions q JOIN question_houses qh ON qh.question_id = q.id
        WHERE q.kind = 'value' AND q.field = v.field AND q.status = 'answered' AND qh.house_id IN (
          SELECT coalesce(merged_from, house_id) FROM house_rows WHERE house_id = v.house_id)
        ORDER BY q.answered_at DESC LIMIT 1) AS answered,
       coalesce((
         SELECT jsonb_agg(${FILE_ROW("o", "oi")} || jsonb_build_object('original', o.raw ->> v.field, 'reason', u.reason) ORDER BY o.id)
         FROM jsonb_each_text(v.unused) AS u (row_id, reason)
         JOIN source_rows o ON o.id = u.row_id::bigint JOIN imports oi ON oi.id = o.import_id
       ), '[]') AS unused
     FROM house_values v
     LEFT JOIN source_rows r ON r.id = v.row_id
     LEFT JOIN imports i ON i.id = r.import_id
     WHERE v.house_id = $1`,
    [id],
  );
  return rows.sort((a, b) => HOUSE_FIELDS.indexOf(a.field) - HOUSE_FIELDS.indexOf(b.field));
}

async function readListings(id: Id): Promise<Listing[]> {
  const { rows } = await getPool().query<Listing>(
    `SELECT r.clean ->> 'source' AS source, i.file_name AS "fileName", r.row_number + 1 AS "rowNumber",
       r.raw ->> 'address' AS address, r.raw ->> 'list_price' AS price, r.clean ->> 'status' AS status,
       (r.clean ->> 'days_listed')::float AS "daysListed", r.clean ->> 'listed_date' AS "listedDate",
       (SELECT actor FROM changes WHERE import_id = i.id AND action = 'import') AS "uploadedBy"
     FROM house_rows hr JOIN source_rows r ON r.id = hr.row_id JOIN imports i ON i.id = r.import_id
     WHERE hr.house_id = $1 ORDER BY r.clean ->> 'listed_date' DESC NULLS LAST, r.id`,
    [id],
  );
  return rows;
}

/** Changes to the house, to its rows, and to the houses that were merged into it. Newest first. */
async function readHistory(id: Id): Promise<HistoryLine[]> {
  const { rows } = await getPool().query<HistoryLine>(
    `WITH parts AS (SELECT row_id, coalesce(merged_from, house_id) AS id FROM house_rows WHERE house_id = $1)
     SELECT c.id, c.changed_at AS at, CASE WHEN c.actor_type = 'person' THEN c.actor END AS person, c.action, c.field,
       c.old_value AS "oldValue", c.new_value AS "newValue", c.reason, i.file_name AS "fileName", r.row_number + 1 AS "rowNumber"
     FROM changes c LEFT JOIN source_rows r ON r.id = c.row_id LEFT JOIN imports i ON i.id = coalesce(c.import_id, r.import_id)
     WHERE c.house_id = $1 OR c.house_id IN (SELECT id FROM parts) OR c.row_id IN (SELECT row_id FROM parts)
     ORDER BY c.id DESC LIMIT ${MAX_HISTORY}`,
    [id],
  );
  return rows;
}
