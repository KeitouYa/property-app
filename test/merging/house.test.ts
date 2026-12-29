import { describe, expect, test } from "vitest";
import type { RawRow } from "@/lib/cleaning/types";
import { buildHouse } from "@/lib/merging/house";
import { mergeRows } from "@/lib/merging/merge";
import { cleanRows, goodRow } from "../cleaning/helpers";

const SOURCES = ["county_records", "Partner Feed", "agent spreadsheet", "LEGACY"];

/** Rows of the same house. Each comes from a different source unless the test says otherwise. */
const rowsOf = (...changes: RawRow[]) =>
  cleanRows(changes.map((change, i) => ({ record_id: `R${i + 1}`, source: SOURCES[i], ...change })));
const house = (...changes: RawRow[]) => buildHouse(rowsOf(...changes));
const states = (h: ReturnType<typeof house>, field: "zip" | "list_price" | "sqft" | "beds") =>
  h.fields[field].values.map((v) => v.state);
const issues = (h: ReturnType<typeof house>) => h.issues.map((i) => `${i.rule} ${i.action} ${i.field}`);

describe("rows agree", () => {
  test("the value is used", () => {
    const h = house({}, {});
    expect(h.fields.list_price).toMatchObject({ status: "agreed", picked: { value: 200000 } });
    expect(h.issues).toEqual([]);
  });

  test("the house points to a value in its list instead of copying it", () => {
    const { picked, values } = house({}, {}).fields.zip;
    expect(values.some((v) => v === picked)).toBe(true);
  });

  test("capitals don't count as disagreeing, and the spelling that wasn't guessed is used", () => {
    const h = house({ address: "12 MCKINLEY AVE" }, { address: "12 McKinley Ave" });
    expect(h.fields.address).toMatchObject({ status: "agreed", picked: { value: "12 McKinley Ave" } });
  });
});

describe("missing or clearly wrong values", () => {
  test("a missing ZIP is filled from another row and marked", () => {
    const h = house({ zip: "" }, {}, {}, {});
    expect(h.fields.zip).toMatchObject({ status: "filled", picked: { value: "75236" } });
    expect(states(h, "zip")).toEqual(["missing", "picked", "agrees", "agrees"]);
    expect(h.fields.zip.reason).toContain("Filled from another row");
    expect(h.issues).toEqual([]);
  });

  test("a wrong price is replaced, and still shows what it was, its source and why it wasn't used", () => {
    const h = house({ list_price: "1200", listed_date: "2026-11-19" }, {}, {}, {});
    expect(h.fields.list_price).toMatchObject({ status: "filled", picked: { value: 200000 } });
    const unused = h.fields.list_price.values[0];
    expect(unused.state).toBe("wrong");
    expect(unused.row.raw.list_price).toBe("1200");
    expect(unused.row.values.source).toBe("county_records");
    expect(unused.reason).toContain("1200 is outside the price limits");
    expect(h.issues).toEqual([]);
  });

  test("one other row is enough to fill from", () => {
    expect(house({ sqft: "45000" }, {}).fields.sqft).toMatchObject({ status: "filled", picked: { value: 1500 } });
  });

  test("a value no row has shows needs info", () => {
    const h = house({ beds: "" }, { beds: "" });
    expect(h.fields.beds).toMatchObject({ status: "empty", picked: null });
    expect(issues(h)).toEqual(["needs-info flag beds"]);
    expect(h.issues[0].reason).toContain("Needs info: beds");
  });

  test("a wrong price that no row can replace goes to a person", () => {
    expect(issues(house({ list_price: "12" }, { list_price: "" }))).toEqual(["outside-limit person list_price"]);
  });

  test("a price in a file with no price column still shows needs info, but baths don't", () => {
    const rows = cleanRows([{}]).map((row) => {
      const raw = { ...row.raw };
      delete raw.list_price;
      delete raw.baths;
      return { ...row, raw, values: { ...row.values, list_price: null, baths: null } };
    });
    expect(issues(buildHouse(rows))).toEqual(["needs-info flag list_price"]);
  });
});

