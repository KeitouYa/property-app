import type { PoolClient } from "pg";
import { getPool } from "../db";

export interface ReadyCount {
  ready: number;
  total: number;
}

/** All our houses as they are now. db/schema.sql defines what "ready to use" means. */
export interface Readiness extends ReadyCount {
  waiting: number;
  /** Open questions about the houses in `waiting`. One house can have two. */
  decisions: number;
  missing: number;
  /** Counted in both `waiting` and `missing`. */
  both: number;
  /** Open look-alike questions. They don't affect whether a house is ready. */
  lookAlikeSets: number;
  lookAlikeHouses: number;
}

export async function readReadiness(): Promise<Readiness> {
  const { rows } = await getPool().query<Readiness>(
    `SELECT count(*)::int AS total,
       (count(*) FILTER (WHERE NOT missing AND NOT waiting))::int AS ready,
       (count(*) FILTER (WHERE waiting))::int AS waiting,
       (count(*) FILTER (WHERE missing))::int AS missing,
       (count(*) FILTER (WHERE missing AND waiting))::int AS both,
       (SELECT count(*)::int FROM questions WHERE kind <> 'look-alike' AND status = 'open') AS decisions,
       (SELECT count(*)::int FROM questions WHERE kind = 'look-alike' AND status = 'open') AS "lookAlikeSets",
       (SELECT count(DISTINCT qh.house_id)::int FROM question_houses qh JOIN questions q ON q.id = qh.question_id
        WHERE q.kind = 'look-alike' AND q.status = 'open') AS "lookAlikeHouses"
     FROM house_readiness`,
  );
  return rows[0];
}

export async function countReady(client: PoolClient): Promise<ReadyCount> {
  const { rows } = await client.query<ReadyCount>(
    `SELECT (count(*) FILTER (WHERE NOT missing AND NOT waiting))::int AS ready, count(*)::int AS total FROM house_readiness`,
  );
  return rows[0];
}

/** Keeps the number for this moment, so it can be followed from import to import. */
export async function saveReadiness(client: PoolClient, importId: string): Promise<void> {
  await client.query(
    `UPDATE imports SET (ready_houses, total_houses) =
       (SELECT count(*) FILTER (WHERE NOT missing AND NOT waiting), count(*) FROM house_readiness)
     WHERE id = $1`,
    [importId],
  );
}
