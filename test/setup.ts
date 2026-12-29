import { Client } from "pg";

// Runs before every test file. Tests only use TEST_DATABASE_URL, never DATABASE_URL,
// and stop here unless the database is on this computer.
const LOCAL_HOSTS = ["localhost", "127.0.0.1", "::1"];

const url =
  process.env.TEST_DATABASE_URL ??
  "postgres://postgres:postgres@127.0.0.1:5433/property_test";

// Ask pg which host it would use, because a URL like "localhost/db?host=other" connects to "other".
const { host } = new Client({ connectionString: url });

if (!LOCAL_HOSTS.includes(host)) {
  throw new Error(`Refusing to run tests against "${host}". Only a local database is allowed.`);
}

process.env.DATABASE_URL = url;
