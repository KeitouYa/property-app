import { abbreviateStreet, isCompleteStreet, readUnit, splitUnit, tidyStreet } from "./address";
import { NUMBER_COLUMNS, requireColumns } from "./columns";
import { type DatePatterns, daysBetween, learnDatePatterns, readDate } from "./dates";
import { readNumber } from "./numbers";
import { CITIES, KNOWN_VALUES, LIMITS, STATES } from "./rules";
import { fieldLabel, fixCapitals, isBlank, tidySpaces } from "./text";
import { ACTIONS, type CleanRow, type CleanValues, type Finding, type RawRow } from "./types";

type AddFinding = (finding: Finding) => void;

/** Cleans every row of one file. importDate is YYYY-MM-DD. Throws if a required column is missing. */
export function cleanFile(rows: RawRow[], importDate: string): CleanRow[] {
  if (rows.length > 0) requireColumns(Object.keys(rows[0]));
  const patterns = learnDatePatterns(rows.map((row) => row.listed_date ?? ""));
  return rows.map((raw) => cleanRow(raw, patterns, importDate));
}

function cleanRow(raw: RawRow, patterns: DatePatterns, importDate: string): CleanRow {
  const findings: Finding[] = [];
  const add: AddFinding = (finding) => findings.push(finding);
  const text = (field: string) => raw[field] ?? "";
  // A column the file doesn't have is reported once for the file, so it adds nothing here.
  const ifPresent = <T>(field: string, clean: (original: string) => T): T | null =>
    field in raw ? clean(text(field)) : null;

  const { address, unit } = cleanAddress(text("address"), text("unit"), add);
  const state = cleanState(text("state"), add);
  const city = cleanCity(text("city"), state, add);
  const zip = ifPresent("zip", (original) => cleanZip(original, state, add));
  const numbers = Object.fromEntries(
    NUMBER_COLUMNS.map((field) => [
      field,
      ifPresent(field, (original) => cleanNumber(field, original, importDate, add)),
    ]),
  ) as Record<(typeof NUMBER_COLUMNS)[number], number | null>;

  const values: CleanValues = {
    address,
    unit,
    city,
    state,
    zip,
    ...numbers,
    property_type: ifPresent("property_type", (original) => cleanKnownValue("property_type", original, add)),
    status: ifPresent("status", (original) => cleanKnownValue("status", original, add)),
    source: ifPresent("source", (original) => cleanKnownValue("source", original, add)),
    listed_date: ifPresent("listed_date", (original) => cleanDate(original, patterns, importDate, add)),
  };
  checkPriceAgainstArv(values, add);
  checkDaysListed(values, importDate, add);

  const worst = Math.max(0, ...findings.map((finding) => ACTIONS.indexOf(finding.action)));
  const action = ACTIONS[worst];
  return { raw, values, findings, outcome: action === "fix" ? "ok" : action };
}

function addMissing(field: keyof CleanValues, oldValue: string, add: AddFinding, detail = ""): null {
  const reason = `Needs info: ${fieldLabel(field)}${detail}`;
  add({ rule: "value-missing", action: "flag", field, oldValue, newValue: null, reason });
  return null;
}

function cleanAddress(
  original: string,
  unitColumn: string,
  add: AddFinding,
): { address: string | null; unit: string | null } {
  if (isBlank(original)) {
    const reason = "No street address, so we can't tell which house this is";
    add({ rule: "address-missing", action: "reject", field: "address", oldValue: original, newValue: null, reason });
    return { address: null, unit: null };
  }

  const { street, unit: unitInAddress } = splitUnit(original);
  const otherUnit = isBlank(unitColumn) ? null : readUnit(unitColumn);
  const unit = unitInAddress ?? otherUnit;
  if (unitInAddress) {
    const reason = "The unit has its own field";
    add({ rule: "address-unit", action: "fix", field: "address", oldValue: original, newValue: street, reason });
  }
  if (unitInAddress && otherUnit && unitInAddress !== otherUnit) {
    const reason = `The address says unit ${unitInAddress}, but the unit column says ${otherUnit}`;
    add({ rule: "unit-mismatch", action: "person", field: "unit", oldValue: unitColumn, newValue: unit, reason });
  } else if (unit && unit !== unitColumn) {
    const reason = unitInAddress ? "Moved from the address" : "Standard way to write a unit";
    add({ rule: "address-unit", action: "fix", field: "unit", oldValue: unitColumn, newValue: unit, reason });
  }

  const tidy = tidyStreet(street);
  if (tidy !== street) {
    const reason = "Capitals, spaces or punctuation only";
    add({ rule: "address-format", action: "fix", field: "address", oldValue: street, newValue: tidy, reason });
  }

  const short = abbreviateStreet(tidy);
  if (short !== tidy) {
    const reason = "Standard street abbreviation";
    add({ rule: "address-abbreviation", action: "fix", field: "address", oldValue: tidy, newValue: short, reason });
  }

  if (!isCompleteStreet(short)) {
    const reason = "No house number or no street, so we can't be sure which house this is";
    add({ rule: "address-incomplete", action: "person", field: "address", oldValue: short, newValue: short, reason });
  }
  return { address: short, unit };
}

