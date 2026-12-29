import { readImports } from "@/lib/importing/list";
import { readReadiness } from "@/lib/reporting/readiness";
import { ImportPanel } from "./import-panel";
import { ReadinessSummary } from "./readiness-summary";

// Read the database on every request, never at build time.
export const dynamic = "force-dynamic";

export default async function Home() {
  const data = await Promise.all([readReadiness(), readImports()]).catch((error) => {
    console.error("Home page could not read the database", error);
    return null;
  });

  return (
    <main>
      <h1>Property Data</h1>
      {data === null ? (
        <p>Could not read the database. Try again in a minute.</p>
      ) : (
        <>
          <ReadinessSummary readiness={data[0]} />
          <ImportPanel imports={data[1]} />
        </>
      )}
    </main>
  );
}
