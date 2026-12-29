import { readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";
import { readCsv } from "@/lib/importing/read-csv";

const bytes = (text: string) => new TextEncoder().encode(text);

test("reads the messy file without changing any value", () => {
  const rows = readCsv(readFileSync("data/messy-properties.csv"));
  expect(rows).toHaveLength(187);
  expect(rows.some((row) => row.list_price.startsWith("$"))).toBe(true);
});

test("keeps commas, quotes and spaces inside values, and ignores blank lines", () => {
  expect(readCsv(bytes('address,city\r\n"12 ""Oak"" St, Unit A", Dallas \r\n\r\n'))).toEqual([
    { address: '12 "Oak" St, Unit A', city: " Dallas " },
  ]);
});

test("reads a file with more than one kind of line ending", () => {
  expect(readCsv(bytes("address,city\r\n1 Oak St,Dallas\n2 Oak St,Dallas\r\n"))).toHaveLength(2);
});

test("ignores the invisible mark Excel puts at the start, and spaces around column names", () => {
  expect(readCsv(bytes("\uFEFFaddress , city\n1 Oak St,Dallas"))).toEqual([{ address: "1 Oak St", city: "Dallas" }]);
});

describe("columns without a name", () => {
  const oak = { address: "1 Oak St", city: "Dallas" };
  const elm = { address: "2 Elm St", city: "Houston" };
  test.each([
    ["one at the end", "address,city,\n1 Oak St,Dallas,\n2 Elm St,Houston,\n"],
    ["a few at the end", "address,city,,,\n1 Oak St,Dallas,,,\n2 Elm St,Houston,,,\n"],
    ["only spaces in them", "address,city, ,\n1 Oak St,Dallas,  ,\n2 Elm St,Houston,, \n"],
    ["one in the middle", "address,,city\n1 Oak St,,Dallas\n2 Elm St,,Houston\n"],
    ["only in the rows", "address,city\n1 Oak St,Dallas,,\n2 Elm St,Houston,,\n"],
    ["only in some rows, as Excel can save them", "address,city,,\n1 Oak St,Dallas,,\n2 Elm St,Houston\n"],
  ])("are ignored when they are empty: %s", (_what, text) => {
    expect(readCsv(bytes(text))).toEqual([oak, elm]);
  });

  test("get their place as a name when they have values, so nothing is lost", () => {
    expect(readCsv(bytes("address,city,,\n1 Oak St,Dallas,,call first\n2 Elm St,Houston,,\n"))).toEqual([
      { ...oak, "column 4": "call first" }, { ...elm, "column 4": "" },
    ]);
  });
});

describe("a file we can't read safely is stopped with a message", () => {
  test.each([
    ["is empty", bytes(""), "The file is empty"],
    ["has only column names", bytes("address,city,state\n"), "The file has no rows"],
    ["has a row with a value too many", bytes("address,city\n1 Oak St,Dallas\n2 Oak St,Dallas,TX\n"), "Line 3 has 3 values, but there are 2 columns"],
    ["has a row with a value missing", bytes("address,city\n1 Oak St\n"), "Line 2 has 1 value, but there are 2 columns"],
    ["has the same column twice", bytes("address,city,city\n1 Oak St,Dallas,Houston\n"), "more than once: city"],
    ["has an open quote", bytes('address,city\n"1 Oak St,Dallas\n'), "can't be read as a CSV"],
    ["is an Excel workbook", new Uint8Array([0x50, 0x4b, 0x03, 0x04, 0xff, 0xfe, 0x00]), "CSV UTF-8"],
    ["isn't UTF-8", new Uint8Array([...bytes("address,city\n1 Oak St,San Jos"), 0xe9]), "CSV UTF-8"],
    ["has characters that aren't text", bytes("address,city\n1 Oak\0 St,Dallas\n"), "CSV UTF-8"],
  ])("when it %s", (_why, file, message) => {
    expect(() => readCsv(file)).toThrow(message);
  });
});
