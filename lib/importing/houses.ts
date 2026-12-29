import type { Pool, PoolClient } from "pg";
import { houseKey } from "../cleaning/address";
import type { CleanRow, CleanValues, Finding } from "../cleaning/types";
import {
  type Answer,
  buildHouse,
  HOUSE_FIELDS,
  type House,
  type HouseField,
  PLACE_FIELDS,
  type RowsInUse,
  type Value,
} from "../merging/house";
import { findReviews, type Known, zipsOf } from "../merging/merge";
import type { ReadyCount } from "../reporting/readiness";

/** Ids are bigint in the database. pg returns those as text. */
export type Id = string;

export type SavedRow = CleanRow & { id: Id };

export interface SavedAnswer extends Answer {
  questionId: Id;
  /** Later answers have a higher number. */
  order: number;
}

/** Rows that belong together by their address. */
export interface HouseRows {
  id: Id;
  /** The house these rows are in now. Not the same as `id` if a person merged it into another one. */
  houseId: Id;
  rows: SavedRow[];
  answers: SavedAnswer[];
}

/** What a house has in the database now, before anything is worked out again. */
type SavedValues = Partial<Record<HouseField, { row: SavedRow | undefined; value: Value | null }>>;

export interface Houses {
  groups: HouseRows[];
  /** By `houseId`. */
  values: Map<Id, SavedValues>;
}

/** One line of the change history. */
export interface Change {
  actorType: "rule" | "person";
  actor: string;
  action: string;
  reason: string;
  rowId?: Id;
  houseId?: Id;
  questionId?: Id;
  field?: string;
  /** The line for a whole import has the number of ready houses from just before it. */
  oldValue?: string | number | ReadyCount | null;
  newValue?: string | number | null;
  inferred?: boolean;
}

/** Why houses are being worked out again: a rule after an import, or a person's undo or answer. */
export type Cause = Pick<Change, "actorType" | "actor"> & {
  /** The import that new questions belong to. */
  importId: Id;
  because: string;
  /** Only for an answer: the question and, if it was about a value, the field. One answer can correct two values. */
  answered?: { questionId: Id; field?: HouseField }[];
};

/** Imports, undos and answers run one at a time, so two of them can't change the same house. */
export async function waitForTurn(client: PoolClient): Promise<void> {
  // Any fixed number works, as long as everything that changes houses uses the same one.
  await client.query("SELECT pg_advisory_xact_lock(20261229)");
}

/** `importId` is null for a person's answer, which isn't part of any import. */
export async function saveChanges(client: PoolClient, importId: Id | null, changes: Change[]): Promise<void> {
  await client.query(
    `INSERT INTO changes (import_id, actor_type, actor, action, reason, row_id, house_id, question_id,
       field, old_value, new_value, inferred)
     SELECT $1, "actorType", actor, action, reason, "rowId", "houseId", "questionId",
       field, "oldValue", "newValue", coalesce(inferred, false)
     FROM jsonb_to_recordset($2) AS c ("actorType" text, actor text, action text, reason text, "rowId" bigint,
       "houseId" bigint, "questionId" bigint, field text, "oldValue" jsonb, "newValue" jsonb, inferred boolean)`,
    [importId, JSON.stringify(changes)],
  );
}

