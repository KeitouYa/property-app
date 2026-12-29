import { parse } from "csv-parse/sync";
import { describe, expect, test } from "vitest";
import { type Cell, toCsv } from "@/lib/exporting/csv";

const readBack = (cell: Cell) => parse(toCsv([[cell]]), { bom: true })[0][0];

describe("text that Excel would run as a formula", () => {
  test.each([
    "=1+1",
    "+1+1",
    "-1+1",
    "@SUM(1,1)",
    "=HYPERLINK(\"http://example.com\",\"Click\")",
    "=cmd|' /C calc'!A0",
    " =1+1",
    "\t=1+1",
    "\r\n=1+1",
    "\u200B=1+1",
    "\u0000=1+1",
    "＝1+1",
  ])("%j starts with a '", (text) => {
    expect(readBack(text)).toMatch(/^'/);
    expect(readBack(text).replaceAll("'", "")).toBe(text.replaceAll("'", ""));
  });

  test("also after a character that starts a new cell in some versions of Excel", () => {
    expect(readBack("12 Oak St;=1+1")).toBe("12 Oak St;'=1+1");
    expect(readBack("12 Oak St, @SUM(1)")).toBe("12 Oak St,' @SUM(1)");
    expect(readBack("12 Oak St\n=1+1")).toBe("12 Oak St\n'=1+1");
  });
});

test("everything else arrives as it is", () => {
  for (const text of ["12 Oak St", "Winston-Salem", "O'Neil \"The\" St, Unit 1", "two\nlines", "Peñasco", ""]) {
    expect(readBack(text)).toBe(text);
  }
  expect(toCsv([["a", 322000, -5, 1.5, null]])).toBe('\uFEFF"a",322000,-5,1.5,\r\n');
});
