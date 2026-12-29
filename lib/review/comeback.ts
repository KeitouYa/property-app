import type { Pool, PoolClient } from "pg";
import { fieldLabel } from "../cleaning/text";
import type { HouseRows, Id, SavedAnswer, SavedRow } from "../importing/houses";
import { type HouseField, isSame, type Value } from "../merging/house";
import { joinWords, pluralOf } from "./problem";
import { type Asked, describeChoice, ruleOf } from "./question";
import { formatStreet, formatValue } from "./text";

/** Why we ask about a house that a person already decided on. */
export interface Comeback {
  /** "Claire picked $322,000" */
  decided: string;
  at: Date;
  /** "Then second.csv came in with a different price: $335,000 from Partner Feed." */
  since: string;
  /** For a list: "Asked again: second.csv has a different price" */
  short: string;
}

interface RowOrigin {
  fileName: string;
  importedAt: Date;
}

/** By question id, only for the open questions that were decided before. */
export async function findComebacks(db: Pool | PoolClient, asked: Asked[]): Promise<Map<Id, Comeback>> {
  const open = asked.filter(({ question, houses }) => question.status === "open" && houses.length > 0);
  const about = (isValue: boolean) => open.filter(({ question }) => (question.kind === "value") === isValue);
  const standing = about(true).flatMap((item) => {
    const answer = standingAnswer(item);
    return answer ? [{ item, answer }] : [];
  });
  const dropped = about(true).filter((item) => !standingAnswer(item)).map(({ question }) => question.id);
  const [times, origins, lost, compared] = await Promise.all([
    readTimes(db, standing.map(({ answer }) => answer.questionId)),
    readOrigins(db, open.flatMap(({ houses }) => houses.flatMap(({ house }) => house.rows as SavedRow[]))),
    readDropped(db, dropped),
    readCompared(db, about(false).map(({ question }) => question.about)),
  ]);

  const found = new Map<Id, Comeback | null>(lost);
  for (const { item, answer } of standing) {
    found.set(item.question.id, describeNewValue(item, answer, times.get(answer.questionId)!, origins));
  }
  for (const item of about(false)) {
    const before = compared.get(item.question.about);
    if (before) found.set(item.question.id, describeNewHouse(item, before, origins));
  }
  return new Map([...found].filter((entry): entry is [Id, Comeback] => entry[1] !== null));
}

/** The answer that counts now for the value we ask about. */
function standingAnswer({ question, houses: [{ house }] }: Asked): SavedAnswer | undefined {
  // It isn't a new value: the ZIP and the state don't match.
  if (ruleOf(question) === "zip-state-mismatch") return undefined;
  const field = ruleOf(question) === "price-vs-arv" ? "arv_estimate" : question.field!;
  return house.fields[field].answer as SavedAnswer | undefined;
}

function describeNewValue({ question, houses: [{ house, parts }] }: Asked, answer: SavedAnswer, at: Date, origins: Map<Id, RowOrigin>): Comeback {
  const field = question.field!;
  if (ruleOf(question) === "price-vs-arv") {
    const price = formatValue("list_price", house.fields.list_price.value);
    return {
      decided: describeAnswer("arv_estimate", answer.how, answer.value, answer.by, "the ARV "),
      at,
      since: `The price is ${price}, and the two don't fit together.`,
      short: "Asked again: the price doesn't fit the ARV you decided on",
    };
  }

  const isKnown = (value: Value) => isSame(value, answer.value) || answer.seen.some((old) => isSame(old, value));
  const unseen = house.fields[field].candidates.filter((value) => !isKnown(value));
  const rows = house.fields[field].values
    .filter((v) => v.state !== "other-address" && v.state !== "older" && unseen.some((value) => isSame(value, v.value)))
    .map((v) => v.row as SavedRow);
  const files = filesSince(at, rows, origins);
  const home = parts.find((part) => part.answers.some((other) => other.questionId === answer.questionId));
  const isOther = rows.length === 0 || rows.some((row) => !home?.rows.some((own) => own.id === row.id));

  const what = describeNew(field, unseen.length, answer.value === null);
  const list = joinWords(unseen.map((value) => {
    const { rows, by } = describeChoice(house, field, value);
    const from = by ? `typed by ${by}` : `from ${joinWords([...new Set(rows.map((row) => row.source ?? "no source"))])}`;
    return `${formatValue(field, value)} ${from}`;
  }));
  const decided = describeAnswer(field, answer.how, answer.value, answer.by);
  if (files.length > 0) {
    const names = joinWords(files);
    return { decided, at, since: `Then ${names} came in with ${what}: ${list}.`, short: `Asked again: ${names} has ${what}` };
  }
  if (isOther) {
    return { decided, at, since: `Then this house was put together with another one that has ${what}: ${list}.`, short: `Asked again: the other house has ${what}` };
  }
  return { decided, at, since: `Since then there is ${what}: ${list}.`, short: `Asked again: there is ${what}` };
}

