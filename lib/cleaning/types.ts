/** One row as it arrived. Keys are the CSV column names. */
export type RawRow = Record<string, string>;

export interface CleanValues {
  address: string | null;
  unit: string | null;
  city: string | null;
  state: string | null;
  zip: string | null;
  property_type: string | null;
  beds: number | null;
  baths: number | null;
  sqft: number | null;
  year_built: number | null;
  lot_sqft: number | null;
  list_price: number | null;
  arv_estimate: number | null;
  repair_estimate: number | null;
  rent_estimate_monthly: number | null;
  days_listed: number | null;
  status: string | null;
  source: string | null;
  /** YYYY-MM-DD */
  listed_date: string | null;
}

export type Field = keyof CleanValues;

/** From least to most serious. See docs/RULES.md for what each one means. */
export const ACTIONS = ["fix", "flag", "person", "reject"] as const;
export type Action = (typeof ACTIONS)[number];

export type Rule =
  | "address-abbreviation"
  | "address-format"
  | "address-incomplete"
  | "address-missing"
  | "address-unit"
  | "city-alias"
  | "city-format"
  | "date-format"
  | "date-future"
  | "date-inferred"
  | "date-unclear"
  | "date-unreadable"
  | "days-listed-conflict"
  | "number-format"
  | "number-unreadable"
  | "outside-limit"
  | "place-missing"
  | "price-vs-arv"
  | "state-format"
  | "state-unknown"
  | "text-format"
  | "unit-mismatch"
  | "value-missing"
  | "value-unknown"
  | "zip-plus4"
  | "zip-state-mismatch";

/** One change or problem, with everything needed to explain it later. */
export interface Finding {
  rule: Rule;
  action: Action;
  field: Field;
  oldValue: string;
  newValue: string | number | null;
  reason: string;
  /** The value follows a pattern in the file. It is likely, not certain. */
  inferred?: true;
}

export interface CleanRow {
  raw: RawRow;
  values: CleanValues;
  findings: Finding[];
  /** The most serious action on the row. A row with only fixes is "ok". */
  outcome: "ok" | Exclude<Action, "fix">;
}
