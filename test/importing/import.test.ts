import { readFileSync } from "node:fs";
import { afterAll, afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { POST as undoRoute } from "@/app/api/imports/[id]/undo/route";
import { POST as importRoute } from "@/app/api/imports/route";
import type { RawRow } from "@/lib/cleaning/types";
import { getPool } from "@/lib/db";
import { readOverview } from "@/lib/importing/overview";
import { readCsv } from "@/lib/importing/read-csv";
import { undoImport } from "@/lib/importing/undo";
import { countRows, csv, emptyTables, priceNow, query, snapshot, upload } from "./helpers";

const messyFile = readFileSync("data/messy-properties.csv");
const NOTHING = {
  source_rows: 0, houses: 0, house_rows: 0, house_values: 0, questions: 0, question_houses: 0,
};

beforeEach(emptyTables);
afterEach(() => vi.restoreAllMocks());
afterAll(() => getPool().end());

/** Uploads a file and returns its id. Fails if it wasn't imported. */
async function uploaded(bytes: Uint8Array, fileName?: string): Promise<string> {
  const result = await upload(bytes, fileName);
  if (result.status !== "imported") throw new Error(`Expected an import, got ${result.status}`);
  return result.id;
}

describe("the messy file", () => {
  test("is saved with its houses, questions and history", async () => {
    expect(await upload(messyFile, "messy-properties.csv")).toMatchObject({
      status: "imported", rows: 187, newHouses: 120, updatedHouses: 0, questions: 42,
    });

    expect(await countRows()).toMatchObject({ source_rows: 187, houses: 120, house_rows: 187, questions: 42 });
    expect(await query("SELECT kind, field, count(*)::int FROM questions GROUP BY 1, 2 ORDER BY 1, 2")).toEqual([
      { kind: "look-alike", field: null, count: 29 },
      { kind: "value", field: "list_price", count: 8 },
      { kind: "value", field: "sqft", count: 5 },
    ]);
    const saved = await query<{ raw: RawRow }>("SELECT raw FROM source_rows ORDER BY row_number");
    expect(saved.map((row) => row.raw)).toEqual(readCsv(messyFile));
  });

  test("can explain a price: every value, its source, which one was picked and why not the others", async () => {
    await uploaded(messyFile);
    const prices = await query(`
      SELECT r.raw ->> 'list_price' AS arrived, r.clean ->> 'source' AS source, v.row_id = r.id AS picked,
        v.unused ->> r.id::text AS why_not
      FROM houses h JOIN house_values v ON v.house_id = h.id AND v.field = 'list_price'
      JOIN house_rows hr ON hr.house_id = h.id JOIN source_rows r ON r.id = hr.row_id
      WHERE h.match_key LIKE '9678 magnolia ct|%'`);
    expect(prices).toHaveLength(4);
    expect(prices.filter((p) => p.picked)).toHaveLength(1);
    expect(prices.filter((p) => p.why_not)).toEqual([
      expect.objectContaining({ arrived: "1200", why_not: expect.stringContaining("outside the price limits") }),
    ]);
  });

  test("saved again by Excel, adds no houses and no questions", async () => {
    await uploaded(messyFile);
    const before = await snapshot();
    const again = await upload(Buffer.concat([messyFile, Buffer.from("\n")]));

    expect(again).toMatchObject({ status: "imported", newHouses: 0, updatedHouses: 120, questions: 0 });
    const after = await snapshot();
    expect(after.houses).toHaveLength(120);
    // Only the hints and reasons may mention the extra rows.
    expect(after.questions.map((q) => [q.kind, q.field, q.houses])).toEqual(
      before.questions.map((q) => [q.kind, q.field, q.houses]),
    );
  });
});

describe("all or nothing", () => {
  /** Makes the database fail when the import is almost finished. */
  async function failAtTheEnd(how: string) {
    await query(`CREATE FUNCTION fail_on_purpose() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN ${how}; END $$`);
    await query("CREATE TRIGGER fail_on_purpose BEFORE INSERT ON questions EXECUTE FUNCTION fail_on_purpose()");
  }
  afterEach(() => query("DROP FUNCTION IF EXISTS fail_on_purpose CASCADE"));

  test.each([
    ["the database refuses something halfway", "RAISE EXCEPTION 'made-up failure'"],
    ["the connection is lost halfway", "PERFORM pg_terminate_backend(pg_backend_pid()); RETURN NULL"],
  ])("when %s, nothing is saved, and the same file can be tried again", async (_what, how) => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    await failAtTheEnd(how);
    await expect(upload(messyFile)).rejects.toThrow();

    expect(await countRows()).toMatchObject(NOTHING);
    expect(await query("SELECT status, error FROM imports")).toEqual([
      { status: "failed", error: expect.stringContaining("Nothing was saved") },
    ]);

    await query("DROP FUNCTION fail_on_purpose CASCADE");
    expect(await upload(messyFile)).toMatchObject({ status: "imported", newHouses: 120, questions: 42 });
  });

  test("a file with no address column is stopped, and says which column is missing", async () => {
    const renamed = new TextEncoder().encode("street,city,state\n12 Oak St,Dallas,TX\n");
    await expect(upload(renamed)).rejects.toThrow("Required columns are missing: address. Not recognized: street");
    expect(await countRows()).toMatchObject(NOTHING);
    expect(await query("SELECT status, error, unrecognized_columns FROM imports")).toEqual([
      { status: "failed", error: expect.stringContaining("missing: address"), unrecognized_columns: ["street"] },
    ]);
  });

  test("a file with no baths column is imported, and the missing column is listed once", async () => {
    await uploaded(new TextEncoder().encode("address,city,state,list_price,bathrooms\n12 Oak St,Dallas,TX,200000,2\n"));
    const [saved] = await query<{ missing_columns: string[] }>("SELECT missing_columns, unrecognized_columns FROM imports");
    expect(saved).toMatchObject({ unrecognized_columns: ["bathrooms"] });
    expect(saved.missing_columns).toContain("baths");
  });
});

