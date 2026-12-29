import { attachDatabasePool } from "@vercel/functions";
import { Pool } from "pg";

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
