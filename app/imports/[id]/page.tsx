import Link from "next/link";
import { notFound } from "next/navigation";
import { describeReady, describeWaiting, formatCount, formatReady, formatShare } from "@/app/format";
import { Frame } from "@/app/frame";
import { LocalTime } from "@/app/local-time";
import type { Problem, ProblemGroup } from "@/lib/reporting/problems";
import { type Readiness, readReadiness } from "@/lib/reporting/readiness";
import { readReport, type Report } from "@/lib/reporting/report";
import { UndoBox } from "./undo-box";

// Read the database on every request, never at build time.
export const dynamic = "force-dynamic";

interface Props {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ new?: string }>;
}

export default async function ImportReport({ params, searchParams }: Props) {
  const { id } = await params;
  const isNew = (await searchParams).new !== undefined;
  const [report, readiness] = await Promise.all([readReport(id), readReadiness()]);
  if (!report) notFound();
  const { fileName, status, error, rows, importedAt, uploadedBy, undoneBy } = report;

  return (
    <Frame current="home">
      <Link href="/" className="back">
        ‹ Home
      </Link>
      {isNew && status === "done" && (
        <p role="status" className="banner">
          <strong>✓ {fileName} is imported.</strong> {formatCount(rows, "row")} read and cleaned.
        </p>
      )}
      <h1>{status === "done" ? `What we found in ${fileName}` : fileName}</h1>
      <p className="soft">
        Uploaded <LocalTime at={importedAt} /> by {uploadedBy ?? "unknown"}
      </p>
      {status === "failed" && <p className="banner warn">This file was not imported. {error}</p>}
      {status === "undone" && <p className="banner warn">Undone by {undoneBy ?? "unknown"}. Its rows are no longer used.</p>}
      {status === "done" && (
        <>
          <Arrival report={report} readiness={readiness} />
          <Next report={report} readiness={readiness} />
          <Problems problems={report.problems} />
          <section>
            <Sources report={report} />
            <UndoBox id={id} fileName={fileName} />
          </section>
        </>
      )}
    </Frame>
  );
}

/** What the file brought. After the first file, also what it changed. */
function Arrival({ report, readiness }: { report: Report; readiness: Readiness }) {
  const { newHouses, knownHouses, rowsLeftOut, readyBefore, readyAfter, askedAgain } = report;
  const columns = (
    <>
      {report.missingColumns.length > 0 && <p>Columns this file doesn&apos;t have: {report.missingColumns.join(", ")}.</p>}
      {report.unrecognizedColumns.length > 0 && <p>Columns we didn&apos;t recognize: {report.unrecognizedColumns.join(", ")}.</p>}
    </>
  );
  if (!readyBefore) {
    return (
      <>
        <p>{describeFirst(report)}</p>
        {columns}
      </>
    );
  }
  const isChanged = readyAfter?.ready !== readiness.ready || readyAfter.total !== readiness.total;
  return (
    <section>
      <h2>What this file changed</h2>
      <table className="numbers">
        <tbody>
          <Line name="New houses" value={newHouses} />
          <Line name="Houses we already had" value={knownHouses} />
          <Line name="Rows left out, because they have no address" value={rowsLeftOut} />
          <Line name="Ready to use before this file" value={formatReady(readyBefore)} />
          {readyAfter && <Line name="Ready to use after this file" value={formatReady(readyAfter)} />}
          {isChanged && <Line name="Ready to use now" value={formatReady(readiness)} />}
        </tbody>
      </table>
      {askedAgain > 0 && (
        <p>
          <strong>
            {formatCount(askedAgain, "house")} that {askedAgain === 1 ? "was" : "were"} already decided {askedAgain === 1 ? "needs" : "need"} a new decision.
          </strong>{" "}
          This file has a value nobody had seen before.
        </p>
      )}
      {columns}
    </section>
  );
}

function Line({ name, value }: { name: string; value: string | number }) {
  return (
    <tr>
      <th scope="row">{name}</th>
      <td>{value}</td>
    </tr>
  );
}

function describeFirst({ rows, newHouses, knownHouses, rowsLeftOut, problems }: Report): string {
  const known = knownHouses > 0 ? ` and ${formatCount(knownHouses, "house")} we already had` : "";
  const parts = [`${formatCount(rows, "row")}: ${formatCount(newHouses, "new house")}${known}.`];
  const together = problems.find((problem) => problem.label === "Same house more than once")?.before ?? 0;
  if (together > 0) parts.push(`${formatCount(together, "house")} came in more than once, so we put their rows together.`);
  if (rowsLeftOut > 0) parts.push(`${formatCount(rowsLeftOut, "row")} left out, because there is no address.`);
  return parts.join(" ");
}

function Next({ report, readiness }: { report: Report; readiness: Readiness }) {
  const { waiting, decisions } = readiness;
  return (
    <section className="next">
      <h2>What to do next</h2>
      {waiting > 0 ? (
        <>
          <p className="big">{describeWaiting(waiting, decisions)}</p>
          <p>
            {report.waiting < waiting && `${report.waiting || "None"} of them ${report.waiting === 1 ? "is" : "are"} in this file. `}
            {describeReady(readiness)} already.
          </p>
          <Link href="/review" className="button">
            See the houses
          </Link>
        </>
      ) : (
        <>
          <p className="big">Everything is decided</p>
          <p>{describeReady(readiness)}.</p>
          <Link href="/download" className="button">
            Go to download
          </Link>
        </>
      )}
    </section>
  );
}

const GROUPS: [ProblemGroup, string, string][] = [
  ["waiting", "Waiting for you", "Only a person can decide these."],
  ["missing", "Missing information", "You can't fix these here. A later file can fill them in."],
  ["done", "Solved", "Nothing to do."],
  ["marked", "Kept and marked", "Nothing to do. We don't know what is right, so nothing was changed."],
];

function Problems({ problems }: { problems: Problem[] }) {
  return (
    <section>
      <h2>Problems in this file</h2>
      <p className="soft">
        {problems.length > 0 ? "Counted in houses: when the file arrived, and now." : "We found nothing wrong."}
      </p>
      {GROUPS.map(([group, title, help]) => {
        const found = problems.filter((problem) => problem.group === group);
        if (found.length === 0) return null;
        return (
          <div key={group}>
            <h3>{title}</h3>
            <p className="soft">{help}</p>
            <table className="numbers">
              <thead>
                <tr>
                  <th scope="col">Problem</th>
                  <th scope="col">Before</th>
                  <th scope="col">Now</th>
                </tr>
              </thead>
              <tbody>
                {found.map(({ label, before, after, outcome }) => (
                  <tr key={label}>
                    <th scope="row">
                      {label}
                      {group === "done" && <span className="soft">{outcome}</span>}
                    </th>
                    <td>{before}</td>
                    <td>{after}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        );
      })}
    </section>
  );
}

function Sources({ report }: { report: Report }) {
  return (
    <details>
      <summary>Which source sends the worst data</summary>
      <p className="soft">Rows with a value that is missing, clearly wrong or can&apos;t be read. Worst first.</p>
      <table className="numbers">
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
    </details>
  );
}
