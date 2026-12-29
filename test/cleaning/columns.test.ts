import { describe, expect, test } from "vitest";
import { cleanFile } from "@/lib/cleaning/clean";
import { checkColumns } from "@/lib/cleaning/columns";
import { goodRow, IMPORT_DATE } from "./helpers";

const without = (...columns: string[]) =>
  Object.fromEntries(Object.entries(goodRow).filter(([column]) => !columns.includes(column)));

describe("columns", () => {
  test("a complete file has nothing to report", () => {
    expect(checkColumns(Object.keys(goodRow))).toEqual({ missing: [], missingRequired: [], unrecognized: [] });
  });

  test("a missing column is reported once and doesn't flag any row", () => {
    const row = without("baths", "listed_date", "list_price");
    expect(checkColumns(Object.keys(row)).missing).toEqual(["baths", "list_price", "listed_date"]);
    const [cleaned] = cleanFile([row], IMPORT_DATE);
    expect(cleaned.findings).toEqual([]);
    expect(cleaned.values).toMatchObject({ baths: null, listed_date: null, list_price: null });
  });

  test("a renamed column is listed, so the manager can fix it and import again", () => {
    const columns = Object.keys({ ...without("baths"), Bathrooms: "2" });
    expect(checkColumns(columns)).toEqual({ missing: ["baths"], missingRequired: [], unrecognized: ["Bathrooms"] });
  });

  test.each(["address", "city", "state"])("a file with no %s column stops the import", (column) => {
    const row = { ...without(column), Extra: "x" };
    expect(checkColumns(Object.keys(row)).missingRequired).toEqual([column]);
    expect(() => cleanFile([row], IMPORT_DATE)).toThrow(`missing: ${column}. Not recognized: Extra`);
  });
});

describe("a separate unit column", () => {
  const clean = (address: string, unit: string) => cleanFile([{ ...goodRow, address, unit }], IMPORT_DATE)[0];

  test("is used, so two units aren't treated as one house", () => {
    expect(clean("12 Oak St", "A").values.unit).toBe("A");
    expect(clean("12 Oak St", "Apt b").values.unit).toBe("B");
    expect(clean("12 Oak St", "").values.unit).toBeNull();
    expect(clean("12 Oak St", "Apt").values.unit).toBeNull();
    expect(clean("12 Oak St Unit A", "A").values.unit).toBe("A");
  });

  test("goes to a person when it doesn't match the address", () => {
    const row = clean("12 Oak St Unit A", "B");
    expect(row.values.unit).toBe("A");
    expect(row.findings.map((f) => `${f.rule} ${f.action}`)).toContain("unit-mismatch person");
  });
});
