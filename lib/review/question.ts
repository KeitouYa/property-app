import type { Pool, PoolClient } from "pg";
import { buildFrom, byHouse, type HouseRows, type Id, loadHouses, type SavedRow } from "../importing/houses";
import { type FieldChoice, type House, type HouseField, isSame, type Value } from "../merging/house";

export type QuestionKind = "value" | "missing-unit" | "zip-conflict" | "look-alike";

/** A question as it is in the database. */
export interface SavedQuestion {
  id: Id;
  importId: Id;
  kind: QuestionKind;
  field: HouseField | null;
  about: string;
  reason: string;
  status: "open" | "answered" | "closed";
  answeredBy: string | null;
  answeredAt: Date | null;
  /** The value, or which houses were merged. */
  answerValue: Value | Merge | null;
  /** The values, or the ids of the houses, that the person could see. */
  seen: Value[];
  houses: Id[];
}

/** An answer to a question about houses. */
export interface Merge {
  keep: Id;
  /** Merged into `keep`. Empty if none of them are the same. */
  merged: Id[];
}

/** Where a value was found. */
export interface Origin {
  source: string | null;
  listedDate: string | null;
}

export interface Choice {
  value: Value;
  /** Newest listing first. */
  rows: Origin[];
  /** Who typed this value earlier. */
  by: string | null;
  /** If this is the value the house has, or had before the question came up. */
  note: string | null;
}

/** A house in a question, with the groups of rows it is made of. */
export interface ComparedHouse {
  id: Id;
  parts: HouseRows[];
  house: House;
}

/** A question with the houses it is about, as they are now. */
export interface Asked {
  question: SavedQuestion;
  /** For a question about houses, the one to compare the others with comes first. */
  houses: ComparedHouse[];
}

export async function findQuestion(db: Pool | PoolClient, id: Id): Promise<SavedQuestion | null> {
  return (await findQuestions(db, [id]))[0] ?? null;
}

/** In the order of the ids, without the ones that don't exist. */
export async function findQuestions(db: Pool | PoolClient, ids: Id[]): Promise<SavedQuestion[]> {
  // Compared as text, so an id that isn't a number is simply not found.
  const { rows } = await db.query<SavedQuestion>(
    `SELECT q.id, q.import_id AS "importId", q.kind, q.field, q.about, q.reason, q.status,
       q.answered_by AS "answeredBy", q.answered_at AS "answeredAt", q.answer_value AS "answerValue",
       coalesce(q.seen, '[]') AS seen,
       (SELECT array_agg(house_id::text ORDER BY house_id) FROM question_houses WHERE question_id = q.id) AS houses
     FROM questions q WHERE q.id::text = ANY ($1) ORDER BY array_position($1, q.id::text)`,
    [ids],
  );
  return rows;
}

/** Puts the questions together with their houses. */
export async function loadAsked(db: Pool | PoolClient, questions: SavedQuestion[]): Promise<Asked[]> {
  const about = ({ kind, status, houses, seen }: SavedQuestion) => (kind === "value" || status === "open" ? houses : (seen as Id[]));
  const { rows } = await db.query<{ house_id: Id }>(
    "SELECT DISTINCT house_id FROM house_rows WHERE coalesce(merged_from, house_id) = ANY ($1) OR house_id = ANY ($1)",
    [questions.flatMap(about)],
  );
  const { groups, values } = await loadHouses(db, rows.map((row) => row.house_id));
  const isAboutHouses = questions.some((question) => question.kind !== "value");
  const merges: Merges = isAboutHouses ? await loadMerges(db) : new Map();
  const byId = byHouse(groups);

  return questions.map((question) => {
    if (question.kind !== "value") {
      return { question, houses: housesToCompare(question, applyMerges(groups, withoutAnswer(question, merges))) };
    }
    const id = groups.find((group) => group.id === question.houses[0])?.houseId;
    const parts = id && byId.get(id);
    return { question, houses: parts ? [{ id, parts, house: buildFrom(parts, values.get(id)) }] : [] };
  });
}

export function versionOf({ status, answeredAt }: SavedQuestion): string {
  return status === "answered" ? answeredAt!.toISOString() : status;
}

export const ruleOf = ({ kind, about }: Pick<SavedQuestion, "kind" | "about">) => (kind === "value" ? about.split("|")[3] : null);

/** Questions where the ZIP or the state can be the wrong one, so the person can change both. */
export const isAboutPlace = (question: Pick<SavedQuestion, "kind" | "about" | "field">) =>
  ruleOf(question) === "zip-state-mismatch" || question.field === "state";

