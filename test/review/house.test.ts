import { afterAll, beforeAll, beforeEach, describe, expect, test } from "vitest";
import { getPool } from "@/lib/db";
import { undoImport } from "@/lib/importing/undo";
import { type HouseDetails, readHouse } from "@/lib/review/house";
import { readHouseList } from "@/lib/review/house-list";
import { formatPlace } from "@/lib/review/text";
import { csv, emptyTables, query, uploaded } from "../importing/helpers";
import { createTestTables } from "../test-db";
import { answer, COUNTY, EMPTY, LEGACY, pick, sameHouse, theQuestion, type } from "./helpers";

beforeAll(createTestTables);
beforeEach(emptyTables);
afterAll(() => getPool().end());

async function theHouse(address = "12 Oak St"): Promise<HouseDetails> {
  const { houses } = await readHouseList("all", address);
  expect(houses).toHaveLength(1);
  const house = await readHouse(houses[0].id);
  if (!house || "mergedInto" in house) throw new Error("Expected a house");
  return house;
}
const valueIn = (house: HouseDetails, field: string) => house.values.find((v) => v.field === field);

describe("where a value came from", () => {
  test("a picked price: its row as Excel shows it, who chose it, and what the other source said", async () => {
    await uploaded(csv(LEGACY, { ...COUNTY, list_price: "$210,000" }), "homes.csv");
    await answer(await theQuestion(), pick(210000));
    expect(valueIn(await theHouse(), "list_price")).toEqual({
      field: "list_price", status: "person", value: 210000, reason: "Chosen by Claire",
      from: { source: "county_records", fileName: "homes.csv", rowNumber: 3 }, answered: expect.any(String),
      unused: [{ source: "LEGACY", fileName: "homes.csv", rowNumber: 2, original: "200000", reason: "Claire decided against it" }],
    });
  });

  test("a typed price has no row, and the wrong one is still there as it arrived", async () => {
    await uploaded(csv({ list_price: "12" }));
    await answer(await theQuestion(), type("210000"));
    expect(valueIn(await theHouse(), "list_price")).toMatchObject({
      value: 210000, from: null, reason: "Typed by Claire", unused: [{ original: "12", reason: expect.stringContaining("limits") }],
    });
  });

  test("an answer can be changed later, also after a new file started a new list", async () => {
    await uploaded(csv({ list_price: "12" }));
    const id = await theQuestion();
    expect(valueIn(await theHouse(), "list_price")).toMatchObject({ answered: null });
    await answer(id, EMPTY);
    await uploaded(csv({ address: "1 Pine St", arv_estimate: "310000" }));
    const { answered, status } = valueIn(await theHouse(), "list_price")!;
    expect([answered, status]).toEqual([id, "empty"]);
    await answer(answered!, type("210000"));
    expect(valueIn(await theHouse(), "list_price")).toMatchObject({ value: 210000, answered: id });
    expect(valueIn(await theHouse(), "beds")).toMatchObject({ answered: null });
  });

  test("a filled ZIP shows the other row", async () => {
    await uploaded(csv({ zip: "" }, { source: "LEGACY" }));
    expect(valueIn(await theHouse(), "zip")).toMatchObject({ value: "75236", from: { source: "LEGACY", rowNumber: 3 } });
  });
});

describe("who changed what", () => {
  test("shows people by name and rules without one, newest first", async () => {
    await uploaded(csv({ city: "DALLAS", list_price: "12" }), "homes.csv");
    const id = await theQuestion();
    await answer(id, type("210000"));
    await answer(id, type("220000"), { by: "Sam" });
    const { history } = await theHouse();
    expect(history.map((h) => [h.person, h.action, h.field, h.oldValue, h.newValue])).toEqual([
      ["Sam", "answer", "list_price", 210000, 220000],
      ["Claire", "answer", "list_price", null, 210000],
      [null, "person", "list_price", "12", null],
      [null, "fix", "city", "DALLAS", "Dallas"],
    ]);
    expect(history.at(-1)).toMatchObject({ fileName: "homes.csv", rowNumber: 2 });
  });

  test("includes the houses that were merged into it, and rows that were undone", async () => {
    await uploaded(csv({}, { address: "99 Elm St", city: "DALLAS" }));
    const elm = (await theHouse("99 Elm St")).id;
    await sameHouse(await theQuestion(), "12 Oak St", ["99 Elm St"]);
    const second = await uploaded(csv({ record_id: "again" }));
    await undoImport(second, "Sam");

    const house = await theHouse();
    expect(house.listings.map((row) => row.address)).toEqual(["12 Oak St", "99 Elm St"]);
    const lines = house.history.map((h) => `${h.person} ${h.action} ${h.field}`);
    expect(lines).toEqual(expect.arrayContaining(["null fix city", "Claire merge null", "Sam undo null"]));
    expect(await readHouse(elm)).toEqual({ mergedInto: house.id });
  });

  test("an unknown house is not found", async () => {
    expect(await readHouse("999999")).toBeNull();
    expect(await readHouse("abc")).toBeNull();
  });
});

describe("the list of houses", () => {
  test("can be filtered and searched", async () => {
    await uploaded(csv({}, { address: "1 Pine St", beds: "" }, { address: "2 Pine St Unit B", list_price: "12", zip: "75201" }));
    const list = async (...args: Parameters<typeof readHouseList>) => (await readHouseList(...args)).houses.map((h) => formatPlace(h.values));
    expect(await list("all", "")).toEqual(["12 Oak St, Dallas TX 75236", "1 Pine St, Dallas TX 75236", "2 Pine St Unit B, Dallas TX 75201"]);
    expect(await list("ready", "")).toEqual(["12 Oak St, Dallas TX 75236"]);
    expect(await list("missing", "")).toEqual(["1 Pine St, Dallas TX 75236"]);
    expect(await list("waiting", "")).toEqual(["2 Pine St Unit B, Dallas TX 75201"]);
    expect(await list("all", "PINE")).toHaveLength(2);
    expect(await list("all", "75201")).toHaveLength(1);
    // These mean something in a database search, but not here.
    expect(await list("all", "%")).toEqual([]);
  });
});

test("houses saved before units had their own line still show up", async () => {
  await uploaded(csv({}));
  await query("DELETE FROM house_values WHERE field = 'unit'");
  expect(formatPlace((await readHouseList("all", "")).houses[0].values)).toBe("12 Oak St, Dallas TX 75236");
});
