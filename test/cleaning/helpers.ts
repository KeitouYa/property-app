import { cleanFile } from "@/lib/cleaning/clean";
import type { CleanRow, RawRow } from "@/lib/cleaning/types";

export const IMPORT_DATE = "2026-12-29";

/** A row with nothing wrong in it. Tests change only the field they are about. */
export const goodRow: RawRow = {
  record_id: "R1",
  id: "P1",
  address: "12 Oak St",
  city: "Dallas",
  state: "TX",
  zip: "75236",
  property_type: "Single Family",
  beds: "3",
  baths: "2",
  sqft: "1500",
  year_built: "1990",
  lot_sqft: "5000",
  list_price: "200000",
  arv_estimate: "300000",
  repair_estimate: "20000",
  rent_estimate_monthly: "1800",
  days_listed: "10",
  status: "Active",
  source: "manual entry",
  listed_date: "2026-06-01",
};

export function cleanRows(changes: RawRow[]): CleanRow[] {
  return cleanFile(changes.map((change) => ({ ...goodRow, ...change })), IMPORT_DATE);
}

export function cleanOne(change: RawRow): CleanRow {
  return cleanRows([change])[0];
}

/** Short form of the findings: ["rule action field"]. */
export function found(row: CleanRow): string[] {
  return row.findings.map((f) => `${f.rule} ${f.action} ${f.field}`);
}
