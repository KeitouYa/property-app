import { priceToArvProblem, zipProblem } from "../cleaning/clean";
import { fieldLabel } from "../cleaning/text";
import type { Action, CleanRow, CleanValues, Finding } from "../cleaning/types";

/**
 * Fields a house has one value for. Status, days listed and listing date change over
 * time, so they stay on the rows and are shown with each listing.
 */
export const HOUSE_FIELDS = [
  "address",
  "unit",
  "city",
  "state",
  "zip",
  "property_type",
  "beds",
  "baths",
  "sqft",
  "year_built",
  "lot_sqft",
  "list_price",
  "arv_estimate",
  "repair_estimate",
  "rent_estimate_monthly",
] as const satisfies readonly (keyof CleanValues)[];

export type HouseField = (typeof HOUSE_FIELDS)[number];
export type Value = string | number;

/** Together these say where the house is. */
export const PLACE_FIELDS: readonly HouseField[] = ["address", "unit", "city", "state", "zip"];

/** What one row says about a field, and what we did with it. */
export interface RowValue {
  row: CleanRow;
  /** null when it is missing or clearly wrong. row.raw still has the original. */
  value: Value | null;
  state: "picked" | "agrees" | "missing" | "wrong" | "older" | "disagrees" | "other-address";
  reason: string;
}

export interface FieldChoice {
  /**
   * "questioned": there is a disagreement, and the house keeps the value it had until a person decides.
   * "person": a person decided.
   */
  status: "agreed" | "filled" | "updated" | "questioned" | "disagree" | "empty" | "person";
  /** What the house has now. */
  value: Value | null;
  /** The one of `values` it comes from. null if there is no value, or a person typed it. */
  picked: RowValue | null;
  values: RowValue[];
  /** Every value a person could choose now, without the missing, wrong and older ones. */
  candidates: Value[];
  /** The answer that counts now. */
  answer?: Answer;
  /** Picked values that no row has any more, so these answers no longer count. */
  gone: Answer[];
  reason: string;
  /** Only when rows disagree. It helps the person and is never used automatically. */
  hint?: { mostCommon: Value | null; newest: Value | null };
}

export interface Issue {
  rule: Finding["rule"] | "needs-info" | "rows-disagree";
  action: Extract<Action, "flag" | "person">;
  field: keyof CleanValues;
  reason: string;
}

/** What a person decided about one field of a house. */
export interface Answer {
  field: HouseField;
  how: "pick" | "type" | "empty";
  value: Value | null;
  /** The candidates they could see. A new one means we ask again. */
  seen: Value[];
  by: string;
}

export interface Decisions {
  /** Oldest first. The newest one that still counts is used. */
  answers?: Answer[];
  /** Rows of houses that a person merged into this one. They don't decide where the house is. */
  mergedRows?: ReadonlySet<CleanRow>;
}

export interface House {
  rows: CleanRow[];
  fields: Record<HouseField, FieldChoice>;
  issues: Issue[];
}

/** For a house we already have: the row each value comes from now. */
export type RowsInUse = Partial<Record<HouseField, CleanRow>>;

/**
 * Builds one house from its rows and what people decided. The rows are never changed, so
 * undoing a merge is building the house again without that row.
 */
export function buildHouse(rows: CleanRow[], inUse: RowsInUse = {}, decisions: Decisions = {}): House {
  const fields = Object.fromEntries(
    HOUSE_FIELDS.map((field) => [field, chooseValue(rows, field, inUse[field], decisions)]),
  ) as House["fields"];
  return { rows, fields, issues: findIssues(rows, fields) };
}

