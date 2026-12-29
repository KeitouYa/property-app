import { Client } from "pg";

const LOCAL_HOSTS = ["localhost", "127.0.0.1", "::1"];

/**
 * Tests only use TEST_DATABASE_URL, never DATABASE_URL. They wipe the database, so this
 * stops them unless it is on this computer and its name ends in "test".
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
  return url;
}