function cleanState(original: string, add: AddFinding): string | null {
  if (isBlank(original)) {
    const reason = "The state is missing, and matching houses depends on it";
    add({ rule: "place-missing", action: "person", field: "state", oldValue: original, newValue: null, reason });
    return null;
  }

  const wanted = tidySpaces(original).toLowerCase();
  const code = Object.keys(STATES).find(
    (key) => key.toLowerCase() === wanted || STATES[key].name.toLowerCase() === wanted,
  );
  if (!code) {
    const reason = `"${original}" isn't a US state`;
    add({ rule: "state-unknown", action: "person", field: "state", oldValue: original, newValue: null, reason });
    return null;
  }
  if (code !== original) {
    const reason = "States use their 2-letter code";
    add({ rule: "state-format", action: "fix", field: "state", oldValue: original, newValue: code, reason });
  }
  return code;
}

function cleanCity(original: string, state: string | null, add: AddFinding): string | null {
  if (isBlank(original)) {
    const reason = "The city is missing, and matching houses depends on it";
    add({ rule: "place-missing", action: "person", field: "city", oldValue: original, newValue: null, reason });
    return null;
  }

  const wanted = tidySpaces(original.replaceAll(".", " ")).toLowerCase();
  const cities = Object.entries((state && CITIES[state]) || {});

  const alias = cities.find(([, spellings]) => spellings.includes(wanted));
  if (alias) {
    const reason = `Known spelling of ${alias[0]}, ${state}`;
    add({ rule: "city-alias", action: "fix", field: "city", oldValue: original, newValue: alias[0], reason });
    return alias[0];
  }

  const known = cities.find(([name]) => name.toLowerCase() === wanted);
  const city = known ? known[0] : fixCapitals(tidySpaces(original));
  if (city !== original) {
    const reason = "Capitals, spaces or punctuation only";
    add({ rule: "city-format", action: "fix", field: "city", oldValue: original, newValue: city, reason });
  }
  // Without a state we can't tell, and the missing state is already reported.
  if (!known && state) {
    const reason = `${city}, ${state} isn't in our list of cities`;
    add({ rule: "value-unknown", action: "flag", field: "city", oldValue: city, newValue: city, reason });
  }
  return city;
}

function cleanZip(original: string, state: string | null, add: AddFinding): string | null {
  if (isBlank(original)) return addMissing("zip", original, add);

  const match = /^(\d{5})(-?\d{4})?$/.exec(original.trim());
  if (!match) return addMissing("zip", original, add, ` ("${original}" isn't 5 digits)`);

  const zip = match[1];
  if (zip !== original) {
    const reason = "The first 5 digits are the ZIP";
    add({ rule: "zip-plus4", action: "fix", field: "zip", oldValue: original, newValue: zip, reason });
  }
  const reason = zipProblem(zip, state);
  if (reason) {
    add({ rule: "zip-state-mismatch", action: "person", field: "zip", oldValue: zip, newValue: zip, reason });
  }
  return zip;
}

/** Why a ZIP doesn't fit the state, or null if it does or we don't have both. */
export function zipProblem(zip: string | null, state: string | null): string | null {
  return !zip || !state || zipIsInState(zip, state) ? null : `ZIP ${zip} isn't in ${state}, so one of them is wrong`;
}

function zipIsInState(zip: string, state: string): boolean {
  const prefix = zip.slice(0, 3);
  return STATES[state].zips.split(" ").some((range) => {
    const [from, to = from] = range.split("-");
    return prefix >= from && prefix <= to;
  });
}

function limitsFor(field: (typeof NUMBER_COLUMNS)[number], importDate: string): { min: number; max: number } | null {
  switch (field) {
    case "list_price":
    case "sqft":
    case "beds":
    case "baths":
      return LIMITS[field];
    case "year_built":
      return { min: LIMITS.year_built.min, max: Number(importDate.slice(0, 4)) + LIMITS.year_built.yearsAhead };
    default:
      return null;
  }
}

function cleanNumber(
  field: (typeof NUMBER_COLUMNS)[number],
  original: string,
  importDate: string,
  add: AddFinding,
): number | null {
  if (isBlank(original)) return addMissing(field, original, add);

  const action = field === "list_price" || field === "sqft" ? "person" : "flag";
  const number = readNumber(original, field);
  if (!number) {
    const reason = `"${original}" can't be read as a number`;
    add({ rule: "number-unreadable", action, field, oldValue: original, newValue: null, reason });
    return null;
  }

  if (number.reformatted) {
    const reason = "Same number without the formatting";
    add({ rule: "number-format", action: "fix", field, oldValue: original, newValue: number.value, reason });
  }

  const limits = limitsFor(field, importDate);
  if (limits && (number.value < limits.min || number.value > limits.max)) {
    const oldValue = number.reformatted ? String(number.value) : original;
    const reason = `${number.value} is outside the ${fieldLabel(field)} limits of ${limits.min} to ${limits.max}`;
    add({ rule: "outside-limit", action, field, oldValue, newValue: null, reason });
    return null;
  }
  return number.value;
}

