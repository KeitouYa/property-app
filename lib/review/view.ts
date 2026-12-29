import { fieldLabel, tidySpaces } from "../cleaning/text";
import { getPool } from "../db";
import type { Id, SavedRow } from "../importing/houses";
import { type House, HOUSE_FIELDS, type HouseField, type Value } from "../merging/house";
import { type Comeback, findComebacks } from "./comeback";
import { describeStory } from "./problem";
import {
  type Asked,
  type Choice,
  describeChoice,
  describeMerge,
  findQuestion,
  isAboutPlace,
  loadAsked,
  type Merge,
  newestFirst,
  type Origin,
  originOf,
  type QuestionKind,
  ruleOf,
  type SavedQuestion,
  versionOf,
} from "./question";
import { fieldName, formatAddress, formatStreet, formatValue } from "./text";

export interface HouseCard {
  id: Id;
  address: string;
  /** Without the town. */
  street: string;
  values: Record<HouseField, Value | null>;
  rows: number;
  sources: string[];
}

/** Everything the page needs to ask a question or show its answer. */
export interface QuestionView {
  id: Id;
  kind: QuestionKind;
  field: HouseField | null;
  /** The rule that raised it. Only for a question about a value. */
  rule: string | null;
  /** The ZIP or the state can be the wrong one, so the person can change both. */
  isPlace: boolean;
  /** What happened. Empty for a house that comes back, because `comeback` says it then. */
  story: string;
  ask: string;
  comeback: Comeback | null;
  status: SavedQuestion["status"];
  /** Sent back with the answer, so nobody overwrites something they haven't seen. */
  version: string;
  seen: Value[];
  /** The one with the newest listing first. */
  choices: Choice[];
  /** Values that are outside the limits or can't be read. For a place, the ZIP and state of every row. */
  wrong: (Origin & { original: string; why: string | null })[];
  /** For a question about houses, the one to compare the others with comes first. */
  houses: HouseCard[];
  /** `house` is the one it is about now. null if houses stay separate. */
  answer: { by: string; at: Date; text: string; house: Id | null } | null;
}

/** null if there is no such question. */
export async function readQuestion(id: Id): Promise<QuestionView | null> {
  const db = getPool();
  const question = await findQuestion(db, id);
  if (!question) return null;
  const [asked] = await loadAsked(db, [question]);
  const comeback = (await findComebacks(db, [asked])).get(id) ?? null;

  const { kind, field, status, answeredBy, answeredAt } = question;
  const { houses } = asked;
  const base = {
    id,
    kind,
    field,
    rule: ruleOf(question),
    isPlace: isAboutPlace(question),
    ...describeStory(asked, comeback !== null),
    comeback,
    status,
    version: versionOf(question),
    houses: houses.map((compared) => describeHouse(compared.id, compared.house)),
    answer: answeredBy && answeredAt ? { by: answeredBy, at: answeredAt, text: describeOutcome(asked), house: houseAfter(asked) } : null,
  };
  if (kind !== "value") return { ...base, seen: houses.map((house) => house.id), choices: [], wrong: [] };
  if (houses.length === 0) return { ...base, seen: [], choices: [], wrong: [] };
  const { house } = houses[0];
  const { candidates, values } = house.fields[field!];
  if (base.isPlace) {
    const rows = values.filter((v) => v.state !== "other-address").map(({ row }) => ({
      ...originOf(row as SavedRow),
      original: `${tidySpaces(row.raw.zip ?? "") || "No ZIP"}, ${tidySpaces(row.raw.state ?? "") || "no state"}`,
      why: null,
    }));
    return { ...base, seen: candidates, choices: [], wrong: rows.sort(newestFirst) };
  }
  return {
    ...base,
    seen: candidates,
    choices: candidates.map((value) => describeChoice(house, field!, value)).sort((a, b) => newestFirst(a.rows[0], b.rows[0])),
    wrong: values
      .filter((v) => v.state === "wrong")
      .map(({ row }) => ({
        ...originOf(row as SavedRow),
        original: row.raw[field!] ?? "",
        why: row.findings.some((f) => f.field === field && f.rule === "number-unreadable") ? "Can't be read" : "Can't be right",
      }))
      .sort(newestFirst),
  };
}

function houseAfter({ question: { kind, answerValue }, houses }: Asked): Id | null {
  if (kind === "value") return houses[0]?.id ?? null;
  const merge = answerValue as Merge | null;
  return merge && merge.merged.length > 0 ? merge.keep : null;
}

/** What was decided, as a sentence: "The price of 12 Oak St is now $322,000." */
export function describeOutcome({ question, houses }: Asked): string {
  const { kind, field, answerValue } = question;
  if (kind !== "value") {
    const { merged, keep } = (answerValue ?? { merged: [], keep: "" }) as Merge;
    if (merged.length === 0) return "They stay separate houses.";
    const kept = houses.find((house) => house.id === keep);
    const others = houses.length > merged.length + 1 ? " The others stay separate." : "";
    return `${merged.length === 1 ? "Two" : merged.length + 1} addresses are one house now${kept ? `, at ${formatStreet(kept.house)}` : ""}.${others}`;
  }
  const street = houses[0] ? formatStreet(houses[0].house) : "this house";
  if (answerValue !== null) return `The ${fieldLabel(field!)} of ${street} is now ${formatValue(field!, answerValue as Value)}.`;
  return field === "unit" ? `${street} has no unit.` : `The ${fieldLabel(field!)} of ${street} stays empty.`;
}

/** The same in a few words, for a list: "Price: $322,000" */
export function describeDecided({ question, houses }: Asked): string {
  const { kind, field, answerValue } = question;
  if (kind !== "value") return describeMerge(question, houses);
  if (answerValue !== null) return `${fieldName(field!)}: ${formatValue(field!, answerValue as Value)}`;
  return field === "unit" ? "No unit" : `${fieldName(field!)}: left empty`;
}

function describeHouse(id: Id, house: House): HouseCard {
  return {
    id,
    address: formatAddress(house),
    street: formatStreet(house),
    values: Object.fromEntries(HOUSE_FIELDS.map((field) => [field, house.fields[field].value])) as HouseCard["values"],
    rows: house.rows.length,
    sources: [...new Set(house.rows.map((row) => row.values.source ?? "No source"))],
  };
}
