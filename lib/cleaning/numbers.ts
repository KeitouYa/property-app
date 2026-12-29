import { SQFT_UNITS } from "./rules";

const PLAIN = /^\d+(\.\d+)?$/;
const WITH_COMMAS = /^\d{1,3}(,\d{3})+(\.\d+)?$/;

/** Reads "$144,000.0" or "2,630 sqft". Returns null instead of guessing. */
export function readNumber(text: string, field: string): { value: number; reformatted: boolean } | null {
  let rest = text.trim().toLowerCase();
  if (PLAIN.test(rest)) return { value: Number(rest), reformatted: false };

  rest = rest.replace(/^\$\s*/, "");
  if (field === "sqft" || field === "lot_sqft") {
    const unit = SQFT_UNITS.find((word) => rest.endsWith(word));
    if (unit) rest = rest.slice(0, -unit.length).trim();
  }
  if (!PLAIN.test(rest) && !WITH_COMMAS.test(rest)) return null;
  return { value: Number(rest.replaceAll(",", "")), reformatted: true };
}
