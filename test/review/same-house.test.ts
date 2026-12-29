import { afterAll, beforeAll, beforeEach, describe, expect, test } from "vitest";
import type { RawRow } from "@/lib/cleaning/types";
import { getPool } from "@/lib/db";
import { readReadiness } from "@/lib/reporting/readiness";
import { csv, emptyTables, query, snapshot, uploaded } from "../importing/helpers";
import { createTestTables } from "../test-db";
import { answer, open, openIds, pick, sameHouse, theQuestion, type, valueOf } from "./helpers";

beforeAll(createTestTables);
beforeEach(emptyTables);
afterAll(() => getPool().end());

describe("look-alikes", () => {
  const PINE: RawRow = { address: "186 Pine Ln", source: "agent spreadsheet", zip: "", beds: "" };
  const WILLOW: RawRow = { address: "3466 Willow Ct", source: "LEGACY" };
  const houses = async () => (await readReadiness()).total;

  beforeEach(async () => {
    await uploaded(csv({}, {}, PINE, WILLOW));
  });

  test("that are the same house are merged under the address that was kept", async () => {
    expect(await sameHouse(await theQuestion(), "12 Oak St", ["186 Pine Ln"])).toMatchObject({ status: "saved" });
    expect(await houses()).toBe(2);
    expect(await valueOf("186 Pine Ln", "address")).toEqual({ status: "agreed", value: "12 Oak St" });
    expect(await valueOf("186 Pine Ln", "beds")).toEqual({ status: "filled", value: 3 });
    expect(await openIds()).toEqual([]);
    expect(await query("SELECT actor, count(*)::int FROM changes WHERE action = 'merge' AND actor_type = 'person' GROUP BY 1")).toEqual([
      { actor: "Claire", count: 1 },
    ]);
  });

  test("can keep the other address", async () => {
    await sameHouse(await theQuestion(), "12 Oak St", ["186 Pine Ln"], "186 Pine Ln");
    expect(await valueOf("12 Oak St", "address")).toEqual({ status: "agreed", value: "186 Pine Ln" });
    expect(await valueOf("12 Oak St", "zip")).toEqual({ status: "filled", value: "75236" });
  });

  test("later files with either address go to the merged house", async () => {
    await sameHouse(await theQuestion(), "12 Oak St", ["186 Pine Ln"]);
    await uploaded(csv({ record_id: "new" }, { ...PINE, record_id: "new" }, { ...WILLOW, record_id: "new" }));
    expect(await houses()).toBe(2);
    expect(await query("SELECT count(*)::int FROM house_rows GROUP BY house_id ORDER BY 1")).toEqual([{ count: 2 }, { count: 5 }]);
    expect(await openIds()).toEqual([]);
  });

  test("that aren't the same stay apart, and aren't asked about again", async () => {
    await sameHouse(await theQuestion(), "12 Oak St", []);
    expect(await houses()).toBe(3);
    await uploaded(csv({}, WILLOW));
    expect(await openIds()).toEqual([]);
  });

  test("are asked about again when another one shows up", async () => {
    await sameHouse(await theQuestion(), "12 Oak St", ["186 Pine Ln"]);
    await uploaded(csv({ address: "7 Ash St" }));
    const { houses } = await open(await theQuestion());
    expect(houses.map((h) => h.address)).toEqual(["12 Oak St, Dallas TX 75236", "3466 Willow Ct, Dallas TX 75236", "7 Ash St, Dallas TX 75236"]);
  });

  test("with another price raise a question about it after the merge", async () => {
    await uploaded(csv({ address: "7 Ash St", list_price: "215000" }));
    await sameHouse(await theQuestion(), "12 Oak St", ["7 Ash St"]);
    expect(await valueOf("7 Ash St")).toEqual({ status: "questioned", value: 200000 });
    const id = await theQuestion("kind = 'value'");
    await answer(id, pick(215000));
    expect(await valueOf("12 Oak St")).toEqual({ status: "person", value: 215000 });
  });

  test("an answer about the ZIP counts, even if only the other addresses have one", async () => {
    // Pine has no ZIP of its own. The two others don't agree on it.
    await uploaded(csv({ address: "7 Ash St", zip: "75201" }));
    await sameHouse(await theQuestion(), "12 Oak St", ["186 Pine Ln", "7 Ash St"], "186 Pine Ln");
    await answer(await theQuestion("field = 'zip'"), pick("75201"));
    expect(await valueOf("186 Pine Ln", "zip")).toEqual({ status: "person", value: "75201" });
    expect(await query("SELECT DISTINCT status FROM questions")).toEqual([{ status: "answered" }]);
  });

  test("a wrong merge can be taken back, and everything is as it was", async () => {
    const id = await theQuestion();
    const before = await snapshot();
    await sameHouse(id, "12 Oak St", ["186 Pine Ln", "3466 Willow Ct"], "3466 Willow Ct");
    expect(await houses()).toBe(1);
    await sameHouse(id, "12 Oak St", [], "12 Oak St", "Sam");
    expect((await snapshot()).houses).toEqual(before.houses);
    expect(await openIds()).toEqual([]);
  });

  test("a merge inside another merge comes apart on its own", async () => {
    const first = await theQuestion();
    await sameHouse(first, "12 Oak St", ["186 Pine Ln"]);
    await uploaded(csv({ address: "7 Ash St" }));
    await sameHouse(await theQuestion(), "7 Ash St", ["12 Oak St"]);
    expect(await houses()).toBe(2);
    // Pine wasn't Oak after all. Oak is still Ash, so that is the address the question shows now.
    await sameHouse(first, "7 Ash St", []);
    expect(await valueOf("12 Oak St", "address")).toMatchObject({ value: "7 Ash St" });
    expect(await valueOf("186 Pine Ln", "address")).toMatchObject({ value: "186 Pine Ln" });
    expect(await houses()).toBe(3);
  });

  test("answers about each house's own values are kept in a merge", async () => {
    await uploaded(csv({ address: "7 Ash St", list_price: "12" }));
    await answer(await theQuestion("kind = 'value'"), type("260000"));
    await sameHouse(await theQuestion(), "12 Oak St", ["7 Ash St"]);
    // One house said 200,000 and a person typed 260,000 for the other.
    const id = await theQuestion("kind = 'value'");
    expect((await open(id)).choices.map((c) => [c.value, c.by])).toEqual([[200000, null], [260000, "Claire"]]);
    await answer(id, pick(260000), { by: "Sam" });
    expect(await valueOf("12 Oak St")).toEqual({ status: "person", value: 260000 });
  });
});

