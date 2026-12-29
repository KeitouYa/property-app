import type { PoolClient } from "pg";
import { houseKey } from "../cleaning/address";
import type { CleanRow, Finding } from "../cleaning/types";
import { buildHouse, HOUSE_FIELDS, type House, type HouseField, type RowsInUse } from "../merging/house";
import { findReviews } from "../merging/merge";

/** Ids are bigint in the database. pg returns those as text. */
export type Id = string;

export type SavedRow = CleanRow & { id: Id };

export interface HouseRows {
  id: Id;
  rows: SavedRow[];
  inUse: RowsInUse;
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
  oldValue?: string | number | null;
  newValue?: string | number | null;
  inferred?: boolean;
}

/** Why houses are being worked out again: a rule after an import, or a person's undo. */
export type Cause = Pick<Change, "actorType" | "actor"> & { importId: Id; because: string };

/** Imports and undos run one at a time, so two files can't both create the same house. */
export async function waitForTurn(client: PoolClient): Promise<void> {
  // Any fixed number works, as long as everything that changes houses uses the same one.
  await client.query("SELECT pg_advisory_xact_lock(20261229)");
}

export async function saveChanges(client: PoolClient, importId: Id, changes: Change[]): Promise<void> {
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

/** Every house that has rows, with the rows and what the rules found in them. */
export async function loadHouses(client: PoolClient): Promise<HouseRows[]> {
  const { rows } = await client.query<Omit<SavedRow, "findings"> & { houseId: Id; findings: Finding[] | null }>(
    `SELECT hr.house_id AS "houseId", r.id, r.raw, r.clean AS values, r.outcome, f.findings
     FROM house_rows hr
     JOIN source_rows r ON r.id = hr.row_id
     LEFT JOIN (
       SELECT row_id, jsonb_agg(jsonb_build_object('rule', actor, 'action', action, 'field', field,
         'oldValue', old_value, 'newValue', new_value, 'reason', reason) ORDER BY id) AS findings
       FROM changes WHERE action IN ('fix', 'flag', 'person', 'reject') GROUP BY row_id
     ) f ON f.row_id = r.id
     ORDER BY r.id`,
  );
  const houses = new Map<Id, HouseRows>();
  const rowsById = new Map<Id, SavedRow>();
  for (const { houseId, findings, ...rest } of rows) {
    const row = { ...rest, findings: findings ?? [] };
    rowsById.set(row.id, row);
    const house = houses.get(houseId);
    if (house) house.rows.push(row);
    else houses.set(houseId, { id: houseId, rows: [row], inUse: {} });
  }

  const inUse = await client.query<{ house_id: Id; field: HouseField; row_id: Id }>(
    "SELECT house_id, field, row_id FROM house_values WHERE row_id IS NOT NULL",
  );
  for (const { house_id, field, row_id } of inUse.rows) {
    houses.get(house_id)!.inUse[field] = rowsById.get(row_id);
  }
  return [...houses.values()];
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
 * Works out the values and questions again after rows were added to or taken out of houses.
 * `houses` is every house, and `changed` has the ids of the ones whose rows changed.
 * Returns how many new questions were raised.
 */
export async function updateHouses(
  client: PoolClient,
  houses: HouseRows[],
  changed: Set<Id>,
  cause: Cause,
): Promise<number> {
  const built = new Map<Id, House>();
  for (const { id, rows, inUse } of houses) {
    if (rows.length > 0) built.set(id, buildHouse(rows, inUse));
  }
  const changedHouses = houses.filter((house) => changed.has(house.id));
  await saveValues(client, changedHouses, built, cause);
  return saveQuestions(client, changed, built, cause);
}

const idOf = (row: CleanRow) => (row as SavedRow).id;

async function saveValues(
  client: PoolClient,
  houses: HouseRows[],
  built: Map<Id, House>,
  cause: Cause,
): Promise<void> {
  const values: object[] = [];
  const changes: Change[] = [];

  for (const { id, inUse } of houses) {
    const house = built.get(id);
    if (!house) continue;
    const isNew = Object.keys(inUse).length === 0;
    for (const field of HOUSE_FIELDS) {
      const { status, picked, reason, values: all } = house.fields[field];
      const unused = all.filter((v) => v.state !== "picked" && v.state !== "agrees");
      values.push({
        house_id: id,
        field,
        status,
        row_id: picked && idOf(picked.row),
        reason,
        unused: Object.fromEntries(unused.map((v) => [idOf(v.row), v.reason])),
      });

      const oldValue = inUse[field]?.values[field] ?? null;
      const newValue = picked?.value ?? null;
      // A new house's values come straight from its rows, unless we had to choose.
      const worthLogging = isNew ? status === "filled" || status === "updated" : oldValue !== newValue || status === "questioned";
      if (!worthLogging) continue;
      const { actorType, actor, because } = cause;
      changes.push({ actorType, actor, action: status, houseId: id, field, oldValue, newValue, reason: because + reason });
    }
  }

  await client.query("DELETE FROM house_values WHERE house_id = ANY ($1)", [houses.map((house) => house.id)]);
  await client.query(
    `INSERT INTO house_values (house_id, field, status, row_id, reason, unused)
     SELECT house_id, field, status, row_id, reason, unused FROM jsonb_to_recordset($1)
       AS v (house_id bigint, field text, status text, row_id bigint, reason text, unused jsonb)`,
    [JSON.stringify(values)],
  );
  await saveChanges(client, cause.importId, changes);
}

interface Question {
  kind: "value" | "missing-unit" | "zip-conflict" | "look-alike";
  field: string | null;
  about: string;
  reason: string;
  hint: object | null;
  houses: Id[];
}

/** The questions there should be now, by what they are about. */
function findQuestions(changed: Set<Id>, built: Map<Id, House>): Map<string, Question> {
  const questions: Question[] = [];
  for (const [id, house] of built) {
    if (!changed.has(id)) continue;
    for (const { rule, action, field, reason } of house.issues) {
      if (action !== "person") continue;
      const hint = house.fields[field as HouseField]?.hint ?? null;
      questions.push({ kind: "value", field, about: `value|${id}|${field}|${rule}`, reason, hint, houses: [id] });
    }
  }

  const ids = new Map([...built].map(([id, house]) => [house, id]));
  for (const { kind, key, reason, houses } of findReviews([...built.values()])) {
    const about = `${kind}|${key}`;
    questions.push({ kind, field: null, about, reason, hint: null, houses: houses.map((house) => ids.get(house)!) });
  }
  return new Map(questions.map((question) => [question.about, question]));
}

/** Adds new questions, updates open ones and closes the ones that no longer apply. */
async function saveQuestions(
  client: PoolClient,
  changed: Set<Id>,
  built: Map<Id, House>,
  cause: Cause,
): Promise<number> {
  const wanted = findQuestions(changed, built);
  const { rows: open } = await client.query<{ id: Id; kind: string; about: string; houses: Id[] }>(
    `SELECT q.id, q.kind, q.about, array_agg(qh.house_id::text) AS houses
     FROM questions q JOIN question_houses qh ON qh.question_id = q.id
     WHERE q.status = 'open' GROUP BY q.id`,
  );

  const closed: Id[] = [];
  const kept: (Question & { id: Id })[] = [];
  for (const { id, kind, about, houses } of open) {
    // A question about a value can only change when its house did.
    if (kind === "value" && !changed.has(houses[0])) continue;
    const question = wanted.get(about);
    if (question) kept.push({ ...question, id });
    else closed.push(id);
    wanted.delete(about);
  }

  await client.query("UPDATE questions SET status = 'closed' WHERE id = ANY ($1)", [closed]);
  await saveChanges(
    client,
    cause.importId,
    closed.map((questionId) => ({
      actorType: cause.actorType,
      actor: cause.actor,
      action: "close-question",
      questionId,
      reason: `${cause.because}The rows no longer raise this question`,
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
