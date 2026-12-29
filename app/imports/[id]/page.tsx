import Link from "next/link";
import { notFound } from "next/navigation";
import { formatCount, formatReady, formatShare } from "@/app/format";
import { LocalTime } from "@/app/local-time";
import { ReadinessSummary } from "@/app/readiness-summary";
import { readReadiness } from "@/lib/reporting/readiness";
import { readReport, type Report } from "@/lib/reporting/report";

// Read the database on every request, never at build time.
export const dynamic = "force-dynamic";

export default async function ImportReport({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const data = await Promise.all([readReport(id), readReadiness()]).catch((error) => {
    console.error("Report page could not read the database", error);
    return null;
  });
  if (data === null) return <main>Could not read the database. Try again in a minute.</main>;
  const [report, readiness] = data;
  if (!report) notFound();

  return (
    <main>
      <Link href="/">All imports</Link>
      <h1>{report.fileName}</h1>
      <p className="note">
        Imported <LocalTime at={report.importedAt} /> by {report.uploadedBy ?? "unknown"}
      </p>
      {report.status === "failed" && <p>This import failed. {report.error}</p>}
      {report.status === "undone" && <p>Undone by {report.undoneBy}. Its rows are no longer used.</p>}
      {report.status === "done" && (
        <>
          <p>{describeArrival(report)}</p>
          {report.missingColumns.length > 0 && <p>Missing columns: {report.missingColumns.join(", ")}</p>}
          {report.unrecognizedColumns.length > 0 && (
            <p>Columns we didn&apos;t recognize: {report.unrecognizedColumns.join(", ")}</p>
          )}
          <ReadinessSummary readiness={readiness}>
            <p className="note">{describeProgress(report)}</p>
          </ReadinessSummary>
          <Problems report={report} />
          <Sources report={report} />
        </>
      )}
    </main>
  );
}

function Problems({ report }: { report: Report }) {
  return (
    <section>
      <h2>Problems in this file</h2>
      <p className="note">Houses with each problem when the file arrived, and houses where it is still open now.</p>
      <table>
        <thead>
          <tr>
            <th scope="col">Problem</th>
            <th scope="col">Before</th>
            <th scope="col">After</th>
          </tr>
        </thead>
        <tbody>
          {report.problems.map(({ label, before, after, outcome }) => (
            <tr key={label}>
              <th scope="row">
                {label}
                <span className="note">{outcome}</span>
              </th>
              <td>{before}</td>
              <td>{after}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {report.problems.length === 0 && <p>No problems found.</p>}
    </section>
  );
}

function Sources({ report }: { report: Report }) {
  return (
    <section>
      <h2>Sources, worst first</h2>
      <p className="note">Rows with a missing or clearly wrong value.</p>
      <table>
        <thead>
          <tr>
            <th scope="col">Source</th>
            <th scope="col">Last file</th>
            <th scope="col">This file</th>
          </tr>
        </thead>
        <tbody>
          {report.sources.map(({ source, now, last }) => (
            <tr key={source}>
              <th scope="row">{source}</th>
              <td>{last ? formatShare(last.bad, last.rows) : "First file"}</td>
              <td>{formatShare(now.bad, now.rows)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

function describeArrival({ rows, newHouses, knownHouses, rowsLeftOut }: Report): string {
  const parts = [`${formatCount(rows, "row")}: ${formatCount(newHouses, "new house")}`];
  if (knownHouses > 0) parts.push(`${formatCount(knownHouses, "house")} we already had`);
  if (rowsLeftOut > 0) parts.push(`${formatCount(rowsLeftOut, "row")} left out because there is no address`);
  return `${parts.join(", ")}.`;
}

function describeProgress({ readyAfter, readyBefore }: Report): string {
  if (!readyAfter) return "The number after this import wasn't saved.";
  const after = `After this import: ${formatReady(readyAfter)}.`;
  return readyBefore ? `${after} After the one before it: ${formatReady(readyBefore)}.` : `${after} This is the first one we have.`;
}