/** Every house that has rows, or only the ones with these ids. */
export async function loadHouses(db: Pool | PoolClient, ids: Id[] | null = null): Promise<Houses> {
  type Row = Omit<SavedRow, "findings"> & { matched: Id; houseId: Id; findings: Finding[] | null };
  const { rows } = await db.query<Row>(
    `SELECT hr.house_id AS "houseId", coalesce(hr.merged_from, hr.house_id) AS matched,
       r.id, r.raw, r.clean AS values, r.outcome, f.findings
     FROM house_rows hr
     JOIN source_rows r ON r.id = hr.row_id
     LEFT JOIN LATERAL (
       SELECT jsonb_agg(jsonb_build_object('rule', actor, 'action', action, 'field', field,
         'oldValue', old_value, 'newValue', new_value, 'reason', reason) ORDER BY id) AS findings
       FROM changes WHERE row_id = r.id AND action IN ('fix', 'flag', 'person', 'reject')
     ) f ON true
     WHERE $1::bigint[] IS NULL OR hr.house_id = ANY ($1)
     ORDER BY r.id`,
    [ids],
  );
  const groups = new Map<Id, HouseRows>();
  const rowsById = new Map<Id, SavedRow>();
  for (const { houseId, matched, findings, ...rest } of rows) {
    // A house whose own rows were undone can still have rows that were merged into it.
    if (!groups.has(houseId)) groups.set(houseId, { id: houseId, houseId, rows: [], answers: [] });
    const row = { ...rest, findings: findings ?? [] };
    rowsById.set(row.id, row);
    const group = groups.get(matched);
    if (group) group.rows.push(row);
    else groups.set(matched, { id: matched, houseId, rows: [row], answers: [] });
  }

  type SavedAnswerRow = Omit<SavedAnswer, "order"> & { houseId: Id };
  const answers = await db.query<SavedAnswerRow>(
    `SELECT qh.house_id AS "houseId", q.id AS "questionId", q.field, q.answer_value AS value,
       coalesce(q.seen, '[]') AS seen, q.answered_by AS "by",
       CASE q.answer WHEN 'approve' THEN 'pick' WHEN 'edit' THEN 'type' ELSE 'empty' END AS how
     FROM questions q JOIN question_houses qh ON qh.question_id = q.id
     WHERE q.kind = 'value' AND q.status = 'answered' ORDER BY q.answered_at, q.id`,
  );
  answers.rows.forEach(({ houseId, ...answer }, order) => groups.get(houseId)?.answers.push({ ...answer, order }));

  const saved = await db.query<{ house_id: Id; field: HouseField; row_id: Id | null; entered_value: Value | null }>(
    `SELECT house_id, field, row_id, entered_value FROM house_values
     WHERE $1::bigint[] IS NULL OR house_id = ANY ($1)`,
    [ids],
  );
  const values = new Map<Id, SavedValues>();
  for (const { house_id, field, row_id, entered_value } of saved.rows) {
    const row = row_id === null ? undefined : rowsById.get(row_id);
    const house = values.get(house_id) ?? {};
    house[field] = { row, value: row ? row.values[field] : entered_value };
    values.set(house_id, house);
  }
  return { groups: [...groups.values()], values };
}

/**
 * The groups of every house that has rows. Its own rows come first, then the merged ones.
 * A merged house without rows is gone, but one that others were merged into still counts.
 */
export function byHouse(groups: HouseRows[]): Map<Id, HouseRows[]> {
  const houses = new Map<Id, HouseRows[]>();
  const isMerged = ({ id, houseId }: HouseRows) => Number(id !== houseId);
  const withRows = new Set(groups.filter((group) => group.rows.length > 0).map((group) => group.houseId));
  for (const group of groups) {
    if (!withRows.has(group.houseId) || (group.rows.length === 0 && isMerged(group))) continue;
    const parts = houses.get(group.houseId);
    if (parts) parts.push(group);
    else houses.set(group.houseId, [group]);
  }
  for (const parts of houses.values()) parts.sort((a, b) => isMerged(a) - isMerged(b) || Number(a.id) - Number(b.id));
  return houses;
}

/** One house as it should be now, from its rows and what people decided. */
export function buildFrom(parts: HouseRows[], saved: SavedValues = {}): House {
  const isMerged = ({ id, houseId }: HouseRows) => id !== houseId;
  // The other address, and what was left empty there, say nothing about the house we kept.
  const applies = (part: HouseRows, answer: Answer) =>
    !isMerged(part) || (answer.value !== null && !PLACE_FIELDS.includes(answer.field));
  const answers = parts.flatMap((part) => part.answers.filter((answer) => applies(part, answer)));
  return buildHouse(parts.flatMap((part) => part.rows), rowsInUse(saved), {
    answers: answers.sort((a, b) => a.order - b.order),
    mergedRows: new Set(parts.filter(isMerged).flatMap((part) => part.rows)),
  });
}

