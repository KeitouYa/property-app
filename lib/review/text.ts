import { fieldLabel } from "../cleaning/text";
import type { House, HouseField, Value } from "../merging/house";

const MONEY: readonly string[] = ["list_price", "arv_estimate", "repair_estimate", "rent_estimate_monthly"];
const COUNTS: readonly string[] = ["sqft", "lot_sqft"];

/** "$341,000", "1,500 sqft" or "Dallas". */
export function formatValue(field: string, value: Value | null): string {
  if (value === null) return field === "unit" ? "No unit" : "Empty";
  if (typeof value === "string") return value;
  if (MONEY.includes(field)) return `$${value.toLocaleString("en-US")}`;
  return COUNTS.includes(field) ? `${value.toLocaleString("en-US")} sqft` : String(value);
}

/** For a list of facts: "4 beds", "2,035 sqft", "ARV $259,000", "ZIP missing" */
export function describeField(field: string, value: Value | null): string {
  if (field === "unit") return value === null ? "no unit" : `unit ${value}`;
  const label = fieldLabel(field);
  if (value === null) return `${label} missing`;
  if (field === "beds" || field === "baths") return `${value} ${label}`;
  if (field === "sqft") return formatValue(field, value);
  return field === "lot_sqft" ? `lot ${formatValue(field, value)}` : `${label} ${formatValue(field, value)}`;
}

/** "Year built", "Price", "ZIP" */
export function fieldName(field: string): string {
  const label = fieldLabel(field);
  return label.charAt(0).toUpperCase() + label.slice(1);
}

/** "12 Oak St Unit A, Dallas TX 75236", without the parts we don't have. */
export function formatPlace(values: Partial<Record<HouseField, Value | null>>): string {
  const { address, unit, city, state, zip } = values;
  const street = [address, unit && `Unit ${unit}`].filter(Boolean).join(" ");
  return [street || "No address", [city, state, zip].filter(Boolean).join(" ")].filter(Boolean).join(", ");
}

export function formatAddress({ fields }: House): string {
  const { address, unit, city, state, zip } = fields;
  return formatPlace({ address: address.value, unit: unit.value, city: city.value, state: state.value, zip: zip.value });
}
