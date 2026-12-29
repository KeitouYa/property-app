import { readStatusMessage } from "@/lib/status";

// Read the database on every request, never at build time.
export const dynamic = "force-dynamic";

export default async function Home() {
  const message = await readStatusMessage().catch((error) => {
    console.error("Home page could not read the database", error);
    return null;
  });

  return (
    <main>
      <h1>Property Data</h1>
      <p>{message === null ? "Could not read the database." : `Value from the database: ${message}`}</p>
    </main>
  );
}
