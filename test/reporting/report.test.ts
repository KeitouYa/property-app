import { readFileSync } from "node:fs";
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "vitest";
import type { RawRow } from "@/lib/cleaning/types";
import { getPool } from "@/lib/db";
import { undoImport } from "@/lib/importing/undo";
import { readReadiness } from "@/lib/reporting/readiness";
import { readReport, type Report } from "@/lib/reporting/report";
import { csv, emptyTables, query, upload, uploaded } from "../importing/helpers";
import { answer, pick, sameHouse, theQuestion, type } from "../review/helpers";
import { createTestTables } from "../test-db";

const messyFile = readFileSync("data/messy-properties.csv");

beforeAll(createTestTables);
beforeEach(emptyTables);
afterAll(() => getPool().end());

async function report(id: string): Promise<Report> {
  const result = await readReport(id);
  if (!result) throw new Error(`No report for import ${id}`);
  return result;
}
const problems = ({ problems }: Report) => problems.map((p) => `${p.label}: ${p.before} -> ${p.after}`);
const sources = ({ sources }: Report) =>
  sources.map((s) => [s.source, `${s.now.bad}/${s.now.rows}`, s.last && `${s.last.bad}/${s.last.rows}`]);

test("the messy file's report matches the counts worked out separately in Python", async () => {
  const result = await report(await uploaded(messyFile, "messy-properties.csv"));

  expect(result).toMatchObject({
    fileName: "messy-properties.csv", uploadedBy: "Claire", rows: 187, newHouses: 120, knownHouses: 0, rowsLeftOut: 0,
    readyAfter: { ready: 68, total: 120 }, readyBefore: null, askedAgain: 0,
  });
  expect(problems(result)).toEqual([
    "Same house more than once: 30 -> 0",
    "Date format: 72 -> 0",
    "City name: 58 -> 0",
    "Address format: 26 -> 0",
    "Number format: 12 -> 0",
    "ZIP with extra digits: 5 -> 0",
    "Unclear day and month: 33 -> 0",
    "ZIP missing: 27 -> 20",
    "Beds missing: 20 -> 12",
    "Baths missing: 19 -> 12",
    "Sqft missing: 6 -> 2",
    "Price clearly wrong: 10 -> 5",
    "Sqft clearly wrong: 10 -> 5",
    "Price: rows disagree: 3 -> 3",
    "Days listed doesn't fit the date: 18 -> 18",
  ]);
  expect(sources(result)).toEqual([
    ["LEGACY", "21/39", null],
    ["manual entry", "19/42", null],
    ["county_records", "17/38", null],
    ["agent spreadsheet", "14/37", null],
    ["Partner Feed", "10/31", null],
  ]);
});

