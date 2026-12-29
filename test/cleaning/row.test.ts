import { describe, expect, test } from "vitest";
import { houseKey } from "@/lib/cleaning/address";
import { cleanOne, found } from "./helpers";

test("a good row is left alone", () => {
  const row = cleanOne({});
  expect(row.findings).toEqual([]);
  expect(row.values).toMatchObject({ address: "12 Oak St", unit: null, zip: "75236", list_price: 200000 });
});

test("every change records the field, old value, new value and reason", () => {
  expect(cleanOne({ city: "Ft Worth" }).findings).toEqual([
    {
      rule: "city-alias",
      action: "fix",
      field: "city",
      oldValue: "Ft Worth",
      newValue: "Fort Worth",
      reason: expect.stringContaining("Fort Worth"),
    },
  ]);
});

describe("city and state", () => {
  test.each([
    ["DALLAS", "TX", "Dallas", ["city-format fix city"]],
    [" Kansas  City ", "MO", "Kansas City", ["city-format fix city"]],
    ["Kansas Cty", "MO", "Kansas City", ["city-alias fix city"]],
    ["FT. WORTH", "TX", "Fort Worth", ["city-alias fix city"]],
  ])("%s, %s becomes %s", (city, state, expected, findings) => {
    const row = cleanOne({ city, state, zip: state === "MO" ? "64148" : "75236" });
    expect(row.values.city).toBe(expected);
    expect(found(row)).toEqual(findings);
  });

  test("an alias only applies in its own state", () => {
    const row = cleanOne({ city: "Ft Worth", state: "GA", zip: "30361" });
    expect(row.values.city).toBe("Ft Worth");
    expect(found(row)).toEqual(["value-unknown flag city"]);
  });

  test("an unknown city is flagged and kept, not sent to a person", () => {
    const row = cleanOne({ city: "Austin" });
    expect(row.values.city).toBe("Austin");
    expect(found(row)).toEqual(["value-unknown flag city"]);
  });

  test.each(["", "  ", "N/A"])("a missing city (%j) goes to a person", (city) => {
    const row = cleanOne({ city });
    expect(row.values.city).toBeNull();
    expect(found(row)).toEqual(["place-missing person city"]);
  });

  test("a missing state goes to a person", () => {
    const row = cleanOne({ state: "" });
    expect(row.values.state).toBeNull();
    expect(found(row)).toEqual(["place-missing person state"]);
  });

  test.each(["tx", "Texas"])("state %s becomes TX", (state) => {
    const row = cleanOne({ state });
    expect(row.values.state).toBe("TX");
    expect(found(row)).toEqual(["state-format fix state"]);
  });

  test("a state that doesn't exist goes to a person", () => {
    const row = cleanOne({ state: "ZZ" });
    expect(row.values.state).toBeNull();
    expect(found(row)).toEqual(["state-unknown person state"]);
  });
});

describe("address", () => {
  test.each([
    ["12 OAK ST", "12 Oak St", null],
    ["12 oak st", "12 Oak St", null],
    ["12  Oak St.", "12 Oak St", null],
    ["12 Oak Street", "12 Oak St", null],
    ["12 Oak Road", "12 Oak Rd", null],
    ["12 North Oak St", "12 N Oak St", null],
    ["12 N. Oak St", "12 N Oak St", null],
    ["12 NW OAK ST", "12 NW Oak St", null],
    ["12 Oak St Southwest", "12 Oak St SW", null],
    ["12 1ST AVE", "12 1st Ave", null],
    ["12 Oak St Unit A", "12 Oak St", "A"],
    ["12 Oak St, Apt a", "12 Oak St", "A"],
    ["12 Oak St #A", "12 Oak St", "A"],
    ["12 Oak St Apt. # 4", "12 Oak St", "4"],
    ["12 Oak Street Apartment 4B", "12 Oak St", "4B"],
  ])("%s becomes %s, unit %s", (address, street, unit) => {
    const { values } = cleanOne({ address });
    expect(values.address).toBe(street);
    expect(values.unit).toBe(unit);
  });

  test.each(["12 North St", "12 Court St", "12 St Charles Ave", "12 Unity Ln", "12 Suite St"])("%s is not changed", (address) => {
    const row = cleanOne({ address });
    expect(row.values.address).toBe(address);
    expect(row.findings).toEqual([]);
  });

  test("two fixes to one address are logged as a chain, from the original value to the final one", () => {
    const [first, second, ...rest] = cleanOne({ address: "12 OAK STREET" }).findings;
    expect(rest).toEqual([]);
    expect([first.oldValue, first.newValue]).toEqual(["12 OAK STREET", "12 Oak Street"]);
    expect([second.oldValue, second.newValue]).toEqual(["12 Oak Street", "12 Oak St"]);
  });

  test("moving a unit is logged on both fields", () => {
    expect(found(cleanOne({ address: "12 Oak St Unit A" }))).toEqual([
      "address-unit fix address",
      "address-unit fix unit",
    ]);
  });

  test.each(["Oak St", "1st Ave", "One Main St", "12"])("%s has no house number or no street, so a person checks it", (address) => {
    const row = cleanOne({ address });
    expect(row.values.address).toBe(address);
    expect(found(row)).toEqual(["address-incomplete person address"]);
  });

  test.each(["12A Oak St", "12-14 Oak St", "12 1st Ave"])("%s has a house number", (address) => {
    expect(cleanOne({ address }).findings).toEqual([]);
  });

  test("no street address rejects the row", () => {
    const row = cleanOne({ address: " " });
    expect(row.outcome).toBe("reject");
    expect(found(row)).toEqual(["address-missing reject address"]);
  });
});