describe("the same time", () => {
  test("two uploads of one file import it once", async () => {
    const results = await Promise.all([upload(messyFile, "a.csv"), upload(messyFile, "b.csv")]);
    expect(results.map((r) => r.status).sort()).toEqual(["already-imported", "imported"]);
    expect(await countRows()).toMatchObject({ source_rows: 187, houses: 120, questions: 42 });
  });

  test("two different files with the same house make one house", async () => {
    await Promise.all([upload(csv({ record_id: "A" })), upload(csv({ record_id: "B" }))]);
    expect(await countRows()).toMatchObject({ source_rows: 2, houses: 1, house_rows: 2 });
  });
});

describe("a second file with another price", () => {
  const first: RawRow = { source: "LEGACY", list_price: "200000", listed_date: "2026-03-01" };

  test.each<[string, RawRow, { status: string; price: number; questions: number }]>([
    ["same source, listed later: the new price", { listed_date: "2026-04-01" }, { status: "updated", price: 180000, questions: 0 }],
    ["same source, an old file uploaded late: the old price stays", { listed_date: "2026-01-01" }, { status: "updated", price: 200000, questions: 0 }],
    ["same source, same date: a person", { listed_date: "2026-03-01" }, { status: "questioned", price: 200000, questions: 1 }],
    ["same source, no date: a person", { listed_date: "" }, { status: "questioned", price: 200000, questions: 1 }],
    ["same source, a date in the future: a person", { listed_date: "2062-01-05" }, { status: "questioned", price: 200000, questions: 1 }],
    ["another source, listed later: a person", { source: "Partner Feed", listed_date: "2026-04-01" }, { status: "questioned", price: 200000, questions: 1 }],
    ["clearly wrong: the price we had", { listed_date: "2026-04-01", list_price: "12" }, { status: "filled", price: 200000, questions: 0 }],
  ])("%s", async (_what, change, expected) => {
    await uploaded(csv(first));
    await uploaded(csv({ ...first, list_price: "180000", ...change }));
    expect(await priceNow()).toEqual(expected);
  });

  test("the house's price change is in the history, with the old and new price and why", async () => {
    await uploaded(csv(first));
    const second = await uploaded(csv({ ...first, list_price: "180000", listed_date: "2026-04-01" }));
    expect(
      await query("SELECT actor_type, action, old_value, new_value, reason FROM changes WHERE import_id = $1 AND field = 'list_price' AND house_id IS NOT NULL", [second]),
    ).toEqual([
      { actor_type: "rule", action: "updated", old_value: 200000, new_value: 180000, reason: expect.stringContaining("listing date") },
    ]);
  });

  test("a third file with the same disagreement doesn't ask twice", async () => {
    await uploaded(csv(first));
    await uploaded(csv({ ...first, source: "Partner Feed", list_price: "180000" }));
    await uploaded(csv({ ...first, source: "manual entry", list_price: "190000" }));
    expect(await priceNow()).toEqual({ status: "questioned", price: 200000, questions: 1 });
  });

  test("a question is closed when a new file answers it", async () => {
    await uploaded(csv({ ...first, list_price: "12" }));
    expect(await priceNow()).toEqual({ status: "empty", price: null, questions: 1 });
    await uploaded(csv({ ...first, source: "Partner Feed" }));
    expect(await priceNow()).toEqual({ status: "filled", price: 200000, questions: 0 });
    expect(await query("SELECT status FROM questions")).toEqual([{ status: "closed" }]);
  });
});

