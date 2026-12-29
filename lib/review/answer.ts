import type { PoolClient } from "pg";
import { houseKey } from "../cleaning/address";
import { cleanFile, priceToArvProblem, zipProblem } from "../cleaning/clean";
import type { Finding, RawRow } from "../cleaning/types";
import { inTransaction } from "../db";
import { ImportError } from "../import-error";
import {
  buildFrom,
  byHouse,
  type Change,
  type HouseRows,
  type Id,
  loadHouses,
  placeOf,
  saveChanges,
  type SavedAnswer,
  updateHouses,
  waitForTurn,
} from "../importing/houses";
import { type House, type HouseField, isSame, type Value } from "../merging/house";
import { joinWords } from "./problem";
import {
  applyMerges,
  type ComparedHouse,
  describeMerge,
  findQuestion,
  housesToCompare,
  isAboutPlace,
  loadMerges,
  type Merge,
  ruleOf,
  type SavedQuestion,
  versionOf,
  withoutAnswer,
} from "./question";
import { fieldName, formatAddress, formatValue } from "./text";

export type AnswerInput =
  | { how: "pick"; value: Value }
  /** `field` is only for a price that doesn't fit the ARV: the ARV can be the wrong one. */
  | { how: "type"; text: string; field?: "arv_estimate" }
  /** Both, because either one can be wrong. Saved only if they match. */
  | { how: "place"; zip: string; state: string }
  | { how: "empty" }
  | { how: "houses"; same: Id[]; notSame: Id[]; keep: Id };

export interface AnswerRequest {
  questionId: Id;
  person: string;
  /** What the page showed. If it isn't what we have now, the person has to look again. */
  version: string;
  seen: Value[];
  input: AnswerInput;
  /** They saw the warning about the ARV and want to save anyway. */
  confirmed?: boolean;
  /** YYYY-MM-DD */
  today?: string;
}

export type AnswerResult =
  /** `id` is another question if the ARV or the state turned out to be the wrong one. */
  | { status: "saved"; id: Id }
  /** Somebody else was first. */
  | { status: "answered"; by: string; text: string }
  | { status: "changed"; message: string }
  /** Unusual, but allowed. Send it again with `confirmed`. */
  | { status: "confirm"; message: string }
  | { status: "not-found" };

const CLOSED = "This question is no longer needed. A new file or an undo settled it.";
const CHANGED = "Something changed since you opened this page. Check the values and answer again.";

/** Saves one answer with its history, in one transaction. Throws an ImportError if the answer can't be used. */
export async function saveAnswer(request: AnswerRequest): Promise<AnswerResult> {
  return inTransaction(async (client) => {
    await waitForTurn(client);
    const question = await findQuestion(client, request.questionId);
    if (!question) return { status: "not-found" };
    if (question.status === "closed") return { status: "changed", message: CLOSED };
    if (question.kind === "value") return answerValue(client, question, request);
    return answerHouses(client, question, request);
  });
}

async function answerValue(client: PoolClient, question: SavedQuestion, request: AnswerRequest): Promise<AnswerResult> {
  const { person, input, version, seen } = request;
  if (version !== versionOf(question)) {
    if (question.status !== "answered") return { status: "changed", message: CHANGED };
    const text = formatValue(question.field!, question.answerValue as Value | null);
    return { status: "answered", by: question.answeredBy!, text };
  }
  const houses = await loadHouses(client);
  const asked = houses.groups.find((group) => group.id === question.houses[0])!;
  const { houseId } = asked;
  const parts = byHouse(houses.groups).get(houseId)!;
  const house = buildFrom(parts, houses.values.get(houseId));
  const { candidates } = house.fields[question.field!];
  if (!hasSame(candidates, seen)) return { status: "changed", message: CHANGED };

  const decided = readDecided(question, house, input, request.today);
  if (!decided) return { status: "changed", message: CHANGED };
  checkPlace(house, decided);
  const isApproved = ruleOf(question) === "price-vs-arv" && input.how === "pick";
  const warning = isApproved ? null : arvWarning(house, decided[0]);
  if (warning && !request.confirmed) return { status: "confirm", message: warning };

  const saved: SavedAnswer[] = [];
  for (const { field, how, value } of decided) {
    const questionId = field === question.field ? question.id : await addQuestion(client, question, field, houseId);
    const known = house.fields[field].candidates;
    await markAnswered(client, questionId, { how, value, seen: known, person, houses: [houseId] });
    saved.push({ questionId, field, how, value, seen: known, by: person, order: Infinity });
  }

  // If the house was merged since the first answer, the new answer is about the merged house.
  const replaced = new Set(saved.map((answer) => answer.questionId));
  const groups = houses.groups.map((group) => {
    const answers = group.answers.filter((old) => !replaced.has(old.questionId));
    return { ...group, answers: group.id === houseId ? [...answers, ...saved] : answers };
  });
  await updateHouses(client, { ...houses, groups }, new Set([houseId]), {
    importId: question.importId,
    actorType: "person",
    actor: person,
    because: "",
    answered: saved,
  });
  const news = saved.find(({ field, value }) => !isSame(value, house.fields[field].value)) ?? saved[0];
  return { status: "saved", id: news.questionId };
}