describe("rows disagree", () => {
  test.each([
    ["list_price", "210000"],
    ["beds", "4"],
    ["baths", "2.5"],
    ["sqft", "1501"],
    ["year_built", "1991"],
    ["property_type", "Duplex"],
  ] as const)("a different %s goes to a person, even three against one", (field, other) => {
    const h = house({ [field]: other }, {}, {}, {});
    expect(h.fields[field]).toMatchObject({ status: "disagree", picked: null });
    expect(issues(h)).toEqual([`rows-disagree person ${field}`]);
    expect(h.fields[field].values.map((v) => v.state)).toEqual(Array(4).fill("disagrees"));
  });

  test("the most common and the newest price are only a hint", () => {
    const h = house(
      { list_price: "200000", listed_date: "2026-01-01" },
      { list_price: "200000", listed_date: "2026-02-01" },
      { list_price: "180000", listed_date: "2026-03-01" },
    );
    expect(h.fields.list_price.picked).toBeNull();
    expect(h.fields.list_price.hint).toEqual({ mostCommon: 200000, newest: 180000 });
  });

  test("the hint is empty when there is a tie", () => {
    const h = house({ list_price: "200000" }, { list_price: "180000" });
    expect(h.fields.list_price.hint).toEqual({ mostCommon: null, newest: null });
  });
});

describe("a newer price from the same source", () => {
  const legacy = (list_price: string, listed_date: string): RawRow => ({ source: "LEGACY", list_price, listed_date });

  test("is an update, whatever order the rows arrive in", () => {
    const older = legacy("200000", "2026-01-01");
    const newer = legacy("180000", "2026-03-01");
    for (const rows of [[older, newer], [newer, older]]) {
      const h = house(...rows);
      expect(h.fields.list_price).toMatchObject({ status: "updated", picked: { value: 180000 } });
      expect(h.fields.list_price.values.find((v) => v.value === 200000)?.state).toBe("older");
      expect(h.issues).toEqual([]);
    }
  });

  test("doesn't win over a different source", () => {
    const h = house(legacy("200000", "2026-01-01"), legacy("180000", "2026-03-01"), { source: "Partner Feed" });
    expect(issues(h)).toEqual(["rows-disagree person list_price"]);
    expect(states(h, "list_price")).toEqual(["older", "disagrees", "disagrees"]);
    expect(h.fields.list_price.hint?.mostCommon).toBeNull();
  });

  test("is skipped when it is clearly wrong, so the last usable price counts", () => {
    const h = house(legacy("200000", "2026-01-01"), legacy("12", "2026-03-01"));
    expect(h.fields.list_price).toMatchObject({ status: "filled", picked: { value: 200000 } });
  });

  test.each([
    ["the dates are the same", "2026-01-01"],
    ["one has no date", ""],
  ])("can't be told apart when %s, so a person decides", (_why, date) => {
    expect(issues(house(legacy("200000", "2026-01-01"), legacy("180000", date)))).toContain(
      "rows-disagree person list_price",
    );
  });

  test("needs a known source", () => {
    const h = house({ ...legacy("200000", "2026-01-01"), source: "" }, { ...legacy("180000", "2026-03-01"), source: "" });
    expect(issues(h)).toContain("rows-disagree person list_price");
  });

  test("only applies to price", () => {
    const h = house({ source: "LEGACY", beds: "3", listed_date: "2026-01-01" }, { source: "LEGACY", beds: "4" });
    expect(issues(h)).toEqual(["rows-disagree person beds"]);
  });
});

test("status, days listed and listing dates are kept with each listing, never picked", () => {
  const h = house(
    { status: "Active", days_listed: "5", listed_date: "2026-01-01" },
    { status: "Pending", days_listed: "40", listed_date: "2026-03-01" },
  );
  expect(h.issues).toEqual([]);
  expect(Object.keys(h.fields)).not.toEqual(expect.arrayContaining(["status"]));
  expect(h.rows.map(({ values: v }) => [v.source, v.list_price, v.listed_date, v.status, v.days_listed])).toEqual([
    ["county_records", 200000, "2026-01-01", "Active", 5],
    ["Partner Feed", 200000, "2026-03-01", "Pending", 40],
  ]);
});

