import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { fieldLabel } from "@/lib/cleaning/text";
import { type HouseDetails, readHouse } from "@/lib/review/house";
import { formatPlace } from "@/lib/review/text";
import { HouseHistory, HouseListings, HouseValues } from "../house-details";

// Read the database on every request, never at build time.
export const dynamic = "force-dynamic";

export default async function HousePage({ params }: { params: Promise<{ id: string }> }) {
  const house = await readHouse((await params).id);
  if (!house) notFound();
  if ("mergedInto" in house) redirect(`/houses/${house.mergedInto}`);

  return (
    <main>
      <Link href="/houses">All houses</Link>
      <h1>{formatPlace(Object.fromEntries(house.values.map(({ field, value }) => [field, value])))}</h1>
      <Status house={house} />
      <HouseValues house={house} />
      <HouseListings house={house} />
      <HouseHistory house={house} />
    </main>
  );
}

function Status({ house }: { house: HouseDetails }) {
  const { missing, waiting, questions, values } = house;
  const asked = new Set(questions.map((question) => question.field));
  const empty = values.filter(({ field, value }) => value === null && field !== "unit" && !asked.has(field));
  return (
    <section>
      <h2>{missing || waiting ? "Not ready to use" : "Ready to use"}</h2>
      {missing && <p>Missing: {empty.map(({ field }) => fieldLabel(field)).join(", ")}.</p>}
      <ul className="lines">
        {questions.map(({ id, kind, field, reason }) => (
          <li key={id}>
            <Link href={`/review/${id}`}>
              {kind === "value" ? `Decide on the ${fieldLabel(field!)}` : "Decide if this is the same house as another one"}
            </Link>
            <span className="note">{reason}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}
