import { readFileSync } from "node:fs";
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "vitest";
import type { RawRow } from "@/lib/cleaning/types";
import { getPool } from "@/lib/db";
import { readReadiness } from "@/lib/reporting/readiness";
import { readHouse } from "@/lib/review/house";
import { readHouseList } from "@/lib/review/house-list";
import { countDecisions, nextOpen, readFixList, readQueue, readStreet } from "@/lib/review/queue";
import { readStates } from "@/lib/review/state";
import { csv, emptyTables, uploaded } from "../importing/helpers";
import { createTestTables } from "../test-db";
import { answer, COUNTY, EMPTY, LEGACY, list, open, PARTNER, pick, PINE, sameHouse, story, theQuestion } from "./helpers";

beforeAll(createTestTables);
beforeEach(emptyTables);
afterAll(() => getPool().end());

describe("the list of houses to fix", () => {
  test("something to pick first, then something to type, with look-alikes in their own list", async () => {
    await uploaded(csv({ ...PINE, list_price: "12" }, LEGACY, COUNTY, { address: "99 Elm St" }));
    expect(await list()).toEqual(["1 12 Oak St: Price: $200,000 or $210,000", "2 1 Pine St: Price: $12 can't be right"]);
    expect(await list("lookAlikes")).toEqual(["1 12 Oak St: Looks like 99 Elm St"]);
    expect(await countDecisions()).toBe(2);
  });

  test("a decided house stays in its place with what was decided", async () => {
    await uploaded(csv({ ...PINE, list_price: "12" }, LEGACY, COUNTY));
    const { decisions } = await readQueue();
    await answer(decisions[0].id, pick(210000));
    expect(await list()).toEqual(["1 ✓ 12 Oak St: Price: $210,000", "2 1 Pine St: Price: $12 can't be right"]);
    await answer(decisions[1].id, EMPTY);
    expect(await list()).toEqual(["1 ✓ 12 Oak St: Price: $210,000", "2 ✓ 1 Pine St: Price: left empty"]);
    expect(await countDecisions()).toBe(0);
  });

  test("stays in its place when the ARV was the wrong one", async () => {
    await uploaded(csv({ list_price: "30000" }, { ...PINE, list_price: "12" }));
    expect(await list()).toEqual(["1 12 Oak St: Price $30,000 doesn't fit the ARV of $300,000", "2 1 Pine St: Price: $12 can't be right"]);
    const { decisions } = await readQueue();
    const saved = await answer(decisions[0].id, { how: "type", text: "$45,000", field: "arv_estimate" });
    // The answer is a question of its own, and that is the one to show after saving.
    expect(saved).toMatchObject({ status: "saved" });
    const shown = await open((saved as { id: string }).id);
    expect(shown).toMatchObject({ status: "answered", answer: { text: "The ARV of 12 Oak St is now $45,000." } });
    expect(await list()).toEqual(["1 ✓ 12 Oak St: ARV: $45,000", "2 1 Pine St: Price: $12 can't be right"]);
  });

  test("starts again with a new file, and only has what is open then", async () => {
    await uploaded(csv(LEGACY, COUNTY, { ...PINE, list_price: "12" }));
    await answer((await readQueue()).decisions[0].id, pick(210000));
    await uploaded(csv({ address: "2 Pine St", arv_estimate: "320000", sqft: "5" }));
    expect(await list()).toEqual(["1 1 Pine St: Price: $12 can't be right", "2 2 Pine St: Sqft: 5 sqft can't be right"]);
  });

  test("a very long list only shows the next open ones, with their place in the whole list", async () => {
    await uploaded(csv(...Array.from({ length: 203 }, (_, i) => ({ address: `${i + 1} Pine St`, arv_estimate: String(300000 + i), list_price: "12" }))));
    const { decisions } = await readQueue();
    await answer(decisions[0].id, EMPTY);
    const lines = await readFixList((await readQueue()).decisions);
    expect([lines.length, lines[0].number, lines.at(-1)!.number]).toEqual([200, 2, 201]);
  });

  test("the next one is the next that is open, and the first again after the end", () => {
    const items = (done: string) => ["a", "b", "c", "d"].map((id) => ({ id, isDone: done.includes(id) }));
    expect(nextOpen(items(""), "a")).toBe("b");
    expect(nextOpen(items("b"), "a")).toBe("c");
    expect(nextOpen(items("d"), "c")).toBe("a");
    expect(nextOpen(items("bcd"), "a")).toBeNull();
    expect(nextOpen(items("a"))).toBe("b");
    expect(nextOpen([], "a")).toBeNull();
  });

  test("a link to a house has its street and unit", async () => {
    await uploaded(csv({ address: "12 Oak St Unit A", list_price: "12" }));
    expect(await readStreet(await theQuestion())).toBe("12 Oak St Unit A");
    expect(await readStreet(null)).toBeNull();
    expect(await readStreet("999999")).toBeNull();
  });
});

