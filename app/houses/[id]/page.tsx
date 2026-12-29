import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { formatCount } from "@/app/format";
import { Frame } from "@/app/frame";
import { describeMissing, ReadyPill } from "@/app/house-status";
import { LocalTime } from "@/app/local-time";
import { fieldLabel } from "@/lib/cleaning/text";
import { type HouseDetails, readHouse } from "@/lib/review/house";
import { formatPlace } from "@/lib/review/text";
import { describeRow, HouseHistory, HouseListings, HouseValues } from "./details";

// Read the database on every request, never at build time.
export const dynamic = "force-dynamic";

export default async function HousePage({ params }: { params: Promise<{ id: string }> }) {
  const house = await readHouse((await params).id);
  if (!house) notFound();
  if ("mergedInto" in house) redirect(`/houses/${house.mergedInto}`);
  const [onlyRow, ...otherRows] = house.listings;

  return (
    <Frame current="houses">
      <Link href="/houses" className="back">
        ‹ All houses
      </Link>
      <h1>{formatPlace(Object.fromEntries(house.values.map(({ field, value }) => [field, value])))}</h1>
      <p>
        <ReadyPill state={house} />
      </p>
      {otherRows.length === 0 && <p className="soft">Everything here comes from one row: {describeRow(onlyRow)}.</p>}
      <Problems house={house} />
      <LookAlikes house={house} />
      <HouseValues house={house} />
      <section>
        <HouseListings house={house} />
        <HouseHistory house={house} />
      </section>
    </Frame>
  );
}

function Problems({ house: { waiting, missing } }: { house: HouseDetails }) {
  if (waiting.length + missing.length === 0) return null;
  return (
    <section className="problems">
      <h2>Problems</h2>
      {waiting.map(({ id, field, text, comeback }) => (
        <div key={id}>
          <p className="big">{text}</p>
          {comeback && (
            <p>
              This was decided before. {comeback.decided} on <LocalTime at={comeback.at} />. {comeback.since}
            </p>
          )}
          <Link href={`/review/${id}`} className="button">
            {field ? `Decide on the ${fieldLabel(field)}` : "Decide if it's the same house"}
          </Link>
        </div>
      ))}
      {missing.length > 0 && <p>{describeMissing(missing)}</p>}
    </section>
  );
}

function LookAlikes({ house: { lookAlikes } }: { house: HouseDetails }) {
  if (lookAlikes.length === 0) return null;
  return (
    <section>
      {lookAlikes.map(({ id, houses }) => (
        <p key={id}>
          Looks like {houses === 2 ? "another house" : `${formatCount(houses - 1, "other house")}`} with the same details.{" "}
          <Link href={`/review/${id}`}>Compare them</Link>
        </p>
      ))}
    </section>
  );
}