function rowsInUse(saved: SavedValues): RowsInUse {
  return Object.fromEntries(Object.entries(saved).map(([field, { row }]) => [field, row]));
}

/** The house these rows would be if nobody had merged it. Only a corrected address counts, so questions stay the same. */
function buildAlone(group: HouseRows, saved: SavedValues = {}): House {
  const answers = group.answers.filter((answer) => PLACE_FIELDS.includes(answer.field));
  // A house can have a ZIP that a person picked from a row that was merged into it.
  const isKept = group.id === group.houseId;
  return buildHouse(group.rows, rowsInUse(saved), {
    answers: answers.map((answer) => (isKept && answer.how === "pick" ? { ...answer, how: "type" } : answer)),
  });
}

type Place = Pick<CleanValues, "address" | "unit" | "city" | "state">;

/** Where these rows are, with what a person corrected. null if there are no rows. */
export function placeOf(group: HouseRows): Place | null {
  if (group.rows.length === 0) return null;
  if (!group.answers.some((answer) => PLACE_FIELDS.includes(answer.field))) return group.rows[0].values;
  const { address, unit, city, state } = buildAlone(group).fields;
  return { address: address.value, unit: unit.value, city: city.value, state: state.value } as Place;
}

/** What decides which new rows belong to a house we have. */
export function describeKnown(group: HouseRows): Known {
  const place = placeOf(group);
  const typed = group.answers.flatMap(({ field, value }) => (field === "zip" && value !== null ? [String(value)] : []));
  const oldState = place && group.rows.map((row) => row.values.state).find((state) => state && state !== place.state);
  return {
    key: place && houseKey(place),
    oldKey: place && oldState ? houseKey({ ...place, state: oldState }) : null,
    zips: [...zipsOf(group.rows), ...typed],
    mergedAs: group.houseId,
  };
}

/** Adds empty houses for these groups of rows and returns their ids in the same order. */
export async function createHouses(client: PoolClient, groups: SavedRow[][]): Promise<Id[]> {
  const { rows } = await client.query<{ id: Id }>(
    "SELECT nextval(pg_get_serial_sequence('houses', 'id')) AS id FROM generate_series(1, $1)",
    [groups.length],
  );
  const ids = rows.map((row) => row.id);
  await client.query(
    "INSERT INTO houses (id, match_key) OVERRIDING SYSTEM VALUE SELECT * FROM unnest($1::bigint[], $2::text[])",
    [ids, groups.map((group) => houseKey(group[0].values))],
  );
  return ids;
}

/**
 * Works out the values and questions again after rows or answers changed.
 * `houses` is every house, and `changed` has the `houseId` of the ones that may be different now.
 * Returns how many questions were raised and how many answers no longer count.
 */
export async function updateHouses(
  client: PoolClient,
  { groups, values }: Houses,
  changed: Set<Id>,
  cause: Cause,
): Promise<{ questions: number; dropped: number }> {
  const houses = byHouse(groups);
  const built = new Map<Id, House>();
  for (const id of changed) {
    const parts = houses.get(id);
    if (parts) built.set(id, buildFrom(parts, values.get(id)));
  }
  const alone = new Map<HouseRows, House>();
  for (const group of groups) {
    if (group.rows.length > 0) alone.set(group, buildAlone(group, values.get(group.id)));
  }

  await saveValues(client, changed, built, values, cause);
  const dropped = await dropAnswers(client, groups, changed, built, alone, cause);
  const questions = await saveQuestions(client, changed, built, alone, cause);
  return { questions, dropped };
}

const idOf = (row: CleanRow) => (row as SavedRow).id;
/** What a person answers is not part of an import. */
const importOf = (cause: Cause) => (cause.answered ? null : cause.importId);

