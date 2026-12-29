import { readFileSync } from "node:fs";
import { parse } from "csv-parse/sync";
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "vitest";
import { GET } from "@/app/api/export/route";
import { getPool } from "@/lib/db";
import { EXPORT_COLUMNS } from "@/lib/exporting/houses";
import { readHouseList } from "@/lib/review/house-list";
import { fieldName } from "@/lib/review/text";
import { HOUSE_FIELDS } from "@/lib/merging/house";
import { readReadiness } from "@/lib/reporting/readiness";
import { csv, emptyTables, query, uploaded } from "../importing/helpers";
import { answer, COUNTY, EMPTY, LEGACY, open, pick, theQuestion, type } from "../review/helpers";
import { createTestTables } from "../test-db";

beforeAll(createTestTables);
beforeEach(emptyTables);
afterAll(() => getPool().end());

type Line = Record<(typeof EXPORT_COLUMNS)[number], string>;

/** Downloads the file like a browser and reads it. */
async function download(): Promise<Line[]> {
  const response = await GET(new Request("https://homes.example/api/export"));
  expect(response.status).toBe(200);
  return parse(Buffer.from(await response.arrayBuffer()), { bom: true, columns: true });
}
async function theHouse(): Promise<Line> {
  const lines = await download();
  expect(lines).toHaveLength(1);
  return lines[0];
}

describe("the messy file", () => {
  test("all 120 houses are in it, and what is empty is explained", async () => {
    await uploaded(readFileSync("data/messy-properties.csv"));
    const lines = await download();
    expect(lines).toHaveLength(120);
    expect(new Set(lines.map((line) => line.house_id)).size).toBe(120);

    // The same numbers as on the home page
    const count = (test: (line: Line) => boolean) => lines.filter(test).length;
    expect({
      ready: count((line) => line.readiness === "Ready to use"),
      waiting: count((line) => line.readiness.startsWith("Waiting for a person")),
      missing: count((line) => /missing information/i.test(line.readiness)),
      lookAlikeHouses: count((line) => line.look_alikes !== ""),
    }).toEqual({ ready: 68, waiting: 13, missing: 42, lookAlikeHouses: 119 });
    expect(await readReadiness()).toMatchObject({ ready: 68, waiting: 13, missing: 42, lookAlikeHouses: 119 });

    const saved = await query<{ house_id: string; field: keyof Line; value: string | null; open: boolean }>(
      `SELECT v.house_id, v.field, coalesce(v.entered_value #>> '{}', r.clean ->> v.field) AS value,
         EXISTS (SELECT FROM questions q JOIN question_houses qh ON qh.question_id = q.id
                 WHERE qh.house_id = v.house_id AND q.field = v.field AND q.status = 'open') AS open
       FROM house_values v LEFT JOIN source_rows r ON r.id = v.row_id`,
    );
    expect(saved).toHaveLength(120 * HOUSE_FIELDS.length);
    const byId = new Map(lines.map((line) => [line.house_id, line]));
    for (const { house_id, field, value, open } of saved) {
      const line = byId.get(house_id)!;
      expect(line[field]).toBe(open ? "" : (value ?? ""));
      if (line[field] === "" && field !== "unit") expect(line.still_open).toContain(fieldName(field));
      if (line.readiness === "Ready to use") expect(line.still_open).toBe("");
    }
  });

  test("two prices, a price of $12 and look-alikes", async () => {
    await uploaded(readFileSync("data/messy-properties.csv"));
    const lines = await download();
    const find = (address: string) => lines.find((line) => line.address === address)!;
    expect(find("4347 Ash Ave")).toMatchObject({
      readiness: "Waiting for a person",
      list_price: "",
      still_open: "Price: $322,000 (LEGACY) or $341,000 (county_records)",
    });
    expect(find("234 Poplar St").list_price).toBe("");
    expect(find("234 Poplar St").still_open).toMatch(/^Price: no usable value, only .*12.* \(LEGACY\)\. 12 is outside/);

    const juniper = find("2685 Juniper Ct");
    const sycamore = find("2970 Sycamore Blvd");
    expect(juniper.look_alikes).toContain(`house ${sycamore.house_id} (2970 Sycamore Blvd, Fort Worth TX)`);
    expect(sycamore.look_alikes).toContain(`house ${juniper.house_id} (2685 Juniper Ct, Fort Worth TX)`);
  });
});

