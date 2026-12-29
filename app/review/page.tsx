import { FixList } from "./fix-list";

// Read the database on every request, never at build time.
export const dynamic = "force-dynamic";

/** Decisions that keep a house from being ready. */
export default async function Review({ searchParams }: { searchParams: Promise<{ skipped?: string }> }) {
  return <FixList kind="decisions" skipped={(await searchParams).skipped} />;
}
