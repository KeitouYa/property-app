import { CsvError, parse } from "csv-parse/sync";
import type { RawRow } from "../cleaning/types";
import { ImportError } from "../import-error";

/** Reads a CSV without changing any value. Throws an ImportError if it can't be read safely. */
export function readCsv(bytes: Uint8Array): RawRow[] {
  let table: string[][];
  try {
    // Files edited in more than one program can have more than one kind of line ending.
    table = parse(decode(bytes), { bom: true, skip_empty_lines: true, record_delimiter: ["\r\n", "\n", "\r"] });
  } catch (error) {
    if (!(error instanceof CsvError)) throw error;
    throw new ImportError(`This file can't be read as a CSV: ${error.message}`);
  }

  const [header, ...rows] = table;
  if (!header) throw new ImportError("The file is empty");
  if (rows.length === 0) throw new ImportError("The file has no rows, only column names");

  // Two columns with one name would silently lose one of them.
  const columns = header.map((name) => name.trim());
  const repeated = columns.filter((name, i) => columns.indexOf(name) !== i);
  if (repeated.length > 0) {
    throw new ImportError(`These columns are in the file more than once: ${[...new Set(repeated)].join(", ")}`);
  }
  return rows.map((row) => Object.fromEntries(columns.map((name, i) => [name, row[i]])));
}

function decode(bytes: Uint8Array): string {
  try {
    const text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    if (!text.includes("\0")) return text;
  } catch {
    // Not UTF-8, handled below.
  }
  throw new ImportError('This isn\'t a CSV text file. In Excel, save it as "CSV UTF-8" and try again');
}