describe("house key", () => {
  const key = (change: Record<string, string>) => houseKey(cleanOne(change).values);

  test("capitals don't matter", () => {
    expect(key({ address: "12 MCKINLEY AVE" })).toBe(key({ address: "12 McKinley Ave" }));
    expect(key({ city: "MCKINNEY" })).toBe(key({ city: "McKinney" }));
  });

  test("street, unit, city and state all count", () => {
    const keys = [
      key({}),
      key({ address: "14 Oak St" }),
      key({ address: "12 Oak St Unit A" }),
      key({ address: "12 Oak St Unit B" }),
      key({ city: "Houston" }),
      key({ state: "GA", zip: "30361" }),
    ];
    expect(new Set(keys).size).toBe(keys.length);
  });

  test.each<Record<string, string>>([{ address: "Oak St" }, { address: "" }, { city: "" }, { state: "" }])(
    "is null for %j, so the row can never be merged automatically",
    (change) => expect(key(change)).toBeNull(),
  );
});

describe("ZIP", () => {
  test("extra digits are dropped", () => {
    const row = cleanOne({ zip: "75236-9363" });
    expect(row.values.zip).toBe("75236");
    expect(found(row)).toEqual(["zip-plus4 fix zip"]);
  });

  test.each(["", "7523", "752361", "ABCDE"])("%j counts as missing", (zip) => {
    const row = cleanOne({ zip });
    expect(row.values.zip).toBeNull();
    expect(found(row)).toEqual(["value-missing flag zip"]);
    expect(row.findings[0].reason).toContain("Needs info: ZIP");
  });

  test("a ZIP from another state goes to a person and both values are kept", () => {
    const row = cleanOne({ zip: "30361" });
    expect(row.values).toMatchObject({ zip: "30361", state: "TX" });
    expect(found(row)).toEqual(["zip-state-mismatch person zip"]);
  });
});

describe("numbers", () => {
  test.each([
    ["list_price", "$144,000.0", 144000],
    ["list_price", " $144000 ", 144000],
    ["sqft", "2,630 sqft", 2630],
    ["sqft", "2630 SQ FT", 2630],
    ["lot_sqft", "5,000", 5000],
  ] as const)("%s %j becomes %d", (field, text, expected) => {
    const row = cleanOne({ [field]: text });
    expect(row.values[field]).toBe(expected);
    expect(found(row)).toEqual([`number-format fix ${field}`]);
  });

  test("a plain number written with decimals is not a change", () => {
    const row = cleanOne({ list_price: "144000.0", baths: "1.5" });
    expect(row.values).toMatchObject({ list_price: 144000, baths: 1.5 });
    expect(row.findings).toEqual([]);
  });

  test.each(["beds", "baths", "sqft", "list_price", "year_built"] as const)("a blank %s needs info", (field) => {
    const row = cleanOne({ [field]: "" });
    expect(row.values[field]).toBeNull();
    expect(found(row)).toEqual([`value-missing flag ${field}`]);
    expect(row.findings[0].reason).toContain("Needs info");
  });

  test.each([
    ["list_price", "call agent"],
    ["list_price", "144,00"],
    ["list_price", "-5"],
    ["list_price", "$1.2M"],
    ["list_price", "250k"],
    ["sqft", "about 1500"],
  ] as const)("%s %j is not guessed, it goes to a person", (field, text) => {
    const row = cleanOne({ [field]: text });
    expect(row.values[field]).toBeNull();
    expect(found(row)).toEqual([`number-unreadable person ${field}`]);
  });

  test("other unreadable numbers are only flagged", () => {
    const row = cleanOne({ beds: "three" });
    expect(row.values.beds).toBeNull();
    expect(found(row)).toEqual(["number-unreadable flag beds"]);
  });
});