test("the ARV check runs on the values the house ends up with", () => {
  const h = house({ list_price: "15600", arv_estimate: "" }, { list_price: "", arv_estimate: "254000" });
  expect(h.fields.list_price.picked?.value).toBe(15600);
  expect(issues(h)).toEqual(["price-vs-arv person list_price"]);
});

describe("undo", () => {
  test("a house without one row is the same as if that row had never been merged", () => {
    const rows = rowsOf({ zip: "" }, { list_price: "210000" }, {});
    const before = structuredClone(rows);
    buildHouse(rows);
    expect(rows).toEqual(before);
    expect(buildHouse([rows[0], rows[2]])).toEqual(buildHouse([before[0], before[2]]));
    expect(buildHouse([rows[0], rows[2]]).issues).toEqual([]);
  });
});

describe("which rows become one house", () => {
  const merge = (...changes: RawRow[]) => mergeRows(cleanRows(changes));
  const sizes = (result: ReturnType<typeof merge>) => result.houses.map((h) => h.rows.length);

  test("only rows with the same address, unit, city and state", () => {
    const result = merge(
      {},
      { address: "12 OAK STREET" },
      { city: "Houston" },
      { state: "GA", city: "Dallas", zip: "30361" },
      { address: "12 Oak St Unit A" },
      { address: "12 Oak St Apt A" },
      { address: "12 Oak St Unit B" },
    );
    expect(sizes(result)).toEqual([2, 1, 1, 2, 1]);
  });

  test("a missing unit goes to a person", () => {
    const { reviews } = merge({}, { address: "12 Oak St Unit A" }, { address: "14 Elm St", arv_estimate: "310000" });
    expect(reviews.map((r) => [r.kind, r.houses.length])).toEqual([["missing-unit", 2]]);
  });

  test("two valid ZIPs keep the rows apart until a person decides", () => {
    const { houses, reviews } = merge({}, { zip: "75201" }, { zip: "" });
    expect(houses).toHaveLength(3);
    expect(reviews.map((r) => [r.kind, r.houses.length])).toEqual([["zip-conflict", 3]]);
  });

  test("a missing ZIP isn't a conflict", () => {
    expect(sizes(merge({}, { zip: "7523" }))).toEqual([2]);
  });

  test.each([{ address: "Oak St" }, { city: "" }, { state: "" }] as RawRow[])(
    "rows with an incomplete place (%j) are never merged, and a person is asked",
    (change) => {
      const { houses } = merge(change, change);
      expect(houses).toHaveLength(2);
      expect(houses.every((h) => h.issues.some((i) => i.action === "person"))).toBe(true);
    },
  );

  test("rejected rows don't become houses but are still listed", () => {
    const { houses, rejected } = merge({ address: "" }, {});
    expect([houses.length, rejected.length]).toEqual([1, 1]);
  });

  test("identical details at a different address are labeled, not merged", () => {
    const { houses, reviews } = merge({}, { address: "99 Elm St" }, { address: "7 Ash St", arv_estimate: "310000" });
    expect(houses).toHaveLength(3);
    expect(reviews).toHaveLength(1);
    expect(reviews[0]).toMatchObject({ kind: "look-alike", reason: "Identical details, different address" });
    expect(reviews[0].houses.map((h) => h.fields.address.picked?.value)).toEqual(["12 Oak St", "99 Elm St"]);
  });

  test("two units in the same building aren't look-alikes", () => {
    expect(merge({ address: "12 Oak St Unit A" }, { address: "12 Oak St Unit B" }).reviews).toEqual([]);
  });
});

test("the helper row is complete", () => expect(cleanRows([goodRow])[0].findings).toEqual([]));
