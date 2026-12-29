import { readFileSync } from "node:fs";
import { parse } from "csv-parse/sync";
import { expect, test } from "vitest";
import { cleanFile, countFindings } from "@/lib/cleaning/clean";
import { checkColumns } from "@/lib/cleaning/columns";
import type { RawRow } from "@/lib/cleaning/types";
import { IMPORT_DATE } from "./helpers";

const load = (file: string): RawRow[] => parse(readFileSync(file), { columns: true, bom: true });

test("the messy file gives the counts worked out separately in Python", () => {
  const rows = cleanFile(load("data/messy-properties.csv"), IMPORT_DATE);

  expect(rows).toHaveLength(187);
  expect(countFindings(rows)).toEqual({
    "city-format fix city": 59,
    "city-alias fix city": 7,
    "address-format fix address": 19,
    "address-abbreviation fix address": 10,
    "number-format fix list_price": 12,
    "number-format fix sqft": 5,
    "zip-plus4 fix zip": 5,
    "date-format fix listed_date": 95,
    "date-inferred fix listed_date": 39,
    "value-missing flag zip": 27,
    "value-missing flag beds": 20,
    "value-missing flag baths": 21,
    "value-missing flag sqft": 6,
    "days-listed-conflict flag days_listed": 20,
    "outside-limit person list_price": 10,
    "outside-limit person sqft": 10,
  });
});

test("replaying each row's log from the original values gives exactly the clean values", () => {
  for (const row of cleanFile(load("data/messy-properties.csv"), IMPORT_DATE)) {
    for (const [field, value] of Object.entries(row.values)) {
      let current: string = row.raw[field] ?? "";
      for (const finding of row.findings.filter((f) => f.field === field)) {
        expect(finding.oldValue, `${row.raw.record_id} ${field} ${finding.rule}`).toBe(current);
        current = String(finding.newValue ?? "");
      }
      const expected = typeof value === "number" ? String(Number(current)) : current;
      expect(expected, `${row.raw.record_id} ${field}`).toBe(String(value ?? ""));
    }
  }
});

test("the clean reference file has nothing flagged, sent to a person or rejected", () => {
  const raw = load("data/properties.csv");
  const rows = cleanFile(raw, IMPORT_DATE);

  expect(rows).toHaveLength(30);
  expect(rows.filter((row) => row.outcome !== "ok")).toEqual([]);
  // It has no listing dates at all, which is reported once for the file.
  expect(checkColumns(Object.keys(raw[0])).missing).toEqual(["listed_date"]);
});