describe("limits", () => {
  test.each([
    ["list_price", "9999.99"],
    ["list_price", "5000001"],
    ["sqft", "299"],
    ["sqft", "10001"],
  ] as const)("%s %s is outside the limit: emptied and sent to a person", (field, text) => {
    const row = cleanOne({ [field]: text });
    expect(row.values[field]).toBeNull();
    expect(found(row)).toEqual([`outside-limit person ${field}`]);
  });

  test.each([
    ["10000", "20000"],
    ["5000000", "6000000"],
  ])("price %s is exactly on the limit and passes", (list_price, arv_estimate) => {
    expect(cleanOne({ list_price, arv_estimate }).findings).toEqual([]);
  });

  test.each(["300", "10000"])("sqft %s is exactly on the limit and passes", (sqft) => {
    expect(cleanOne({ sqft }).findings).toEqual([]);
  });

  test.each([
    ["beds", "50"],
    ["baths", "21"],
    ["year_built", "3020"],
    ["year_built", "1699"],
    ["year_built", "2028"],
  ] as const)("%s %s is outside the limit: emptied and flagged", (field, text) => {
    const row = cleanOne({ [field]: text });
    expect(row.values[field]).toBeNull();
    expect(found(row)).toEqual([`outside-limit flag ${field}`]);
  });

  test.each([
    ["beds", "0"],
    ["beds", "20"],
    ["year_built", "1700"],
    ["year_built", "2027"],
  ] as const)("%s %s is allowed", (field, text) => {
    expect(cleanOne({ [field]: text }).findings).toEqual([]);
  });

  test.each(["15600", "1560000"])("price %s doesn't fit the ARV: price kept, person checks both", (list_price) => {
    const row = cleanOne({ list_price, arv_estimate: "254000" });
    expect(row.values).toMatchObject({ list_price: Number(list_price), arv_estimate: 254000 });
    expect(found(row)).toEqual(["price-vs-arv person list_price"]);
    expect(row.findings[0].reason).toContain("ARV");
  });

  test.each(["50000", "375000"])("price %s is exactly on the ARV limit and passes", (list_price) => {
    expect(cleanOne({ list_price, arv_estimate: "250000" }).findings).toEqual([]);
  });

  test("the log shows both steps when a formatted price is outside the limit", () => {
    const steps = cleanOne({ list_price: "$12.0" }).findings.map((f) => [f.rule, f.oldValue, f.newValue]);
    expect(steps).toEqual([
      ["number-format", "$12.0", 12],
      ["outside-limit", "12", null],
    ]);
  });

  test("a price outside the limit isn't reported a second time against ARV", () => {
    expect(found(cleanOne({ list_price: "12" }))).toEqual(["outside-limit person list_price"]);
  });
});

describe("source, type and status", () => {
  test.each([
    ["source", "Zillow export"],
    ["property_type", "Castle"],
    ["status", "Sold"],
  ] as const)("an unknown %s is flagged and kept", (field, text) => {
    const row = cleanOne({ [field]: text });
    expect(row.values[field]).toBe(text);
    expect(found(row)).toEqual([`value-unknown flag ${field}`]);
  });

  test.each([
    ["County Records", "county_records"],
    ["Legacy System", "LEGACY"],
  ])("source %s is the same as %s", (source, expected) => {
    const row = cleanOne({ source });
    expect(row.values.source).toBe(expected);
    expect(found(row)).toEqual(["text-format fix source"]);
  });

  test("known values get their standard spelling", () => {
    const row = cleanOne({ property_type: "SINGLE FAMILY", source: "legacy" });
    expect(row.values).toMatchObject({ property_type: "Single Family", source: "LEGACY" });
    expect(found(row).sort()).toEqual(["text-format fix property_type", "text-format fix source"]);
  });
});

test("the outcome is the most serious action on the row", () => {
  expect(cleanOne({}).outcome).toBe("ok");
  expect(cleanOne({ city: "DALLAS" }).outcome).toBe("ok");
  expect(cleanOne({ city: "DALLAS", beds: "" }).outcome).toBe("flag");
  expect(cleanOne({ beds: "", list_price: "12" }).outcome).toBe("person");
  expect(cleanOne({ address: "", list_price: "12" }).outcome).toBe("reject");
});