describe("a second file with a related house", () => {
  test("a different ZIP doesn't touch the house we have", async () => {
    await uploaded(csv({}, {}));
    const [before] = (await snapshot()).houses;
    await uploaded(csv({ zip: "75201" }));
    const { houses, questions } = await snapshot();
    expect(houses).toHaveLength(2);
    expect(houses).toContainEqual(before);
    expect(questions).toMatchObject([{ kind: "zip-conflict" }]);
  });

  test("another look-alike joins the question that is already open", async () => {
    await uploaded(csv({}, { address: "99 Elm St" }));
    await uploaded(csv({ address: "7 Ash St" }));
    const { questions } = await snapshot();
    expect(questions).toHaveLength(1);
    expect(questions[0].houses).toHaveLength(3);
  });
});

describe("undo", () => {
  test("puts houses and questions back as they were, and the file can be imported again", async () => {
    await uploaded(csv({ source: "LEGACY" }, { address: "99 Elm St", arv_estimate: "310000", list_price: "12" }));
    const before = await snapshot();
    const bad = csv(
      { source: "Partner Feed", list_price: "150000", beds: "9" },
      { address: "99 Elm St", arv_estimate: "310000" },
      { address: "7 Ash St" },
      { zip: "75201" },
    );
    const id = await uploaded(bad);
    const during = await snapshot();
    expect(during).not.toEqual(before);

    await undoImport(id, "Claire");
    expect(await snapshot()).toEqual(before);
    expect(await upload(bad)).toMatchObject({ status: "imported" });
    expect(await snapshot()).toEqual(during);
  });

  test("of an older file leaves what the newer file says", async () => {
    await uploaded(csv({ address: "1 Other St", arv_estimate: "310000" }));
    const older = await uploaded(csv({ source: "LEGACY" }, { address: "99 Elm St" }));
    await uploaded(csv({ source: "Partner Feed", list_price: "150000" }));
    await undoImport(older, "Claire");
    const { houses, questions } = await snapshot();
    expect(houses).toHaveLength(2);
    expect(houses[1].fields).toMatchObject({ list_price: ["agreed", 150000] });
    expect(questions).toEqual([]);
  });

  test("keeps the uploaded rows and the history, and says who did it", async () => {
    const id = await uploaded(messyFile);
    const { source_rows, changes } = await countRows();
    await undoImport(id, "Sam");
    const after = await countRows();
    expect(after).toMatchObject({ source_rows, house_rows: 0, house_values: 0 });
    expect(after.changes).toBeGreaterThan(changes);
    expect(await query("SELECT DISTINCT actor_type, actor FROM changes WHERE action = 'undo'")).toEqual([
      { actor_type: "person", actor: "Sam" },
    ]);
    expect(await query("SELECT count(*)::int FROM questions WHERE status = 'open'")).toEqual([{ count: 0 }]);
  });

  test("only works once, even when clicked twice at the same time", async () => {
    const id = await uploaded(csv({}));
    const results = await Promise.allSettled([undoImport(id, "Claire"), undoImport(id, "Claire")]);
    expect(results.map((r) => r.status).sort()).toEqual(["fulfilled", "rejected"]);
    await expect(undoImport("999999", "Claire")).rejects.toThrow("can't be undone");
    await expect(undoImport("abc", "Claire")).rejects.toThrow("can't be undone");
  });
});

