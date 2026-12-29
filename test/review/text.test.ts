import { readFileSync } from "node:fs";
import { expect, test } from "vitest";
import { cleanFile } from "@/lib/cleaning/clean";
import { readCsv } from "@/lib/importing/read-csv";
import { describeChange } from "@/lib/review/text";
import { cleanOne } from "../cleaning/helpers";

/** What the history says about a field of a row that arrived like this. */
const said = (field: string, value: string) =>
  cleanOne({ [field]: value }).findings.filter((f) => f.field === field).map((f) => describeChange(f));

test("says what a rule really changed", () => {
  expect(said("city", "Dallas ")).toEqual(['removed extra spaces from the city "Dallas"']);
  expect(said("address", "12  Oak St")).toEqual(['removed extra spaces from the address "12 Oak St"']);
  expect(said("city", "DALLAS")).toEqual(['changed the city from "DALLAS" to "Dallas"']);
  expect(said("list_price", "$200,000")).toEqual(['changed the price from "$200,000" to "200000"']);
  expect(said("sqft", "1,500 sqft")).toEqual(['changed the sqft from "1,500 sqft" to "1500"']);
  expect(said("zip", " ")).toEqual(["marked the ZIP as missing"]);
  expect(said("list_price", "12")).toEqual(['didn\'t use the price "12"']);
  expect(describeChange({ action: "fix", field: "unit", oldValue: "", newValue: "A" })).toBe('changed the unit from empty to "A"');
});

test("says what a person changed", () => {
  const answer = { action: "answer", field: "list_price", oldValue: 200000 };
  expect(describeChange({ ...answer, newValue: 210000 })).toBe("changed the price from $200,000 to $210,000");
  expect(describeChange({ ...answer, newValue: 200000 })).toBe("kept the price $200,000");
  expect(describeChange({ ...answer, newValue: null })).toBe("changed the price from $200,000 to empty");
});

test("says that a new file put a value on hold", () => {
  expect(describeChange({ action: "questioned", field: "list_price", oldValue: 322000, newValue: 322000 })).toBe("put the price $322,000 on hold");
});

test("no rule says that something changed into what it already was", () => {
  const rows = cleanFile(readCsv(readFileSync("data/messy-properties.csv")), "2026-12-29");
  const lines = rows.flatMap((row) => row.findings).filter((f) => f.action === "fix").map((f) => describeChange(f));
  expect(lines.length).toBeGreaterThan(100);
  for (const line of lines) {
    const [, before, after] = /from "?(.*?)"? to "?(.*?)"?$/.exec(line) ?? [];
    if (before !== undefined) expect(before.replace(/\s+/g, " ").trim()).not.toBe(after);
  }
});