describe("houses ready to use", () => {
  test("in the messy file", async () => {
    await uploaded(messyFile);
    expect(await readReadiness()).toEqual({
      total: 120, ready: 68, waiting: 13, decisions: 13, missing: 42, both: 3, lookAlikeSets: 29, lookAlikeHouses: 119,
    });
  });

  test.each<[string, RawRow[], number]>([
    ["nothing is missing and nothing is waiting", [{}], 1],
    ["it only looks like another house", [{}, { address: "99 Elm St" }], 2],
    ["a city we don't know is only marked", [{ city: "Austin", zip: "78701" }], 1],
    ["a value is missing", [{ beds: "" }], 0],
    ["a price is clearly wrong", [{ list_price: "12" }], 0],
    ["prices disagree", [{}, { source: "Partner Feed", list_price: "210000" }], 0],
    ["the unit is missing", [{}, { address: "12 Oak St Unit A" }], 0],
    ["the ZIPs conflict", [{}, { zip: "75201" }], 0],
  ])("when %s", async (_what, rows, ready) => {
    await uploaded(csv(...rows));
    expect((await readReadiness()).ready).toBe(ready);
  });

  test("not when the file has no baths column, until another file fills them in", async () => {
    const text = new TextDecoder().decode(csv({}));
    await uploaded(new TextEncoder().encode(text.replace(",baths,", ",bathrooms,")));
    expect(await readReadiness()).toMatchObject({ ready: 0, missing: 1, waiting: 0 });
    await uploaded(csv({}));
    expect(await readReadiness()).toMatchObject({ ready: 1, missing: 0 });
  });

  test("not when a new file questions a value it had", async () => {
    await uploaded(csv({}));
    await uploaded(csv({ source: "Partner Feed", list_price: "210000" }));
    expect(await readReadiness()).toMatchObject({ total: 1, ready: 0, waiting: 1, missing: 0 });
  });

  test("with no houses at all", async () => {
    expect(await readReadiness()).toMatchObject({ total: 0, ready: 0, waiting: 0, missing: 0, both: 0 });
  });

  test("is saved right before and after each import, also when an import before it was undone", async () => {
    const first = await uploaded(csv({}, { address: "1 Pine St", arv_estimate: "310000", beds: "" }));
    expect(await report(first)).toMatchObject({ readyBefore: null, readyAfter: { ready: 1, total: 2 } });
    const bad = await uploaded(csv({ address: "2 Pine St", arv_estimate: "320000", beds: "", baths: "" }));
    await undoImport(bad, "Claire");
    const third = await report(await uploaded(csv({ address: "1 Pine St", arv_estimate: "310000" })));
    expect(third).toMatchObject({ readyBefore: { ready: 1, total: 2 }, readyAfter: { ready: 2, total: 2 } });
  });

  test("counts what people decided between two files as before the second one", async () => {
    await uploaded(csv({}, { address: "1 Pine St", arv_estimate: "310000", list_price: "12" }));
    await answer(await theQuestion(), type("200000"));
    const second = await report(await uploaded(csv({ address: "2 Pine St", arv_estimate: "320000", beds: "" })));
    expect(second).toMatchObject({ readyBefore: { ready: 2, total: 2 }, readyAfter: { ready: 2, total: 3 } });
  });

  test("isn't known for an import from before it was saved", async () => {
    await uploaded(csv({}));
    const second = await uploaded(csv({ address: "1 Pine St", beds: "" }));
    // What such an import looks like. Tests may switch off the rule that history never changes.
    await query("ALTER TABLE changes DISABLE TRIGGER keep_changes");
    await query("UPDATE changes SET old_value = NULL WHERE action = 'import'");
    await query("ALTER TABLE changes ENABLE TRIGGER keep_changes");
    expect(await report(second)).toMatchObject({ readyBefore: null, readyAfter: { ready: 1, total: 2 } });
  });

  test("the schema fills in the number for the last import from before it was saved", async () => {
    await uploaded(csv({}));
    await uploaded(csv({ address: "1 Pine St", beds: "" }));
    await query("UPDATE imports SET ready_houses = NULL, total_houses = NULL");
    const schema = readFileSync("db/schema.sql", "utf8");
    await query(schema);
    const saved = () => query("SELECT ready_houses, total_houses FROM imports ORDER BY id");
    expect(await saved()).toEqual([
      { ready_houses: null, total_houses: null },
      { ready_houses: 1, total_houses: 2 },
    ]);
    // Running it again later must not change the saved history.
    await query("UPDATE imports SET ready_houses = 0 WHERE ready_houses = 1");
    await query(schema);
    expect((await saved())[1]).toEqual({ ready_houses: 0, total_houses: 2 });
  });
});

