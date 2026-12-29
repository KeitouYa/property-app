import { attachDatabasePool } from "@vercel/functions";
import { Pool, type PoolClient } from "pg";

let pool: Pool | undefined;

/** One shared connection pool, created the first time it is needed. */
export function getPool(): Pool {
  if (!pool) {
    const connectionString = process.env.DATABASE_URL;
    if (!connectionString) {
      throw new Error("DATABASE_URL is not set");
    }

    pool = new Pool({ connectionString, connectionTimeoutMillis: 10_000 });
    // Neon drops idle connections when it sleeps. Without this, that crashes the process.
    pool.on("error", (error) => console.error("Idle database connection failed", error));
    // Lets Vercel close idle connections before it suspends the function.
    attachDatabasePool(pool);
  }
  return pool;
}

/**
 * Runs everything in one transaction on one connection. If anything fails, nothing is saved.
 * With "ROLLBACK" nothing is ever saved, which shows what would happen.
 */
export async function inTransaction<T>(
  work: (client: PoolClient) => Promise<T>,
  end: "COMMIT" | "ROLLBACK" = "COMMIT",
): Promise<T> {
  const client = await getPool().connect();
  // The query that was running fails too, so this only needs to stop the process from crashing.
  const onLost = (error: Error) => console.error("Lost the database connection in a transaction", error);
  client.on("error", onLost);
  let broken = false;
  try {
    await client.query("BEGIN");
    const result = await work(client);
    await client.query(end);
    return result;
  } catch (error) {
    await client.query("ROLLBACK").catch(() => (broken = true));
    throw error;
  } finally {
    client.off("error", onLost);
    client.release(broken);
  }
}