describe("the database protects the data itself", () => {
  test.each([
    ["changing an uploaded row", "UPDATE source_rows SET raw = '{}'"],
    ["deleting an uploaded row", "DELETE FROM source_rows"],
    ["changing history", "UPDATE changes SET reason = 'x'"],
    ["deleting history", "DELETE FROM changes"],
    ["using another house's row", "UPDATE house_values v SET row_id = (SELECT row_id FROM house_rows WHERE house_id <> v.house_id LIMIT 1)"],
    ["an answer without a name", "UPDATE questions SET status = 'answered', answer = 'approve', answered_at = now()"],
  ])("it refuses %s", async (_what, sql) => {
    await uploaded(csv({ address: "12 oak street" }, { address: "99 Elm St" }));
    await expect(query(sql)).rejects.toThrow();
  });

  test("running the schema again changes nothing", async () => {
    await uploaded(csv({}));
    const before = [await countRows(), await query("SELECT * FROM app_status")];
    await query(readFileSync("db/schema.sql", "utf8"));
    expect([await countRows(), await query("SELECT * FROM app_status")]).toEqual(before);
  });
});

describe("the site", () => {
  function send(fields: Record<string, string | File>) {
    const body = new FormData();
    for (const [key, value] of Object.entries(fields)) body.set(key, value);
    return importRoute(new Request("http://localhost/api/imports", { method: "POST", body }));
  }
  const file = (bytes: Uint8Array) => new File([Buffer.from(bytes)], "homes.csv");
  const undo = (id: string, name: string) =>
    undoRoute(
      new Request("http://localhost", { method: "POST", body: JSON.stringify({ name }) }),
      { params: Promise.resolve({ id }) },
    );

  test("imports a file, lists it with who uploaded it, and undoes it", async () => {
    const response = await send({ file: file(csv({}, { address: "99 Elm St" })), name: " Claire " });
    expect(response.status).toBe(200);
    const { id } = await response.json();
    expect(await readOverview()).toMatchObject({
      houses: 2,
      openQuestions: 1,
      imports: [{ id, fileName: "homes.csv", status: "done", uploadedBy: "Claire", rows: 2, houses: 2, openQuestions: 1 }],
    });

    expect((await undo(id, "")).status).toBe(400);
    expect((await undo(id, "Sam")).status).toBe(200);
    expect((await undo(id, "Sam")).status).toBe(409);
    expect(await readOverview()).toMatchObject({ houses: 0, openQuestions: 0, imports: [{ status: "undone", undoneBy: "Sam" }] });
  });

  test("says when a file was imported before", async () => {
    await send({ file: file(csv({})), name: "Claire" });
    const again = await send({ file: file(csv({})), name: "Claire" });
    expect(await again.json()).toMatchObject({ status: "already-imported", fileName: "homes.csv" });
  });

  test.each<[string, Record<string, string | File>, number, string]>([
    ["no file", { name: "Claire" }, 400, "Choose a CSV file"],
    ["no name", { file: file(csv({})) }, 400, "name"],
    ["a file that is too big", { file: file(new Uint8Array(4 * 1024 * 1024 + 1)), name: "Claire" }, 413, "4 MB"],
    ["a file it can't use", { file: file(new TextEncoder().encode("a,b\n1,2\n")), name: "Claire" }, 422, "address, city, state"],
  ])("explains what is wrong with %s", async (_what, fields, status, message) => {
    const response = await send(fields);
    expect(response.status).toBe(status);
    expect((await response.json()).error).toContain(message);
  });

  test("doesn't show database details when something breaks", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    await query("ALTER TABLE questions RENAME TO questions_gone");
    try {
      const response = await send({ file: file(csv({})), name: "Claire" });
      expect(response.status).toBe(500);
      expect(await response.json()).toEqual({ error: "Something went wrong. Nothing was saved, so you can try again." });
    } finally {
      await query("ALTER TABLE questions_gone RENAME TO questions");
    }
  });
});
