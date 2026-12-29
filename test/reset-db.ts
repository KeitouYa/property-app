import { readFile } from "node:fs/promises";
import { Client } from "pg";
import { testDatabaseUrl } from "./test-db";

/** Runs once before all tests: an empty test database with the current tables. */
export default async function resetTestDatabase() {
  const client = new Client({ connectionString: testDatabaseUrl() });
  await client.connect();
  try {
    await client.query("DROP SCHEMA public CASCADE; CREATE SCHEMA public");
    await client.query(await readFile("db/schema.sql", "utf8"));
  } finally {
    await client.end();
  }
}
