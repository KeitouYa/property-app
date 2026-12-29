import { readFileSync } from "node:fs";
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "vitest";
import { POST as answerRoute } from "@/app/api/questions/[id]/route";
import { getPool } from "@/lib/db";
import { readImports } from "@/lib/importing/list";
import { undoImport } from "@/lib/importing/undo";
import { readReadiness } from "@/lib/reporting/readiness";
import { readReport } from "@/lib/reporting/report";
import { saveAnswer } from "@/lib/review/answer";
import { countRows, csv, emptyTables, query, snapshot, uploaded } from "../importing/helpers";
import { createTestTables } from "../test-db";
import { answer, COUNTY, EMPTY, LEGACY, open, openIds, pick, theQuestion, type, valueOf } from "./helpers";

const messyFile = readFileSync("data/messy-properties.csv");

beforeAll(createTestTables);
beforeEach(emptyTables);
afterAll(() => getPool().end());

describe("the 13 houses in the messy file", () => {
  test("are answered one by one, and the ready number goes up", async () => {
    const id = await uploaded(messyFile);
    const about = async (address: string) => {
      const [{ id: house }] = await query<{ id: string }>("SELECT id FROM houses WHERE match_key LIKE $1", [`${address}|%`]);
      return theQuestion(`kind = 'value' AND EXISTS (SELECT FROM question_houses WHERE question_id = q.id AND house_id = ${house})`);
    };
    const ash = await about("4347 ash ave");
    expect((await open(ash)).choices.map((c) => [c.value, c.rows.map((r) => r.source)])).toEqual([
      [322000, ["LEGACY"]],
      [341000, ["county_records"]],
    ]);
    expect(await answer(ash, pick(341000))).toMatchObject({ status: "saved" });
    expect(await valueOf("4347 Ash Ave")).toEqual({ status: "person", value: 341000 });

    const poplar = await about("234 poplar st");
    expect(await open(poplar)).toMatchObject({ choices: [], wrong: [{ original: "12", source: "LEGACY" }] });
    await answer(poplar, type("$210,000"));
    expect(await valueOf("234 Poplar St")).toEqual({ status: "person", value: 210000 });
    expect(await readReadiness()).toMatchObject({ total: 120, ready: 70, waiting: 11, missing: 42 });

    for (const question of await openIds("kind = 'value'")) await answer(question, EMPTY);
    // Three of the 11 were already missing something else.
    expect(await readReadiness()).toMatchObject({ total: 120, ready: 70, waiting: 0, missing: 50 });

    const { problems } = (await readReport(id))!;
    const after = Object.fromEntries(problems.map((p) => [p.label, [p.before, p.after, p.outcome]]));
    expect(after["Price: rows disagree"]).toEqual([3, 2, "Some solved. The rest: needs info"]);
    expect(after["Price clearly wrong"]).toEqual([10, 4, "Some solved. The rest: needs info"]);
  }, 20_000); // A whole import and 13 answers. That can pass the usual 5 seconds on a busy computer.
});

test("the list of imports and the home page count the same houses", async () => {
  const { waiting, lookAlikeSets } = await uploaded(messyFile).then(readReadiness);
  expect({ waiting, lookAlikeSets }).toEqual({ waiting: 13, lookAlikeSets: 29 });
  expect(await readImports()).toMatchObject([{ rows: 187, houses: 120, waiting: 13, lookAlikeSets: 29 }]);

  // A second file with one house we know and a new one. Each import counts only its own houses.
  await uploaded(csv({ address: "4347 Ash Ave", city: "Indianapolis", state: "IN", zip: "46291", list_price: "399000" }, { address: "1 New St", list_price: "12", arv_estimate: "310000" }));
  expect((await readReadiness()).waiting).toBe(14);
  expect((await readImports()).map((i) => i.waiting)).toEqual([2, 13]);
});

