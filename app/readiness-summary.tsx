import Link from "next/link";
import type { ReactNode } from "react";
import type { Readiness } from "@/lib/reporting/readiness";
import { formatCount, formatReady } from "./format";

/** The number the manager follows, and why the other houses aren't ready. */
export function ReadinessSummary({ readiness, children }: { readiness: Readiness; children?: ReactNode }) {
  const { ready, total, waiting, missing, both, lookAlikeSets, lookAlikeHouses } = readiness;
  return (
    <section>
      <h2>Houses ready to use</h2>
      <p className="big">{formatReady(readiness)}</p>
      <progress value={ready} max={Math.max(total, 1)} aria-label="Houses ready to use" />
      <p className="note">
        Nothing missing and nothing waiting for a person. <Link href="/houses">See all houses</Link>
        {total > 0 && (
          <>
            {" or "}
            <a href="/api/export">download them for Excel</a>
          </>
        )}
      </p>
      {children}
      <dl className="tiles">
        <div>
          <dt>Waiting for a person</dt>
          <dd>{waiting > 0 ? <Link href="/review">{formatCount(waiting, "house")}</Link> : "0 houses"}</dd>
        </div>
        <div>
          <dt>Missing information</dt>
          <dd>{missing > 0 ? <Link href="/houses?show=missing">{formatCount(missing, "house")}</Link> : "0 houses"}</dd>
          {both > 0 && <dd className="note">{both} of them also waiting</dd>}
        </div>
        <div>
          <dt>Look-alikes, counted separately</dt>
          <dd>
            {lookAlikeSets > 0 ? <Link href="/review/look-alikes">{formatCount(lookAlikeSets, "set")}</Link> : "0 sets"}
          </dd>
          <dd className="note">{formatCount(lookAlikeHouses, "house")}</dd>
        </div>
      </dl>
    </section>
  );
}
