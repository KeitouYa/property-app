import { getPool } from "../db";
import type { ReadyCount } from "../reporting/readiness";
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
  /** How many of those are waiting for a person, counted like on the home page. */
  waiting: number;
  /** Open look-alike questions about at least one of those houses. */
  lookAlikeSets: number;
  missingColumns: string[];
  unrecognizedColumns: string[];
  /** All our houses right after this import. null for imports from before this was saved. */
  readyAfter: ReadyCount | null;
}

/** The newest 50 imports, or only the one with this id. */
export async function readImports(id?: Id): Promise<ImportSummary[]> {
  // Compared as text, so an id that isn't a number is simply not found.
  const { rows } = await getPool().query<ImportSummary>(
    `SELECT i.id, i.file_name AS "fileName", i.status, i.error, i.imported_at AS "importedAt", i.row_count AS rows,
       i.missing_columns AS "missingColumns", i.unrecognized_columns AS "unrecognizedColumns",
       CASE WHEN i.ready_houses IS NOT NULL
         THEN jsonb_build_object('ready', i.ready_houses, 'total', i.total_houses) END AS "readyAfter",
       (SELECT actor FROM changes WHERE import_id = i.id AND action = 'import') AS "uploadedBy",
       (SELECT actor FROM changes WHERE import_id = i.id AND action = 'undo' AND row_id IS NULL) AS "undoneBy",
       h.houses, h.waiting, h."lookAlikeSets"
     FROM imports i
     CROSS JOIN LATERAL (
       SELECT count(DISTINCT hr.house_id)::int AS houses,
         (count(DISTINCT hr.house_id) FILTER (WHERE q.kind <> 'look-alike'))::int AS waiting,
         (count(DISTINCT q.id) FILTER (WHERE q.kind = 'look-alike'))::int AS "lookAlikeSets"
       FROM source_rows r JOIN house_rows hr ON hr.row_id = r.id
       LEFT JOIN question_houses qh ON qh.house_id = hr.house_id
       LEFT JOIN questions q ON q.id = qh.question_id AND q.status = 'open'
       WHERE r.import_id = i.id
     ) h
     WHERE $1::text IS NULL OR i.id::text = $1 ORDER BY i.id DESC LIMIT 50`,
    [id ?? null],
  );
  return rows;
}