function chooseValue(
  rows: CleanRow[],
  field: HouseField,
  inUse: CleanRow | undefined,
  { answers = [], mergedRows = new Set() }: Decisions,
): FieldChoice {
  const values = rows.map((row) => readRow(row, field));
  if (PLACE_FIELDS.includes(field)) setAsideOtherAddresses(values, field, mergedRows);
  const considered = values.filter((v) => v.state !== "other-address");
  const usable = considered.filter((v) => v.value !== null);
  if (field === "list_price") markOlderPrices(usable);
  const current = usable.filter((v) => v.state !== "older");

  const about = answers.filter((answer) => answer.field === field);
  const counts = (answer: Answer) => answer.how !== "pick" || usable.some((v) => isSame(v.value, answer.value));
  const standing = about.filter(counts);
  const base = {
    values,
    candidates: distinct([...current.map((v) => v.value), ...standing.map((answer) => answer.value)]),
    gone: about.filter((answer) => !counts(answer)),
  };
  const answer = standing.at(-1);
  if (answer) return { ...base, ...applyAnswer(answer, base.candidates, current, usable), answer };

  if (current.length === 0) {
    // Most houses have no unit, so that isn't missing information.
    if (field === "unit") return { ...base, status: "agreed", value: null, picked: values[0], reason: "No unit" };
    return { ...base, status: "empty", value: null, picked: null, reason: "No row has a usable value" };
  }

  if (current.some((v) => !isSame(v.value, current[0].value))) {
    for (const v of current) {
      v.state = "disagrees";
      v.reason = "Another row has a different value";
    }
    const hint = makeHint(current);
    const kept = usable.find((v) => v.row === inUse);
    if (kept) {
      kept.state = "picked";
      kept.reason = "What the house had before";
      const reason = "The rows disagree, so a person decides";
      return { ...base, status: "questioned", value: kept.value, picked: kept, reason, hint };
    }
    return { ...base, status: "disagree", value: null, picked: null, reason: "The rows disagree, so a person decides", hint };
  }

  const picked = bestRow(current, field);
  const { value } = picked;
  for (const v of usable) {
    if (!isSame(v.value, value)) continue;
    v.state = v === picked ? "picked" : "agrees";
    v.reason = v === picked ? "Used for the house" : "Same as the value we used";
  }

  if (usable.length < considered.length) {
    const reason = `Filled from another row: ${usable.length} of ${considered.length} rows have a usable value`;
    return { ...base, status: "filled", value, picked, reason };
  }
  if (usable.some((v) => v.state === "older")) {
    return { ...base, status: "updated", value, picked, reason: "The newest price from the same source, by listing date" };
  }
  const reason = considered.length === 1 ? "Only one row" : `All ${considered.length} rows agree`;
  return { ...base, status: "agreed", value, picked, reason };
}

/** A person's answer stays, whatever a new file says. But a value they haven't seen is a new question. */
function applyAnswer(
  { field, how, value, seen, by }: Answer,
  candidates: Value[],
  current: RowValue[],
  usable: RowValue[],
): Pick<FieldChoice, "status" | "value" | "picked" | "reason" | "hint"> {
  const isKnown = (other: Value | null) => isSame(other, value) || seen.some((old) => isSame(old, other));
  for (const v of current) {
    v.state = isSame(v.value, value) ? "agrees" : "disagrees";
    if (v.state === "agrees") v.reason = "Same as the value we used";
    else v.reason = isKnown(v.value) ? `${by} decided against it` : `New since ${by} decided`;
  }
  const same = usable.filter((v) => isSame(v.value, value));
  const picked = how === "pick" ? bestRow(same, field) : null;
  if (picked) {
    picked.state = "picked";
    picked.reason = `Chosen by ${by}`;
  }

  const unseen = candidates.filter((candidate) => !isKnown(candidate));
  if (unseen.length > 0) {
    const decided = value === null ? "left this empty" : `decided on ${value}`;
    const reason = `${by} ${decided}, but there is a new value: ${unseen.join(", ")}`;
    return { status: value === null ? "disagree" : "questioned", value, picked, reason, hint: makeHint(current) };
  }
  const verb = { pick: "Chosen", type: "Typed", empty: "Left empty" }[how];
  // A house without a unit isn't missing anything.
  const status = value === null && field !== "unit" ? "empty" : "person";
  return { status, value, picked, reason: `${verb} by ${by}` };
}

/** Prefers a row we didn't have to fix: "McKinley" as written over our "Mckinley". */
function bestRow(values: RowValue[], field: HouseField): RowValue {
  return values.find((v) => !v.row.findings.some((f) => f.field === field)) ?? values[0];
}

function setAsideOtherAddresses(values: RowValue[], field: HouseField, mergedRows: ReadonlySet<CleanRow>): void {
  const own = values.filter((v) => !mergedRows.has(v.row));
  // Without a unit, the address we kept has no unit. But a missing ZIP can come from the other address.
  if (own.length === 0 || (field !== "unit" && own.every((v) => v.value === null))) return;
  for (const v of values) {
    if (!mergedRows.has(v.row)) continue;
    v.state = "other-address";
    v.reason = "Belongs to the other address of this house";
  }
}

/** What the row says, before comparing it with the others. */
function readRow(row: CleanRow, field: HouseField): RowValue {
  const value = row.values[field];
  if (value !== null) return { row, value, state: "agrees", reason: "" };

  const problem = row.findings.find((f) => f.field === field && f.action !== "fix");
  if (!problem) return { row, value, state: "missing", reason: `The file has no ${fieldLabel(field)} column` };
  const missing = problem.rule === "value-missing" || problem.rule === "place-missing";
  return { row, value, state: missing ? "missing" : "wrong", reason: problem.reason };
}

