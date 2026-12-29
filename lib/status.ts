import { getPool } from "./db";

/** Reads the one row in app_status. */
export async function readStatusMessage(): Promise<string> {
  const result = await getPool().query<{ message: string }>(
    "SELECT message FROM app_status WHERE id = 1",
  );
  if (result.rows.length === 0) {
    throw new Error("app_status has no row. Has db/schema.sql been run?");
  }
  return result.rows[0].message;
}
