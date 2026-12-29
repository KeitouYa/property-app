import { describe, expect, test } from "vitest";
import { cleanOne, cleanRows, found } from "./helpers";

const dates = (...values: string[]) => values.map((listed_date) => ({ listed_date }));
const FIVE_DAY_FIRST = ["13-01-2026", "14-01-2026", "15-01-2026", "16-01-2026", "17-01-2026"];
const FIVE_MONTH_FIRST = ["1/13/2026", "1/14/2026", "1/15/2026", "1/16/2026", "1/17/2026"];

describe("dates that can only be read one way", () => {
  test("YYYY-MM-DD is left alone", () => {
    expect(cleanOne({ listed_date: "2026-06-01" }).findings).toEqual([]);
  });

  test.each([
    ["2026/06/01", "2026-06-01"],
    ["25-06-2026", "2026-06-25"],
    ["6/25/2026", "2026-06-25"],
    ["05-05-2026", "2026-05-05"],
  ])("%s becomes %s", (listed_date, expected) => {
    const row = cleanOne({ listed_date });
    expect(row.values.listed_date).toBe(expected);
    expect(found(row)).toEqual(["date-format fix listed_date"]);
  });
});

describe("dates with an unclear day and month", () => {
  test("follow the file's pattern, are marked inferred and keep the original", () => {
    const row = cleanRows(dates(...FIVE_DAY_FIRST, "11-08-2026")).at(-1)!;
    expect(row.values.listed_date).toBe("2026-08-11");
    expect(row.findings).toEqual([
      {
        rule: "date-inferred",
        action: "fix",
        field: "listed_date",
        oldValue: "11-08-2026",
        newValue: "2026-08-11",
        reason: expect.stringContaining("5 of 5"),
        inferred: true,
      },
    ]);
  });

  test("dashes and slashes are learned separately", () => {
    const rows = cleanRows(dates(...FIVE_DAY_FIRST, ...FIVE_MONTH_FIRST, "03-04-2026", "3/4/2026"));
    expect(rows.slice(-2).map((r) => r.values.listed_date)).toEqual(["2026-04-03", "2026-03-04"]);
  });

  test("the pattern comes from the file, so dashes can be month-first in another file", () => {
    const monthFirst = FIVE_MONTH_FIRST.map((d) => d.replaceAll("/", "-"));
    expect(cleanRows(dates(...monthFirst, "03-04-2026")).at(-1)!.values.listed_date).toBe("2026-03-04");
  });

  test.each([
    ["one clear date disagrees", [...FIVE_DAY_FIRST, "01-25-2026"]],
    ["there are only 4 clear dates", FIVE_DAY_FIRST.slice(1)],
    ["the only pattern is for slashes", FIVE_MONTH_FIRST],
    ["there are no clear dates", []],
  ])("are flagged, not converted, when %s", (_reason, others) => {
    const row = cleanRows(dates(...others, "11-08-2026")).at(-1)!;
    expect(row.values.listed_date).toBeNull();
    expect(found(row)).toEqual(["date-unclear flag listed_date"]);
    expect(row.findings[0].oldValue).toBe("11-08-2026");
  });
});

test.each(["31-02-2026", "2026-13-01", "soon", "1/2/26"])("%s can't be read and is flagged", (listed_date) => {
  const row = cleanOne({ listed_date });
  expect(row.values.listed_date).toBeNull();
  expect(found(row)).toEqual(["date-unreadable flag listed_date"]);
});

describe("a date after the import date", () => {
  test.each(["2062-01-05", "2026-12-30", "12/30/2026"])("%s counts as missing, is flagged and keeps the original", (listed_date) => {
    const row = cleanOne({ listed_date });
    expect(row.values.listed_date).toBeNull();
    expect(found(row)).toEqual(["date-future flag listed_date"]);
    expect(row.findings[0].oldValue).toBe(listed_date);
  });

  test("isn't used when the file's pattern leads to one", () => {
    const row = cleanRows(dates(...FIVE_DAY_FIRST, "03-04-2062")).at(-1)!;
    expect(row.values.listed_date).toBeNull();
    expect(found(row)).toEqual(["date-future flag listed_date"]);
  });

  test("the import date itself is fine", () => {
    expect(cleanOne({ listed_date: "2026-12-29", days_listed: "0" }).findings).toEqual([]);
  });
});

test("a blank date needs info", () => {
  expect(found(cleanOne({ listed_date: "" }))).toEqual(["value-missing flag listed_date"]);
});

describe("days listed", () => {
  test("is flagged when it is longer than the time since the listing date", () => {
    const row = cleanOne({ listed_date: "2026-12-19", days_listed: "11" });
    expect(row.values).toMatchObject({ listed_date: "2026-12-19", days_listed: 11 });
    expect(found(row)).toEqual(["days-listed-conflict flag days_listed"]);
  });

  test("passes when it is exactly the time since the listing date", () => {
    expect(cleanOne({ listed_date: "2026-12-19", days_listed: "10" }).findings).toEqual([]);
  });
});