function cleanKnownValue(field: keyof typeof KNOWN_VALUES, original: string, add: AddFinding): string | null {
  if (isBlank(original)) return addMissing(field, original, add);

  const text = tidySpaces(original);
  const plain = (value: string) => value.toLowerCase().replaceAll("_", " ");
  const known = Object.entries(KNOWN_VALUES[field]).find(
    ([name, others]) => plain(name) === plain(text) || others.includes(plain(text)),
  )?.[0];
  const value = known ?? text;
  if (value !== original) {
    const reason = known ? `Standard name for this ${fieldLabel(field)}` : "Spaces only";
    add({ rule: "text-format", action: "fix", field, oldValue: original, newValue: value, reason });
  }
  if (!known) {
    const reason = `"${value}" isn't a known ${fieldLabel(field)}`;
    add({ rule: "value-unknown", action: "flag", field, oldValue: value, newValue: value, reason });
  }
  return value;
}

function cleanDate(original: string, patterns: DatePatterns, importDate: string, add: AddFinding): string | null {
  const field = "listed_date";
  // A typo like 2062 would otherwise always count as the newest listing.
  const addFuture = (date: string): null => {
    const reason = `${date} is after the import date, ${importDate}, so it counts as missing`;
    add({ rule: "date-future", action: "flag", field, oldValue: original, newValue: null, reason });
    return null;
  };
  if (isBlank(original)) return addMissing(field, original, add);

  const read = readDate(original.trim());
  if (read.kind === "unreadable") {
    const reason = `"${original}" can't be read as a date`;
    add({ rule: "date-unreadable", action: "flag", field, oldValue: original, newValue: null, reason });
    return null;
  }
  if (read.kind === "clear") {
    if (read.date > importDate) return addFuture(read.date);
    if (read.date !== original) {
      const reason = "Same date written as YYYY-MM-DD";
      add({ rule: "date-format", action: "fix", field, oldValue: original, newValue: read.date, reason });
    }
    return read.date;
  }

  const { order, agree, total } = patterns[read.separator];
  const kind = read.separator === "-" ? "dashes" : "slashes";
  if (!order) {
    const reason = `Could be ${read.dayFirst} or ${read.monthFirst}. Dates with ${kind} have no consistent pattern in this file`;
    add({ rule: "date-unclear", action: "flag", field, oldValue: original, newValue: null, reason });
    return null;
  }
  const date = order === "day-first" ? read.dayFirst : read.monthFirst;
  if (date > importDate) return addFuture(date);
  const reason = `Inferred: ${agree} of ${total} clear dates with ${kind} in this file are ${order}`;
  add({ rule: "date-inferred", action: "fix", field, oldValue: original, newValue: date, reason, inferred: true });
  return date;
}

/** Why a price doesn't fit the ARV, or null if it does. */
export function priceToArvProblem(price: number | null, arv: number | null): string | null {
  if (price === null || !arv) return null;
  const { min, max } = LIMITS.priceToArv;
  if (price >= arv * min && price <= arv * max) return null;
  const percent = Math.round((price * 100) / arv);
  return `Price is ${percent}% of ARV (${arv}). Expected ${min * 100}% to ${max * 100}%. ARV is an estimate, so check both`;
}

function checkPriceAgainstArv(values: CleanValues, add: AddFinding): void {
  const price = values.list_price;
  const reason = priceToArvProblem(price, values.arv_estimate);
  if (!reason) return;
  add({ rule: "price-vs-arv", action: "person", field: "list_price", oldValue: String(price), newValue: price, reason });
}

function checkDaysListed(values: CleanValues, importDate: string, add: AddFinding): void {
  const { days_listed: days, listed_date: listed } = values;
  if (days === null || listed === null) return;
  const possible = daysBetween(listed, importDate);
  if (days > possible) {
    const reason = `Listed ${listed}, ${possible} days before the import, but days listed is ${days}. One is wrong`;
    add({ rule: "days-listed-conflict", action: "flag", field: "days_listed", oldValue: String(days), newValue: days, reason });
  }
}

/** Rows per problem, keyed "rule action field". */
export function countFindings(rows: CleanRow[]): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const row of rows) {
    const keys = new Set(row.findings.map((f) => `${f.rule} ${f.action} ${f.field}`));
    for (const key of keys) counts[key] = (counts[key] ?? 0) + 1;
  }
  return counts;
}
