import { describe, expect, test } from "vitest";
import type { Finding } from "@/lib/cleaning/types";
import { countProblems, type HouseInFile } from "@/lib/reporting/problems";

type Found = HouseInFile["findings"][number];
const found = (rule: Finding["rule"], action: Finding["action"], field: Found["field"], emptied = true): Found => ({
  rule, action, field, emptied,
});
let nextId = 1;
const house = (change: Partial<HouseInFile>): HouseInFile => ({
  houseId: String(nextId++), findings: [], merged: false, emptyFields: [], openQuestions: [], questionsFromFile: [], ...change,
});
/** Short form: ["label before after"]. */
const short = (...houses: HouseInFile[]) => countProblems(houses).map((p) => `${p.label}: ${p.before} -> ${p.after}`);

test("a house counts once, however many of its rows have the problem", () => {
  const missing = found("value-missing", "flag", "zip");
  expect(short(house({ findings: [missing, missing, missing], emptyFields: ["zip"] }))).toEqual(["ZIP missing: 1 -> 1"]);
});

test("a missing value filled from another row is no longer open", () => {
  const zip = found("value-missing", "flag", "zip");
  expect(short(house({ findings: [zip] }), house({ findings: [zip], emptyFields: ["zip"] }))).toEqual(["ZIP missing: 2 -> 1"]);
});

test("merged houses and formatting are fixed", () => {
  const findings = [
    found("city-format", "fix", "city", false),
    found("city-alias", "fix", "city", false),
    found("date-format", "fix", "listed_date", false),
    found("date-inferred", "fix", "listed_date", false),
  ];
  expect(countProblems([house({ findings, merged: true })]).map(({ label, after, outcome }) => [label, after, outcome])).toEqual([
    ["Same house more than once", 0, "Merged"],
    ["City name", 0, "Fixed"],
    ["Date format", 0, "Fixed"],
    ["Unclear day and month", 0, "Inferred from the file's pattern"],
  ]);
});

describe("prices that disagree", () => {
  const question = { rule: "rows-disagree", field: "list_price" };

  test("are the same before and after until somebody decides", () => {
    const waiting = () => house({ openQuestions: [question], questionsFromFile: [question] });
    expect(countProblems([waiting(), waiting(), waiting()])).toEqual([
      { label: "Price: rows disagree", before: 3, after: 3, outcome: "Waiting for a person", group: "waiting" },
    ]);
  });

  test("still count as a problem of this file after they are solved", () => {
    expect(short(house({ questionsFromFile: [question] }))).toEqual(["Price: rows disagree: 1 -> 0"]);
  });

  test("don't count against a file that didn't bring them", () => {
    expect(short(house({ openQuestions: [question] }))).toEqual([]);
  });
});

test("a wrong price is open only while there is a question about it", () => {
  const wrong = found("outside-limit", "person", "list_price");
  const question = { rule: "outside-limit", field: "list_price" };
  expect(short(house({ findings: [wrong] }), house({ findings: [wrong], emptyFields: ["list_price"], openQuestions: [question] }))).toEqual([
    "Price clearly wrong: 2 -> 1",
  ]);
});

test("a wrong price that a person left empty still needs info", () => {
  const findings = [found("outside-limit", "person", "list_price")];
  const openQuestions = [{ rule: "outside-limit", field: "list_price" }];
  const leftEmpty = house({ findings, emptyFields: ["list_price"] });
  const outcomes = (...houses: HouseInFile[]) => countProblems(houses).map((p) => [p.before, p.after, p.outcome]);
  expect(outcomes(leftEmpty)).toEqual([[1, 1, "Needs info"]]);
  expect(outcomes(leftEmpty, house({ findings }))).toEqual([[2, 1, "Some solved. The rest: needs info"]]);
  expect(outcomes(leftEmpty, house({ findings, openQuestions }))).toEqual([[2, 2, "Waiting for a person or needs info"]]);
});

test("two houses that a person merged count as two before and one after", () => {
  const findings = [found("value-missing", "flag", "zip")];
  const merged = { houseId: "same", findings, emptyFields: ["zip"] };
  expect(short(house(merged), house(merged))).toEqual(["ZIP missing: 2 -> 1"]);
});

test("a house with one missing and one wrong sqft is only open as wrong", () => {
  const findings = [found("value-missing", "flag", "sqft"), found("outside-limit", "person", "sqft")];
  const openQuestions = [{ rule: "outside-limit", field: "sqft" }];
  expect(short(house({ findings, emptyFields: ["sqft"], openQuestions }))).toEqual([
    "Sqft missing: 1 -> 0",
    "Sqft clearly wrong: 1 -> 1",
  ]);
});

test("a problem that is only marked stays the same, because nobody has to act on it", () => {
  const days = found("days-listed-conflict", "flag", "days_listed", false);
  expect(countProblems([house({ findings: [days] })])).toEqual([
    { label: "Days listed doesn't fit the date", before: 1, after: 1, outcome: "Kept and marked", group: "marked" },
  ]);
});

test("a value we can't read isn't called wrong", () => {
  const question = { rule: "number-unreadable", field: "list_price" };
  const unreadable = house({ findings: [found("number-unreadable", "person", "list_price")], emptyFields: ["list_price"], openQuestions: [question] });
  expect(countProblems([unreadable])).toMatchObject([{ label: "Price can't be read", before: 1, after: 1, group: "waiting" }]);
});

test("says what a person has to do about each problem", () => {
  const open = [{ rule: "outside-limit", field: "list_price" }];
  const findings = [
    found("value-missing", "flag", "zip"),
    found("value-missing", "flag", "beds"),
    found("outside-limit", "person", "list_price"),
    found("days-listed-conflict", "flag", "days_listed", false),
    found("city-format", "fix", "city", false),
  ];
  const groups = (...houses: HouseInFile[]) => Object.fromEntries(countProblems(houses).map((p) => [p.label, p.group]));
  expect(groups(house({ findings, emptyFields: ["zip", "list_price"], openQuestions: open }))).toEqual({
    "ZIP missing": "missing", // no other row has it
    "Beds missing": "done", // another row has it
    "Price clearly wrong": "waiting",
    "Days listed doesn't fit the date": "marked",
    "City name": "done",
  });
  // Someone left the price empty, so nobody can do anything here any more.
  expect(groups(house({ findings, emptyFields: ["zip", "list_price"] }))).toMatchObject({ "Price clearly wrong": "missing" });
});
