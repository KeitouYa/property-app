import { ImportPanel } from "./import-panel";
import { readOverview } from "@/lib/importing/overview";

// Read the database on every request, never at build time.
export const dynamic = "force-dynamic";

export default async function Home() {
  const overview = await readOverview().catch((error) => {
    console.error("Home page could not read the database", error);
    return null;
  });

  return (
    <main>
      <h1>Property Data</h1>
      {overview === null ? (
        <p>Could not read the database. Try again in a minute.</p>
      ) : (
        <>
          <p>
            {count(overview.houses, "house")}, {count(overview.openQuestions, "open question")} for a person.
          </p>
          <ImportPanel imports={overview.imports} />
        </>
      )}
    </main>
  );
}

function count(number: number, word: string): string {
  return `${number.toLocaleString("en-US")} ${word}${number === 1 ? "" : "s"}`;
}
