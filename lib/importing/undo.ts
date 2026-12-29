import type { PoolClient } from "pg";
import { inTransaction } from "../db";
import { ImportError } from "../import-error";
import { type Change, type Id, loadHouses, saveChanges, updateHouses, waitForTurn } from "./houses";

/** Takes an import's rows out of the houses. The rows and all history stay. */
export async function undoImport(importId: Id, person: string): Promise<void> {
  await inTransaction((client) => undo(client, importId, person));
}

/** How many answers would no longer count. It really undoes the import, and then takes that back. */
export async function previewUndo(importId: Id): Promise<{ answers: number }> {
  return inTransaction((client) => undo(client, importId, "preview"), "ROLLBACK");
}

async function undo(client: PoolClient, importId: Id, person: string): Promise<{ answers: number }> {
  await waitForTurn(client);
  // Compared as text, so an id that isn't a number is simply not found.
  const undone = await client.query<{ file_name: string }>(
    "UPDATE imports SET status = 'undone' WHERE id::text = $1 AND status = 'done' RETURNING file_name",
    [importId],
  );
  if (!undone.rows[0]) throw new ImportError("This import can't be undone. It may have been undone already");
  const because = `Undid the import of ${undone.rows[0].file_name}. `;

  const before = await loadHouses(client);
  const removed = await client.query<{ row_id: Id; house_id: Id }>(
    `DELETE FROM house_rows hr USING source_rows r
     WHERE r.id = hr.row_id AND r.import_id = $1 RETURNING hr.row_id, hr.house_id`,
    [importId],
  );
  const gone = new Set(removed.rows.map((row) => row.row_id));
  const changes: Change[] = [
    { actorType: "person", actor: person, action: "undo", reason: because.trim() },
    ...removed.rows.map(({ row_id, house_id }) => ({
      actorType: "person" as const,
      actor: person,
      action: "undo",
      rowId: row_id,
      houseId: house_id,
      reason: `${because}The row was taken out of the house`,
    })),
  ];
  await saveChanges(client, importId, changes);

  const groups = before.groups.map((group) => ({ ...group, rows: group.rows.filter((row) => !gone.has(row.id)) }));
  const changed = new Set(removed.rows.map((row) => row.house_id));
  const cause = { importId, actorType: "person", actor: person, because } as const;
  const { dropped } = await updateHouses(client, { ...before, groups }, changed, cause);
  return { answers: dropped };
}
