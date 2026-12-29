import { FixList } from "../fix-list";

// Read the database on every request, never at build time.
export const dynamic = "force-dynamic";

/** Houses that could be the same one. */
export default async function LookAlikes({ searchParams }: { searchParams: Promise<{ skipped?: string }> }) {
  return (
    <FixList kind="lookAlikes" skipped={(await searchParams).skipped}>
      <p>
        These houses have different addresses, but exactly the same details. One can be a typo of the other.{" "}
        <strong>This is optional:</strong> they can be ready to use either way.
      </p>
    </FixList>
  );
}
