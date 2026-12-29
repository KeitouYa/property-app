import { createHash } from "node:crypto";
import type { PoolClient } from "pg";
import { cleanFile } from "../cleaning/clean";
import { checkColumns, type ColumnReport } from "../cleaning/columns";
import type { CleanRow } from "../cleaning/types";
import { inTransaction } from "../db";
import { ImportError } from "../import-error";
import { groupRows } from "../merging/merge";
import { countReady, saveReadiness } from "../reporting/readiness";
import {
  type Change,
  createHouses,
  type HouseRows,
  type Id,
  loadHouses,
  matchKey,
  saveChanges,
  type SavedRow,
  updateHouses,
  waitForTurn,
} from "./houses";
import { readCsv } from "./read-csv";

export const UNEXPECTED_ERROR = "Something went wrong. Nothing was saved, so you can try again.";

export interface Upload {
  fileName: string;
  bytes: Uint8Array;
  uploadedBy: string;
  /** YYYY-MM-DD */
  today?: string;
}

export type ImportResult =
  | {
      status: "imported";
      id: Id;
      rows: number;
      newHouses: number;
      /** Houses we already had that got more rows. */
      updatedHouses: number;
      questions: number;
    }
  | { status: "already-imported"; fileName: string; importedAt: string };

/**
 * Cleans a file and saves its rows, houses, questions and history in one transaction.
 * Throws an ImportError if the file can't be used.
 */
export async function importFile(upload: Upload): Promise<ImportResult> {
  const { bytes, today = new Date().toISOString().slice(0, 10) } = upload;
  const fileHash = createHash("sha256").update(bytes).digest("hex");
  let columns: ColumnReport | undefined;
  try {
    const raw = readCsv(bytes);
    columns = checkColumns(Object.keys(raw[0]));
    const rows = cleanFile(raw, today);
    return await inTransaction((client) => save(client, upload, fileHash, columns!, rows));
  } catch (error) {
    const message = error instanceof ImportError ? error.message : UNEXPECTED_ERROR;
    // The import history shows failed files too. If even this can't be saved, the first error matters more.
    await saveFailure(upload, fileHash, columns, message).catch((second) =>
      console.error("Could not record a failed import", second),
    );
    throw error;
  }
}

async function save(
  client: PoolClient,
  { fileName, uploadedBy }: Upload,
  fileHash: string,
  columns: ColumnReport,
  rows: CleanRow[],
): Promise<ImportResult> {
  await waitForTurn(client);
  const earlier = await client.query<{ file_name: string; imported_at: Date }>(
    "SELECT file_name, imported_at FROM imports WHERE file_hash = $1 AND status = 'done'",
    [fileHash],
  );
  if (earlier.rows[0]) {
    const { file_name, imported_at } = earlier.rows[0];
    return { status: "already-imported", fileName: file_name, importedAt: imported_at.toISOString() };
  }

  const before = await loadHouses(client);
  const readyBefore = await countReady(client);
  const importId = await insertImport(client, { fileName, fileHash, columns, status: "done", rowCount: rows.length });
  const saved = await saveRows(client, importId, rows);

  const accepted = saved.filter((row) => row.outcome !== "reject");
  const known = before.groups;
  const grouped = groupRows(
    accepted,
    known.map((group) => group.rows),
    known.map((group) => ({ key: matchKey(group), mergedAs: group.houseId })),
  );
  const newIds = await createHouses(client, grouped.slice(known.length));
  const groups: HouseRows[] = grouped.map((rows, i) => {
    const id = known[i]?.id ?? newIds[i - known.length];
    return { id, houseId: known[i]?.houseId ?? id, rows, answers: known[i]?.answers ?? [] };
  });
  const added = groups.map((group, i) => ({ ...group, rows: group.rows.slice(known[i]?.rows.length ?? 0) }));
  const links = added.flatMap(({ id, houseId, rows }) =>
    rows.map((row) => ({ row_id: row.id, house_id: houseId, merged_from: id === houseId ? null : id })),
  );
  await client.query(
    `INSERT INTO house_rows (row_id, house_id, merged_from)
     SELECT row_id, house_id, merged_from
     FROM jsonb_to_recordset($1) AS l (row_id bigint, house_id bigint, merged_from bigint)`,
    [JSON.stringify(links)],
  );

  const merges: Change[] = groups.flatMap((group) =>
    group.rows.slice(1).map((row) => ({
      actorType: "rule",
      actor: "same-house",
      action: "merge",
      rowId: row.id,
      houseId: group.houseId,
      reason: "Same street address, unit, city and state",
    })),
  );
  const arrived = new Set(saved.map((row) => row.id));
  await saveChanges(client, importId, [
    { actorType: "person", actor: uploadedBy, action: "import", reason: `Uploaded ${fileName}`, oldValue: readyBefore },
    ...saved.flatMap(describeFindings),
    ...merges.filter((merge) => arrived.has(merge.rowId!)),
  ]);

  const changed = new Set(added.filter(({ rows }) => rows.length > 0).map(({ houseId }) => houseId));
  const cause = { importId, actorType: "rule", actor: "house-value", because: "" } as const;
  const { questions } = await updateHouses(client, { ...before, groups }, changed, cause);
  await saveReadiness(client, importId);
  return {
    status: "imported",
    id: importId,
    rows: rows.length,
    newHouses: newIds.length,
    updatedHouses: changed.size - newIds.length,
    questions,
  };
}

async function saveRows(client: PoolClient, importId: Id, rows: CleanRow[]): Promise<SavedRow[]> {
  const lines = rows.map((row, i) => ({ n: i + 1, raw: row.raw, clean: row.values, outcome: row.outcome }));
  const { rows: inserted } = await client.query<{ id: Id; row_number: number }>(
    `INSERT INTO source_rows (import_id, row_number, raw, clean, outcome)
     SELECT $1, n, raw, clean, outcome
     FROM jsonb_to_recordset($2) AS r (n integer, raw jsonb, clean jsonb, outcome text) ORDER BY n
     RETURNING id, row_number`,
    [importId, JSON.stringify(lines)],
  );
  const ids = new Map(inserted.map((row) => [row.row_number, row.id]));
  return rows.map((row, i) => ({ ...row, id: ids.get(i + 1)! }));
}

function describeFindings(row: SavedRow): Change[] {
  return row.findings.map(({ rule, ...finding }) => ({ ...finding, actorType: "rule", actor: rule, rowId: row.id }));
}

interface NewImport {
  fileName: string;
  fileHash: string;
  columns?: ColumnReport;
  status: "done" | "failed";
  rowCount: number;
  error?: string;
}

async function insertImport(client: PoolClient, data: NewImport): Promise<Id> {
  const { rows } = await client.query<{ id: Id }>(
    `INSERT INTO imports (file_name, file_hash, status, error, row_count, missing_columns, unrecognized_columns, app_version)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING id`,
    [
      data.fileName,
      data.fileHash,
      data.status,
      data.error,
      data.rowCount,
      data.columns?.missing ?? [],
      data.columns?.unrecognized ?? [],
      process.env.VERCEL_GIT_COMMIT_SHA ?? "local",
    ],
  );
  return rows[0].id;
}

function saveFailure(upload: Upload, fileHash: string, columns: ColumnReport | undefined, error: string) {
  return inTransaction(async (client) => {
    const { fileName, uploadedBy } = upload;
    const id = await insertImport(client, { fileName, fileHash, columns, status: "failed", rowCount: 0, error });
    const reason = `Uploaded ${fileName}. ${error}`;
    await saveChanges(client, id, [{ actorType: "person", actor: uploadedBy, action: "import", reason }]);
  });
}
