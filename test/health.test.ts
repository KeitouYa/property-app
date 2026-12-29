import { readFile } from "node:fs/promises";
import { afterAll, beforeAll, expect, test } from "vitest";
import { GET } from "@/app/api/health/route";
import { getPool } from "@/lib/db";

beforeAll(async () => {
  await getPool().query(await readFile("db/schema.sql", "utf8"));
});

afterAll(async () => {
  await getPool().end();
});

test("GET /api/health returns the value currently in the database", async () => {
  // A new value each run, so a hardcoded or cached answer fails.
  const message = `test ${crypto.randomUUID()}`;
  await getPool().query("UPDATE app_status SET message = $1 WHERE id = 1", [message]);

  const response = await GET();

  expect(response.status).toBe(200);
  expect(await response.json()).toEqual({ status: "ok", message });
});