async function saveValues(
  client: PoolClient,
  changed: Set<Id>,
  built: Map<Id, House>,
  before: Map<Id, SavedValues>,
  cause: Cause,
): Promise<void> {
  const values: object[] = [];
  const changes: Change[] = [];

  for (const [id, house] of built) {
    const saved = before.get(id);
    for (const field of HOUSE_FIELDS) {
      const { status, value, picked, reason, values: all } = house.fields[field];
      const unused = all.filter((v) => v.state !== "picked" && v.state !== "agrees");
      values.push({
        house_id: id,
        field,
        status,
        row_id: picked && idOf(picked.row),
        entered_value: picked ? null : value,
        reason,
        unused: Object.fromEntries(unused.map((v) => [idOf(v.row), v.reason])),
      });

      const oldValue = saved?.[field]?.value ?? null;
      const own = cause.answered?.find((answer) => answer.field === field);
      // A new house's values come straight from its rows, unless we had to choose.
      const isNews = saved ? oldValue !== value || status === "questioned" : status === "filled" || status === "updated";
      if (!own && !isNews) continue;
      const { actorType, actor, because, answered } = cause;
      changes.push({
        actorType,
        actor,
        action: own ? "answer" : status,
        questionId: (own ?? answered?.[0])?.questionId,
        houseId: id,
        field,
        oldValue,
        newValue: value,
        reason: because + reason,
      });
    }
  }

  await client.query("DELETE FROM house_values WHERE house_id = ANY ($1)", [[...changed]]);
  await client.query(
    `INSERT INTO house_values (house_id, field, status, row_id, entered_value, reason, unused)
     SELECT house_id, field, status, row_id, entered_value, reason, unused FROM jsonb_to_recordset($1)
       AS v (house_id bigint, field text, status text, row_id bigint, entered_value jsonb, reason text, unused jsonb)`,
    [JSON.stringify(values)],
  );
  await saveChanges(client, importOf(cause), changes);
}

/** Closes answers whose value or houses are gone. They stay in the history. Returns how many people lose. */
async function dropAnswers(
  client: PoolClient,
  groups: HouseRows[],
  changed: Set<Id>,
  built: Map<Id, House>,
  alone: Map<HouseRows, House>,
  cause: Cause,
): Promise<number> {
  const dropped = new Map<Id, Change>();
  const drop = (questionId: Id, by: string, why: string, houseId?: Id, field?: HouseField) => {
    const reason = `${cause.because}${by}'s answer no longer counts, because ${why}`;
    const { actorType, actor } = cause;
    dropped.set(questionId, { actorType, actor, action: "drop-answer", questionId, houseId, field, reason });
  };

  const empty = new Set<Id>();
  for (const group of groups) {
    if (!changed.has(group.houseId)) continue;
    const house = built.get(group.houseId);
    if (group.rows.length === 0) empty.add(group.id);
    // Answers about a house stay while it still has rows that were merged into it.
    if (group.rows.length === 0 && (!house || group.id !== group.houseId)) {
      for (const { questionId, by, field } of group.answers) drop(questionId, by, "the house has no rows left", group.id, field);
      continue;
    }
    for (const house of [built.get(group.houseId), alone.get(group)]) {
      if (!house) continue;
      for (const { gone } of Object.values(house.fields)) {
        for (const { questionId, by, field } of gone as SavedAnswer[]) {
          drop(questionId, by, "no row has that value any more", group.houseId, field);
        }
      }
    }
  }

  let lostHouse = 0;
  if (empty.size > 0) {
    const { rows } = await client.query<{ id: Id; seen: Id[]; answered_by: string }>(
      "SELECT id, seen, answered_by FROM questions WHERE kind <> 'value' AND status = 'answered'",
    );
    const alive = new Set(groups.filter((group) => group.rows.length > 0).map((group) => group.id));
    for (const { id, seen, answered_by } of rows) {
      if (!seen.some((house) => empty.has(house))) continue;
      // The answer still counts for the other houses, as long as there are two to compare.
      if (seen.filter((house) => alive.has(house)).length >= 2) lostHouse += 1;
      else drop(id, answered_by, "there are no longer two houses to compare", seen[0]);
    }
  }

  await client.query("UPDATE questions SET status = 'closed' WHERE id = ANY ($1)", [[...dropped.keys()]]);
  await saveChanges(client, importOf(cause), [...dropped.values()]);
  return dropped.size + lostHouse;
}

interface Question {
  kind: "value" | "missing-unit" | "zip-conflict" | "look-alike";
  field: string | null;
  about: string;
  reason: string;
  hint: object | null;
  houses: Id[];
}