type Decided = Pick<SavedAnswer, "field" | "how" | "value">;

/** What the person decided, for one value or for the ZIP and the state. null if that choice is no longer there. */
function readDecided(question: SavedQuestion, house: House, input: AnswerInput, today?: string): Decided[] | null {
  const own = question.field!;
  const { candidates } = house.fields[own];
  // Choosing a value that only a person typed earlier is typing it again. So is one that belongs to another address of a merged house.
  const isInRows = (field: HouseField, value: Value) =>
    house.fields[field].values.some((v) => v.state !== "other-address" && isSame(v.value, value));
  const given = (field: HouseField, value: Value): Decided => ({ field, how: isInRows(field, value) ? "pick" : "type", value });

  switch (input.how) {
    case "pick": {
      const value = candidates.find((candidate) => isSame(candidate, input.value));
      return value === undefined ? null : [given(own, value)];
    }
    case "type": {
      const field = input.field && ruleOf(question) === "price-vs-arv" ? input.field : own;
      return [{ field, how: "type", value: readTyped(field, input.text, house, today) }];
    }
    case "empty":
      // Without knowing which one is wrong, we can't use the ZIP. The state is what we find the house by.
      if (ruleOf(question) === "zip-state-mismatch") return [{ field: "zip", how: "empty", value: null }];
      return [{ field: own, how: "empty", value: null }];
    case "place": {
      if (!isAboutPlace(question)) throw new ImportError("This question isn't about the ZIP or the state");
      const place = readPlace(input, house, today);
      const isNew = (field: "state" | "zip") => !isSame(place[field], house.fields[field].value);
      // An answer that is being changed is saved again, so the next person sees that it's a new one.
      const isAgain = question.status === "answered" || (!isNew("state") && !isNew("zip"));
      return (["state", "zip"] as const)
        .filter((field) => isNew(field) || (field === own && isAgain))
        .map((field) => (place[field] === null ? { field, how: "empty", value: null } : given(field, place[field])));
    }
    case "houses":
      throw new ImportError("This question needs a value");
  }
}

/** A ZIP and a state that don't match are never saved, whatever the question was about. */
function checkPlace(house: House, decided: Decided[]): void {
  if (!decided.some(({ field }) => field === "zip" || field === "state")) return;
  const after = (name: HouseField) => {
    const answer = decided.find(({ field }) => field === name);
    return (answer ? answer.value : house.fields[name].value) as string | null;
  };
  const [zip, state] = [after("zip"), after("state")];
  if (zipProblem(zip, state)) throw new ImportError(`ZIP ${zip} isn't in ${state}. Change the ZIP or the state, so they match`);
}

