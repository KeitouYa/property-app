import { getPool } from "../db";
import type { Id } from "../importing/houses";
import type { QuestionKind } from "./question";

/** Open questions in the order we ask them. Look-alikes don't keep a house from being ready, so they come last. */
export interface Queue {
  waiting: Id[];
  lookAlikes: Id[];
}

export async function readQueue(): Promise<Queue> {
  // Questions with something to pick are the quickest, so those come first.
  const { rows } = await getPool().query<{ id: Id; kind: QuestionKind }>(
    `SELECT q.id, q.kind FROM questions q WHERE q.status = 'open'
     ORDER BY q.kind <> 'value', split_part(q.about, '|', 4) <> 'rows-disagree', q.field,
       (SELECT min(house_id) FROM question_houses WHERE question_id = q.id), q.id`,
  );
  const ids = (isLookAlike: boolean) => rows.filter((row) => (row.kind === "look-alike") === isLookAlike).map((row) => row.id);
  return { waiting: ids(false), lookAlikes: ids(true) };
}

/** Where to go after this question. */
export function nextPage(ids: Id[], current: Id): string {
  const next = ids.includes(current) ? ids[ids.indexOf(current) + 1] : ids[0];
  return next ? `/review/${next}` : "/review/done";
}
