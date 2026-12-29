import { getPool } from "../db";
import type { Id } from "../importing/houses";
import { findComebacks } from "./comeback";
import { describeProblem } from "./problem";
import { findQuestions, loadAsked, type QuestionKind } from "./question";
import { formatStreet, formatTown } from "./text";
import { describeDecided } from "./view";

export interface QueueItem {
  id: Id;
  isDone: boolean;
}

/**
 * What a person has to decide, and what was decided since the newest file. A new file starts a new list.
 * Look-alikes don't keep a house from being ready, so they have a list of their own.
 */
export interface Queue {
  decisions: QueueItem[];
  lookAlikes: QueueItem[];
}

export async function readQueue(): Promise<Queue> {
  // Questions with something to pick are the quickest, so those come first. An answer never moves its line.
  const { rows } = await getPool().query<QueueItem & { kind: QuestionKind }>(
    `SELECT q.id, q.kind, q.status = 'answered' AS "isDone" FROM (
       SELECT DISTINCT ON (about) * FROM questions
       WHERE status = 'open' OR (status = 'answered' AND answered_at > (SELECT max(imported_at) FROM imports WHERE status = 'done'))
       ORDER BY about, status = 'open' DESC, answered_at DESC
     ) q
     ORDER BY q.kind <> 'value', split_part(q.about, '|', 4) <> 'rows-disagree',
       CASE split_part(q.about, '|', 4) WHEN 'price-vs-arv' THEN 'list_price' WHEN 'zip-state-mismatch' THEN 'zip' ELSE q.field END,
       (SELECT min(house_id) FROM question_houses WHERE question_id = q.id), q.id`,
  );
  const items = (isLookAlike: boolean) =>
    rows.filter((row) => (row.kind === "look-alike") === isLookAlike).map(({ id, isDone }) => ({ id, isDone }));
  return { decisions: items(false), lookAlikes: items(true) };
}

/** How many decisions are open, for the menu. Look-alikes are optional, so they don't count. */
export async function countDecisions(): Promise<number> {
  const { rows } = await getPool().query<{ open: number }>(
    "SELECT count(*)::int AS open FROM questions WHERE status = 'open' AND kind <> 'look-alike'",
  );
  return rows[0].open;
}

/** The next open one after this, from the start again at the end. null if there is no other. */
export function nextOpen(items: QueueItem[], current?: Id): Id | null {
  const at = items.findIndex((item) => item.id === current);
  const others = [...items.slice(at + 1), ...items.slice(0, Math.max(at, 0))];
  return others.find((item) => !item.isDone)?.id ?? null;
}

export interface FixLine extends QueueItem {
  /** Its place in the whole list, from 1. */
  number: number;
  street: string;
  town: string;
  /** What is wrong or, if it is done, what was decided. */
  text: string;
  /** Why we ask again, if it was decided before. */
  again: string | null;
}

/** The most lines we show at once. */
export const MAX_LINES = 200;

/** The list as people read it. A very long one only has the next open ones. */
export async function readFixList(items: QueueItem[]): Promise<FixLine[]> {
  const numbered = items.map((item, i) => ({ ...item, number: i + 1 }));
  const shown = numbered.length > MAX_LINES ? numbered.filter((item) => !item.isDone).slice(0, MAX_LINES) : numbered;
  const db = getPool();
  const asked = await loadAsked(db, await findQuestions(db, shown.map((item) => item.id)));
  const comebacks = await findComebacks(db, asked);
  return shown.flatMap((item) => {
    const found = asked.find(({ question }) => question.id === item.id);
    // It can be gone if something changed between the two questions to the database.
    if (!found?.houses[0]) return [];
    const { house } = found.houses[0];
    return {
      ...item,
      street: formatStreet(house),
      town: formatTown(house),
      text: item.isDone ? describeDecided(found) : describeProblem(found),
      again: comebacks.get(item.id)?.short ?? null,
    };
  });
}

/** The street of the house a question is about, for a link to it. */
export async function readStreet(id: Id | null): Promise<string | null> {
  if (id === null) return null;
  const db = getPool();
  const [asked] = await loadAsked(db, await findQuestions(db, [id]));
  return asked?.houses[0] ? formatStreet(asked.houses[0].house) : null;
}
