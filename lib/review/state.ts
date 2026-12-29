import { getPool } from "../db";
import type { Id } from "../importing/houses";
import { HOUSE_FIELDS, type HouseField } from "../merging/house";
import { type Comeback, findComebacks } from "./comeback";
import { describeProblem } from "./problem";
import { findQuestions, loadAsked, undecidedFields } from "./question";

/** Why a house isn't ready. It is ready when both lists are empty. */
export interface HouseState {
  /** Decisions a person still has to make. */
  waiting: {
    id: Id;
    field: HouseField | null;
    /** The values we can't use until then. They are empty in the download. */
    undecided: HouseField[];
    text: string;
    comeback: Comeback | null;
  }[];
  /** Fields without a value that nobody is asked about. */
  missing: HouseField[];
}

export async function readStates(houses: Id[]): Promise<Map<Id, HouseState>> {
  const db = getPool();
  const [open, empty] = await Promise.all([
    db.query<{ id: Id; houses: Id[] }>(
      `SELECT q.id, array_agg(qh.house_id::text) AS houses FROM questions q JOIN question_houses qh ON qh.question_id = q.id
       WHERE q.status = 'open' AND q.kind <> 'look-alike' AND qh.house_id = ANY ($1) GROUP BY q.id ORDER BY q.id`,
      [houses],
    ),
    // The same rule as house_readiness in db/schema.sql.
    db.query<{ house_id: Id; field: HouseField }>(
      `SELECT v.house_id, v.field FROM house_values v WHERE v.status = 'empty' AND v.house_id = ANY ($1) AND NOT EXISTS (
         SELECT FROM question_houses qh JOIN questions q ON q.id = qh.question_id
         WHERE qh.house_id = v.house_id AND q.field = v.field AND q.status = 'open'
       )`,
      [houses],
    ),
  ]);
  const asked = await loadAsked(db, await findQuestions(db, open.rows.map((row) => row.id)));
  const comebacks = await findComebacks(db, asked);

  const about = new Map(open.rows.map((row) => [row.id, row.houses]));
  const states = new Map<Id, HouseState>(houses.map((id) => [id, { waiting: [], missing: [] }]));
  for (const item of asked) {
    const { id, field } = item.question;
    for (const house of about.get(id)!) {
      const undecided = undecidedFields(item.question);
      states.get(house)!.waiting.push({ id, field, undecided, text: describeProblem(item, house), comeback: comebacks.get(id) ?? null });
    }
  }
  for (const { house_id, field } of empty.rows) states.get(house_id)!.missing.push(field);
  for (const { missing } of states.values()) missing.sort((a, b) => HOUSE_FIELDS.indexOf(a) - HOUSE_FIELDS.indexOf(b));
  return states;
}
