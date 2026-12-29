import { testDatabaseUrl } from "./test-db";

// Runs before every test file.
process.env.DATABASE_URL = testDatabaseUrl();