describe("a second file", () => {
  test("shows new houses, the ones we had, rows left out and the houses that were already decided", async () => {
    await uploaded(csv({ list_price: "12" }, { address: "1 Pine St", arv_estimate: "310000" }));
    await answer(await theQuestion("kind = 'value'"), type("200000"));
    const id = await uploaded(csv(
      { source: "Partner Feed", list_price: "210000" },
      { address: "1 Pine St", arv_estimate: "310000" },
      { address: "2 Pine St", arv_estimate: "320000" },
      { address: "" },
    ));
    expect(await report(id)).toMatchObject({
      rows: 4, newHouses: 1, knownHouses: 2, rowsLeftOut: 1, askedAgain: 1,
      readyBefore: { ready: 2, total: 2 }, readyAfter: { ready: 2, total: 3 },
    });
    // Nobody is asked any more, so there is nothing left to say about it.
    await answer(await theQuestion("kind = 'value'"), pick(210000));
    expect(await report(id)).toMatchObject({ askedAgain: 0, readyAfter: { ready: 2, total: 3 } });
  });

  test("a decision about a house that was merged into another one counts too", async () => {
    await uploaded(csv({}, { address: "99 Elm St", list_price: "12" }));
    await answer(await theQuestion("kind = 'value'"), type("200000"));
    await sameHouse(await theQuestion("kind = 'look-alike'"), "12 Oak St", ["99 Elm St"]);
    const id = await uploaded(csv({ source: "Partner Feed", list_price: "210000" }));
    expect(await report(id)).toMatchObject({ waiting: 1, askedAgain: 1 });
  });

  test("a price nobody decided on before is asked, but not asked again", async () => {
    await uploaded(csv({}));
    const id = await uploaded(csv({ source: "Partner Feed", list_price: "210000" }));
    expect(await report(id)).toMatchObject({ waiting: 1, askedAgain: 0 });
  });

  test("shows each source's last file next to the new one", async () => {
    await uploaded(csv({ source: "LEGACY", zip: "" }, { source: "LEGACY", address: "99 Elm St" }, { source: "Partner Feed" }));
    // A file without LEGACY in between: its last file is still the first one.
    await uploaded(csv({ source: "Partner Feed", address: "5 Ash St", list_price: "12" }));
    const third = await report(await uploaded(csv({ source: "LEGACY", beds: "" }, { source: "manual entry" })));
    expect(sources(third)).toEqual([
      ["LEGACY", "1/1", "1/2"],
      ["manual entry", "0/1", null],
    ]);
  });

  test("ignores files that were undone", async () => {
    await uploaded(csv({ source: "LEGACY" }));
    await undoImport(await uploaded(csv({ source: "LEGACY", zip: "" })), "Claire");
    const third = await report(await uploaded(csv({ source: "LEGACY", beds: "" })));
    expect(sources(third)).toEqual([["LEGACY", "1/1", "0/1"]]);
  });

  test("a value filled from an earlier file is a problem before and not after", async () => {
    await uploaded(csv({}));
    const second = await report(await uploaded(csv({ zip: "" })));
    expect(second).toMatchObject({ rows: 1, newHouses: 0, knownHouses: 1 });
    expect(problems(second)).toEqual(["Same house more than once: 1 -> 0", "ZIP missing: 1 -> 0"]);
  });

  test("only counts a disagreement for the file that brought it, or found it still open", async () => {
    const first = await uploaded(csv({ source: "LEGACY" }));
    const second = await uploaded(csv({ source: "Partner Feed", list_price: "210000" }));
    const third = await uploaded(csv({ source: "manual entry" }));
    expect(problems(await report(first))).toEqual([]);
    expect(problems(await report(second))).toContain("Price: rows disagree: 1 -> 1");
    expect(problems(await report(third))).toContain("Price: rows disagree: 1 -> 1");
  });

  test("a problem solved by a later file stays in the first report, as solved", async () => {
    const first = await uploaded(csv({ source: "LEGACY", list_price: "12" }));
    expect(problems(await report(first))).toEqual(["Price clearly wrong: 1 -> 1"]);
    await uploaded(csv({ source: "Partner Feed" }));
    expect(problems(await report(first))).toEqual(["Price clearly wrong: 1 -> 0"]);
  });
});

test("rows with no address are left out of the houses, but count against their source", async () => {
  const result = await report(await uploaded(csv({ source: "LEGACY", address: "" }, { source: "LEGACY" })));
  expect(result).toMatchObject({ rows: 2, newHouses: 1, rowsLeftOut: 1 });
  expect(sources(result)).toEqual([["LEGACY", "1/2", null]]);
});

test("formatting we fixed and days listed don't count against a source", async () => {
  const result = await report(await uploaded(csv({ source: "legacy system", city: "DALLAS", days_listed: "900" })));
  expect(sources(result)).toEqual([["LEGACY", "0/1", null]]);
});

test("a row without a source is listed too, and the source counts as a missing value", async () => {
  expect(sources(await report(await uploaded(csv({ source: "" }))))).toEqual([["No source", "1/1", null]]);
});

test("failed, undone and unknown imports", async () => {
  await expect(upload(new TextEncoder().encode("a,b\n1,2\n"))).rejects.toThrow();
  const [failed] = await query<{ id: string }>("SELECT id FROM imports");
  expect(await report(failed.id)).toMatchObject({ status: "failed", problems: [], sources: [] });
  const id = await uploaded(csv({ zip: "" }));
  await undoImport(id, "Claire");
  expect(await report(id)).toMatchObject({ status: "undone", problems: [] });
  expect(await readReport("999999")).toBeNull();
  expect(await readReport("abc")).toBeNull();
});
