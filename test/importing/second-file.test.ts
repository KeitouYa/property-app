import { readFileSync } from "node:fs";
import { afterAll, beforeAll, beforeEach, expect, test } from "vitest";
import { getPool } from "@/lib/db";
import { readReadiness } from "@/lib/reporting/readiness";
import { readReport } from "@/lib/reporting/report";
import { list } from "../review/helpers";
import { createTestTables } from "../test-db";
import { emptyTables, query, uploaded } from "./helpers";

beforeAll(createTestTables);
beforeEach(emptyTables);
afterAll(() => getPool().end());

test("the second file: 16 rows with problems the first one doesn't have", async () => {
  await uploaded(readFileSync("data/messy-properties.csv"), "messy-properties.csv");
  const second = await uploaded(readFileSync("data/second-export.csv"), "second-export.csv");

  expect(await readReport(second)).toMatchObject({
    rows: 16, newHouses: 12, knownHouses: 3, rowsLeftOut: 1, readyBefore: { ready: 68, total: 120 }, unrecognizedColumns: ["notes"],
  });
  expect(await readReadiness()).toMatchObject({ total: 132, ready: 71, decisions: 20, waiting: 23, missing: 41 });
  const NEW = ["4347 Ash Ave", "Hickory Ln", "48 Habersham Way", "2217 Edgefield Ave", "631 Gladstone Ave", "1560 Kimball Ave", "3240 Elm Ct", "910 Birch Ave"];
  const lines = (await list()).map((line) => line.replace(/^\d+ /, ""));
  expect(lines.filter((line) => NEW.some((street) => line.startsWith(`${street}:`)))).toEqual([
    "4347 Ash Ave: Price: $309,000, $322,000 or $341,000",
    'Hickory Ln: Address: "Hickory Ln" isn\'t complete',
    '48 Habersham Way: Price: can\'t read "$1.2M"',
    '2217 Edgefield Ave: Price: can\'t read "call agent"',
    "631 Gladstone Ave: Price $45,000 doesn't fit the ARV of $310,000",
    "1560 Kimball Ave: ZIP 75216 isn't in TN, so one of them is wrong",
    "3240 Elm Ct: Same address, but different ZIPs: 64167, 64111",
    "910 Birch Ave: The unit is missing. It could be Unit 2 or Unit 3",
  ]);

  // Two houses changed without a question: one got its baths, the other a newer price from the same source.
  expect(await query(
    `SELECT h.match_key, v.field, coalesce(v.entered_value, r.clean -> v.field) AS value
     FROM house_values v JOIN houses h ON h.id = v.house_id JOIN source_rows r ON r.id = v.row_id
     WHERE (h.match_key LIKE '7894 juniper%' AND v.field = 'baths') OR (h.match_key LIKE '7262 elm%' AND v.field = 'list_price') ORDER BY 1`,
  )).toEqual([
    { match_key: "7262 elm st||atlanta|ga", field: "list_price", value: 172000 },
    { match_key: "7894 juniper blvd||atlanta|ga", field: "baths", value: 2 },
  ]);
});
