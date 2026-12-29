import { houseKey } from "../cleaning/address";
import type { CleanRow } from "../cleaning/types";
import { buildHouse, type House, type HouseField } from "./house";

/** A question about whether houses belong together. A person decides, nothing is merged. */
export interface MatchReview {
  kind: "missing-unit" | "zip-conflict" | "look-alike";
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
  const accepted = rows.filter((row) => row.outcome !== "reject");
  const houses: House[] = [];
  const reviews: MatchReview[] = [];

  for (const group of groupBy(accepted, (row) => houseKey(row.values))) {
    const zips = new Set(group.map((row) => row.values.zip).filter((zip) => zip !== null));
    if (zips.size <= 1) {
      houses.push(buildHouse(group));
      continue;
    }
    const separate = group.map((row) => buildHouse([row]));
    houses.push(...separate);
    const reason = `Same address, but different ZIPs: ${[...zips].join(", ")}`;
    reviews.push({ kind: "zip-conflict", houses: separate, reason });
  }

  reviews.push(...findMissingUnits(houses), ...findLookAlikes(houses));
  return { houses, rejected: rows.filter((row) => row.outcome === "reject"), reviews };
}

function findMissingUnits(houses: House[]): MatchReview[] {
  return groupBy(houses, streetKey)
    .filter((group) => group.some((house) => house.unit) && group.some((house) => !house.unit))
    .map((group) => ({
      kind: "missing-unit",
      houses: group,
      reason: "Same address, but at least one row doesn't say which unit",
    }));
}

function findLookAlikes(houses: House[]): MatchReview[] {
  return groupBy(houses, (house) => {
    const details = DETAILS.map((field) => house.fields[field].picked?.value);
    return details.includes(undefined) ? null : details.join("|");
  })
    .filter((group) => new Set(group.map((house) => streetKey(house) ?? house)).size > 1)
    .map((group) => ({ kind: "look-alike", houses: group, reason: "Identical details, different address" }));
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
