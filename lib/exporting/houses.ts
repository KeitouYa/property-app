import { tidySpaces } from "../cleaning/text";
import { inTransaction } from "../db";
import { buildFrom, byHouse, type Id, loadHouses, type SavedRow } from "../importing/houses";
import { type House, HOUSE_FIELDS, type HouseField, type Value } from "../merging/house";
import { describeChoice, ruleOf, type SavedQuestion } from "../review/question";
import { fieldName, formatPlace, formatValue } from "../review/text";
import type { Cell } from "./csv";

type OpenQuestion = Pick<SavedQuestion, "kind" | "field" | "about" | "reason" | "houses">;

export const EXPORT_COLUMNS = [
  "house_id",
  "readiness",
  "still_open",
  "look_alikes",
  ...HOUSE_FIELDS,
  "listings",
  "details",
] as const;

/**
 * Every house we have, one per row, with the column names first. A value that is waiting for a person
 * is left empty, even when the site still shows the one from before. `site` is where the house pages are.
 */
export async function readExport(site: string): Promise<Cell[][]> {
  const { houses, readiness, questions } = await inTransaction(async (client) => {
    // Everything as it was at one moment, even if someone answers a question right now.
    await client.query("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY");
    const { groups, values } = await loadHouses(client);
    const ready = await client.query<{ house_id: Id; missing: boolean; waiting: boolean }>("SELECT * FROM house_readiness");
    const open = await client.query<OpenQuestion>(
      `SELECT kind, field, about, reason,
         (SELECT array_agg(house_id::text ORDER BY house_id) FROM question_houses WHERE question_id = q.id) AS houses
       FROM questions q WHERE status = 'open' ORDER BY id`,
    );
    return {
      houses: new Map([...byHouse(groups)].map(([id, parts]) => [id, buildFrom(parts, values.get(id))])),
      readiness: new Map(ready.rows.map((row) => [row.house_id, row])),
      questions: open.rows,
    };
  });

  const about = new Map<Id, OpenQuestion[]>([...houses.keys()].map((id) => [id, []]));
  for (const question of questions) for (const id of question.houses) about.get(id)?.push(question);

  const others = (id: Id, asked: OpenQuestion[]) =>
    [...new Set(asked.flatMap((question) => question.houses))]
      .filter((other) => other !== id && houses.has(other))
      .map((other) => `house ${other} (${placeOf(houses.get(other)!)})`)
      .join("; ");

  const rows = [...houses].sort(byStreet).map(([id, house]): Cell[] => {
    const lookAlikes = about.get(id)!.filter((question) => question.kind === "look-alike");
    const waiting = about.get(id)!.filter((question) => question.kind !== "look-alike");
    const undecided = new Set(waiting.flatMap(undecidedFields));
    const missing = HOUSE_FIELDS.filter(
      (field) => house.fields[field].status === "empty" && !waiting.some((question) => question.field === field),
    );
    const stillOpen = waiting.map((question) =>
      question.field
        ? describeValue(question, question.field, house)
        : `Could be the same house as ${others(id, [question])}. ${question.reason}`,
    );
    if (missing.length > 0) stillOpen.push(`Missing: ${missing.map(fieldName).join(", ")}`);

    return [
      Number(id),
      describeReadiness(readiness.get(id)!),
      stillOpen.join("; ") || null,
      others(id, lookAlikes) || null,
      ...HOUSE_FIELDS.map((field) => (undecided.has(field) ? null : house.fields[field].value)),
      describeListings(house.rows as SavedRow[]),
      `${site}/houses/${id}`,
    ];
  });
  return [[...EXPORT_COLUMNS], ...rows];
}

function describeReadiness({ missing, waiting }: { missing: boolean; waiting: boolean }): string {
  if (waiting) return missing ? "Waiting for a person, missing information" : "Waiting for a person";
  return missing ? "Missing information" : "Ready to use";
}

/** The values a person still has to decide on. */
function undecidedFields(question: OpenQuestion): HouseField[] {
  // The person checks both, because either one can be wrong.
  if (ruleOf(question) === "price-vs-arv") return ["list_price", "arv_estimate"];
  if (question.kind === "zip-conflict") return ["zip"];
  return question.field ? [question.field] : [];
}

/** "Price: $322,000 (LEGACY) or $341,000 (county_records)" */
function describeValue(question: OpenQuestion, field: HouseField, house: House): string {
  const possible = (name: HouseField) =>
    house.fields[name].candidates.map((value) => describePossible(house, name, value)).join(" or ");
  const rule = ruleOf(question);
  if (rule === "price-vs-arv") {
    return `Price and ARV don't fit together: price ${possible("list_price")}, ARV ${possible("arv_estimate")}`;
  }
  if (rule === "rows-disagree") return `${fieldName(field)}: ${possible(field)}`;

  const wrong = house.fields[field].values
    .filter((v) => v.state === "wrong")
    .map(({ row }) => `${tidySpaces(row.raw[field] ?? "")} (${row.values.source ?? "No source"})`);
  const found = possible(field) || (wrong.length > 0 ? `no usable value, only ${wrong.join(" and ")}` : "");
  return `${fieldName(field)}: ${[found, question.reason].filter(Boolean).join(". ")}`;
}

function describePossible(house: House, field: HouseField, value: Value): string {
  const { rows, by } = describeChoice(house, field, value);
  const sources = [...new Set(rows.map((row) => row.source ?? "No source"))];
  return `${formatValue(field, value)} (${by ? `typed by ${by}` : sources.join(", ")})`;
}

/** Status and date belong to a listing, not to the house: "LEGACY: Active, listed 2026-12-06" */
function describeListings(rows: SavedRow[]): string {
  return [...rows]
    .sort((a, b) => (b.values.listed_date ?? "").localeCompare(a.values.listed_date ?? "") || Number(a.id) - Number(b.id))
    .map(({ values: { source, status, listed_date: date } }) =>
      `${source ?? "No source"}: ${status ?? "no status"}, ${date ? `listed ${date}` : "no listing date"}`)
    .join("; ");
}

function placeOf({ fields }: House): string {
  const { address, unit, city, state } = fields;
  return formatPlace({ address: address.value, unit: unit.value, city: city.value, state: state.value });
}

/** By city, then by street name without the house number, like the list on the site. */
function byStreet([a, one]: [Id, House], [b, two]: [Id, House]): number {
  const key = ({ fields }: House) => [fields.city.value, String(fields.address.value ?? "").replace(/^\S+\s/, "")].join("|");
  return key(one).localeCompare(key(two), "en-US") || Number(a) - Number(b);
}