test("the prices to choose from have the newest listing first, and ones without a date last", async () => {
  await uploaded(
    csv(
      { source: "manual entry", list_price: "210000", listed_date: "" },
      { source: "LEGACY", list_price: "200000", listed_date: "2026-03-01" },
      { source: "Partner Feed", list_price: "220000", listed_date: "2026-05-01" },
      { source: "county_records", list_price: "200000", listed_date: "2026-08-15" },
      { source: "agent spreadsheet", list_price: "12", listed_date: "2026-09-01" },
    ),
  );
  const { choices, wrong } = await open(await theQuestion());
  expect(choices.map(({ value, rows }) => [value, ...rows.map((row) => `${row.source} ${row.listedDate}`)])).toEqual([
    [200000, "county_records 2026-08-15", "LEGACY 2026-03-01"],
    [220000, "Partner Feed 2026-05-01"],
    [210000, "manual entry null"],
  ]);
  expect(wrong).toEqual([{ source: "agent spreadsheet", listedDate: "2026-09-01", original: "12", why: "Can't be right" }]);
});

describe("saving an answer", () => {
  test("writes who, when, the old and new value in the same step", async () => {
    await uploaded(csv(LEGACY));
    await uploaded(csv(COUNTY));
    const id = await theQuestion();
    await answer(id, pick(210000));
    expect(await query("SELECT status, answer, answered_by, answer_value, seen FROM questions")).toEqual([
      { status: "answered", answer: "approve", answered_by: "Claire", answer_value: 210000, seen: [200000, 210000] },
    ]);
    expect(await query("SELECT actor_type, actor, field, old_value, new_value, reason FROM changes WHERE question_id = $1", [id])).toEqual([
      { actor_type: "person", actor: "Claire", field: "list_price", old_value: 200000, new_value: 210000, reason: "Chosen by Claire" },
    ]);
  });

  test("saves nothing at all when the history can't be written", async () => {
    await uploaded(csv({ ...LEGACY, list_price: "12" }));
    const before = [await snapshot(), await countRows()];
    await query("CREATE FUNCTION fail_on_purpose() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'made-up failure'; END $$");
    await query("CREATE TRIGGER fail_on_purpose BEFORE INSERT ON changes EXECUTE FUNCTION fail_on_purpose()");
    try {
      await expect(answer(await theQuestion(), type("210000"))).rejects.toThrow("made-up failure");
    } finally {
      await query("DROP FUNCTION fail_on_purpose CASCADE");
    }
    expect([await snapshot(), await countRows()]).toEqual(before);
  });

  test.each([
    ["9,999", "limits of 10000 to 5000000"],
    ["5000001", "limits of 10000 to 5000000"],
    ["about 200k", 'We can\'t read "about 200k". Type only digits'],
    ["-200000", 'We can\'t read "-200000". Type only digits'],
    ["$1.2M", 'We can\'t read "$1.2M". Type the full number: 1200000'],
    ["1.25 million", "Type the full number: 1250000"],
    ["$250k", "Type the full number: 250000"],
    [" ", "Type a value"],
  ])("refuses %s as a price", async (text, message) => {
    await uploaded(csv({ list_price: "12" }));
    const id = await theQuestion();
    await expect(answer(id, type(text))).rejects.toThrow(message);
    expect(await openIds()).toEqual([id]);
  });

  test("warns about a price far from the ARV, and saves it only when confirmed", async () => {
    await uploaded(csv({ list_price: "12" }));
    const id = await theQuestion();
    expect(await answer(id, type("12000"))).toEqual({ status: "confirm", message: expect.stringContaining("4% of the ARV") });
    expect(await openIds()).toEqual([id]);
    expect(await answer(id, type("12000"), { confirmed: true })).toMatchObject({ status: "saved" });
    expect(await openIds()).toEqual([]);
  });
});