describe("a value that is waiting for a person", () => {
  test("is empty until someone answers", async () => {
    await uploaded(csv(LEGACY, COUNTY));
    expect(await theHouse()).toMatchObject({ list_price: "", still_open: "Price: $200,000 (LEGACY) or $210,000 (county_records)" });
    await answer(await theQuestion(), pick(210000));
    expect(await theHouse()).toMatchObject({ readiness: "Ready to use", still_open: "", list_price: "210000", zip: "75236" });
  });

  test("is empty even when we had a value before", async () => {
    await uploaded(csv(LEGACY));
    await uploaded(csv(COUNTY));
    expect(await query("SELECT status FROM house_values WHERE field = 'list_price'")).toEqual([{ status: "questioned" }]);
    expect(await theHouse()).toMatchObject({ list_price: "", still_open: "Price: $200,000 (LEGACY) or $210,000 (county_records)" });
  });

  test("is empty again when a new file questions an answer, and says who typed it", async () => {
    await uploaded(csv({ ...LEGACY, list_price: "12" }));
    await answer(await theQuestion(), type("205000"));
    expect((await theHouse()).list_price).toBe("205000");
    await uploaded(csv(COUNTY));
    const line = await theHouse();
    expect(line.list_price).toBe("");
    expect(line.still_open).toContain("$205,000 (typed by Claire)");
    expect(line.still_open).toContain("$210,000 (county_records)");
  });

  test("a price that doesn't fit the ARV: both are empty, because either can be wrong", async () => {
    await uploaded(csv({ list_price: "30000" }));
    expect(await theHouse()).toMatchObject({
      list_price: "",
      arv_estimate: "",
      still_open: "Price and ARV don't fit together: price $30,000 (manual entry), ARV $300,000 (manual entry)",
    });
  });

  test("a ZIP that isn't in the state: both are empty too", async () => {
    await uploaded(csv({ zip: "30301" }));
    expect(await theHouse()).toMatchObject({
      state: "", zip: "", still_open: "ZIP: 30301 (manual entry). ZIP 30301 isn't in TX, so one of them is wrong",
    });
  });

  test("the house page says the same values aren't decided", async () => {
    await uploaded(csv({ zip: "30301", list_price: "30000" }));
    const line = await theHouse();
    const { houses } = await readHouseList("all", "");
    const undecided = houses[0].waiting.flatMap((question) => question.undecided);
    expect(undecided.sort()).toEqual(["arv_estimate", "list_price", "state", "zip"]);
    expect(undecided.map((field) => line[field])).toEqual(["", "", "", ""]);
  });

  test("two ZIPs at one address: both ZIPs are empty, and each house points to the other", async () => {
    await uploaded(csv({}, { zip: "75201" }));
    const [first, second] = await download();
    expect([first.zip, second.zip]).toEqual(["", ""]);
    expect(first.still_open).toBe(
      `Could be the same house as house ${second.house_id} (12 Oak St, Dallas TX). Same address, but different ZIPs: 75236, 75201`,
    );
  });

  test("a missing unit: the unit we know stays, and each house points to the other", async () => {
    await uploaded(csv({}, { address: "12 Oak St Unit A" }));
    const lines = await download();
    expect(lines.map((line) => [line.unit, line.readiness])).toEqual([
      ["", "Waiting for a person"],
      ["A", "Waiting for a person"],
    ]);
    expect(lines[0].still_open).toContain(`house ${lines[1].house_id} (12 Oak St Unit A, Dallas TX)`);
  });

  test("a missing unit: two different units never point to each other", async () => {
    await uploaded(csv({}, { address: "12 Oak St Unit 2" }, { address: "12 Oak St #3" }));
    const lines = await download();
    expect(lines.map((line) => line.unit)).toEqual(["", "2", "3"]);
    const [none, two, three] = lines.map((line) => line.house_id);
    const pointsTo = lines.map((line) => [...line.still_open.matchAll(/house (\d+)/g)].map((match) => match[1]));
    expect(pointsTo).toEqual([[two, three], [none], [none]]);
  });

  test("a value someone left empty is missing, not waiting", async () => {
    await uploaded(csv({ list_price: "12" }));
    await answer(await theQuestion(), EMPTY);
    expect(await theHouse()).toMatchObject({ readiness: "Missing information", list_price: "", still_open: "Missing: Price" });
  });
});

