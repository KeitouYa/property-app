import { toCsv } from "@/lib/exporting/csv";
import { readExport } from "@/lib/exporting/houses";

// Read the database on every request, never at build time.
export const dynamic = "force-dynamic";

/** All houses as a file for Excel. */
export async function GET(request: Request) {
  try {
    const csv = toCsv(await readExport(new URL(request.url).origin));
    const today = new Date().toISOString().slice(0, 10);
    return new Response(csv, {
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="houses-${today}.csv"`,
        "Cache-Control": "no-store",
      },
    });
  } catch (error) {
    // Details go to the server log, not to the public.
    console.error("Export failed", error);
    return new Response("The file could not be made. Go back and try again in a minute.", { status: 500 });
  }
}