/** The questions there should be now, by what they are about. `settled` has the houses of each earlier answer. */
function findQuestions(
  built: Map<Id, House>,
  alone: Map<HouseRows, House>,
  settled: Set<Id>[],
): Map<string, Question> {
  const questions: Question[] = [];
  for (const [id, house] of built) {
    for (const { rule, action, field, reason } of house.issues) {
      if (action !== "person") continue;
      const hint = house.fields[field as HouseField]?.hint ?? null;
      questions.push({ kind: "value", field, about: `value|${id}|${field}|${rule}`, reason, hint, houses: [id] });
    }
  }

  const groupOf = new Map([...alone].map(([group, house]) => [house, group]));
  for (const { kind, key, reason, houses } of findReviews([...alone.values()])) {
    const groups = houses.map((house) => groupOf.get(house)!);
    const ids = [...new Set(groups.map((group) => group.houseId))];
    if (ids.length < 2 || settled.some((seen) => groups.every((group) => seen.has(group.id)))) continue;
    questions.push({ kind, field: null, about: `${kind}|${key}`, reason, hint: null, houses: ids });
  }
  return new Map(questions.map((question) => [question.about, question]));
}

/** Adds new questions, updates open ones and closes the ones that no longer apply. */
async function saveQuestions(
  client: PoolClient,
  changed: Set<Id>,
  built: Map<Id, House>,
  alone: Map<HouseRows, House>,
  cause: Cause,
): Promise<number> {
  const answered = await client.query<{ seen: Id[] }>(
    "SELECT seen FROM questions WHERE kind <> 'value' AND status = 'answered'",
  );
  const wanted = findQuestions(built, alone, answered.rows.map((row) => new Set(row.seen)));
  const { rows: open } = await client.query<{ id: Id; kind: string; about: string; houses: Id[] }>(
    `SELECT q.id, q.kind, q.about, array_agg(qh.house_id::text) AS houses
     FROM questions q JOIN question_houses qh ON qh.question_id = q.id
     WHERE q.status = 'open' GROUP BY q.id`,
  );

  const closed: { id: Id; houseId: Id }[] = [];
  const kept: (Question & { id: Id })[] = [];
  for (const { id, kind, about, houses } of open) {
    // A question about a value can only change when its house did.
    if (kind === "value" && !changed.has(houses[0])) continue;
    const question = wanted.get(about);
    if (question) kept.push({ ...question, id });
    else closed.push({ id, houseId: houses[0] });
    wanted.delete(about);
  }

  await client.query("UPDATE questions SET status = 'closed' WHERE id = ANY ($1)", [closed.map(({ id }) => id)]);
  await saveChanges(
    client,
    importOf(cause),
    closed.map(({ id: questionId, houseId }) => ({
      actorType: cause.actorType,
      actor: cause.actor,
      action: "close-question",
      questionId,
      houseId,
      reason: `${cause.because}This question is no longer needed`,
    })),
  );

  await client.query(
    `UPDATE questions q SET reason = k.reason, hint = nullif(k.hint, 'null')
     FROM jsonb_to_recordset($1) AS k (id bigint, reason text, hint jsonb) WHERE q.id = k.id`,
    [JSON.stringify(kept)],
  );
  await client.query("DELETE FROM question_houses WHERE question_id = ANY ($1)", [kept.map((question) => question.id)]);
  await client.query(
    `INSERT INTO questions (import_id, kind, field, about, reason, hint)
     SELECT $1, kind, field, about, reason, nullif(hint, 'null')
     FROM jsonb_to_recordset($2) AS w (kind text, field text, about text, reason text, hint jsonb)`,
    [cause.importId, JSON.stringify([...wanted.values()])],
  );
  await client.query(
    `INSERT INTO question_houses (question_id, house_id)
     SELECT q.id, unnest(w.houses) FROM jsonb_to_recordset($1) AS w (about text, houses bigint[])
     JOIN questions q ON q.about = w.about AND q.status = 'open'`,
    [JSON.stringify([...kept, ...wanted.values()])],
  );
  return wanted.size;
}
