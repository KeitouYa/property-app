import { expect } from "vitest";
import type { RawRow } from "@/lib/cleaning/types";
import { type AnswerInput, saveAnswer } from "@/lib/review/answer";
import { readQuestion } from "@/lib/review/question";
import { query } from "../importing/helpers";

/** The same house from two sources that disagree on the price. */
export const LEGACY: RawRow = { source: "LEGACY", list_price: "200000" };
export const COUNTY: RawRow = { source: "county_records", list_price: "210000" };

/** Opens the question like the page does. */
export async function open(id: string) {
  const question = await readQuestion(id);
  if (!question) throw new Error(`No question ${id}`);
  return question;
}
export async function openIds(where = "true"): Promise<string[]> {
  return (await query<{ id: string }>(`SELECT q.id FROM questions q WHERE status = 'open' AND ${where} ORDER BY id`)).map((q) => q.id);
}
/** The only open question, or the only one of this kind. */
export async function theQuestion(where?: string): Promise<string> {
  const ids = await openIds(where);
  expect(ids).toHaveLength(1);
  return ids[0];
}
export async function answer(id: string, input: AnswerInput, { by = "Claire", confirmed = false } = {}) {
  const { version, seen } = await open(id);
  return saveAnswer({ questionId: id, person: by, version, seen, confirmed, input });
}
export const pick = (value: number | string) => ({ how: "pick", value }) as const;
export const type = (text: string) => ({ how: "type", text }) as const;
export const EMPTY = { how: "empty" } as const;

/** Says which of the question's houses are the same as the first address. */
export async function sameHouse(id: string, base: string, same: string[], keep = base, by = "Claire") {
  const { houses } = await open(id);
  const idOf = (address: string) => houses.find((h) => h.address.startsWith(address))!.id;
  const others = houses.filter((h) => h.id !== idOf(base)).map((h) => h.id);
  const sameIds = same.map(idOf);
  return answer(id, { how: "houses", same: sameIds, notSame: others.filter((o) => !sameIds.includes(o)), keep: idOf(keep) }, { by });
}

/** One field of a house, found by any address it has. */
export async function valueOf(address: string, field = "list_price") {
  const rows = await query(
    `SELECT v.status, coalesce(v.entered_value, r.clean -> v.field) AS value
     FROM house_values v LEFT JOIN source_rows r ON r.id = v.row_id
     WHERE v.field = $2 AND v.house_id IN (
       SELECT hr.house_id FROM house_rows hr JOIN source_rows s ON s.id = hr.row_id WHERE s.clean ->> 'address' = $1)`,
    [address, field],
  );
  expect(rows).toHaveLength(1);
  return rows[0];
}
