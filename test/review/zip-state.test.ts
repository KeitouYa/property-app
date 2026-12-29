import { afterAll, beforeAll, beforeEach, describe, expect, test } from "vitest";
import type { RawRow } from "@/lib/cleaning/types";
import { getPool } from "@/lib/db";
import { readReadiness } from "@/lib/reporting/readiness";
import { csv, emptyTables, query, uploaded } from "../importing/helpers";
import { createTestTables } from "../test-db";
import { answer, EMPTY, list, open, openIds, pick, sameHouse, theQuestion, type, valueOf } from "./helpers";

beforeAll(createTestTables);
beforeEach(emptyTables);
afterAll(() => getPool().end());

const STREET = "1560 Kimball Ave";
/** Memphis is in TN, and 75216 is in TX. */
const KIMBALL: RawRow = { address: STREET, city: "Memphis", state: "TN", zip: "75216" };
const place = (zip: string, state: string) => ({ how: "place", zip, state }) as const;
const now = async () => [(await valueOf(STREET, "zip")).value, (await valueOf(STREET, "state")).value];
const houses = async () => (await readReadiness()).total;

describe("a ZIP that isn't in the state", () => {
  beforeEach(async () => {
    await uploaded(csv(KIMBALL));
  });

  test("the ZIP can be corrected", async () => {
    await answer(await theQuestion(), place("38111", "TN"));
    expect(await now()).toEqual(["38111", "TN"]);
    expect(await openIds()).toEqual([]);
    expect(await readReadiness()).toMatchObject({ total: 1, ready: 1 });
  });

  test("the state can be corrected, and the page shows that answer", async () => {
    const result = await answer(await theQuestion(), place("75216", "Texas"));
    expect(await now()).toEqual(["75216", "TX"]);
    expect(await openIds()).toEqual([]);
    expect(await readReadiness()).toMatchObject({ total: 1, ready: 1 });
    expect((await open((result as { id: string }).id)).answer!.text).toBe(`The state of ${STREET} is now TX.`);
    expect(await list()).toEqual([`1 ✓ ${STREET}: State: TX`]);
  });

  test("both can be wrong", async () => {
    await answer(await theQuestion(), place("30303", "ga"));
    expect(await now()).toEqual(["30303", "GA"]);
    expect(await readReadiness()).toMatchObject({ total: 1, ready: 1 });
  });

  test.each([
    ["the ZIP as it is", pick("75216"), "ZIP 75216 isn't in TN"],
    ["both as they are", place("75216", "TN"), "ZIP 75216 isn't in TN"],
    ["another ZIP that isn't in the state", place("75001", "TN"), "ZIP 75001 isn't in TN"],
    ["another state without that ZIP", place("75216", "GA"), "ZIP 75216 isn't in GA"],
    ["a state that doesn't exist", place("75216", "ZZ"), "isn't a US state"],
    ["no state", place("75216", " "), "Type the state"],
    ["half a ZIP", place("381", "TN"), "isn't 5 digits"],
  ])("isn't saved with %s", async (_what, input, message) => {
    const id = await theQuestion();
    await expect(answer(id, input)).rejects.toThrow(message);
    expect(await openIds()).toEqual([id]);
    expect(await query("SELECT * FROM changes WHERE action = 'answer'")).toEqual([]);
  });

  test("if nobody knows, the ZIP stays empty and the house isn't ready", async () => {
    await answer(await theQuestion(), EMPTY);
    expect(await now()).toEqual([null, "TN"]);
    expect(await readReadiness()).toMatchObject({ ready: 0, waiting: 0, missing: 1 });
  });

  test("the answer can be changed from the state to the ZIP, and both stay in the history", async () => {
    const first = (await answer(await theQuestion(), place("75216", "TX"))) as { id: string };
    await answer(first.id, place("38111", "TN"), { by: "Sam" });
    expect(await now()).toEqual(["38111", "TN"]);
    expect(await openIds()).toEqual([]);
    expect(await query("SELECT actor, field, old_value, new_value FROM changes WHERE action = 'answer' ORDER BY id")).toEqual([
      { actor: "Claire", field: "state", old_value: "TN", new_value: "TX" },
      { actor: "Sam", field: "state", old_value: "TX", new_value: "TN" },
      { actor: "Sam", field: "zip", old_value: "75216", new_value: "38111" },
    ]);
  });
});

