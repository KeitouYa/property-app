import { BLANK_WORDS, DIRECTIONS } from "./rules";

const LABELS: Record<string, string> = { zip: "ZIP", list_price: "price", arv_estimate: "ARV" };

/** The name people see for a column. */
export function fieldLabel(field: string): string {
  return LABELS[field] ?? field.replaceAll("_", " ");
}

const DIRECTION_CODES = new Set(Object.values(DIRECTIONS));

export function isBlank(text: string): boolean {
  return BLANK_WORDS.includes(text.trim().toLowerCase());
}

/** Trims, and turns any run of spaces into one. */
export function tidySpaces(text: string): string {
  return text.trim().replace(/\s+/g, " ");
}

/**
 * Capitalizes text that is all uppercase or all lowercase.
 * Mixed case is left alone, because someone chose it (McKinley).
 */
export function fixCapitals(text: string): string {
  if (text !== text.toUpperCase() && text !== text.toLowerCase()) return text;
  return text
    .split(" ")
    .map((word) => {
      const upper = word.toUpperCase();
      if (DIRECTION_CODES.has(upper)) return upper;
      return upper.charAt(0) + word.slice(1).toLowerCase();
    })
    .join(" ");
}
