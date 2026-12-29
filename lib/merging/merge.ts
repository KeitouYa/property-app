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

/**
 * Puts each row with the other rows of its house. `existing` holds the rows of the houses
 * we already have. Those come first in the result, in the same order, and never lose a row.
 */
export function groupRows<Row extends CleanRow>(rows: Row[], existing: Row[][] = []): Row[][] {
  const groups = existing.map((group) => [...group]);
  const byKey = new Map<string, Row[][]>();
  for (const group of groups) {
    const key = houseKey(group[0].values);
    if (key) byKey.set(key, [...(byKey.get(key) ?? []), group]);
  }

  for (const arriving of groupBy(rows, (row) => houseKey(row.values))) {
    const known = byKey.get(houseKey(arriving[0].values) ?? "") ?? [];
    if (known.length <= 1 && zipsOf([...known.flat(), ...arriving]).length <= 1) {
      if (known[0]) known[0].push(...arriving);
      else groups.push(arriving);
      continue;
    }
    // Two valid ZIPs could be two houses, so a row only joins the one with its own ZIP.
    for (const row of arriving) {
      const { zip } = row.values;
      const same = zip === null ? undefined : known.find((group) => zipsOf(group).includes(zip));
      if (same) {
        same.push(row);
        continue;
      }
      const group = [row];
      known.push(group);
      groups.push(group);
    }
  }
  return groups;
}

function zipsOf(rows: CleanRow[]): string[] {
  return [...new Set(rows.flatMap((row) => row.values.zip ?? []))];
}

export function findReviews(houses: House[]): MatchReview[] {
  return [...findZipConflicts(houses), ...findMissingUnits(houses), ...findLookAlikes(houses)];
}

function findZipConflicts(houses: House[]): MatchReview[] {
  const keyOf = (house: House) => houseKey(house.rows[0].values);
  return groupBy(houses, keyOf)
    .filter((group) => group.length > 1)
    .map((group) => {
      const zips = zipsOf(group.flatMap((house) => house.rows));
      const reason =
        zips.length > 1
          ? `Same address, but different ZIPs: ${zips.join(", ")}`
          : "Same address, but at least one row has no ZIP to compare";
      return { kind: "zip-conflict", key: keyOf(group[0])!, houses: group, reason };
    });
}

function findMissingUnits(houses: House[]): MatchReview[] {
  return groupBy(houses, streetKey)
    .filter((group) => group.some((house) => house.unit) && group.some((house) => !house.unit))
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

/** The house key without the unit. */
function streetKey(house: House): string | null {
  return houseKey({ ...house.rows[0].values, unit: null });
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
