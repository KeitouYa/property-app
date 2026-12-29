import Link from "next/link";
import { notFound } from "next/navigation";
import { formatCount, formatTime } from "@/app/format";
import { HouseHistory, HouseListings, HouseValues } from "@/app/houses/house-details";
import { fieldLabel } from "@/lib/cleaning/text";
import { readHouse } from "@/lib/review/house";
import { type QuestionView, readQuestion } from "@/lib/review/question";
import { nextPage, readQueue } from "@/lib/review/queue";
import { describeField } from "@/lib/review/text";
import { SavedNote } from "../saved-note";
import { SameHouseForm } from "./same-house-form";
import { ValueForm } from "./value-form";

// Read the database on every request, never at build time.
export const dynamic = "force-dynamic";

interface Props {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ saved?: string; change?: string; late?: string }>;
}

export default async function ReviewQuestion({ params, searchParams }: Props) {
  const { id } = await params;
  const { saved, change, late } = await searchParams;
  const [question, queue] = await Promise.all([readQuestion(id), readQueue()]);
  if (!question) notFound();

  const isLookAlike = question.kind === "look-alike";
  const ids = isLookAlike ? queue.lookAlikes : queue.waiting;
  const next = nextPage(ids, id);
  const isAsked = question.status === "open" || (question.status === "answered" && change !== undefined);
  const Form = question.kind === "value" ? ValueForm : SameHouseForm;
  const house = question.kind === "value" && question.houses[0] ? await readHouse(question.houses[0].id) : null;

  return (
    <main>
      <Link href="/">Home</Link>
      <p className="note">{formatCount(ids.length, isLookAlike ? "look-alike set" : "question")} left</p>
      <h1>{titleOf(question)}</h1>
      <p className="note">{factsOf(question)}</p>
      <SavedNote id={saved} />
      <section>
        <h2>{askAbout(question)}</h2>
        {question.status === "closed" && <p>This question is no longer needed. A new file or an undo settled it.</p>}
        {question.answer && (
          <p className="info">
            {question.status === "answered" ? "Already answered" : "It was answered"} by {question.answer.by} on{" "}
            {formatTime(question.answer.at)}: {question.answer.text}.
            {late !== undefined && question.status === "answered" && " Your answer was not saved."}
          </p>
        )}
        {isAsked ? (
          <Form key={`${id} ${question.version}`} question={question} next={next} />
        ) : (
          <p className="actions">
            <Link href={next}>Next</Link>
            {question.status === "answered" && <Link href={`/review/${id}?change`}>Change the answer</Link>}
          </p>
        )}
      </section>
      {house && "values" in house && (
        <>
          <HouseValues house={house} />
          <HouseListings house={house} />
          <HouseHistory house={house} />
        </>
      )}
    </main>
  );
}

function titleOf({ kind, houses }: QuestionView): string {
  if (houses.length === 0) return "This house is no longer here";
  return kind === "value" ? houses[0].address : `Same house as ${houses[0].address}?`;
}

/** What helps to judge a price or size. */
function factsOf({ kind, houses, field }: QuestionView): string {
  if (kind !== "value" || houses.length === 0) return "";
  const { values } = houses[0];
  const fields = (["list_price", "arv_estimate", "beds", "baths", "sqft"] as const).filter((name) => name !== field);
  return fields.map((name) => describeField(name, values[name])).join(" · ");
}

function askAbout({ kind, field, rule, reason }: QuestionView): string {
  if (kind !== "value") return reason;
  const label = fieldLabel(field!);
  switch (rule) {
    case "rows-disagree":
      return `The sources disagree on the ${label}. Which one is right?`;
    case "outside-limit":
    case "number-unreadable":
      return `The ${label} is clearly wrong. What is the real one?`;
    case "price-vs-arv":
      return "The price doesn't fit the ARV. Which one is wrong?";
    default:
      return `What is the right ${label}?`;
  }
}