/** The values a person still has to decide on, so nobody can use them yet. */
export function undecidedFields(question: Pick<SavedQuestion, "kind" | "about" | "field">): HouseField[] {
  const rule = ruleOf(question);
  // The person checks both, because either one can be wrong.
  if (rule === "price-vs-arv") return ["list_price", "arv_estimate"];
  if (rule === "zip-state-mismatch") return ["state", "zip"];
  if (question.kind === "zip-conflict") return ["zip"];
  return question.field ? [question.field] : [];
}

/** Which houses a person merged into which, as from -> to. */
export type Merges = Map<Id, Id>;

export async function loadMerges(db: Pool | PoolClient): Promise<Merges> {
  const { rows } = await db.query<{ id: Id; merged_into: Id }>(
    "SELECT id, merged_into FROM houses WHERE merged_into IS NOT NULL",
  );
  return new Map(rows.map((row) => [row.id, row.merged_into]));
}

/** Puts every group in the house it belongs to after these merges. */
export function applyMerges(groups: HouseRows[], merges: Merges): HouseRows[] {
  const follow = (id: Id): Id => (merges.has(id) ? follow(merges.get(id)!) : id);
  return groups.map((group) => ({ ...group, houseId: follow(group.id) }));
}

/** The merges without the ones this question's answer made, so the question can be answered again. */
export function withoutAnswer(question: SavedQuestion, merges: Merges): Merges {
  const taken = new Map(merges);
  if (question.status === "answered") {
    for (const id of (question.answerValue as Merge).merged) taken.delete(id);
  }
  return taken;
}

/** The houses a question compares, with their groups. The one to compare the others with comes first. */
export function housesToCompare(question: SavedQuestion, groups: HouseRows[]): ComparedHouse[] {
  const asked = new Set(question.status === "open" ? question.houses : (question.seen as Id[]));
  const idOf = (group: HouseRows) => (question.status === "open" ? group.houseId : group.id);
  const ids = new Set(groups.filter((group) => asked.has(idOf(group))).map((group) => group.houseId));
  const houses = [...byHouse(groups)]
    .filter(([id]) => ids.has(id))
    .map(([id, parts]) => ({ id, parts, house: buildFrom(parts) }));

  // A row without a unit or ZIP could be any of the others, so that is the one to ask about.
  const unclear = { "missing-unit": "unit", "zip-conflict": "zip" } as const;
  const field = question.kind === "missing-unit" || question.kind === "zip-conflict" ? unclear[question.kind] : null;
  const isUnclear = (house: House) => Number(field !== null && house.fields[field].value === null);
  return houses.sort(
    (a, b) =>
      isUnclear(b.house) - isUnclear(a.house) ||
      b.house.rows.length - a.house.rows.length ||
      Number(a.id) - Number(b.id),
  );
}

export function describeMerge({ answerValue }: SavedQuestion, compared: ComparedHouse[]): string {
  const merged = answerValue as Merge | null;
  if (!merged || merged.merged.length === 0) return "Not the same house";
  const nameOf = (id: Id) => compared.find((house) => house.id === id)?.house.fields.address.value;
  const others = merged.merged.map(nameOf).filter(Boolean).join(", ");
  return `Same house as ${nameOf(merged.keep) ?? "another one"}: ${others || "a house that is no longer here"}`;
}

export const originOf = ({ values }: SavedRow): Origin => ({ source: values.source, listedDate: values.listed_date });

/** Listings without a date come last. */
export const newestFirst = (a?: Origin, b?: Origin) => (b?.listedDate ?? "").localeCompare(a?.listedDate ?? "");

/** A value that isn't decided is not in use: the download leaves it empty. */
function describeUse(status: FieldChoice["status"], wasDecided: boolean): string {
  if (status !== "questioned") return "In use now";
  return wasDecided ? "Earlier pick" : "From before";
}

export function describeChoice(house: House, field: HouseField, value: Value): Choice {
  const { values, answer, value: now, status } = house.fields[field];
  const found = values.filter((v) => isSame(v.value, value) && v.state !== "other-address");
  const newest = found.filter((v) => v.state !== "older");
  // A price someone chose can have become an older one since.
  const rows = newest.length > 0 ? newest : found;
  return {
    value,
    rows: rows.map((v) => originOf(v.row as SavedRow)).sort(newestFirst),
    by: rows.length === 0 ? (answer?.by ?? null) : null,
    note: isSame(value, now) ? describeUse(status, answer !== undefined) : null,
  };
}