describe("what the page says about each problem", () => {
  test.each<[string, RawRow[], string, string]>([
    ["prices that disagree", [LEGACY, COUNTY, { ...COUNTY, record_id: "2" }], "Price: $200,000 or $210,000",
      "We got this house 3 times, and the prices don't match. Which one should we use?"],
    ["three prices", [LEGACY, COUNTY, PARTNER], "Price: $200,000, $210,000 or $220,000",
      "We got this house 3 times, and the prices don't match. Which one should we use?"],
    ["beds that disagree", [{}, { source: "LEGACY", beds: "5" }], "Beds: 3 or 5",
      "We got this house twice, and the beds don't match. Which one should we use?"],
    ["a price that can't be right", [{ list_price: "$12" }], "Price: $12 can't be right",
      "We got this house once, and the price says $12. That can't be right. Do you know the real price?"],
    ["two that can't be right", [{ list_price: "12" }, { source: "LEGACY", list_price: "13" }], "Price: $12 and $13 can't be right",
      "We got this house twice, and the price says $12 and $13. That can't be right. Do you know the real price?"],
    ["a price that isn't a number", [{ list_price: "call me" }], "Price: can't read \"call me\"",
      "We got this house once, and the price says \"call me\". We can't read that as a number. Do you know the real price?"],
    ["a price that doesn't fit the ARV", [{ list_price: "30000", arv_estimate: "300000" }], "Price $30,000 doesn't fit the ARV of $300,000",
      "The price is $30,000 and the ARV is $300,000. The price is 10% of the ARV, so one of them can be wrong. Which one is wrong?"],
    ["no city", [{ city: "" }], "City is missing", "The city is missing, and we need it to know which house this is. Do you know the city?"],
    ["a state that doesn't exist", [{ state: "ZZ" }], "\"ZZ\" isn't a US state", "\"ZZ\" isn't a US state. Do you know the real state?"],
    ["a ZIP from another state", [{ zip: "30301" }], "ZIP 30301 isn't in TX, so one of them is wrong",
      "ZIP 30301 isn't in TX, so one of them is wrong. Which one?"],
    ["an address without a number", [{ address: "Oak St" }], "Address: \"Oak St\" isn't complete",
      "The address says \"Oak St\". It needs a house number and a street. Do you know the full address?"],
    ["two different units in one row", [{ address: "12 Oak St Unit A", unit: "B" }], "The address says unit A, but the unit column says B",
      "The address says unit A, but the unit column says B. What is the right unit?"],
  ])("%s", async (_what, rows, short, long) => {
    await uploaded(csv(...rows));
    expect((await list())[0]).toBe(`1 ${rows[0].address === "Oak St" ? "Oak St" : rows[0].unit ? "12 Oak St Unit A" : "12 Oak St"}: ${short}`);
    expect(await story()).toBe(long);
  });

  test.each<[string, RawRow[], string, string]>([
    ["a unit that is missing", [{}, { address: "12 Oak St Unit A" }], "The unit is missing. It could be Unit A",
      "We got this address with and without a unit. Is this the same house?"],
    ["two ZIPs", [{}, { zip: "75201" }], "Same address, but different ZIPs: 75236, 75201",
      "Same address, but different ZIPs: 75236, 75201. Is this the same house?"],
  ])("%s", async (_what, rows, short, long) => {
    await uploaded(csv(...rows));
    expect(await list()).toEqual([`1 12 Oak St: ${short}`]);
    const { story, ask } = await open(await theQuestion("kind <> 'look-alike'"));
    expect(`${story} ${ask}`).toBe(long);
  });

  test("only the listing without a unit is missing one", async () => {
    await uploaded(csv({}, { address: "12 Oak St Unit 2" }, { address: "12 Oak St Unit 3" }));
    const { houses } = await readHouseList("all", "");
    const other = "Another listing at this address has no unit. It could be this one";
    expect(houses.map((house) => [house.values.unit, house.waiting.map((w) => w.text)])).toEqual([
      [null, ["The unit is missing. It could be Unit 2 or Unit 3"]], ["2", [other]], ["3", [other]],
    ]);
  });

  test("the same words are on the list of houses and on the house", async () => {
    await uploaded(csv({ list_price: "12", beds: "", zip: "" }));
    const { houses } = await readHouseList("all", "");
    expect(houses).toMatchObject([{ missing: ["zip", "beds"], waiting: [{ text: "Price: $12 can't be right" }] }]);
    expect(await readHouse(houses[0].id)).toMatchObject({ missing: ["zip", "beds"], waiting: [{ field: "list_price", text: "Price: $12 can't be right" }] });
  });
});

