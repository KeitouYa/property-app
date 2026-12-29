import Link from "next/link";
import { formatCount, formatReady } from "@/app/format";
import { readReadiness } from "@/lib/reporting/readiness";
import { readQueue } from "@/lib/review/queue";
import { SavedNote } from "../saved-note";

export const dynamic = "force-dynamic";

export default async function ReviewDone({ searchParams }: { searchParams: Promise<{ saved?: string }> }) {
  const { saved } = await searchParams;
  const [readiness, { waiting, lookAlikes }] = await Promise.all([readReadiness(), readQueue()]);
  return (
    <main>
      <Link href="/">Home</Link>
      <h1>{waiting.length > 0 ? `${formatCount(waiting.length, "question")} left` : "Nothing is waiting for you"}</h1>
      <SavedNote id={saved} />
      <section>
        <p>Houses ready to use: {formatReady(readiness)}.</p>
        <p className="actions">
          {waiting.length > 0 && <Link href="/review">Go to the questions</Link>}
          {lookAlikes.length > 0 && (
            <Link href="/review/look-alikes">Go to the look-alikes ({formatCount(lookAlikes.length, "set")})</Link>
          )}
          <Link href="/houses?show=missing">See houses with missing information</Link>
        </p>
      </section>
    </main>
  );
}
