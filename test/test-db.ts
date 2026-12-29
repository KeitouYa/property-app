import { readFile } from "node:fs/promises";
import { Client } from "pg";

const LOCAL_HOSTS = ["localhost", "127.0.0.1", "::1"];

/** Test files that run at the same time each get their own tables. */
const SCHEMA = `test_${process.env.VITEST_POOL_ID ?? "0"}`;

/**
 * Tests only use TEST_DATABASE_URL, never DATABASE_URL. They wipe their tables, so this
 * stops them unless the database is on this computer and its name ends in "test".
 */
export function testDatabaseUrl(): string {
  const url =
    process.env.TEST_DATABASE_URL ??
    "postgres://postgres:postgres@127.0.0.1:5433/property_test";

  // Ask pg which host it would use, because a URL like "localhost/db?host=other" connects to "other".
  const { host, database } = new Client({ connectionString: url });
  if (!LOCAL_HOSTS.includes(host)) {
    throw new Error(`Refusing to run tests against "${host}". Only a local database is allowed.`);
  }
  if (!database?.endsWith("test")) {
    throw new Error(`Refusing to run tests against "${database}". The name must end in "test".`);
  }
  const withSchema = new URL(url);
  withSchema.searchParams.set("options", `-c search_path=${SCHEMA}`);
  return withSchema.href;
}

/** Call before the tests of a file that uses the database. Starts with empty, current tables. */
export async function createTestTables(): Promise<void> {
  const client = new Client({ connectionString: testDatabaseUrl() });
  await client.connect();
  try {
    await client.query(`DROP SCHEMA IF EXISTS ${SCHEMA} CASCADE; CREATE SCHEMA ${SCHEMA}`);
    await client.query(await readFile("db/schema.sql", "utf8"));
  } finally {
    await client.end();
  }
}
