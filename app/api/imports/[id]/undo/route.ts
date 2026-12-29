import { ImportError } from "@/lib/import-error";
import { MAX_NAME_LENGTH } from "@/lib/importing/limits";
import { previewUndo, undoImport } from "@/lib/importing/undo";

/** How many answers would no longer count. Changes nothing. */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    return Response.json(await previewUndo((await params).id));
  } catch (error) {
    if (error instanceof ImportError) return Response.json({ error: error.message }, { status: 409 });
    console.error("Undo preview failed", error);
    return Response.json({ error: "Something went wrong. Nothing was changed, so you can try again." }, { status: 500 });
  }
}

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const body = await request.json().catch(() => null);
  const name = String(body?.name ?? "").trim().slice(0, MAX_NAME_LENGTH);
  if (!name) return Response.json({ error: "Enter your name, so others can see who undid this." }, { status: 400 });

  try {
    await undoImport((await params).id, name);
    return Response.json({ status: "undone" });
  } catch (error) {
    if (error instanceof ImportError) return Response.json({ error: error.message }, { status: 409 });
    console.error("Undo failed", error);
    return Response.json({ error: "Something went wrong. Nothing was changed, so you can try again." }, { status: 500 });
  }
}
