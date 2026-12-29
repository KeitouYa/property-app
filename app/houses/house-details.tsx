import { type FileRow, type HouseDetails, MAX_HISTORY } from "@/lib/review/house";
import { describeChange, fieldName, formatValue } from "@/lib/review/text";
import { LocalTime } from "../local-time";

const describeRow = ({ source, fileName, rowNumber }: FileRow) => `${source ?? "No source"}, ${fileName} row ${rowNumber}`;

/** Every value, the row or person it came from, and what the other rows said. */
export function HouseValues({ house }: { house: HouseDetails }) {
  return (
    <section>
      <h2>Where each value came from</h2>
      <table className="values">
        <tbody>
          {house.values
            .filter(({ field, value }) => field !== "unit" || value !== null)
            .map(({ field, value, reason, from, unused }) => (
              <tr key={field}>
                <th scope="row">{fieldName(field)}</th>
                <td>
                  <strong className={value === null ? "missing" : undefined}>{formatValue(field, value)}</strong>
                  {from && <span className="note">{describeRow(from)}</span>}
                  <span className="note">{reason}</span>
                  {unused.length > 0 && (
                    <details>
                      <summary>Not used: {unused.length}</summary>
                      {unused.map((row, i) => (
                        <span key={i} className="note">
                          {row.original ? `"${row.original}"` : "Empty"} from {describeRow(row)}. {row.reason}
                        </span>
                      ))}
                    </details>
                  )}
                </td>
              </tr>
            ))}
        </tbody>
      </table>
    </section>
  );
}

/** Status, dates and prices change over time, so every listing is shown. */
export function HouseListings({ house }: { house: HouseDetails }) {
  return (
    <section>
      <h2>Listings</h2>
      <ul className="lines">
        {house.listings.map((row) => (
          <li key={`${row.fileName} ${row.rowNumber}`}>
            <strong>{row.source ?? "No source"}</strong>
            <span>
              {[row.price && `Price "${row.price}"`, row.status, row.listedDate && `listed ${row.listedDate}`, row.daysListed !== null && `${row.daysListed} days listed`]
                .filter(Boolean)
                .join(", ")}
            </span>
            <span className="note">
              {row.address}. {row.fileName} row {row.rowNumber}, uploaded by {row.uploadedBy ?? "unknown"}
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Every change, who or what made it, and why. */
export function HouseHistory({ house }: { house: HouseDetails }) {
  return (
    <section>
      <h2>Who changed what</h2>
      <p className="note">Newest first. The uploaded rows themselves never change.</p>
      <ul className="lines">
        {house.history.map((line) => (
          <li key={line.id}>
            <span>
              <strong>{line.person ?? "Automatic rule"}</strong> {describeChange(line)}
            </span>
            <span className="note">{line.reason}</span>
            <span className="note">
              <LocalTime at={line.at} />
              {line.fileName && `, ${line.fileName}${line.rowNumber ? ` row ${line.rowNumber}` : ""}`}
            </span>
          </li>
        ))}
      </ul>
      {house.history.length === 0 && <p>Nothing was changed. Every value is as it arrived.</p>}
      {house.history.length === MAX_HISTORY && <p className="note">Only the newest {MAX_HISTORY} changes are shown.</p>}
    </section>
  );
}