describe("two people", () => {
  test("answer at the same time: one is saved, the other sees who answered and what", async () => {
    await uploaded(csv(LEGACY, COUNTY));
    const id = await theQuestion();
    const [a, b] = await Promise.all([
      answer(id, pick(200000), { by: "Claire" }),
      answer(id, pick(210000), { by: "Sam" }),
    ]);
    expect([a.status, b.status].sort()).toEqual(["answered", "saved"]);
    const winner = a.status === "saved" ? { by: "Claire", value: 200000 } : { by: "Sam", value: 210000 };
    expect(a.status === "answered" ? a : b).toMatchObject({ status: "answered", by: winner.by });
    expect(await valueOf("12 Oak St")).toEqual({ status: "person", value: winner.value });
    expect(await query("SELECT actor FROM changes WHERE question_id = $1", [id])).toEqual([{ actor: winner.by }]);
  });

  test("a new file while the question is open on screen: they have to look again", async () => {
    await uploaded(csv(LEGACY, COUNTY));
    const id = await theQuestion();
    const { version, seen } = await open(id);
    await uploaded(csv({ source: "Partner Feed", list_price: "220000" }));
    const late = await saveAnswer({ questionId: id, person: "Claire", version, seen, input: pick(200000) });
    expect(late).toMatchObject({ status: "changed" });
    expect(await openIds()).toEqual([id]);
  });

  test("the question was closed in the meantime", async () => {
    const file = await uploaded(csv(LEGACY, COUNTY));
    const id = await theQuestion();
    const { version, seen } = await open(id);
    await undoImport(file, "Sam");
    expect(await saveAnswer({ questionId: id, person: "Claire", version, seen, input: pick(200000) })).toMatchObject({ status: "changed" });
  });
});

describe("a new file after an answer", () => {
  beforeEach(async () => {
    await uploaded(csv(LEGACY, COUNTY));
    await answer(await theQuestion(), pick(210000));
  });

  test("can't change it, but a different price asks again", async () => {
    await uploaded(csv({ ...COUNTY, list_price: "190000", listed_date: "2026-11-01" }));
    expect(await valueOf("12 Oak St")).toEqual({ status: "questioned", value: 210000 });
    const id = await theQuestion();
    expect((await open(id)).choices.map((c) => [c.value, c.note, c.rows[0].source])).toEqual([
      [190000, null, "county_records"], [200000, null, "LEGACY"], [210000, "Earlier pick", "county_records"],
    ]);
    await answer(id, pick(190000), { by: "Sam" });
    expect(await valueOf("12 Oak St")).toEqual({ status: "person", value: 190000 });
    expect((await open(id)).choices.find((c) => c.value === 190000)).toMatchObject({ note: "In use now" });
    expect(await openIds()).toEqual([]);
  });

  test("with prices they already saw doesn't ask again", async () => {
    await uploaded(csv({ source: "Partner Feed", list_price: "200000" }, { source: "manual entry", list_price: "210000" }));
    expect(await valueOf("12 Oak St")).toEqual({ status: "person", value: 210000 });
    expect(await openIds()).toEqual([]);
  });
});

describe("changing an answer", () => {
  test("replaces it, and both stay in the history", async () => {
    await uploaded(csv({ list_price: "12" }));
    const id = await theQuestion();
    await answer(id, type("210000"));
    await answer(id, type("120000"), { by: "Sam" });
    expect(await valueOf("12 Oak St")).toEqual({ status: "person", value: 120000 });
    expect(await query("SELECT actor, old_value, new_value FROM changes WHERE question_id = $1 ORDER BY id", [id])).toEqual([
      { actor: "Claire", old_value: null, new_value: 210000 },
      { actor: "Sam", old_value: 210000, new_value: 120000 },
    ]);
  });

  test("needs the latest version, so nobody replaces an answer they haven't seen", async () => {
    await uploaded(csv({ list_price: "12" }));
    const id = await theQuestion();
    await answer(id, type("210000"));
    const old = await open(id);
    await answer(id, type("220000"), { by: "Sam" });
    const late = await saveAnswer({ questionId: id, person: "Claire", version: old.version, seen: old.seen, input: type("230000") });
    expect(late).toMatchObject({ status: "answered", by: "Sam" });
  });
});

