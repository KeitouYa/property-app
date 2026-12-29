import Link from "next/link";
import type { ReactNode } from "react";
import { Frame, NothingYet } from "@/app/frame";
import { LineLink } from "@/app/line-link";
import { readReadiness } from "@/lib/reporting/readiness";
import { MAX_LINES, nextOpen, readFixList, readQueue, readStreet } from "@/lib/review/queue";

interface Props {
  kind: "decisions" | "lookAlikes";
  /** A question they just skipped. */
  skipped?: string;
  children?: ReactNode;
}

/** The list of houses to fix or to compare, how far they are, and where to continue. */
export async function FixList({ kind, skipped, children }: Props) {
  const [queue, readiness, skippedStreet] = await Promise.all([readQueue(), readReadiness(), readStreet(skipped ?? null)]);
  if (readiness.total === 0) {
    return (
      <Frame current="fix">
        <NothingYet />
      </Frame>
    );
  }

  const items = queue[kind];
  const lines = await readFixList(items);
  const done = items.filter((item) => item.isDone).length;
  const next = lines.find((line) => line.id === nextOpen(items));
  const left = (name: Props["kind"]) => queue[name].filter((item) => !item.isDone).length;

  return (
    <Frame current="fix">
      {skippedStreet && <Skipped street={skippedStreet} />}
      <h1>Houses to fix</h1>
      <nav className="tabs" aria-label="Kind">
        <Link href="/review" aria-current={kind === "decisions" ? "page" : undefined}>
          <strong>{left("decisions")}</strong>
          Decisions
        </Link>
        <Link href="/review/look-alikes" aria-current={kind === "lookAlikes" ? "page" : undefined}>
          <strong>{left("lookAlikes")}</strong>
          Look-alikes
        </Link>
      </nav>
      <section className="next">
        {children}
        {items.length > 0 && (
          <>
            <p>
              <strong>
                {done} of {items.length} done
              </strong>
            </p>
            <progress value={done} max={items.length} aria-label="Done" />
          </>
        )}
        {next ? (
          <Link href={`/review/${next.id}`} className="button">
            {done > 0 ? "Continue" : "Start"} with {next.street}
          </Link>
        ) : (
          <AllDone hasLookAlikes={kind === "decisions" && left("lookAlikes") > 0} />
        )}
      </section>
      {lines.length > 0 && (
        <section>
          {items.length > MAX_LINES && <p className="soft">Only the next {lines.length} are shown.</p>}
          <ul className="list">
            {lines.map(({ id, number, isDone, street, town, text, again }) => (
              <LineLink key={id} href={`/review/${id}`} title={street} number={isDone ? <Check /> : number}>
                <span className={isDone ? "good" : "wait"}>{text}</span>
                {again && <span className="wait">{again}</span>}
                <span className="soft">{town}</span>
              </LineLink>
            ))}
          </ul>
        </section>
      )}
    </Frame>
  );
}

const Check = () => (
  <span className="good" role="img" aria-label="Done">
    ✓
  </span>
);

export function Skipped({ street }: { street: string }) {
  return (
    <p role="status" className="banner">
      Skipped {street}. It stays on the list.
    </p>
  );
}

/** Where to go when a list is empty or finished. */
export function AllDone({ hasLookAlikes }: { hasLookAlikes: boolean }) {
  return (
    <>
      <p className="big">Everything here is decided</p>
      <p className="row">
        <Link href="/download" className="button">
          Go to download
        </Link>
        {hasLookAlikes && (
          <Link href="/review/look-alikes" className="button quiet">
            Check look-alikes
          </Link>
        )}
      </p>
    </>
  );
}