test.each([
  ["missing", ""],
  ["not a real one", "ZZ"],
])("a state that is %s has to fit the ZIP too", async (_what, state) => {
  await uploaded(csv({ ...KIMBALL, state }));
  const id = await theQuestion();
  await expect(answer(id, type("TN"))).rejects.toThrow("ZIP 75216 isn't in TN");
  await answer(id, place("38111", "TN"));
  expect(await now()).toEqual(["38111", "TN"]);
  expect(await readReadiness()).toMatchObject({ total: 1, ready: 1 });
});

describe("the next file, after a person corrected the ZIP", () => {
  beforeEach(async () => {
    await uploaded(csv(KIMBALL));
    await answer(await theQuestion(), type("38111"));
  });

  test.each([
    ["the right ZIP", [{ ...KIMBALL, zip: "38111", source: "LEGACY" }]],
    ["the old ZIP again", [{ ...KIMBALL, source: "LEGACY" }]],
    ["no ZIP", [{ ...KIMBALL, zip: "", source: "LEGACY" }]],
    ["all of them", [{ ...KIMBALL, zip: "38111", source: "LEGACY" }, { ...KIMBALL, source: "county_records" }, { ...KIMBALL, zip: "", source: "Partner Feed" }]],
  ])("with %s is the same house, and nothing is asked", async (_what, rows) => {
    await uploaded(csv(...rows));
    expect(await houses()).toBe(1);
    expect(await now()).toEqual(["38111", "TN"]);
    expect(await openIds()).toEqual([]);
    expect(await readReadiness()).toMatchObject({ ready: 1 });
  });

  test("with a third ZIP is a separate house, and the question has the ZIP we use now", async () => {
    await uploaded(csv({ ...KIMBALL, zip: "38112" }));
    expect(await houses()).toBe(2);
    expect((await open(await theQuestion())).story).toBe("Same address, but different ZIPs: 38111, 38112.");
  });
});

describe("the next file, after a person corrected the state", () => {
  beforeEach(async () => {
    await uploaded(csv(KIMBALL));
    await answer(await theQuestion(), place("75216", "TX"));
  });

  test.each([
    ["the right state", { ...KIMBALL, state: "TX", source: "LEGACY" }],
    ["the old state again", { ...KIMBALL, source: "LEGACY" }],
  ])("with %s is the same house, and nothing is asked", async (_what, row) => {
    await uploaded(csv(row));
    expect(await houses()).toBe(1);
    expect(await now()).toEqual(["75216", "TX"]);
    expect(await openIds()).toEqual([]);
  });

  test("with the old state and a ZIP that is really there is another house", async () => {
    await uploaded(csv({ ...KIMBALL, zip: "38111", arv_estimate: "310000" }));
    expect(await houses()).toBe(2);
    expect(await openIds()).toEqual([]);
  });
});

test("in a merged house, the ZIP can be corrected to the one of the other address", async () => {
  await uploaded(csv(KIMBALL, { address: "99 Elm St", city: "Memphis", state: "TN", zip: "38111" }));
  await sameHouse(await theQuestion("kind = 'look-alike'"), STREET, ["99 Elm St"]);
  await answer(await theQuestion(), place("38111", "TN"));
  expect(await now()).toEqual(["38111", "TN"]);
  expect(await openIds()).toEqual([]);
  expect(await readReadiness()).toMatchObject({ total: 1, ready: 1 });
});

test("a corrected ZIP that another house at the address already has: a person says if it's the same", async () => {
  await uploaded(csv(KIMBALL, { ...KIMBALL, zip: "38111" }));
  await answer(await theQuestion("kind = 'value'"), place("38111", "TN"));
  const { story, houses } = await open(await theQuestion("kind = 'zip-conflict'"));
  expect(story).toBe("These houses have the same address and ZIP now.");
  expect(houses).toHaveLength(2);
});