test("look-alikes are marked but still ready, until someone says they aren't the same", async () => {
  await uploaded(csv({}, { address: "99 Elm St" }));
  const [elm, oak] = await download();
  expect(elm).toMatchObject({ address: "99 Elm St", readiness: "Ready to use", still_open: "", look_alikes: `house ${oak.house_id} (12 Oak St, Dallas TX)` });
  const id = await theQuestion();
  const [keep, other] = (await open(id)).houses;
  await answer(id, { how: "houses", same: [], notSame: [other.id], keep: keep.id });
  expect((await download()).map((line) => line.look_alikes)).toEqual(["", ""]);
});

test("look-alikes: another unit at the same address isn't one, a unit at another address is", async () => {
  await uploaded(csv({ address: "12 Oak St Unit 2" }, { address: "12 Oak St Unit 3" }, { address: "99 Elm St Unit 3" }));
  const alike = new Map((await download()).map((line) => [`${line.address} ${line.unit}`, line.look_alikes.replace(/house \d+ /g, "")]));
  expect(alike.get("12 Oak St 2")).toBe("(99 Elm St Unit 3, Dallas TX)");
  expect(alike.get("12 Oak St 3")).toBe("(99 Elm St Unit 3, Dallas TX)");
  expect(alike.get("99 Elm St 3")).toBe("(12 Oak St Unit 2, Dallas TX); (12 Oak St Unit 3, Dallas TX)");
});

test("each listing keeps its own status and date, newest first, and the house has a link", async () => {
  await uploaded(csv({ source: "LEGACY", status: "Sold" }, { source: "county_records", listed_date: "2026-08-15" }));
  const line = await theHouse();
  expect(line.listings).toBe("county_records: Active, listed 2026-08-15; LEGACY: Sold, listed 2026-06-01");
  expect(line.details).toBe(`https://homes.example/houses/${line.house_id}`);
});

test("a formula in an uploaded file is only text in the download", async () => {
  const formula = "=1+1";
  await uploaded(csv({ address: "=1+1 Oak St Unit =B", city: formula, property_type: formula, status: formula, source: formula, list_price: formula }));
  const [line] = await download();
  for (const [column, text] of Object.entries(line)) expect([column, text]).not.toEqual([column, expect.stringMatching(/(^|[,;])\s*[=+\-@]/)]);
  expect(line.city).toBe("'=1+1");
  expect(line.property_type).toBe("'=1+1");
});

test("without houses there are only column names, and the file has a dated name", async () => {
  const response = await GET(new Request("https://homes.example/api/export"));
  expect(response.headers.get("content-disposition")).toMatch(/^attachment; filename="houses-\d{4}-\d\d-\d\d\.csv"$/);
  expect(response.headers.get("cache-control")).toBe("no-store");
  expect(parse(Buffer.from(await response.arrayBuffer()), { bom: true })).toEqual([[...EXPORT_COLUMNS]]);
});
