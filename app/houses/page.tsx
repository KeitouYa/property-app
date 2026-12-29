import Link from "next/link";
import { type Filter, FILTERS, MAX_HOUSES, readHouseList } from "@/lib/review/house-list";
import { formatPlace, formatValue } from "@/lib/review/text";
import { formatCount } from "../format";

// Read the database on every request, never at build time.
export const dynamic = "force-dynamic";

const LABELS: Record<Filter, string> = {
  all: "All",
  ready: "Ready to use",
  waiting: "Waiting for a person",
  missing: "Missing information",
};

export default async function Houses({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { show, q } = await searchParams;
  const filter = FILTERS.find((name) => name === show) ?? "all";
  const search = typeof q === "string" ? q.trim().slice(0, 100) : "";
  const { total, houses } = await readHouseList(filter, search);

  return (
    <main>
      <Link href="/">Home</Link>
      <h1>Houses</h1>
      <p className="note">
        <a href="/api/export">Download all houses for Excel</a>. Values that are waiting for a person are left empty.
      </p>
      <section>
        <form>
          <label>
            Street, city or ZIP
            <input name="q" type="search" defaultValue={search} />
          </label>
          <label>
            Show
            <select name="show" defaultValue={filter}>
              {FILTERS.map((name) => (
                <option key={name} value={name}>
                  {LABELS[name]}
                </option>
              ))}
            </select>
          </label>
          <button>Search</button>
        </form>
      </section>
      <section>
        <h2>{formatCount(total, "house")}</h2>
        {total > MAX_HOUSES && <p className="note">The first {MAX_HOUSES} are shown. Search to find another one.</p>}
        <ul className="lines">
          {houses.map(({ id, values, missing, waiting }) => (
            <li key={id}>
              <Link href={`/houses/${id}`}>{formatPlace(values)}</Link>
              <span className="note">
                {[
                  values.list_price == null ? "No price" : formatValue("list_price", values.list_price),
                  waiting && LABELS.waiting,
                  missing && LABELS.missing,
                  !waiting && !missing && LABELS.ready,
                ]
                  .filter(Boolean)
                  .join(", ")}
              </span>
            </li>
          ))}
        </ul>
      </section>
    </main>
  );
}