async function answerHouses(client: PoolClient, question: SavedQuestion, request: AnswerRequest): Promise<AnswerResult> {
  const { person, input, version, seen } = request;
  const houses = await loadHouses(client);
  const merges = await loadMerges(client);
  const before = withoutAnswer(question, merges);
  const compared = housesToCompare(question, applyMerges(houses.groups, before));
  if (version !== versionOf(question)) {
    if (question.status !== "answered") return { status: "changed", message: CHANGED };
    return { status: "answered", by: question.answeredBy!, text: describeMerge(question, compared) };
  }
  if (input.how !== "houses") throw new ImportError("This question is about which houses are the same");

  const ids = compared.map((house) => house.id);
  if (!hasSame(ids, seen)) return { status: "changed", message: CHANGED };
  const { same, notSame, keep } = input;
  const base = ids.filter((id) => !same.includes(id) && !notSame.includes(id));
  const isComplete = base.length === 1 && hasSame(ids, [...base, ...same, ...notSame]);
  if (!isComplete) throw new ImportError("Answer for each house first");
  const together = [base[0], ...same];
  if (same.length > 0 && !together.includes(keep)) throw new ImportError("Keep the address of one of the houses that are the same");
  const units = findDifferentUnits(compared.filter((house) => together.includes(house.id)));
  if (units.length > 0) {
    const names = joinWords(units.map((unit) => `Unit ${unit}`));
    throw new ImportError(`${names} are different units, so they can't be the same house. Choose "Not the same" for ${units.length > 2 ? "the others" : "one of them"}`);
  }

  const merge: Merge = { keep: same.length > 0 ? keep : base[0], merged: same.length > 0 ? together.filter((id) => id !== keep) : [] };
  const after = new Map(before);
  for (const id of merge.merged) after.set(id, merge.keep);
  const groups = applyMerges(houses.groups, after);
  const moved = groups.filter((group, i) => group.houseId !== houses.groups[i].houseId);
  await saveMerges(client, merges, after, moved);

  // By the id each part had before any merge, so the answer still holds after another one.
  const parts = compared.flatMap((house) => house.parts.filter((part) => part.rows.length > 0).map((part) => part.id));
  const how = same.length > 0 ? "pick" : "empty";
  await markAnswered(client, question.id, { how, value: merge, seen: parts, person, houses: parts });
  await saveChanges(client, null, describeAnswer(question, compared, merge, base[0], moved, person));

  const old = new Map(houses.groups.map((group) => [group.id, group.houseId]));
  const changed = new Set(moved.flatMap((group) => [group.houseId, old.get(group.id)!]));
  await updateHouses(client, { ...houses, groups }, changed, {
    importId: question.importId,
    actorType: "person",
    actor: person,
    because: "",
    answered: [{ questionId: question.id }],
  });
  return { status: "saved", id: question.id };
}

/** The units at one address, if these houses have more than one. Rows that were merged earlier count too. */
function findDifferentUnits(houses: ComparedHouse[]): string[] {
  const units = new Map<string, Set<string>>();
  for (const place of houses.flatMap((house) => house.parts.map(placeOf))) {
    const street = place?.unit ? houseKey({ ...place, unit: null }) : null;
    if (street) units.set(street, (units.get(street) ?? new Set()).add(place!.unit!.toUpperCase()));
  }
  return [...([...units.values()].find((found) => found.size > 1) ?? [])];
}

/** Only moves links. The rows themselves never change, so a merge can be taken apart again. */
async function saveMerges(client: PoolClient, before: Map<Id, Id>, after: Map<Id, Id>, moved: HouseRows[]): Promise<void> {
  const ids = [...new Set([...before.keys(), ...after.keys()])].filter((id) => before.get(id) !== after.get(id));
  await client.query(
    `UPDATE houses h SET merged_into = m.merged_into
     FROM unnest($1::bigint[], $2::bigint[]) AS m (id, merged_into) WHERE h.id = m.id`,
    [ids, ids.map((id) => after.get(id) ?? null)],
  );
  await client.query(
    `UPDATE house_rows hr SET house_id = m.house_id, merged_from = nullif(m.id, m.house_id)
     FROM unnest($1::bigint[], $2::bigint[]) AS m (id, house_id) WHERE coalesce(hr.merged_from, hr.house_id) = m.id`,
    [moved.map((group) => group.id), moved.map((group) => group.houseId)],
  );
}

/** One line for each house, and one for each row that moved. */
function describeAnswer(
  question: SavedQuestion,
  compared: { id: Id; house: House }[],
  { keep, merged }: Merge,
  base: Id,
  moved: HouseRows[],
  person: string,
): Change[] {
  const line = { actorType: "person", actor: person, questionId: question.id } as const;
  const names = new Map(compared.map(({ id, house }) => [id, formatAddress(house)]));
  const list = (ids: Id[]) => ids.map((id) => names.get(id)).join("; ");
  const others = compared.map((house) => house.id).filter((id) => id !== base && !merged.includes(id) && id !== keep);
  const reasonFor = (id: Id): string => {
    if (merged.includes(id)) return `Same house as ${list([keep])}. That address was kept`;
    if (id === keep && merged.length > 0) return `Same house as ${list(merged)}. This address was kept`;
    return `Not the same house as ${list(id === base ? others : [base])}`;
  };
  return [
    ...compared.map(({ id }) => ({ ...line, action: "answer", houseId: id, reason: reasonFor(id) })),
    ...moved.flatMap((group) =>
      group.rows.map((row) => ({
        ...line,
        action: group.id === group.houseId ? "split" : "merge",
        rowId: row.id,
        houseId: group.houseId,
        reason: group.id === group.houseId ? "Moved back to its own house" : "Moved to the house it is the same as",
      })),
    ),
  ];
}

interface Answered {
  how: SavedAnswer["how"];
  value: Value | Merge | null;
  seen: Value[];
  person: string;
  houses: Id[];
}

const ANSWERS = { pick: "approve", type: "edit", empty: "reject" } as const;