test("after saving, the page says what was decided", async () => {
  await uploaded(csv(LEGACY, COUNTY, { address: "99 Elm St" }, { ...PINE, list_price: "12", zip: "" }));
  const texts: string[] = [];
  const outcome = async (id: string) => texts.push((await open(id)).answer!.text);
  const { decisions, lookAlikes } = await readQueue();
  await answer(decisions[0].id, pick(200000));
  await outcome(decisions[0].id);
  await answer(decisions[1].id, EMPTY);
  await outcome(decisions[1].id);
  await sameHouse(lookAlikes[0].id, "12 Oak St", []);
  await outcome(lookAlikes[0].id);
  await sameHouse(lookAlikes[0].id, "12 Oak St", ["99 Elm St"]);
  await outcome(lookAlikes[0].id);
  expect(texts).toEqual([
    "The price of 12 Oak St is now $200,000.",
    "The price of 1 Pine St stays empty.",
    "They stay separate houses.",
    "Two addresses are one house now, at 12 Oak St.",
  ]);
  const pine = (await open(decisions[1].id)).houses[0].id;
  expect((await readStates([pine])).get(pine)).toEqual({ waiting: [], missing: ["zip", "list_price"] });
});

test("in the messy file, every page counts the same", async () => {
  await uploaded(readFileSync("data/messy-properties.csv"), "messy-properties.csv");
  const readiness = await readReadiness();
  const { houses } = await readHouseList("all", "");
  expect(houses.filter((house) => house.waiting.length > 0)).toHaveLength(readiness.waiting);
  expect(houses.filter((house) => house.missing.length > 0)).toHaveLength(readiness.missing);
  expect(houses.filter((house) => house.waiting.length + house.missing.length === 0)).toHaveLength(readiness.ready);
  expect(await list()).toHaveLength(readiness.decisions);
  expect(await countDecisions()).toBe(readiness.decisions);
  expect(await list("lookAlikes")).toHaveLength(readiness.lookAlikeSets);
  expect(await list()).toContainEqual(expect.stringMatching(/^\d 4347 Ash Ave: Price: \$322,000 or \$341,000$/));
});
