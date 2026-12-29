import { ImportError } from "@/lib/import-error";
import { MAX_NAME_LENGTH } from "@/lib/importing/limits";
import type { Value } from "@/lib/merging/house";
import { type AnswerInput, saveAnswer } from "@/lib/review/answer";

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const body = await request.json().catch(() => null);
  const person = String(body?.name ?? "").trim().slice(0, MAX_NAME_LENGTH);
  if (!person) return Response.json({ error: "Enter your name, so others can see who decided this." }, { status: 400 });
  const input = readInput(body.input);
  const { version, seen, confirmed } = body;
  if (!input || typeof version !== "string" || !isList(seen)) {
    return Response.json({ error: "Choose an answer first." }, { status: 400 });
  }

  try {
    const questionId = (await params).id;
    const result = await saveAnswer({ questionId, person, version, seen, input, confirmed: confirmed === true });
    if (result.status === "not-found") return Response.json({ error: "This question doesn't exist." }, { status: 404 });
    const isLate = result.status === "answered" || result.status === "changed";
    return Response.json(result, { status: isLate ? 409 : 200 });
  } catch (error) {
    if (error instanceof ImportError) return Response.json({ error: `${error.message}.` }, { status: 422 });
    console.error("Saving an answer failed", error);
    return Response.json({ error: "Something went wrong. Nothing was saved, so you can try again." }, { status: 500 });
  }
}

const isValue = (value: unknown): value is Value => typeof value === "string" || typeof value === "number";
const isList = (value: unknown): value is Value[] => Array.isArray(value) && value.every(isValue);
const isIds = (value: unknown): value is string[] => isList(value) && value.every((id) => typeof id === "string");

/** null if it isn't an answer we know. */
function readInput(input: unknown): AnswerInput | null {
  if (typeof input !== "object" || input === null || !("how" in input)) return null;
  const { how, value, text, field, zip, state, same, notSame, keep } = input as Record<string, unknown>;
  if (how === "empty") return { how };
  if (how === "pick" && isValue(value)) return { how, value };
  if (how === "type" && typeof text === "string") {
    return { how, text: text.slice(0, 200), field: field === "arv_estimate" ? field : undefined };
  }
  if (how === "place" && typeof zip === "string" && typeof state === "string") return { how, zip: zip.slice(0, 200), state: state.slice(0, 200) };
  if (how === "houses" && isIds(same) && isIds(notSame) && typeof keep === "string") return { how, same, notSame, keep };
  return null;
}