async function markAnswered(client: PoolClient, id: Id, { how, value, seen, person, houses }: Answered): Promise<void> {
  // The clock, not the start of the transaction: this one may have waited for another answer.
  await client.query(
    `UPDATE questions SET status = 'answered', answer = $2, answer_value = $3, seen = $4, answered_by = $5,
       answered_at = clock_timestamp() WHERE id = $1`,
    [id, ANSWERS[how], value === null ? null : JSON.stringify(value), JSON.stringify(seen), person],
  );
  await client.query("DELETE FROM question_houses WHERE question_id = $1", [id]);
  await client.query("INSERT INTO question_houses (question_id, house_id) SELECT $1, unnest($2::bigint[])", [id, houses]);
}

/** When the ARV turns out to be wrong instead of the price, that answer gets a question of its own. */
async function addQuestion(client: PoolClient, from: SavedQuestion, field: HouseField, houseId: Id): Promise<Id> {
  const { rows } = await client.query<{ id: Id }>(
    "INSERT INTO questions (import_id, kind, field, about, reason) VALUES ($1, 'value', $2, $3, $4) RETURNING id",
    [from.importId, field, `value|${houseId}|${field}|${ruleOf(from)}`, from.reason],
  );
  return rows[0].id;
}

/** Reads what a person typed with the same rules and limits as an uploaded file. */
function readTyped(field: HouseField, text: string, house: House, today = new Date().toISOString().slice(0, 10)): Value {
  if (!text.trim()) throw new ImportError("Type a value first");
  // The state decides which cities and ZIPs fit.
  const place = (name: HouseField) => String(house.fields[name].value ?? "");
  const raw: RawRow = { address: "1 Main St", city: place("city"), state: place("state"), [field]: text };
  const { values, findings } = cleanFile([raw], today)[0];
  if (field === "address" && values.unit) throw new ImportError("Type only the street address, without the unit");
  // Whether the ZIP fits the state is checked on the whole answer.
  const problem = findings.find((f) => f.field === field && f.rule !== "zip-state-mismatch" && isUnusable(f));
  const value = values[field];
  if (problem || value === null) throw new ImportError(problem ? explain(problem, text) : `"${text}" can't be used as ${fieldName(field)}`);
  return value;
}

/** The ZIP can be left out, but not the state: we can't find the house without it. */
function readPlace({ zip, state }: { zip: string; state: string }, house: House, today = new Date().toISOString().slice(0, 10)) {
  if (!state.trim()) throw new ImportError("Type the state");
  const raw: RawRow = { address: "1 Main St", city: String(house.fields.city.value ?? ""), state, zip };
  const { values, findings } = cleanFile([raw], today)[0];
  const problem = findings.find((f) => (f.field === "state" || (f.field === "zip" && zip.trim())) && f.rule !== "zip-state-mismatch" && isUnusable(f));
  if (problem) throw new ImportError(explain(problem, problem.field === "zip" ? zip : state));
  return { zip: values.zip, state: values.state };
}

const isUnusable = ({ action, newValue }: Finding) => action === "person" || action === "reject" || newValue === null;

/** Tells the person what to type instead, if we can. */
function explain({ field, rule, reason }: Finding, text: string): string {
  if (field === "zip") return `"${text}" isn't 5 digits`;
  if (rule !== "number-unreadable") return reason;
  const full = writeInFull(text);
  return `We can't read "${text}". ${full ? `Type the full number: ${full}` : "Type only digits"}`;
}

/** "$1.2M" is 1200000 and "250k" is 250000. Only a suggestion: the person types it, because it can be rounded. */
function writeInFull(text: string): string | null {
  const match = /^\$?\s*(\d+(?:\.\d+)?)\s*(k|thousand|m|mm|mil|million)\.?$/i.exec(text.trim());
  if (!match) return null;
  return String(Math.round(Number(match[1]) * (/^(k|t)/i.test(match[2]) ? 1_000 : 1_000_000)));
}

function arvWarning(house: House, { field, value }: Decided): string | null {
  if (value === null || (field !== "list_price" && field !== "arv_estimate")) return null;
  const price = Number(field === "list_price" ? value : house.fields.list_price.value);
  const arv = Number(field === "arv_estimate" ? value : house.fields.arv_estimate.value);
  if (!price || !priceToArvProblem(price, arv)) return null;
  const percent = Math.round((price * 100) / arv);
  return `The price would be ${percent}% of the ARV (${formatValue("arv_estimate", arv)}). Save it only if you are sure.`;
}

function hasSame(a: Value[], b: Value[]): boolean {
  return a.length === b.length && a.every((value) => b.some((other) => isSame(value, other)));
}
