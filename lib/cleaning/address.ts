import { DIRECTIONS, STREET_WORDS, UNIT_WORDS } from "./rules";
import { fixCapitals, tidySpaces } from "./text";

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
