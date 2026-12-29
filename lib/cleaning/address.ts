import { DIRECTIONS, STREET_WORDS, UNIT_WORDS } from "./rules";
import { fixCapitals, tidySpaces } from "./text";
import type { CleanValues } from "./types";

// "12 ", "12A ", "12-14 ", then a street. "1st Ave" has no house number.
const COMPLETE_STREET = /^\d+(-?[a-z]|-\d+)?\s+\S/i;

// "Unit A", "Apt. # 4" or "#A" at the end, after at least two other words.
const UNIT_PATTERN = new RegExp(
  `^(\\S+\\s+\\S.*?)(?:[\\s,]+(?:${UNIT_WORDS.join("|")})\\b\\.?\\s*#?\\s*|[\\s,]*#\\s*)([a-z0-9-]+)$`,
  "i",
);

/** Splits "12 Oak St Apt A" into the street part and "A". */
export function splitUnit(address: string): { street: string; unit: string | null } {
  const match = UNIT_PATTERN.exec(address.trim());
  if (!match) return { street: address, unit: null };
  return { street: match[1].replace(/[\s,]+$/, ""), unit: match[2].toUpperCase() };
}

/** Reads a separate unit column: "Apt b" and "#B" both become "B". */
export function readUnit(text: string): string | null {
  const words = new RegExp(`^(?:(?:${UNIT_WORDS.join("|")})\\b\\.?)?\\s*#?\\s*`, "i");
  return text.trim().replace(words, "").toUpperCase() || null;
}

/** True if the street part has a house number and a street. */
export function isCompleteStreet(street: string): boolean {
  return COMPLETE_STREET.test(street);
}

/**
 * Two rows with the same key are the same house. Capitals don't matter.
 * null means there isn't enough to be sure, so the row must never be merged automatically.
 */
export function houseKey(place: Pick<CleanValues, "address" | "unit" | "city" | "state">): string | null {
  const { address, unit, city, state } = place;
  if (!address || !isCompleteStreet(address) || !city || !state) return null;
  return [address, unit ?? "", city, state].join("|").toLowerCase();
}

/** Fixes spaces, periods, commas and capitals. */
export function tidyStreet(street: string): string {
  return fixCapitals(tidySpaces(street.replace(/[.,]/g, " ")));
}

/** Shortens "Street" to "St" and "North" to "N", only where they aren't the street's name. */
export function abbreviateStreet(street: string): string {
  const words = street.split(" ");
  const direction = (index: number) => DIRECTIONS[words[index]?.toLowerCase()];

  let last = words.length - 1;
  // "12 Oak St Southwest"
  if (last >= 3 && direction(last)) {
    words[last] = direction(last);
    last -= 1;
  }
  // "12 North Oak St", but not "12 North St"
  if (last >= 3 && direction(1)) {
    words[1] = direction(1);
  }
  // "12 Oak Street", but not "12 Court"
  if (last >= 2) {
    words[last] = STREET_WORDS[words[last].toLowerCase()] ?? words[last];
  }
  return words.join(" ");
}
