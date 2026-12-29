import { ImportError } from "../import-error";
import { REQUIRED_COLUMNS } from "./rules";

export const TEXT_COLUMNS = ["address", "city", "state", "zip", "property_type"] as const;
export const NUMBER_COLUMNS = [
  "beds",
  "baths",
  "sqft",
  "year_built",
  "lot_sqft",
  "list_price",
  "arv_estimate",
  "repair_estimate",
  "rent_estimate_monthly",
  "days_listed",
] as const;
export const LISTING_COLUMNS = ["status", "source", "listed_date"] as const;

const EXPECTED: readonly string[] = [...TEXT_COLUMNS, ...NUMBER_COLUMNS, ...LISTING_COLUMNS];
/** Fine to have and fine to leave out. */
const OPTIONAL: readonly string[] = ["unit", "record_id", "id"];

export interface ColumnReport {
  /** Reported once for the file. No row is flagged for these. */
  missing: string[];
  /** If this isn't empty, the import stops. */
  missingRequired: string[];
  /** Probably renamed. The manager can rename them and import again. */
  unrecognized: string[];
}

export function checkColumns(columns: string[]): ColumnReport {
  const missing = EXPECTED.filter((column) => !columns.includes(column));
  return {
    missing,
    missingRequired: missing.filter((column) => REQUIRED_COLUMNS.includes(column)),
    unrecognized: columns.filter((column) => !EXPECTED.includes(column) && !OPTIONAL.includes(column)),
  };
}

/** Stops the import when houses couldn't be told apart. */
export function requireColumns(columns: string[]): void {
  const { missingRequired, unrecognized } = checkColumns(columns);
  if (missingRequired.length === 0) return;
  const hint = unrecognized.length > 0 ? `. Not recognized: ${unrecognized.join(", ")}` : "";
  throw new ImportError(`Import stopped. Required columns are missing: ${missingRequired.join(", ")}${hint}`);
}
