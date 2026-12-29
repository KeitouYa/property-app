import Link from "next/link";
import { type ImportSummary, readImports } from "@/lib/importing/list";
import { type Readiness, readReadiness } from "@/lib/reporting/readiness";
import { describeReady, describeWaiting, formatCount } from "./format";
import { Frame } from "./frame";
import { ImportForm } from "./import-form";
import { LineLink } from "./line-link";
import { LocalTime } from "./local-time";

// Read the database on every request, never at build time.
export const dynamic = "force-dynamic";

export default async function Home({ searchParams }: { searchParams: Promise<{ undone?: string }> }) {
  const [{ undone }, readiness, imports] = await Promise.all([searchParams, readReadiness(), readImports()]);
  const gone = imports.find((item) => item.id === undone && item.status === "undone");
  return (
    <Frame current="home">
      {gone && (
        <p role="status" className="banner">
          <strong>✓ {gone.fileName} is undone.</strong> Its rows are taken out of your houses.
        </p>
      )}
      {readiness.total === 0 ? <Start /> : <Overview readiness={readiness} />}
      {imports.length > 0 && <Files imports={imports} canImport={readiness.total > 0} />}
    </Frame>
  );
}

function Start() {
  return (
    <>
      <h1>Import a file to start</h1>
      <section>
        <p>
          Upload a CSV with houses. We clean it, put copies of the same house together, and show you which houses need a decision.
        </p>
        <ImportForm />
      </section>
    </>
  );
}

function Overview({ readiness }: { readiness: Readiness }) {
  const { ready, total, waiting, decisions, missing, both, lookAlikeSets } = readiness;
  const sets = formatCount(lookAlikeSets, "set");
  return (
    <>
      <h1>{describeReady(readiness)}</h1>
      <progress value={ready} max={total} aria-label="Houses ready to use" />

      <section className="next">
        <h2>What to do next</h2>
        {waiting > 0 ? (
          <>
            <p className="big">{describeWaiting(waiting, decisions)}</p>
            <p>For example two sources with different prices, or a price that can&apos;t be right.</p>
            <Link href="/review" className="button">
              See the houses
            </Link>
          </>
        ) : (
          <>
            <p className="big">Everything is decided. Download the houses.</p>
            {lookAlikeSets > 0 && <p>If you have time: {sets} of houses look alike and could be the same house.</p>}
            <p className="row">
              <Link href="/download" className="button">
                Go to download
              </Link>
              {lookAlikeSets > 0 && (
                <Link href="/review/look-alikes" className="button quiet">
                  Check look-alikes
                </Link>
              )}
            </p>
          </>
        )}
      </section>

      <section>
        <h2>All your houses</h2>
        <ul className="list">
          <LineLink href="/houses?show=ready" title={`Ready: ${ready}`}>
            Nothing missing and nothing to decide
          </LineLink>
          <LineLink href="/review" title={`Waiting for a decision: ${waiting}`}>
            {waiting > 0 ? "You can fix these now" : "All done"}
          </LineLink>
          <LineLink href="/houses?show=missing" title={`Missing information: ${missing}`}>
            <span className="soft">
              You can&apos;t fix these here. A later file can fill them in.
              {both > 0 && ` ${both} of them also ${both === 1 ? "needs" : "need"} a decision.`}
            </span>
          </LineLink>
          <LineLink href="/review/look-alikes" title={`Look-alikes: ${sets}`}>
            Optional. A house can be ready and still look like another one
          </LineLink>
        </ul>
      </section>
    </>
  );
}

function Files({ imports, canImport }: { imports: ImportSummary[]; canImport: boolean }) {
  return (
    <section>
      <h2>Your files</h2>
      <ul className="list">
        {imports.map((item) =>
          item.status === "done" ? (
            <LineLink key={item.id} href={`/imports/${item.id}`} title={item.fileName}>
              <span className="soft">
                Imported <LocalTime at={item.importedAt} /> by {item.uploadedBy ?? "unknown"}. {describeFile(item)}
              </span>
            </LineLink>
          ) : (
            <li key={item.id}>
              <span>{item.fileName}</span>
              <span className="soft">
                {item.status === "failed" ? "Not imported" : `Undone by ${item.undoneBy ?? "unknown"}`}. Uploaded{" "}
                <LocalTime at={item.importedAt} /> by {item.uploadedBy ?? "unknown"}. {item.error}
              </span>
            </li>
          ),
        )}
      </ul>
      {canImport && (
        <details>
          <summary>Import another file</summary>
          <ImportForm />
        </details>
      )}
    </section>
  );
}

function describeFile({ rows, houses, waiting }: ImportSummary): string {
  const size = `${formatCount(rows, "row")}, ${formatCount(houses, "house")}`;
  return waiting > 0 ? `${size}, ${waiting} waiting for a decision` : size;
}
