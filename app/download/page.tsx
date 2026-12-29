import Link from "next/link";
import { readReadiness } from "@/lib/reporting/readiness";
import { describeWaiting, formatCount } from "../format";
import { Frame, NothingYet } from "../frame";
import { DownloadButton } from "./download-button";

// Read the database on every request, never at build time.
export const dynamic = "force-dynamic";

export default async function Download() {
  const { total, ready, waiting, decisions, missing, both } = await readReadiness();
  if (total === 0) {
    return (
      <Frame current="download">
        <NothingYet />
      </Frame>
    );
  }
  const all = formatCount(total, "house");
  return (
    <Frame current="download">
      <h1>Download</h1>
      {waiting > 0 && (
        <section className="problems">
          <p className="big">{describeWaiting(waiting, decisions)}</p>
          <p>You can download now. Values that are not decided yet are empty in the file, with the possible ones next to them.</p>
          <Link href="/review" className="button quiet">
            Fix them first
          </Link>
        </section>
      )}
      <section>
        <h2>One file for Excel with all {all}</h2>
        <ul className="list">
          <li>
            <span>
              <strong>{ready}</strong> ready to use
            </span>
          </li>
          <li>
            <span>
              <strong>{waiting}</strong> waiting for a decision
            </span>
          </li>
          <li>
            <span>
              <strong>{missing}</strong> missing information{both > 0 && `, ${both} of them also waiting`}
            </span>
          </li>
        </ul>
        <p className="soft">Each house says if it&apos;s ready, what is still open and which houses look like it.</p>
        <DownloadButton>Download {all}</DownloadButton>
      </section>
    </Frame>
  );
}
