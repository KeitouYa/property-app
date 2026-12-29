import { describe, expect, test } from "vitest";
import type { RawRow } from "@/lib/cleaning/types";
import { buildHouse } from "@/lib/merging/house";
import { findReviews, groupRows } from "@/lib/merging/merge";
import { cleanRows } from "../cleaning/helpers";

/** Row names per group, for example ["R1 R2", "R3"]. */
const names = (groups: ReturnType<typeof groupRows>) =>
  groups.map((group) => group.map((row) => row.raw.record_id).join(" "));
const rows = (...changes: RawRow[]) => cleanRows(changes.map((change, i) => ({ record_id: `R${i + 1}`, ...change })));

describe("where new rows go", () => {
  test("a row joins the house it matches, and the group we passed in isn't changed", () => {
    const [old, same, other] = rows({}, {}, { address: "99 Elm St" });
    const existing = [[old]];
    expect(names(groupRows([same, other], existing))).toEqual(["R1 R2", "R3"]);
    expect(names(existing)).toEqual(["R1"]);
  });

  test("a different ZIP leaves the house alone and starts a separate one", () => {
    const [a, b, blank, other] = rows({}, {}, { zip: "" }, { zip: "75201" });
    const groups = groupRows([other], [[a, b, blank]]);
    expect(names(groups)).toEqual(["R1 R2 R3", "R4"]);
    expect(findReviews(groups.map((g) => buildHouse(g))).map((r) => [r.kind, r.houses.length, r.reason])).toEqual([
      ["zip-conflict", 2, "Same address, but different ZIPs: 75236, 75201"],
    ]);
  });

  test("while that question is open, new rows join the house with the same ZIP", () => {
    const [a, b, newA, newB, blank] = rows({}, { zip: "75201" }, {}, { zip: "75201" }, { zip: "" });
    expect(names(groupRows([newA, newB, blank], [[a], [b]]))).toEqual(["R1 R3", "R2 R4", "R5"]);
  });

  test("once a person says those are one house, a row with either ZIP or none joins it", () => {
    const [a, b, newA, newB, blank, other] = rows({}, { zip: "75201" }, {}, { zip: "75201" }, { zip: "" }, { zip: "75999" });
    const key = "12 oak st||dallas|tx";
    const merged = [{ key, zips: ["75236"], mergedAs: "1" }, { key, zips: ["75201"], mergedAs: "1" }];
    expect(names(groupRows([newA, newB, blank, other], [[a], [b]], merged))).toEqual(["R1 R3 R5", "R2 R4", "R6"]);
  });

  test("a row joins a house whose address a person corrected", () => {
    const [noCity, dallas] = rows({ city: "" }, {});
    const corrected = [{ key: "12 oak st||dallas|tx", zips: ["75236"], mergedAs: "1" }];
    expect(names(groupRows([dallas], [[noCity]], corrected))).toEqual(["R1 R2"]);
    expect(names(groupRows([dallas], [[noCity]]))).toEqual(["R1", "R2"]);
  });

  test("a row that doesn't say which house it is never joins one", () => {
    const [a, b] = rows({ address: "Oak St" }, { address: "Oak St" });
    expect(names(groupRows([b], [[a]]))).toEqual(["R1", "R2"]);
  });

  test("a question about the same houses has the same key when another house joins it", () => {
    const [a, b, c] = rows({}, { address: "99 Elm St" }, { address: "7 Ash St" });
    const keys = (groups: ReturnType<typeof groupRows>) => findReviews(groups.map((g) => buildHouse(g))).map((r) => r.key);
    expect(keys([[a], [b]])).toHaveLength(1);
    expect(keys([[a], [b], [c]])).toEqual(keys([[a], [b]]));
  });
});

describe("a house that already has a value", () => {
  const [old, different, agrees] = rows({ source: "LEGACY" }, { source: "Partner Feed", list_price: "210000" }, {});

  test("keeps it when a new row disagrees, and a person is asked", () => {
    const house = buildHouse([old, different, agrees], { list_price: old });
    expect(house.fields.list_price).toMatchObject({
      status: "questioned",
      picked: { row: old, value: 200000 },
      hint: { mostCommon: 200000 },
    });
    expect(house.fields.list_price.values.map((v) => v.state)).toEqual(["picked", "disagrees", "disagrees"]);
    expect(house.issues.map((i) => `${i.rule} ${i.action} ${i.field}`)).toEqual(["rows-disagree person list_price"]);
  });

  test("goes back to agreed when the row that disagreed is taken out", () => {
    expect(buildHouse([old, agrees], { list_price: old }).fields.list_price.status).toBe("agreed");
  });

  test("isn't kept when the row it came from is gone", () => {
    expect(buildHouse([different, agrees], { list_price: old }).fields.list_price.picked).toBeNull();
  });

  test("asks one question about the price, even if the kept price doesn't fit the ARV either", () => {
    const [low, other] = rows({ list_price: "15600" }, { source: "Partner Feed" });
    expect(buildHouse([low, other], { list_price: low }).issues).toHaveLength(1);
  });
});
