import { afterAll, beforeAll, beforeEach, describe, expect, test } from "vitest";
import { GET as previewRoute } from "@/app/api/imports/[id]/undo/route";
import { getPool } from "@/lib/db";
import { previewUndo, undoImport } from "@/lib/importing/undo";
import { readReadiness } from "@/lib/reporting/readiness";
import { countRows, csv, emptyTables, query, snapshot, uploaded } from "../importing/helpers";
import { createTestTables } from "../test-db";
import { answer, COUNTY, LEGACY, openIds, pick, sameHouse, theQuestion, type, valueOf } from "./helpers";

beforeAll(createTestTables);
beforeEach(emptyTables);
afterAll(() => getPool().end());

describe("undoing an import", () => {
  test("drops a picked value that only that file had, and asks again if the rest still disagree", async () => {
    await uploaded(csv(LEGACY, COUNTY));
    const second = await uploaded(csv({ source: "Partner Feed", list_price: "220000" }));
    await answer(await theQuestion(), pick(220000));
    expect(await previewUndo(second)).toEqual({ answers: 1 });
    await undoImport(second, "Sam");
    expect(await valueOf("12 Oak St")).toEqual({ status: "disagree", value: null });
    expect(await openIds()).toHaveLength(1);
    expect(await query("SELECT actor, reason FROM changes WHERE action = 'drop-answer'")).toEqual([
      { actor: "Sam", reason: expect.stringContaining("Claire's answer") },
    ]);
  }, 20_000); // Two files, an answer and an undo. That can pass the usual 5 seconds on a busy computer.

  test("keeps a picked value another file also has", async () => {
    await uploaded(csv(LEGACY, COUNTY));
    const second = await uploaded(csv({ source: "Partner Feed", list_price: "210000" }));
    await answer(await theQuestion(), pick(210000));
    expect(await previewUndo(second)).toEqual({ answers: 0 });
    await undoImport(second, "Sam");
    expect(await valueOf("12 Oak St")).toEqual({ status: "person", value: 210000 });
    expect(await openIds()).toEqual([]);
  });

  test("keeps a typed value while the house has rows from another file", async () => {
    await uploaded(csv(LEGACY));
    const second = await uploaded(csv(COUNTY));
    await answer(await theQuestion(), type("205000"));
    await undoImport(second, "Sam");
    expect(await valueOf("12 Oak St")).toEqual({ status: "person", value: 205000 });
  });

  test("drops every answer about a house that was only in that file, and importing it again asks again", async () => {
    const file = csv({ list_price: "12" }, { address: "186 Pine Ln" });
    const id = await uploaded(file);
    await answer(await theQuestion("kind = 'value'"), type("210000"));
    await sameHouse(await theQuestion("kind = 'look-alike'"), "12 Oak St", ["186 Pine Ln"]);
    expect(await previewUndo(id)).toEqual({ answers: 2 });
    await undoImport(id, "Sam");
    expect(await readReadiness()).toMatchObject({ total: 0 });
    expect(await query("SELECT DISTINCT status FROM questions")).toEqual([{ status: "closed" }]);
    await uploaded(file);
    expect(await openIds()).toHaveLength(2);
    expect(await readReadiness()).toMatchObject({ total: 2 });
  });

  test("keeps houses merged while both still have rows", async () => {
    await uploaded(csv({}, { address: "186 Pine Ln" }));
    await sameHouse(await theQuestion(), "12 Oak St", ["186 Pine Ln"]);
    const second = await uploaded(csv({ record_id: "a" }, { address: "186 Pine Ln", record_id: "b" }));
    await undoImport(second, "Sam");
    expect(await readReadiness()).toMatchObject({ total: 1 });
    expect(await openIds()).toEqual([]);
  });

  test("a merged house loses only that file's rows, even when they had the address we kept", async () => {
    await uploaded(csv({ address: "186 Pine Ln" }));
    const second = await uploaded(csv({}));
    await sameHouse(await theQuestion(), "12 Oak St", ["186 Pine Ln"]);
    await undoImport(second, "Sam");
    expect(await valueOf("186 Pine Ln", "address")).toEqual({ status: "agreed", value: "186 Pine Ln" });
    // The same file again is a new house to us, so we ask again.
    await uploaded(csv({}));
    expect(await openIds()).toHaveLength(1);
  });

  test("of the middle house in a chain of merges keeps the answer for the houses that are left", async () => {
    await uploaded(csv({ address: "186 Pine Ln", list_price: "180000" }));
    const middle = await uploaded(csv({ address: "99 Elm St", list_price: "190000" }));
    await sameHouse(await theQuestion(), "99 Elm St", ["186 Pine Ln"]);
    await answer(await theQuestion("kind = 'value'"), type("185000"));
    await uploaded(csv({ list_price: "200000" }));
    await sameHouse(await theQuestion(), "12 Oak St", ["99 Elm St"]);
    await answer(await theQuestion("kind = 'value'"), pick(185000));
    await undoImport(middle, "Sam");
    // Pine's 180,000 and Oak's 200,000 are left, and 185,000 was typed for all three.
    expect(await valueOf("186 Pine Ln")).toEqual({ status: "person", value: 185000 });
    expect(await valueOf("12 Oak St", "address")).toMatchObject({ value: "12 Oak St" });
  });

  test("the preview changes nothing", async () => {
    const id = await uploaded(csv(LEGACY, COUNTY));
    await answer(await theQuestion(), pick(210000));
    const before = [await snapshot(), await countRows()];
    const response = await previewRoute(new Request("http://localhost"), { params: Promise.resolve({ id }) });
    expect(await response.json()).toEqual({ answers: 1 });
    expect([await snapshot(), await countRows()]).toEqual(before);
  });
});
