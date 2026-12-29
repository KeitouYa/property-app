import { priceToArvProblem } from "../cleaning/clean";
import { fieldLabel } from "../cleaning/text";
import type { Action, CleanRow, CleanValues, Finding } from "../cleaning/types";

/**
 * Fields a house has one value for. Status, days listed and listing date change over
 * time, so they stay on the rows and are shown with each listing.
 */
export const HOUSE_FIELDS = [
  "address",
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
type Value = string | number;

/** What one row says about a field, and what we did with it. */
export interface RowValue {
  row: CleanRow;
  /** null when it is missing or clearly wrong. row.raw still has the original. */
  value: Value | null;
  state: "picked" | "agrees" | "missing" | "wrong" | "older" | "disagrees";
  reason: string;
}

export interface FieldChoice {
  /** "questioned": the rows disagree, and the house keeps the value it had until a person decides. */
  status: "agreed" | "filled" | "updated" | "questioned" | "disagree" | "empty";
  /** One of `values`. The house points to it and never holds its own copy. */
  picked: RowValue | null;
  values: RowValue[];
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

export interface House {
  rows: CleanRow[];
  unit: string | null;
  fields: Record<HouseField, FieldChoice>;
  issues: Issue[];
}

/** For a house we already have: the row each value comes from now. */
export type RowsInUse = Partial<Record<HouseField, CleanRow>>;

/**
 * Builds one house from its rows. The rows are never changed, so undoing a merge
 * is building the house again without that row.
 */
export function buildHouse(rows: CleanRow[], inUse: RowsInUse = {}): House {
  const fields = Object.fromEntries(
    HOUSE_FIELDS.map((field) => [field, chooseValue(rows, field, inUse[field])]),
  ) as House["fields"];
  return { rows, unit: rows[0].values.unit, fields, issues: findIssues(rows, fields) };
}

function chooseValue(rows: CleanRow[], field: HouseField, inUse?: CleanRow): FieldChoice {
  const values = rows.map((row) => readRow(row, field));
  const usable = values.filter((v) => v.value !== null);

  if (field === "list_price") markOlderPrices(usable);
  const current = usable.filter((v) => v.state !== "older");

  if (current.length === 0) {
    return { status: "empty", picked: null, values, reason: "No row has a usable value" };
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
      kept.reason = "Still used until a person decides";
      const reason = "The rows disagree, so the house keeps the value it had until a person decides";
      return { status: "questioned", picked: kept, values, reason, hint };
    }
    return { status: "disagree", picked: null, values, reason: "The rows disagree, so a person decides", hint };
  }

  // Prefer a row we didn't have to fix: "McKinley" as written over our "Mckinley".
  const picked = current.find((v) => !v.row.findings.some((f) => f.field === field)) ?? current[0];
  for (const v of usable) {
    if (!isSame(v.value, picked.value)) continue;
    v.state = v === picked ? "picked" : "agrees";
    v.reason = v === picked ? "Used for the house" : "Same as the value we used";
  }

  if (usable.length < values.length) {
    const reason = `Filled from another row: ${usable.length} of ${values.length} rows have a usable value`;
    return { status: "filled", picked, values, reason };
  }
  if (usable.some((v) => v.state === "older")) {
    return { status: "updated", picked, values, reason: "The newest price from the same source, by listing date" };
  }
  const reason = values.length === 1 ? "Only one row" : `All ${values.length} rows agree`;
  return { status: "agreed", picked, values, reason };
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
    const { status, picked, values, reason } = fields[field];
    if (status === "disagree" || status === "questioned") {
      issues.push({ rule: "rows-disagree", action: "person", field, reason });
    } else if (picked) {
      // The ARV check is done again below, on the values the house ended up with.
      issues.push(...openFindings(picked.row, field).filter((issue) => issue.rule !== "price-vs-arv"));
    } else {
      const forPerson = rows.flatMap((row) => openFindings(row, field)).find((issue) => issue.action === "person");
      // Price matters most for an offer, so it is reported even when the file had no price column.
      const expected = field === "list_price" || rows.some((row) => field in row.raw);
      if (forPerson) issues.push(forPerson);
      else if (expected) issues.push({ rule: "needs-info", action: "flag", field, reason: needsInfo(field, values) });
    }
  }

  const unitProblem = rows.flatMap((row) => openFindings(row, "unit"))[0];
  if (unitProblem) issues.push(unitProblem);

  // Only values that are settled. A questioned one is already on its way to a person.
  const settled = ({ status, picked }: FieldChoice) => (status === "questioned" ? null : (picked?.value ?? null));
  const price = settled(fields.list_price);
  const arv = settled(fields.arv_estimate);
  const arvProblem = priceToArvProblem(price as number | null, arv as number | null);
  if (arvProblem) issues.push({ rule: "price-vs-arv", action: "person", field: "list_price", reason: arvProblem });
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

function isSame(a: Value | null, b: Value | null): boolean {
  return typeof a === "string" && typeof b === "string" ? a.toLowerCase() === b.toLowerCase() : a === b;
}
