import { readStatusMessage } from "@/lib/status";

// Read the database on every request, never at build time.
export const dynamic = "force-dynamic";

export async function GET() {
  try {
    return Response.json({ status: "ok", message: await readStatusMessage() });
  } catch (error) {
    // Details go to the server log, not to the public.
    console.error("Health check failed", error);
    return Response.json({ status: "error" }, { status: 503 });
  }
}
