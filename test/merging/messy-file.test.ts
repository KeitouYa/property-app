import { readFileSync } from "node:fs";
import { parse } from "csv-parse/sync";
import { expect, test } from "vitest";
import { cleanFile } from "@/lib/cleaning/clean";
import type { RawRow } from "@/lib/cleaning/types";
import { HOUSE_FIELDS } from "@/lib/merging/house";
import { countIssues, mergeRows } from "@/lib/merging/merge";
import { IMPORT_DATE } from "../cleaning/helpers";

const load = (file: string): RawRow[] => parse(readFileSync(file), { columns: true, bom: true });
const { houses, rejected, reviews } = mergeRows(cleanFile(load("data/messy-properties.csv"), IMPORT_DATE));
const merged = houses.filter((h) => h.rows.length > 1);

test("187 rows become 120 houses, 30 of them merged, and no row is lost", () => {
  expect([houses.length, merged.length, rejected.length]).toEqual([120, 30, 0]);
  expect(houses.reduce((sum, h) => sum + h.rows.length, 0)).toBe(187);
});

test("filled values match the counts worked out separately in Python", () => {
  const filled = Object.fromEntries(
    HOUSE_FIELDS.map((f) => [f, merged.filter((h) => h.fields[f].status === "filled").length]).filter(([, n]) => n),
  );
  expect(filled).toEqual({ zip: 7, beds: 8, baths: 7, sqft: 8, list_price: 5 });
});

test("what is left open matches the counts worked out separately in Python", () => {
  expect(countIssues(houses)).toEqual({
    "rows-disagree person list_price": 3,
    "outside-limit person list_price": 5,
    "outside-limit person sqft": 5,
    "needs-info flag zip": 20,
    "needs-info flag beds": 12,
    "needs-info flag baths": 12,
    "needs-info flag sqft": 2,
  });
  expect(reviews.map((r) => r.kind)).toEqual(Array(29).fill("look-alike"));
});

test("every merged house matches the clean file, except the three prices a person decides", () => {
  const cleanByAddress = new Map(load("data/properties.csv").map((row) => [row.address, row]));
  const undecided: unknown[] = [];

  for (const house of merged) {
    const address = String(house.fields.address.picked?.value);
    const clean = cleanByAddress.get(address);
    expect(clean, address).toBeDefined();
    for (const field of HOUSE_FIELDS) {
      const value = house.fields[field].picked?.value;
      if (value === undefined) undecided.push(`${address} ${field}`);
      // The clean file has no unit column, so no house should have a unit.
      else if (field === "unit") expect(value, address).toBeNull();
      else expect(typeof value === "number" ? Number(clean![field]) : clean![field], `${address} ${field}`).toBe(value);
    }
  }
  expect(undecided.sort()).toEqual([
    "4347 Ash Ave list_price",
    "5244 Sycamore St list_price",
    "7562 Magnolia Blvd list_price",
  ]);
});
