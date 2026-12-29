import { houseKey } from "../cleaning/address";
import type { CleanRow } from "../cleaning/types";
import { buildHouse, type House, type HouseField } from "./house";

/** A question about whether houses belong together. A person decides, nothing is merged. */
export interface MatchReview {
  kind: "missing-unit" | "zip-conflict" | "look-alike";
  /** Stays the same when another house joins, so the same question isn't asked twice. */
  key: string;
  houses: House[];
  reason: string;
}

export interface MergeResult {
  houses: House[];
  /** Rows kept out of the clean data, such as rows with no address. */
  rejected: CleanRow[];
  reviews: MatchReview[];
}

/** Two houses that match on all of these are suspiciously alike. */
const DETAILS: HouseField[] = ["year_built", "lot_sqft", "arv_estimate", "repair_estimate", "rent_estimate_monthly"];

export function mergeRows(rows: CleanRow[]): MergeResult {
  const houses = groupRows(rows.filter((row) => row.outcome !== "reject")).map((group) => buildHouse(group));
  return { houses, rejected: rows.filter((row) => row.outcome === "reject"), reviews: findReviews(houses) };
}

/** What we know about a house we already have, besides its rows. */
export interface Known {
  /** Differs from the key of its rows if a person corrected the address. */
  key: string | null;
  /** The key its rows have, if a person corrected the state. A row with this mistake again needs the same ZIP too. */
  oldKey?: string | null;
  /** The ZIPs in its rows, and the one a person corrected it to. A row with any of these belongs to it. */
  zips: string[];
  /** The same for houses that a person merged. */
  mergedAs: string;
}

/**
 * Puts each row with the other rows of its house. `existing` holds the rows of the houses
 * we already have. Those come first in the result, in the same order, and never lose a row.
 */
export function groupRows<Row extends CleanRow>(
  rows: Row[],
  existing: Row[][] = [],
  about: Known[] = existing.map((group, i) => ({ key: houseKey(group[0].values), zips: zipsOf(group), mergedAs: String(i) })),
): Row[][] {
  const groups = existing.map((group) => [...group]);
  const zips = about.map((known) => new Set(known.zips));
  const byKey = new Map<string, number[]>();
  about.forEach(({ key }, i) => {
    if (key) byKey.set(key, [...(byKey.get(key) ?? []), i]);
  });

  const start = (arriving: Row[]): number => {
    zips.push(new Set(zipsOf(arriving)));
    return groups.push([...arriving]) - 1;
  };

  for (const matching of groupBy(rows, (row) => houseKey(row.values))) {
    const key = houseKey(matching[0].values);
    const indexes = [...(byKey.get(key ?? "") ?? [])];
    const withZip = (zip: string) => indexes.find((i) => zips[i].has(zip));
    // The state in these rows is a mistake that a person already corrected.
    const arriving = matching.filter((row) => {
      const { zip } = row.values;
      if (!key || !zip || withZip(zip) !== undefined) return true;
      const corrected = about.findIndex((known, i) => known.oldKey === key && zips[i].has(zip));
      if (corrected >= 0) groups[corrected].push(row);
      return corrected < 0;
    });
    if (arriving.length === 0) continue;

    // A person said these are one house, so its rows can have more than one ZIP.
    const isMerged = indexes.length > 1 && new Set(indexes.map((i) => about[i].mergedAs)).size === 1;
    const arrivingZips = zipsOf(arriving);
    const fits = (known: Set<string>) => (known.size === 0 ? arrivingZips.length <= 1 : arrivingZips.every((zip) => known.has(zip)));
    if (indexes.length <= 1 && fits(zips[indexes[0]] ?? new Set())) {
      if (indexes.length === 1) groups[indexes[0]].push(...arriving);
      else start(arriving);
      continue;
    }
    // Two valid ZIPs could be two houses, so a row only joins the one with its own ZIP.
    for (const row of arriving) {
      const { zip } = row.values;
      const same = zip === null ? (isMerged ? indexes[0] : undefined) : withZip(zip);
      if (same === undefined) indexes.push(start([row]));
      else groups[same].push(row);
    }
  }
  return groups;
}

export function zipsOf(rows: CleanRow[]): string[] {
  return [...new Set(rows.flatMap((row) => row.values.zip ?? []))];
}

/** The key of a house, or null if we can't tell which house it is. A person may have corrected the address. */
export function keyOf({ fields }: House, withUnit = true): string | null {
  const [address, unit, city, state] = (["address", "unit", "city", "state"] as const).map(
    (field) => fields[field].value as string | null,
  );
  return houseKey({ address, unit: withUnit ? unit : null, city, state });
}

const streetKey = (house: House) => keyOf(house, false);

/** Unit 2 and Unit 3 at one address, which can't be the same house. */
export function areDifferentUnits(a: House, b: House): boolean {
  const [one, two] = [a, b].map((house) => house.fields.unit.value !== null && keyOf(house));
  return Boolean(one && two) && one !== two && streetKey(a) === streetKey(b);
}

export function findReviews(houses: House[]): MatchReview[] {
  return [...findZipConflicts(houses), ...findMissingUnits(houses), ...findLookAlikes(houses)];
}

function findZipConflicts(houses: House[]): MatchReview[] {
  return groupBy(houses, (house) => keyOf(house))
    .filter((group) => group.length > 1)
    .map((group) => {
      const zips = group.map((house) => house.fields.zip.value);
      const different = [...new Set(zips.filter((zip) => zip !== null))];
      let reason = "Same address, but at least one row has no ZIP to compare";
      if (different.length > 1) reason = `Same address, but different ZIPs: ${different.join(", ")}`;
      // Only after a person corrected one of them.
      else if (!zips.includes(null)) reason = "These houses have the same address and ZIP now";
      return { kind: "zip-conflict", key: keyOf(group[0])!, houses: group, reason };
    });
}

function findMissingUnits(houses: House[]): MatchReview[] {
  return groupBy(houses, streetKey)
    .filter((group) => new Set(group.map((house) => house.fields.unit.value === null)).size > 1)
    .map((group) => ({
      kind: "missing-unit",
      key: streetKey(group[0])!,
      houses: group,
      reason: "Same address, but at least one row doesn't say which unit",
    }));
}

function findLookAlikes(houses: House[]): MatchReview[] {
  const detailsOf = (house: House) => {
    const details = DETAILS.map((field) => house.fields[field].picked?.value);
    return details.includes(undefined) ? null : details.join("|");
  };
  return groupBy(houses, detailsOf)
    .filter((group) => new Set(group.map((house) => streetKey(house) ?? house)).size > 1)
    .map((group) => ({
      kind: "look-alike",
      key: detailsOf(group[0])!,
      houses: group,
      reason: "Identical details, different address",
    }));
}

/** Groups in order of first appearance. An item with a null key gets a group of its own. */
function groupBy<T>(items: T[], keyOf: (item: T) => string | null): T[][] {
  const groups = new Map<unknown, T[]>();
  for (const item of items) {
    const key = keyOf(item) ?? item;
    const group = groups.get(key);
    if (group) group.push(item);
    else groups.set(key, [item]);
  }
  return [...groups.values()];
}

/** Open problems per kind, keyed "rule action field". */
export function countIssues(houses: House[]): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const { rule, action, field } of houses.flatMap((house) => house.issues)) {
    const key = `${rule} ${action} ${field}`;
    counts[key] = (counts[key] ?? 0) + 1;
  }
  return counts;
}