describe("the same address, but not sure it's one house", () => {
  test("different ZIPs: same house, and later rows with either ZIP or none join it", async () => {
    await uploaded(csv({}, { zip: "75201" }));
    await sameHouse(await theQuestion(), "12 Oak St, Dallas TX 75236", ["12 Oak St, Dallas TX 75201"]);
    await uploaded(csv({ record_id: "a" }, { zip: "75201", record_id: "b" }));
    expect(await readReadiness()).toMatchObject({ total: 1, ready: 1 });
    expect(await valueOf("12 Oak St", "zip")).toMatchObject({ value: "75236" });
  });

  test("a missing unit: it's one of the units, and the other unit stays apart", async () => {
    await uploaded(csv({}, { address: "12 Oak St Unit A" }, { address: "12 Oak St Unit B" }));
    const id = await theQuestion("kind = 'missing-unit'");
    const { houses } = await open(id);
    // The one without a unit comes first, because it is the one we are asking about.
    expect(houses.map((h) => h.address)).toEqual([
      "12 Oak St, Dallas TX 75236", "12 Oak St Unit A, Dallas TX 75236", "12 Oak St Unit B, Dallas TX 75236",
    ]);
    const [none, a, b] = houses.map((h) => h.id);
    await answer(id, { how: "houses", same: [b], notSame: [a], keep: b });
    await uploaded(csv({ record_id: "a" }, { address: "12 Oak St Unit B", record_id: "b" }));
    expect(await query("SELECT house_id, count(*)::int FROM house_rows GROUP BY 1 ORDER BY 1")).toEqual([
      { house_id: a, count: 1 }, { house_id: b, count: 4 },
    ]);
    expect(none).not.toBe(b);
    expect(await openIds()).toEqual([]);
  });

  test("two different units can't be one house", async () => {
    await uploaded(csv({}, { address: "12 Oak St Unit 2" }, { address: "12 Oak St #3" }));
    const id = await theQuestion("kind = 'missing-unit'");
    const [none, two, three] = (await open(id)).houses.map((h) => h.id);
    const before = await snapshot();
    for (const keep of [none, two, three]) {
      await expect(answer(id, { how: "houses", same: [two, three], notSame: [], keep })).rejects.toThrow("Unit 2 and Unit 3 are different units");
    }
    expect(await snapshot()).toEqual(before);
    expect(await query("SELECT * FROM changes WHERE action = 'answer'")).toEqual([]);

    expect(await answer(id, { how: "houses", same: [two], notSame: [three], keep: two })).toMatchObject({ status: "saved" });
    expect(await readReadiness()).toMatchObject({ total: 2, ready: 2 });
  });

  test("a unit that was merged earlier still counts, even if its address wasn't kept", async () => {
    await uploaded(csv({}, { address: "12 Oak St Unit 2" }));
    await sameHouse(await theQuestion(), "12 Oak St, Dallas", ["12 Oak St Unit 2"], "12 Oak St, Dallas");
    await uploaded(csv({ address: "12 Oak St Unit 3" }));
    const id = await theQuestion("kind = 'missing-unit'");
    await expect(sameHouse(id, "12 Oak St, Dallas", ["12 Oak St Unit 3"])).rejects.toThrow("Unit 2 and Unit 3 are different units");
  });
});
