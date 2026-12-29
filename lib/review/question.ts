import type { Pool, PoolClient } from "pg";
import { getPool } from "../db";
import { buildFrom, byHouse, type HouseRows, type Id, loadHouses, type SavedRow } from "../importing/houses";
import { type House, HOUSE_FIELDS, type HouseField, isSame, type Value } from "../merging/house";
import { formatAddress, formatValue } from "./text";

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
  /** The house has this value now. */
  inUse: boolean;
}

export interface HouseCard {
  id: Id;
  address: string;
  values: Record<HouseField, Value | null>;
  rows: number;
  sources: string[];
}

export interface QuestionView {
  id: Id;
  kind: QuestionKind;
  field: HouseField | null;
  /** The rule that raised it. Only for a question about a value. */
  rule: string | null;
  reason: string;
  status: SavedQuestion["status"];
  /** Sent back with the answer, so nobody overwrites something they haven't seen. */
  version: string;
  seen: Value[];
  /** The one with the newest listing first. */
  choices: Choice[];
  /** Values that are outside the limits or can't be read. */
  wrong: (Origin & { original: string })[];
  /** For a question about houses, the one to compare the others with comes first. */
  houses: HouseCard[];
  answer: { by: string; at: Date; text: string } | null;
}

export async function findQuestion(db: Pool | PoolClient, id: Id): Promise<SavedQuestion | null> {
  // Compared as text, so an id that isn't a number is simply not found.
  const { rows } = await db.query<SavedQuestion>(
    `SELECT q.id, q.import_id AS "importId", q.kind, q.field, q.about, q.reason, q.status,
       q.answered_by AS "answeredBy", q.answered_at AS "answeredAt", q.answer_value AS "answerValue",
       coalesce(q.seen, '[]') AS seen,
       (SELECT array_agg(house_id::text ORDER BY house_id) FROM question_houses WHERE question_id = q.id) AS houses
     FROM questions q WHERE q.id::text = $1`,
    [id],
  );
  return rows[0] ?? null;
}

export function versionOf({ status, answeredAt }: SavedQuestion): string {
  return status === "answered" ? answeredAt!.toISOString() : status;
}

export const ruleOf = ({ kind, about }: Pick<SavedQuestion, "kind" | "about">) => (kind === "value" ? about.split("|")[3] : null);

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
export function housesToCompare(question: SavedQuestion, groups: HouseRows[]): { id: Id; parts: HouseRows[]; house: House }[] {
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

/** Everything the page needs to ask a question or show its answer. null if there is no such question. */
export async function readQuestion(id: Id): Promise<QuestionView | null> {
  const db = getPool();
  const question = await findQuestion(db, id);
  if (!question) return null;

  const { kind, field, reason, status, answeredBy, answeredAt } = question;
  const base = { id, kind, field, rule: ruleOf(question), reason, status, version: versionOf(question) };
  const answer = (text: string) => (answeredBy && answeredAt ? { by: answeredBy, at: answeredAt, text } : null);
  const houses = await loadHouses(db, await currentHouses(db, question));

  if (kind === "value") {
    const [current] = byHouse(houses.groups);
    const text = formatValue(field!, question.answerValue as Value | null);
    if (!current) return { ...base, seen: [], choices: [], wrong: [], houses: [], answer: answer(text) };
    const [houseId, parts] = current;
    const house = buildFrom(parts, houses.values.get(houseId));
    const { candidates } = house.fields[field!];
    return {
      ...base,
      seen: candidates,
      choices: candidates
        .map((value) => describeChoice(house, field!, value))
        .sort((a, b) => newestFirst(a.rows[0], b.rows[0])),
      wrong: house.fields[field!].values
        .filter((v) => v.state === "wrong")
        .map(({ row }) => ({ ...originOf(row as SavedRow), original: row.raw[field!] ?? "" }))
        .sort(newestFirst),
      houses: [describeHouse(houseId, house)],
      answer: answer(text),
    };
  }

  const merges = withoutAnswer(question, await loadMerges(db));
  const compared = housesToCompare(question, applyMerges(houses.groups, merges));
  return {
    ...base,
    seen: compared.map((house) => house.id),
    choices: [],
    wrong: [],
    houses: compared.map((house) => describeHouse(house.id, house.house)),
    answer: answer(describeMerge(question, compared)),
  };
}

/** The houses this question is about, by the id they have now. */
async function currentHouses(db: Pool, { kind, status, houses, seen }: SavedQuestion): Promise<Id[]> {
  const { rows } = await db.query<{ house_id: Id }>(
    "SELECT DISTINCT house_id FROM house_rows WHERE coalesce(merged_from, house_id) = ANY ($1) OR house_id = ANY ($1)",
    [kind === "value" || status === "open" ? houses : seen],
  );
  return rows.map((row) => row.house_id);
}

export function describeMerge(
  { answerValue }: SavedQuestion,
  compared: { id: Id; house: House }[],
): string {
  const merged = answerValue as Merge | null;
  if (!merged || merged.merged.length === 0) return "Not the same house";
  const nameOf = (id: Id) => compared.find((house) => house.id === id)?.house.fields.address.value;
  const others = merged.merged.map(nameOf).filter(Boolean).join(", ");
  return `Same house as ${nameOf(merged.keep) ?? "another one"}: ${others || "a house that is no longer here"}`;
}

const originOf = ({ values }: SavedRow): Origin => ({ source: values.source, listedDate: values.listed_date });

/** Listings without a date come last. */
const newestFirst = (a?: Origin, b?: Origin) => (b?.listedDate ?? "").localeCompare(a?.listedDate ?? "");

export function describeChoice(house: House, field: HouseField, value: Value): Choice {
  const { values, answer, value: now } = house.fields[field];
  const found = values.filter((v) => isSame(v.value, value) && v.state !== "other-address");
  const newest = found.filter((v) => v.state !== "older");
  // A price someone chose can have become an older one since.
  const rows = newest.length > 0 ? newest : found;
  return {
    value,
    rows: rows.map((v) => originOf(v.row as SavedRow)).sort(newestFirst),
    by: rows.length === 0 ? (answer?.by ?? null) : null,
    inUse: isSame(value, now),
  };
}

function describeHouse(id: Id, house: House): HouseCard {
  return {
    id,
    address: formatAddress(house),
    values: Object.fromEntries(HOUSE_FIELDS.map((field) => [field, house.fields[field].value])) as HouseCard["values"],
    rows: house.rows.length,
    sources: [...new Set(house.rows.map((row) => row.values.source ?? "No source"))],
  };
}
