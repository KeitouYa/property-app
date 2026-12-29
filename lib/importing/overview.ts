import { getPool } from "../db";
import type { Id } from "./houses";

export interface ImportSummary {
  id: Id;
  fileName: string;
  status: "done" | "failed" | "undone";
  error: string | null;
  importedAt: Date;
  uploadedBy: string | null;
  undoneBy: string | null;
  rows: number;
  /** Houses that have at least one row from this file. */
  houses: number;
  openQuestions: number;
  missingColumns: string[];
  unrecognizedColumns: string[];
}

export interface Overview {
  houses: number;
  openQuestions: number;
  /** The newest 50. */
  imports: ImportSummary[];
}

export async function readOverview(): Promise<Overview> {
  const [totals, imports] = await Promise.all([
    getPool().query<{ houses: number; openQuestions: number }>(
      `SELECT (SELECT count(DISTINCT house_id)::int FROM house_rows) AS houses,
         (SELECT count(*)::int FROM questions WHERE status = 'open') AS "openQuestions"`,
    ),
    getPool().query<ImportSummary>(
      `SELECT i.id, i.file_name AS "fileName", i.status, i.error, i.imported_at AS "importedAt", i.row_count AS rows,
         i.missing_columns AS "missingColumns", i.unrecognized_columns AS "unrecognizedColumns",
         (SELECT actor FROM changes WHERE import_id = i.id AND action = 'import') AS "uploadedBy",
         (SELECT actor FROM changes WHERE import_id = i.id AND action = 'undo' AND row_id IS NULL) AS "undoneBy",
         (SELECT count(DISTINCT hr.house_id)::int FROM source_rows r JOIN house_rows hr ON hr.row_id = r.id
          WHERE r.import_id = i.id) AS houses,
         (SELECT count(*)::int FROM questions WHERE import_id = i.id AND status = 'open') AS "openQuestions"
       FROM imports i ORDER BY i.id DESC LIMIT 50`,
    ),
  ]);
  return { ...totals.rows[0], imports: imports.rows };
}
