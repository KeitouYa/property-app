import { ImportError } from "@/lib/import-error";
import { importFile, UNEXPECTED_ERROR } from "@/lib/importing/import-file";
import { FILE_TOO_BIG, MAX_FILE_BYTES, MAX_NAME_LENGTH } from "@/lib/importing/limits";

export async function POST(request: Request) {
  const form = await request.formData().catch(() => null);
  const file = form?.get("file");
  const name = String(form?.get("name") ?? "").trim().slice(0, MAX_NAME_LENGTH);
  if (!(file instanceof File) || !file.name) return Response.json({ error: "Choose a CSV file." }, { status: 400 });
  if (!name) return Response.json({ error: "Enter your name, so others can see who imported this." }, { status: 400 });
  if (file.size > MAX_FILE_BYTES) return Response.json({ error: FILE_TOO_BIG }, { status: 413 });

  try {
    const bytes = new Uint8Array(await file.arrayBuffer());
    return Response.json(await importFile({ fileName: file.name, bytes, uploadedBy: name }));
  } catch (error) {
    if (error instanceof ImportError) return Response.json({ error: error.message }, { status: 422 });
    // Details go to the server log, not to the public.
    console.error("Import failed", error);
    return Response.json({ error: UNEXPECTED_ERROR }, { status: 500 });
  }
}
