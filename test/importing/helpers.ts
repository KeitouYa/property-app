import type { RawRow } from "@/lib/cleaning/types";
import { getPool } from "@/lib/db";
import { importFile } from "@/lib/importing/import-file";
import { goodRow, IMPORT_DATE } from "../cleaning/helpers";

/** A CSV file with one good row per change. A change can also add a column. */
export function csv(...changes: RawRow[]): Uint8Array {
  const columns = Object.keys(Object.assign({}, goodRow, ...changes));
  const rows = changes.map((change) => columns.map((column) => `"${{ ...goodRow, ...change }[column] ?? ""}"`).join(","));
  return new TextEncoder().encode([columns.join(","), ...rows].join("\n"));
}

export const upload = (bytes: Uint8Array, fileName = "test.csv") =>
  importFile({ fileName, bytes, uploadedBy: "Claire", today: IMPORT_DATE });

/** Uploads a file and returns its id. Fails if it wasn't imported. */
export async function uploaded(bytes: Uint8Array, fileName?: string): Promise<string> {
  const result = await upload(bytes, fileName);
  if (result.status !== "imported") throw new Error(`Expected an import, got ${result.status}`);
  return result.id;
}

export async function query<T = Record<string, unknown>>(sql: string, values: unknown[] = []): Promise<T[]> {
  return (await getPool().query(sql, values)).rows as T[];
}

export async function emptyTables() {
  await query("TRUNCATE imports, source_rows, houses, house_rows, house_values, questions, question_houses, changes");
}

export async function countRows(): Promise<Record<string, number>> {
  const tables = ["source_rows", "houses", "house_rows", "house_values", "questions", "question_houses", "changes"];
  const counts = tables.map((table) => `(SELECT count(*)::int FROM ${table}) AS ${table}`);
  return (await query<Record<string, number>>(`SELECT ${counts.join(", ")}`))[0];
}

/** What the app says is true now, by address instead of by id, so two databases can be compared. */
export async function snapshot() {
  return {
    houses: await query(`
      SELECT h.match_key, count(*)::int AS rows,
        (SELECT jsonb_object_agg(v.field, jsonb_build_array(v.status, r.clean -> v.field))
         FROM house_values v LEFT JOIN source_rows r ON r.id = v.row_id WHERE v.house_id = h.id) AS fields
      FROM houses h JOIN house_rows hr ON hr.house_id = h.id GROUP BY h.id ORDER BY 1, 2`),
    questions: await query(`
      SELECT q.kind, q.field, q.reason, q.hint, array_agg(h.match_key ORDER BY h.match_key) AS houses
      FROM questions q JOIN question_houses qh ON qh.question_id = q.id JOIN houses h ON h.id = qh.house_id
      WHERE q.status = 'open' GROUP BY q.id ORDER BY 1, 2, 3, 5`),
  };
}

/** The price of the only house, how it was chosen, and how many questions are open. */
export async function priceNow() {
  const [row] = await query(`
    SELECT v.status, (r.clean ->> 'list_price')::int AS price,
      (SELECT count(*)::int FROM questions WHERE status = 'open') AS questions
    FROM house_values v LEFT JOIN source_rows r ON r.id = v.row_id WHERE v.field = 'list_price'`);
  return row;
}