/** A source that sent this house more than once is updating its price, so only its newest one counts. */
function markOlderPrices(prices: RowValue[]): void {
  for (const price of prices) {
    const { source, listed_date: date } = price.row.values;
    if (!source || !date) continue;
    const newer = prices
      .filter((other) => other.row.values.source === source && (other.row.values.listed_date ?? "") > date)
      .sort((a, b) => (a.row.values.listed_date! < b.row.values.listed_date! ? 1 : -1))[0];
    if (!newer) continue;
    price.state = "older";
    price.reason = `${source} has a newer price, listed ${newer.row.values.listed_date}`;
  }
}

function makeHint(values: RowValue[]): FieldChoice["hint"] {
  const counts = new Map<Value, number>();
  for (const { value } of values) counts.set(value!, (counts.get(value!) ?? 0) + 1);
  const most = Math.max(...counts.values());
  const common = [...counts].filter(([, count]) => count === most).map(([value]) => value);

  const lastDate = values.map((v) => v.row.values.listed_date ?? "").sort().at(-1);
  const newest = new Set(values.filter((v) => lastDate && v.row.values.listed_date === lastDate).map((v) => v.value));
  return {
    mostCommon: common.length === 1 ? common[0] : null,
    newest: newest.size === 1 ? [...newest][0] : null,
  };
}

function findIssues(rows: CleanRow[], fields: House["fields"]): Issue[] {
  const issues: Issue[] = [];

  for (const field of HOUSE_FIELDS) {
    const { status, picked, values, reason, answer } = fields[field];
    if (status === "disagree" || status === "questioned") {
      issues.push({ rule: "rows-disagree", action: "person", field, reason });
    } else if (answer) {
      if (answer.value === null && field !== "unit") issues.push({ rule: "needs-info", action: "flag", field, reason });
    } else if (field === "unit") {
      // Any row can say something else in its unit column, not only the one we picked.
      const unitProblem = rows.flatMap((row) => openFindings(row, "unit"))[0];
      if (unitProblem) issues.push(unitProblem);
    } else if (picked) {
      // Two values that don't fit together are checked below, with the ones the house ended up with.
      const isAboutTwo = ({ rule }: Issue) => rule === "price-vs-arv" || rule === "zip-state-mismatch";
      issues.push(...openFindings(picked.row, field).filter((issue) => !isAboutTwo(issue)));
    } else {
      const forPerson = rows.flatMap((row) => openFindings(row, field)).find((issue) => issue.action === "person");
      // Price matters most for an offer, so it is reported even when the file had no price column.
      const expected = field === "list_price" || rows.some((row) => field in row.raw);
      if (forPerson) issues.push(forPerson);
      else if (expected) issues.push({ rule: "needs-info", action: "flag", field, reason: needsInfo(field, values) });
    }
  }

  // Only values that are settled. A questioned one is already on its way to a person.
  const settled = ({ status, value }: FieldChoice) => (status === "questioned" ? null : value);
  // Whoever decided on the price saw the ARV next to it.
  const price = fields.list_price.answer ? null : settled(fields.list_price);
  const arv = settled(fields.arv_estimate);
  const arvProblem = priceToArvProblem(price as number | null, arv as number | null);
  if (arvProblem) issues.push({ rule: "price-vs-arv", action: "person", field: "list_price", reason: arvProblem });
  const wrongZip = zipProblem(settled(fields.zip) as string | null, settled(fields.state) as string | null);
  if (wrongZip) issues.push({ rule: "zip-state-mismatch", action: "person", field: "zip", reason: wrongZip });
  return issues;
}

/** A row's problems with one field, without the ones that were fixed. */
function openFindings(row: CleanRow, field: keyof CleanValues): Issue[] {
  return row.findings.flatMap(({ rule, action, field: on, reason }) =>
    on === field && (action === "flag" || action === "person") ? [{ rule, action, field, reason }] : [],
  );
}

function needsInfo(field: HouseField, values: RowValue[]): string {
  const wrong = values.find((v) => v.state === "wrong");
  return `Needs info: ${fieldLabel(field)}${wrong ? `. ${wrong.reason}` : ""}`;
}

/** Without nulls and repeats, in order of first appearance. */
function distinct(values: (Value | null)[]): Value[] {
  return values.filter((value, i): value is Value => value !== null && values.findIndex((v) => isSame(v, value)) === i);
}

export function isSame(a: Value | null, b: Value | null): boolean {
  return typeof a === "string" && typeof b === "string" ? a.toLowerCase() === b.toLowerCase() : a === b;
}
