import { afterAll, beforeAll, beforeEach, describe, expect, test } from "vitest";
import { getPool } from "@/lib/db";
import { undoImport } from "@/lib/importing/undo";
import { countDecisions, readQueue } from "@/lib/review/queue";
import { csv, emptyTables, uploaded } from "../importing/helpers";
import { createTestTables } from "../test-db";
import { answer, COUNTY, EMPTY, LEGACY, list, open, PARTNER, pick, PINE, sameHouse, story, theQuestion, type } from "./helpers";

beforeAll(createTestTables);
beforeEach(emptyTables);
afterAll(() => getPool().end());

describe("a house that was decided before comes back", () => {
  test("because a new file has a different price", async () => {
    await uploaded(csv(LEGACY, COUNTY), "first.csv");
    await answer(await theQuestion(), pick(210000));
    await uploaded(csv(PARTNER), "second.csv");
    expect(await story()).toBe(
      "Claire picked $210,000. Then second.csv came in with a different price: $220,000 from Partner Feed. Which one should we use?",
    );
    expect(await list()).toEqual([expect.stringMatching(/^1 12 Oak St: Price: .*\$220,000.*\. Asked again: second\.csv has a different price$/)]);
    const { comeback } = await open(await theQuestion());
    expect(Date.now() - comeback!.at.getTime()).toBeLessThan(60_000);
  });

  test("because a new file has a price that was typed or left empty before", async () => {
    await uploaded(csv({ list_price: "12" }, { ...PINE, list_price: "13" }), "first.csv");
    const { decisions } = await readQueue();
    for (const { id } of decisions) await answer(id, (await open(id)).houses[0].street === "12 Oak St" ? type("190000") : EMPTY);
    await uploaded(csv(PARTNER, { ...PINE, ...PARTNER }), "second.csv");
    const stories = await Promise.all((await readQueue()).decisions.map(async ({ id }) => {
      const { comeback, story, ask } = await open(id);
      return `${comeback!.decided}. ${comeback!.since} ${story}${ask}`;
    }));
    expect(stories.sort()).toEqual([
      "Claire left the price empty. Then second.csv came in with a price: $220,000 from Partner Feed. Should we use it?",
      "Claire typed $190,000. Then second.csv came in with a different price: $220,000 from Partner Feed. Which one should we use?",
    ]);
  });

  test("with every new price and every new file", async () => {
    await uploaded(csv(LEGACY, COUNTY), "first.csv");
    await answer(await theQuestion(), pick(210000), { by: "Sam" });
    await uploaded(csv(PARTNER), "second.csv");
    await uploaded(csv({ source: "manual entry", list_price: "230000" }), "third.csv");
    expect(await story()).toBe(
      "Sam picked $210,000. Then second.csv and third.csv came in with different prices: $220,000 from Partner Feed and $230,000 from manual entry. Which one should we use?",
    );
  });

  test("not when the new file has a price they already saw", async () => {
    await uploaded(csv(LEGACY, COUNTY));
    await answer(await theQuestion(), pick(210000));
    await uploaded(csv({ source: "Partner Feed", list_price: "200000" }));
    expect(await countDecisions()).toBe(0);
  });

  test("because the import with the chosen price was undone", async () => {
    await uploaded(csv(LEGACY, COUNTY), "first.csv");
    const second = await uploaded(csv(PARTNER), "second.csv");
    await answer(await theQuestion(), pick(220000));
    await undoImport(second, "Sam");
    expect(await story()).toBe(
      "Claire picked $220,000. Then Sam undid the import of second.csv, so that answer no longer counts. Which one should we use?",
    );
    expect(await list()).toEqual(["1 12 Oak St: Price: $200,000 or $210,000. Asked again: second.csv was undone"]);
  });

  test("because it was put together with a house that has another price", async () => {
    await uploaded(csv({ list_price: "12" }, { address: "99 Elm St", source: "LEGACY", list_price: "220000" }));
    await answer(await theQuestion("kind = 'value'"), type("190000"));
    await sameHouse(await theQuestion("kind = 'look-alike'"), "12 Oak St", ["99 Elm St"]);
    expect(await story()).toBe(
      "Claire typed $190,000. Then this house was put together with another one that has a different price: $220,000 from LEGACY. Which one should we use?",
    );
  });

  test("because the new price doesn't fit the ARV they typed", async () => {
    await uploaded(csv({ list_price: "30000", arv_estimate: "300000", listed_date: "2026-11-01" }));
    await answer(await theQuestion(), { how: "type", text: "45000", field: "arv_estimate" });
    await uploaded(csv({ list_price: "290000", arv_estimate: "300000", listed_date: "2026-12-01" }), "second.csv");
    const all = await Promise.all((await readQueue()).decisions.map(async ({ id }) => (await open(id)).comeback));
    expect(all).toContainEqual(expect.objectContaining({ decided: "Claire typed the ARV $45,000", since: "The price is $290,000, and the two don't fit together." }));
  });

  test("a group of look-alikes, because a new file has another one", async () => {
    await uploaded(csv({}, { address: "99 Elm St" }), "first.csv");
    await sameHouse(await theQuestion(), "12 Oak St", []);
    expect(await list("lookAlikes")).toEqual(["1 ✓ 12 Oak St: Not the same house"]);
    await uploaded(csv({ address: "7 Ash St" }), "second.csv");
    const { comeback } = await open(await theQuestion());
    expect(comeback).toMatchObject({ decided: "Claire compared these houses", since: "Then second.csv came in with another one: 7 Ash St." });
    expect(await list("lookAlikes")).toEqual(["1 12 Oak St: Looks like 2 other houses. Asked again: second.csv has another one"]);
  });
});