/** "a different price", "different prices" or, if it was left empty, "a price" */
function describeNew(field: HouseField, count: number, wasEmpty: boolean): string {
  if (count > 1) return wasEmpty ? pluralOf(field) : `different ${pluralOf(field)}`;
  const label = fieldLabel(field);
  if (["beds", "baths"].includes(field)) return wasEmpty ? `the number of ${label}` : `a different number of ${label}`;
  if (!wasEmpty) return `a different ${label}`;
  return `${/^(A|a)/.test(label) ? "an" : "a"} ${label}`;
}

function describeAnswer(field: HouseField, how: SavedAnswer["how"], value: Value | null, by: string, name = ""): string {
  if (how === "empty") return `${by} left the ${fieldLabel(field)} empty`;
  return `${by} ${how === "pick" ? "picked" : "typed"} ${name}${formatValue(field, value)}`;
}

interface Compared {
  by: string;
  at: Date;
  seen: Id[];
}

/** null if every house was compared already. */
function describeNewHouse({ houses }: Asked, { by, at, seen }: Compared, origins: Map<Id, RowOrigin>): Comeback | null {
  const isNew = (part: HouseRows) => part.rows.length > 0 && !seen.includes(part.id);
  const added = houses.filter(({ parts }) => parts.some(isNew));
  if (added.length === 0) return null;
  const files = filesSince(at, added.flatMap(({ parts }) => parts.filter(isNew).map((part) => part.rows[0])), origins);
  const names = joinWords(added.map(({ house }) => formatStreet(house)));
  const what = added.length === 1 ? "another one" : `${added.length} more`;
  const decided = `${by} compared these houses`;
  if (files.length === 0) return { decided, at, since: `Since then there is ${what}: ${names}.`, short: `Asked again: there is ${what}` };
  return { decided, at, since: `Then ${joinWords(files)} came in with ${what}: ${names}.`, short: `Asked again: ${joinWords(files)} has ${what}` };
}

/** The files that brought these rows after someone decided. */
function filesSince(at: Date, rows: SavedRow[], origins: Map<Id, RowOrigin>): string[] {
  const later = rows.map((row) => origins.get(row.id)!).filter((origin) => origin.importedAt > at);
  return [...new Set(later.map((origin) => origin.fileName))];
}

async function readTimes(db: Pool | PoolClient, ids: Id[]): Promise<Map<Id, Date>> {
  const { rows } = await db.query<{ id: Id; answered_at: Date }>("SELECT id, answered_at FROM questions WHERE id = ANY ($1)", [ids]);
  return new Map(rows.map((row) => [row.id, row.answered_at]));
}

async function readOrigins(db: Pool | PoolClient, rows: SavedRow[]): Promise<Map<Id, RowOrigin>> {
  const found = await db.query<RowOrigin & { id: Id }>(
    `SELECT r.id, i.file_name AS "fileName", i.imported_at AS "importedAt"
     FROM source_rows r JOIN imports i ON i.id = r.import_id WHERE r.id = ANY ($1)`,
    [rows.map((row) => row.id)],
  );
  return new Map(found.rows.map(({ id, ...origin }) => [id, origin]));
}

/** Answers that no longer count, because an import was undone or merged houses were taken apart. */
async function readDropped(db: Pool | PoolClient, ids: Id[]): Promise<Map<Id, Comeback>> {
  type Dropped = { id: Id; field: HouseField; how: SavedAnswer["how"]; value: Value | null; by: string; at: Date; actor: string; file: string | null };
  const { rows } = await db.query<Dropped>(
    `SELECT DISTINCT ON (q.id) q.id, q.field, old.answer_value AS value, old.answered_by AS by, old.answered_at AS at,
       CASE old.answer WHEN 'approve' THEN 'pick' WHEN 'edit' THEN 'type' ELSE 'empty' END AS how,
       c.actor, i.file_name AS file
     FROM questions q
     JOIN question_houses qh ON qh.question_id = q.id
     JOIN question_houses oh ON oh.house_id = qh.house_id
     JOIN questions old ON old.id = oh.question_id AND old.kind = 'value' AND old.field = q.field AND old.id < q.id
     JOIN changes c ON c.question_id = old.id AND c.action = 'drop-answer'
     LEFT JOIN imports i ON i.id = c.import_id
     WHERE q.id = ANY ($1) AND old.status = 'closed' ORDER BY q.id, old.answered_at DESC`,
    [ids],
  );
  return new Map(rows.map(({ id, field, how, value, by, at, actor, file }) => {
    const what = file ? `undid the import of ${file}` : "took these houses apart again";
    const short = file ? `Asked again: ${file} was undone` : "Asked again: the houses were taken apart";
    return [id, { decided: describeAnswer(field, how, value, by), at, since: `Then ${actor} ${what}, so that answer no longer counts.`, short }];
  }));
}

/** The newest answer about each group of houses. */
async function readCompared(db: Pool | PoolClient, about: string[]): Promise<Map<string, Compared>> {
  const { rows } = await db.query<Compared & { about: string }>(
    `SELECT DISTINCT ON (about) about, answered_by AS by, answered_at AS at, seen FROM questions
     WHERE status = 'answered' AND kind <> 'value' AND about = ANY ($1) ORDER BY about, answered_at DESC`,
    [about],
  );
  return new Map(rows.map(({ about, ...before }) => [about, before]));
}