describe("other questions", () => {
  test("a missing city: typing it lets later rows join the house", async () => {
    await uploaded(csv({ city: "" }));
    await answer(await theQuestion(), type("DALLAS"));
    expect(await valueOf("12 Oak St", "city")).toEqual({ status: "person", value: "Dallas" });
    await uploaded(csv({}));
    expect(await readReadiness()).toMatchObject({ total: 1, ready: 1 });
  });

  test("a missing city, and we already have a house there: a person says if it's the same", async () => {
    await uploaded(csv({}));
    await uploaded(csv({ city: "" }));
    await answer(await theQuestion("kind = 'value'"), type("Dallas"));
    const id = await theQuestion("kind = 'zip-conflict'");
    const [a, b] = (await open(id)).houses;
    await answer(id, { how: "houses", same: [b.id], notSame: [], keep: a.id });
    expect(await readReadiness()).toMatchObject({ total: 1, ready: 1 });
  });

  test("the unit column doesn't match the address: a person picks", async () => {
    const text = new TextDecoder().decode(csv({ address: "12 Oak St Unit A" }));
    const [header, row] = text.split("\n");
    await uploaded(new TextEncoder().encode(`${header},unit\n${row},"B"\n`));
    const id = await theQuestion();
    expect((await open(id)).choices.map((c) => c.value)).toEqual(["A"]);
    await answer(id, type("B"));
    expect(await openIds()).toEqual([]);
    await uploaded(csv({ address: "12 Oak St Unit B" }));
    expect(await readReadiness()).toMatchObject({ total: 1, ready: 1 });
  });

  test("a price that doesn't fit the ARV: the price is right, or the ARV is corrected", async () => {
    await uploaded(csv({ list_price: "30000" }, { address: "1 Pine St", list_price: "30000", arv_estimate: "310000" }));
    const [first, second] = await openIds("kind = 'value'");
    expect(await answer(first, pick(30000))).toMatchObject({ status: "saved" });
    expect(await answer(second, { how: "type", text: "$45,000", field: "arv_estimate" })).toMatchObject({ status: "saved" });
    expect(await valueOf("1 Pine St", "arv_estimate")).toEqual({ status: "person", value: 45000 });
    expect(await openIds("kind = 'value'")).toEqual([]);
    expect(await readReadiness()).toMatchObject({ ready: 2 });
  });
});

describe("the site", () => {
  const send = (id: string, body: unknown) =>
    answerRoute(new Request("http://localhost", { method: "POST", body: JSON.stringify(body) }), { params: Promise.resolve({ id }) });

  test("saves an answer, and explains what is wrong with a bad one", async () => {
    await uploaded(csv({ list_price: "12" }));
    const id = await theQuestion();
    const { version, seen } = await open(id);
    const body = { name: " Claire ", version, seen, input: type("210000") };

    expect((await send(id, { ...body, name: "" })).status).toBe(400);
    for (const broken of [null, {}, { ...body, seen: "x" }, { ...body, input: { how: "magic" } }]) {
      expect((await send(id, broken)).status).toBe(400);
    }
    expect((await send(id, { ...body, input: { how: "houses", same: ["1"], notSame: [], keep: "1" } })).status).toBe(422);
    const wrong = await send(id, { ...body, input: type("5") });
    expect([wrong.status, (await wrong.json()).error]).toEqual([422, expect.stringContaining("limits")]);
    expect((await send("999999", body)).status).toBe(404);
    expect((await send("abc", body)).status).toBe(404);

    const saved = await send(id, body);
    expect([saved.status, await saved.json()]).toMatchObject([200, { status: "saved" }]);
    const late = await send(id, { ...body, name: "Sam" });
    expect([late.status, await late.json()]).toEqual([409, { status: "answered", by: "Claire", text: "$210,000" }]);
  });
});
