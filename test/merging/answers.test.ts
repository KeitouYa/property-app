import { describe, expect, test } from "vitest";
import type { CleanRow, RawRow } from "@/lib/cleaning/types";
import { type Answer, buildHouse } from "@/lib/merging/house";
import { cleanRows } from "../cleaning/helpers";

const SOURCES = ["LEGACY", "county_records", "Partner Feed", "manual entry"];
const rowsOf = (...changes: RawRow[]) => cleanRows(changes.map((change, i) => ({ source: SOURCES[i], ...change })));
const answer = (change: Partial<Answer>): Answer => ({
  field: "list_price", how: "pick", value: 341000, seen: [322000, 341000], by: "Claire", ...change,
});
const withAnswers = (rows: CleanRow[], ...answers: Answer[]) => buildHouse(rows, {}, { answers });
const issues = (house: ReturnType<typeof buildHouse>) => house.issues.map((i) => `${i.rule} ${i.action} ${i.field}`);

const LOW = { list_price: "322000", arv_estimate: "420000" };
const HIGH = { list_price: "341000", arv_estimate: "420000" };

describe("a person's answer", () => {
  test("picks one of the values, and says who chose it", () => {
    const house = withAnswers(rowsOf(LOW, HIGH), answer({}));
    expect(house.fields.list_price).toMatchObject({ status: "person", value: 341000, reason: "Chosen by Claire" });
    expect(house.fields.list_price.values.map((v) => v.state)).toEqual(["disagrees", "picked"]);
    expect(issues(house)).toEqual([]);
  });

  test("types a value no row has", () => {
    const house = withAnswers(rowsOf({ list_price: "12" }), answer({ how: "type", value: 210000, seen: [] }));
    expect(house.fields.list_price).toMatchObject({ status: "person", value: 210000, picked: null, reason: "Typed by Claire" });
    expect(issues(house)).toEqual([]);
  });

  test("leaves it empty, so the house needs info but nobody is asked again", () => {
    const house = withAnswers(rowsOf({ list_price: "12" }), answer({ how: "empty", value: null, seen: [] }));
    expect(house.fields.list_price).toMatchObject({ status: "empty", value: null, reason: "Left empty by Claire" });
    expect(issues(house)).toEqual(["needs-info flag list_price"]);
  });

  test("settles whether the price fits the ARV", () => {
    const rows = rowsOf({ list_price: "30000" });
    expect(issues(buildHouse(rows))).toEqual(["price-vs-arv person list_price"]);
    expect(issues(withAnswers(rows, answer({ value: 30000, seen: [30000] })))).toEqual([]);
  });
});

describe("a new file after the answer", () => {
  test("with a new price: the answer stays, and the person is asked again", () => {
    const house = withAnswers(rowsOf(LOW, HIGH, { ...LOW, list_price: "318000" }), answer({}));
    expect(house.fields.list_price).toMatchObject({ status: "questioned", value: 341000 });
    expect(house.fields.list_price.reason).toContain("318000");
    expect(issues(house)).toEqual(["rows-disagree person list_price"]);
  });

  test("with a newer price from the same source: still asks, because a person decided", () => {
    const newer = { ...HIGH, source: "county_records", list_price: "318000", listed_date: "2026-11-01" };
    const house = withAnswers(rowsOf(LOW, HIGH, newer), answer({}));
    expect(house.fields.list_price).toMatchObject({ status: "questioned", value: 341000 });
  });

  test.each([
    ["the price they turned down", "322000"],
    ["the price they chose", "341000"],
    ["a clearly wrong price", "12"],
  ])("with %s: nobody is asked again", (_what, list_price) => {
    const house = withAnswers(rowsOf(LOW, HIGH, { ...LOW, list_price }), answer({}));
    expect(house.fields.list_price).toMatchObject({ status: "person", value: 341000 });
    expect(issues(house)).toEqual([]);
  });

  test("with a price, after it was left empty: asks, and doesn't fill it in", () => {
    const empty = answer({ how: "empty", value: null, seen: [] });
    const house = withAnswers(rowsOf({ ...LOW, list_price: "12" }, HIGH), empty);
    expect(house.fields.list_price).toMatchObject({ status: "disagree", value: null });
    expect(issues(house)).toEqual(["rows-disagree person list_price"]);
  });
});

describe("when rows are taken out", () => {
  test("a picked value that no row has any more no longer counts", () => {
    const { fields } = withAnswers(rowsOf(LOW), answer({}));
    expect(fields.list_price).toMatchObject({ status: "agreed", value: 322000 });
    expect(fields.list_price.gone).toHaveLength(1);
  });

  test("a picked value another row also has stays", () => {
    expect(withAnswers(rowsOf(LOW, LOW, HIGH), answer({})).fields.list_price).toMatchObject({ value: 341000, gone: [] });
  });

  test("a typed value stays", () => {
    const typed = answer({ how: "type", value: 330000 });
    expect(withAnswers(rowsOf(LOW), typed).fields.list_price).toMatchObject({ status: "person", value: 330000 });
  });

  test("the answer before it counts again", () => {
    const later = answer({ value: 318000, seen: [322000, 341000, 318000], by: "Sam" });
    expect(withAnswers(rowsOf(LOW, HIGH), answer({}), later).fields.list_price).toMatchObject({
      status: "person", value: 341000, reason: "Chosen by Claire",
    });
  });
});

describe("houses a person merged", () => {
  const [main, other] = rowsOf({ zip: "" }, { address: "99 Elm St", beds: "4" });
  const house = buildHouse([main, other], {}, { mergedRows: new Set([other]) });

  test("keep the address that was chosen, and take a missing ZIP from the other one", () => {
    expect(house.fields.address).toMatchObject({ status: "agreed", value: "12 Oak St" });
    expect(house.fields.address.values[1]).toMatchObject({ state: "other-address", value: "99 Elm St" });
    expect(house.fields.zip).toMatchObject({ status: "filled", value: "75236" });
  });

  test("still ask a person when other values disagree", () => {
    expect(issues(house)).toEqual(["rows-disagree person beds"]);
  });
});
