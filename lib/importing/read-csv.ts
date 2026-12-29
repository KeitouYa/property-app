import { CsvError, parse } from "csv-parse/sync";
import type { RawRow } from "../cleaning/types";
import { ImportError } from "../import-error";

interface Line {
  record: string[];
  /** `lines` is the line number in the file. */
  info: { lines: number };
}

/** Reads a CSV without changing any value. Throws an ImportError if it can't be read safely. */
export function readCsv(bytes: Uint8Array): RawRow[] {
  let table: Line[];
  try {
    // Files edited in more than one program can have more than one kind of line ending.
    // The number of values per line is checked below, because empty ones at the end don't matter.
    table = parse(decode(bytes), {
      bom: true,
      skip_empty_lines: true,
      record_delimiter: ["\r\n", "\n", "\r"],
      relax_column_count: true,
      info: true,
    }) as unknown as Line[];
  } catch (error) {
    if (!(error instanceof CsvError)) throw error;
    throw new ImportError(`This file can't be read as a CSV: ${error.message}`);
  }

  const [header, ...rows] = table;
  if (!header) throw new ImportError("The file is empty");
  if (rows.length === 0) throw new ImportError("The file has no rows, only column names");

  const columns = nameColumns(header.record, rows.map((row) => row.record));
  // Two columns with one name would silently lose one of them.
  const names = columns.filter((name) => name !== null);
  const repeated = names.filter((name, i) => names.indexOf(name) !== i);
  if (repeated.length > 0) {
    throw new ImportError(`These columns are in the file more than once: ${[...new Set(repeated)].join(", ")}`);
  }
  return rows.map(({ record, info }) => {
    // Excel can leave out empty values at the end of a line, but only a column we ignore can be missing.
    const hasTooMany = record.slice(columns.length).some((value) => value.trim() !== "");
    if (hasTooMany || columns.some((name, i) => name !== null && i >= record.length)) {
      const count = `${record.length} ${record.length === 1 ? "value" : "values"}`;
      throw new ImportError(`Line ${info.lines} has ${count}, but there are ${names.length} columns. Check the commas and quotes in that line`);
    }
    return Object.fromEntries(columns.flatMap((name, i) => (name === null ? [] : [[name, record[i]]])));
  });
}

/** An empty column without a name is null, and we ignore it. With values in it, it gets its place as a name. */
function nameColumns(header: string[], rows: string[][]): (string | null)[] {
  return header.map((name, i) => {
    if (name.trim()) return name.trim();
    return rows.some((row) => (row[i] ?? "").trim() !== "") ? `column ${i + 1}` : null;
  });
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
