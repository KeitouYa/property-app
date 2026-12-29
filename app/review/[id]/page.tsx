import Link from "next/link";
import { notFound } from "next/navigation";
import { Frame } from "@/app/frame";
import { LocalTime } from "@/app/local-time";
import { fieldName, describeField, formatValue } from "@/lib/review/text";
import { nextOpen, readQueue, readStreet } from "@/lib/review/queue";
import { type QuestionView, readQuestion } from "@/lib/review/view";
import { Skipped } from "../fix-list";
import { Decided } from "./decided";
import { PlaceForm } from "./place-form";
import { SameHouseForm } from "./same-house-form";
import { ValueForm } from "./value-form";

// Read the database on every request, never at build time.
export const dynamic = "force-dynamic";

interface Props {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ saved?: string; change?: string; late?: string; skipped?: string }>;
}

export default async function ReviewQuestion({ params, searchParams }: Props) {
  const { id } = await params;
  const { saved, change, late, skipped } = await searchParams;
  const [question, queue, skippedStreet] = await Promise.all([readQuestion(id), readQueue(), readStreet(skipped ?? null)]);
  if (!question) notFound();

  const isLookAlike = question.kind === "look-alike";
  const items = isLookAlike ? queue.lookAlikes : queue.decisions;
  const list = isLookAlike ? "/review/look-alikes" : "/review";
  const number = items.findIndex((item) => item.id === id) + 1;
  const next = nextOpen(items, id);
  const isChange = question.status === "answered" && change !== undefined;

  return (
    <Frame current="fix">
      {skippedStreet && <Skipped street={skippedStreet} />}
      <Link href={list} className="back">
        ‹ {isLookAlike ? "All look-alikes" : "All houses to fix"}
      </Link>
      {question.status === "closed" && <Closed question={question} list={list} />}
      {question.status === "answered" && !isChange && (
        <Decided
          question={question}
          list={list}
          items={items}
          next={next}
          hasLookAlikes={!isLookAlike && nextOpen(queue.lookAlikes) !== null}
          when={saved !== undefined ? "saved" : late !== undefined ? "late" : "earlier"}
        />
      )}
      {(question.status === "open" || isChange) && (
        <Question
          question={question}
          position={number > 0 ? `${isLookAlike ? "Set" : "Decision"} ${number} of ${items.length}` : null}
          leave={isChange ? `/review/${id}` : `${next ? `/review/${next}` : list}?skipped=${id}`}
          isChange={isChange}
        />
      )}
    </Frame>
  );
}

function Closed({ question: { houses }, list }: { question: QuestionView; list: string }) {
  return (
    <>
      <h1>{houses[0]?.address ?? "This house is no longer here"}</h1>
      <section className="next">
        <p>This question is no longer needed. A new file, an undo or another answer settled it.</p>
        <Link href={list} className="button">
          Back to the list
        </Link>
      </section>
    </>
  );
}

function Question({ question, position, leave, isChange }: { question: QuestionView; position: string | null; leave: string; isChange: boolean }) {
  const { id, kind, isPlace, houses, version, story, ask, comeback, answer } = question;
  const isValue = kind === "value";
  const Form = isPlace ? PlaceForm : isValue ? ValueForm : SameHouseForm;
  return (
    <>
      {isChange && (
        <p className="banner warn">
          <strong>You are changing an answer.</strong> {answer?.text} The old answer stays in the history.
        </p>
      )}
      {position && <p className="soft">{position}</p>}
      <h1>{isValue ? houses[0].address : ask}</h1>
      <section>
        {comeback && !isChange && (
          <p className="banner warn">
            <strong>This was decided before.</strong> {comeback.decided} on <LocalTime at={comeback.at} />. {comeback.since}
          </p>
        )}
        {isValue ? <p className="big">{[story, ask].filter(Boolean).join(" ")}</p> : <p>{story}</p>}
        {isValue && <Facts question={question} />}
        <Form key={`${id} ${version}`} question={question} leave={leave} isChange={isChange} />
      </section>
      {isValue && <Link href={`/houses/${houses[0].id}`}>See the whole house</Link>}
    </>
  );
}

/** What helps to judge a price or size. */
function Facts({ question: { houses, field } }: { question: QuestionView }) {
  const { values } = houses[0];
  const names = (["beds", "baths", "sqft", "list_price"] as const).filter((name) => name !== field);
  const facts = names.map((name) => describeField(name, values[name])).join(" · ");
  const arv = values.arv_estimate;
  return (
    <p className="soft">
      {facts.charAt(0).toUpperCase() + facts.slice(1)}. {fieldName("arv_estimate")}{" "}
      {arv === null || field === "arv_estimate" ? "is" : `${formatValue("arv_estimate", arv)}:`} the estimated value after repairs.
    </p>
  );
}
