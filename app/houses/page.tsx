import Link from "next/link";
import { fieldLabel } from "@/lib/cleaning/text";
import { readReadiness } from "@/lib/reporting/readiness";
import { type Filter, FILTERS, type HouseLine, MAX_HOUSES, readHouseList } from "@/lib/review/house-list";
import { formatPlace, formatValue } from "@/lib/review/text";
import { formatCount } from "../format";
import { Frame, NothingYet } from "../frame";
import { LineLink } from "../line-link";

// Read the database on every request, never at build time.
export const dynamic = "force-dynamic";

const NAMES: Record<Filter, string> = { all: "All", ready: "Ready", waiting: "Waiting", missing: "Missing" };

export default async function Houses({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { show, q } = await searchParams;
  const filter = FILTERS.find((name) => name === show) ?? "all";
  const search = typeof q === "string" ? q.trim().slice(0, 100) : "";
  const [{ total, houses }, readiness] = await Promise.all([readHouseList(filter, search), readReadiness()]);
  if (readiness.total === 0) {
    return (
      <Frame current="houses">
        <NothingYet />
      </Frame>
    );
  }

  const linkTo = (name: Filter) => `/houses?${new URLSearchParams({ show: name, ...(search && { q: search }) })}`;
  return (
    <Frame current="houses">
      <h1>Houses</h1>
      <nav className="tabs" aria-label="Show">
        {FILTERS.map((name) => (
          <Link key={name} href={linkTo(name)} aria-current={name === filter ? "page" : undefined}>
            <strong>{name === "all" ? readiness.total : readiness[name]}</strong>
            {NAMES[name]}
          </Link>
        ))}
      </nav>
      {filter === "waiting" && readiness.waiting > 0 && (
        <p>
          <Link href="/review">Go through them one by one</Link>
        </p>
      )}
      {filter === "missing" && <p className="soft">You can&apos;t fill these in here. A later file that has the value does it for you.</p>}
      <form className="search">
        <input type="hidden" name="show" value={filter} />
        <label>
          Search by street, city or ZIP
          <input key={search} name="q" type="search" defaultValue={search} />
        </label>
        <button className="quiet">Search</button>
      </form>
      <section>
        {search && (
          <p>
            {formatCount(total, "house")} with &quot;{search}&quot;. <Link href={`/houses?show=${filter}`}>Clear the search</Link>
          </p>
        )}
        {total > MAX_HOUSES && <p className="soft">The first {MAX_HOUSES} are shown. Search to find another one.</p>}
        {total === 0 && !search && <p>No houses here.</p>}
        <ul className="list">
          {houses.map((house) => (
            <LineLink key={house.id} href={`/houses/${house.id}`} title={formatPlace(house.values)}>
              <Facts house={house} />
            </LineLink>
          ))}
        </ul>
      </section>
    </Frame>
  );
}

/** What is wrong, or that nothing is, and the price. */
function Facts({ house: { waiting, missing, values } }: { house: HouseLine }) {
  const isReady = waiting.length + missing.length === 0;
  // A price nobody decided on yet is empty in the download too.
  const isDecided = !waiting.some(({ undecided }) => undecided.includes("list_price"));
  const price = isDecided ? values.list_price : null;
  return (
    <>
      {waiting.map(({ id, text }) => (
        <span key={id} className="wait">
          {text}
        </span>
      ))}
      {missing.length > 0 && <span className="wait">Missing: {missing.map(fieldLabel).join(", ")}</span>}
      <span>
        {isReady && <span className="good">Ready</span>}
        {isReady && price != null && " · "}
        {price != null && formatValue("list_price", price)}
      </span>
    </>
  );
}
