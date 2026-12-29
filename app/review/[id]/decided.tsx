import Link from "next/link";
import { HouseStatus } from "@/app/house-status";
import { describeReady } from "@/app/format";
import { LocalTime } from "@/app/local-time";
import { readReadiness } from "@/lib/reporting/readiness";
import { type QueueItem, readStreet } from "@/lib/review/queue";
import { readStates } from "@/lib/review/state";
import type { QuestionView } from "@/lib/review/view";
import { AllDone } from "../fix-list";

interface Props {
  question: QuestionView;
  list: string;
  items: QueueItem[];
  next: string | null;
  hasLookAlikes: boolean;
  /** "late": somebody else was first, so their own answer wasn't saved. */
  when: "saved" | "late" | "earlier";
}

/** What was saved, if the house is ready now, and where to go next. */
export async function Decided({ question, list, items, next, hasLookAlikes, when }: Props) {
  const { id, kind, field, houses, answer } = question;
  const house = houses.find((card) => card.id === answer!.house) ?? houses[0];
  const [readiness, states, nextStreet] = await Promise.all([
    readReadiness(),
    readStates(answer!.house ? [answer!.house] : []),
    readStreet(next),
  ]);
  const state = answer!.house ? states.get(answer!.house) : undefined;
  const done = items.filter((item) => item.isDone).length;
  // A new file can have raised the same question again. Then that one has to be answered, not this one.
  const isAskedAgain = kind === "value" && state?.waiting.some((other) => other.field === field);

  return (
    <>
      {when === "saved" && (
        <p role="status" className="banner">
          <strong>✓ Saved.</strong> {answer!.text}
        </p>
      )}
      {when === "late" && (
        <p role="status" className="banner warn">
          <strong>Your answer was not saved,</strong> because {answer!.by} already decided this on <LocalTime at={answer!.at} />. {answer!.text}
        </p>
      )}
      <h1>{house?.address ?? "This house is no longer here"}</h1>
      {when === "earlier" && (
        <p>
          {answer!.text} Decided by {answer!.by} on <LocalTime at={answer!.at} />.
        </p>
      )}
      {state && <HouseStatus state={state} />}

      <section className="next">
        <h2>What to do next</h2>
        <p>
          {done} of {items.length} done{done < items.length && `, ${items.length - done} left`}. {describeReady(readiness)}.
        </p>
        <progress value={done} max={Math.max(items.length, 1)} aria-label="Done" />
        {next && nextStreet ? (
          <p className="row">
            <Link href={`/review/${next}`} className="button">
              Next: {nextStreet}
            </Link>
            <Link href={list} className="button quiet">
              Back to the list
            </Link>
          </p>
        ) : (
          <AllDone hasLookAlikes={hasLookAlikes} />
        )}
      </section>
      <p className="row links">
        {!isAskedAgain && <Link href={`/review/${id}?change`}>Change this answer</Link>}
        {house && <Link href={`/houses/${house.id}`}>See the whole house</Link>}
      </p>
    </>
  );
}
