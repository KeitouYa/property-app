import Link from "next/link";
import { formatCount } from "@/app/format";
import { LocalTime } from "@/app/local-time";
import { isBlank } from "@/lib/cleaning/text";
import { type FieldDetails, type FileRow, type HouseDetails, MAX_HISTORY } from "@/lib/review/house";
import { describeChange, fieldName, formatValue } from "@/lib/review/text";

export const describeRow = ({ source, fileName, rowNumber }: FileRow) => `${source ?? "No source"}, ${fileName} row ${rowNumber}`;

/** Every value and where it came from. The ones with a problem are first. */
export function HouseValues({ house }: { house: HouseDetails }) {
  const open = new Set(house.waiting.flatMap(({ undecided }) => undecided));
  const asked = new Set(house.waiting.map(({ field }) => field));
  const isProblem = ({ field }: FieldDetails) => open.has(field) || house.missing.includes(field);
  const isOneRow = house.listings.length === 1;
  const values = house.values
    .filter(({ field, value }) => field !== "unit" || value !== null || open.has(field))
    .sort((a, b) => Number(isProblem(b)) - Number(isProblem(a)));
  return (
    <section>
      <h2>All values</h2>
      {!isOneRow && (
        <p className="soft">This house has {house.listings.length} rows. They agree on every value where nothing else is said.</p>
      )}
      <table className="values">
        <tbody>
          {values.map((details) => (
            <tr key={details.field}>
              <th scope="row">{fieldName(details.field)}</th>
              <td>
                <strong className={isProblem(details) ? "wait" : undefined}>
                  {open.has(details.field) ? "Not decided yet" : details.value !== null ? formatValue(details.field, details.value) : "Missing"}
                </strong>
                {open.has(details.field) && details.value !== null && (
                  <span className="soft">
                    We don&apos;t use {formatValue(details.field, details.value)} until someone decides, so it&apos;s empty in the download
                  </span>
                )}
                {isOneRow ? <OneRowNotes details={details} /> : <Notes details={details} />}
                {details.answered && !asked.has(details.field) && <Link href={`/review/${details.answered}?change`}>Change this answer</Link>}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

/** The page already says which row it is, so only what is special about this value. */
function OneRowNotes({ details: { status, reason, unused } }: { details: FieldDetails }) {
  const original = unused[0]?.original ?? "";
  return (
    <>
      {status !== "agreed" && status !== "empty" && <span className="soft">{reason}</span>}
      {!isBlank(original) && <span className="soft">Not used: {unused[0].reason}</span>}
    </>
  );
}

/** The row or person it came from, and what the other rows said. The page already says that the rest agrees. */
function Notes({ details: { status, from, reason, unused } }: { details: FieldDetails }) {
  if (status === "agreed" && unused.length === 0) return null;
  return (
    <>
      {from && <span className="soft">{describeRow(from)}</span>}
      <span className="soft">{reason}</span>
      {unused.length > 0 && (
        <details>
          <summary>Not used: {unused.length}</summary>
          {unused.map((row, i) => (
            <span key={i} className="soft">
              {row.original ? `"${row.original}"` : "Empty"} from {describeRow(row)}. {row.reason}
            </span>
          ))}
        </details>
      )}
    </>
  );
}

/** Status, dates and prices change over time, so every listing is shown. */
export function HouseListings({ house: { listings } }: { house: HouseDetails }) {
  return (
    <details>
      <summary>{formatCount(listings.length, "listing")}</summary>
      <ul className="list">
        {listings.map((row) => (
          <li key={`${row.fileName} ${row.rowNumber}`}>
            <strong>{row.source ?? "No source"}</strong>
            <span>
              {[
                row.price && `Price "${row.price}"`,
                row.status,
                row.listedDate ? `listing date ${row.listedDate}` : "no listing date",
                row.daysListed !== null && `${formatCount(row.daysListed, "day")} listed`,
              ]
                .filter(Boolean)
                .join(", ")}
            </span>
            <span className="soft">
              {row.address}. {row.fileName} row {row.rowNumber}, uploaded by {row.uploadedBy ?? "unknown"}
            </span>
          </li>
        ))}
      </ul>
    </details>
  );
}

/** Every change, who or what made it, and why. */
export function HouseHistory({ house: { history } }: { house: HouseDetails }) {
  return (
    <details>
      <summary>History: {formatCount(history.length, "change")}</summary>
      <p className="soft">
        {history.length > 0 ? "Who changed what, newest first. The uploaded rows themselves never change." : "Nothing was changed. Every value is as it arrived."}
      </p>
      <ul className="list">
        {history.map((line) => (
          <li key={line.id}>
            <span>
              <strong>{line.person ?? "Automatic rule"}</strong> {describeChange(line)}
            </span>
            <span className="soft">{line.reason}</span>
            <span className="soft">
              <LocalTime at={line.at} />
              {line.fileName && `, ${line.fileName}${line.rowNumber ? ` row ${line.rowNumber}` : ""}`}
            </span>
          </li>
        ))}
      </ul>
      {history.length === MAX_HISTORY && <p className="soft">Only the newest {MAX_HISTORY} changes are shown.</p>}
    </details>
  );
}
