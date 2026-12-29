import { getPool } from "../db";
import type { Id } from "../importing/houses";
import type { HouseField, Value } from "../merging/house";
import { type HouseState, readStates } from "./state";

export const FILTERS = ["all", "ready", "waiting", "missing"] as const;
export type Filter = (typeof FILTERS)[number];

export interface HouseLine extends HouseState {
  id: Id;
  values: Partial<Record<HouseField, Value | null>>;
}

/** The most houses we show at once. */
export const MAX_HOUSES = 200;

/** Houses by address. `search` looks in the street, city and ZIP. */
export async function readHouseList(filter: Filter, search: string): Promise<{ total: number; houses: HouseLine[] }> {
  const { rows } = await getPool().query<Pick<HouseLine, "id" | "values"> & { total: number }>(
    `SELECT h.house_id AS id, v.values, count(*) OVER ()::int AS total
     FROM house_readiness h
     CROSS JOIN LATERAL (
       SELECT jsonb_object_agg(v.field, coalesce(v.entered_value, r.clean -> v.field)) AS values
       FROM house_values v LEFT JOIN source_rows r ON r.id = v.row_id
       WHERE v.house_id = h.house_id AND v.field IN ('address', 'unit', 'city', 'state', 'zip', 'list_price')
     ) v
     WHERE CASE $1 WHEN 'ready' THEN NOT h.missing AND NOT h.waiting WHEN 'waiting' THEN h.waiting
         WHEN 'missing' THEN h.missing ELSE true END
       AND position(lower($2) IN lower(concat_ws(' ', v.values ->> 'address', v.values ->> 'city', v.values ->> 'zip'))) > 0
     ORDER BY v.values ->> 'city', substring(v.values ->> 'address' FROM '\\s(.*)'), h.house_id LIMIT ${MAX_HOUSES}`,
    [filter, search],
  );
  const states = await readStates(rows.map((row) => row.id));
  return { total: rows[0]?.total ?? 0, houses: rows.map(({ id, values }) => ({ id, values, ...states.get(id)! })) };
}
