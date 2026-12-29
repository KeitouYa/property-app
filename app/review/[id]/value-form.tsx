"use client";

import Link from "next/link";
import { type FormEvent, useState } from "react";
import { NameInput } from "@/app/name-input";
import { LIMITS } from "@/lib/cleaning/rules";
import { fieldLabel } from "@/lib/cleaning/text";
import type { AnswerInput } from "@/lib/review/answer";
import type { Choice, Origin, QuestionView } from "@/lib/review/question";
import { formatValue } from "@/lib/review/text";
import { useAnswer } from "./use-answer";

/** Picks one of the values, types another one, or leaves it empty. */
export function ValueForm({ question, next }: { question: QuestionView; next: string }) {
  const { choices, wrong, rule } = question;
  const field = question.field!;
  const label = fieldLabel(field);
  const isAboutArv = rule === "price-vs-arv";
  const { name, busy, error, setError, isWarned, send, clear } = useAnswer(question, next);
  const [picked, setPicked] = useState("");
  const [typed, setTyped] = useState("");
  const [arv, setArv] = useState("");

  function submit(event: FormEvent) {
    event.preventDefault();
    if (!picked) return setError("Choose an answer first.");
    const inputs: Record<string, AnswerInput> = {
      type: { how: "type", text: typed },
      arv: { how: "type", text: arv, field: "arv_estimate" },
      empty: { how: "empty" },
    };
    send(inputs[picked] ?? { how: "pick", value: choices[Number(picked)].value });
  }

  const radio = (value: string) => ({
    type: "radio",
    name: "answer",
    value,
    checked: picked === value,
    onChange: () => {
      setPicked(value);
      clear();
    },
  });
  const text = (value: string, content: string, change: (text: string) => void) => ({
    value: content,
    maxLength: 200,
    "aria-describedby": "error",
    onChange: (event: { target: { value: string } }) => {
      change(event.target.value);
      setPicked(value);
      clear();
    },
  });

  return (
    <form onSubmit={submit}>
      {wrong.map((row, i) => (
        <p key={i} className="warning">
          {row.source ?? "No source"} says &quot;{row.original}&quot;, {describeDate(row)}
        </p>
      ))}
      <fieldset>
        <legend className="hidden">Your answer</legend>
        {choices.map((choice, i) => (
          <label key={i} className="choice">
            <input {...radio(String(i))} />
            <span>
              <strong>
                {isAboutArv && "The price is right: "}
                {formatValue(field, choice.value)}
              </strong>
              {tagsOf(choice, choices.length).map((tag) => (
                <span key={tag} className="tag">
                  {tag}
                </span>
              ))}
              {choice.by && <span className="note">Decided by {choice.by}</span>}
              {choice.rows.map((row, n) => (
                <span key={n} className="note">
                  {row.source ?? "No source"}, {describeDate(row)}
                </span>
              ))}
            </span>
          </label>
        ))}
        <div className="choice">
          <input {...radio("type")} id="type" />
          <span>
            <label htmlFor="type">{choices.length > 0 ? `Type another ${label}` : `Type the ${label}`}</label>
            <input {...text("type", typed, setTyped)} aria-label={`The right ${label}`} />
            <span className="note">{describeLimits(field)}</span>
          </span>
        </div>
        {isAboutArv && (
          <div className="choice">
            <input {...radio("arv")} id="arv" />
            <span>
              <label htmlFor="arv">The ARV is wrong. Type the right one</label>
              <input {...text("arv", arv, setArv)} aria-label="The right ARV" />
            </span>
          </div>
        )}
        <label className="choice">
          <input {...radio("empty")} />
          <span>
            {field === "unit" ? "The house has no unit" : "Leave it empty"}
            {field !== "unit" && <span className="note">The house goes on the list of missing information</span>}
          </span>
        </label>
      </fieldset>
      <NameInput ref={name} />
      <p id="error" role="alert" className="error">
        {error}
      </p>
      <p className="actions">
        <button disabled={busy}>{busy ? "Saving…" : isWarned ? "Save anyway" : "Save and next"}</button>
        <Link href={next}>Skip</Link>
      </p>
    </form>
  );
}

function tagsOf({ inUse, isNewest, isMostCommon, rows }: Choice, choices: number): string[] {
  if (choices < 2) return [];
  return [
    ...(inUse ? ["In use now"] : []),
    ...(isNewest ? ["Newest listing"] : []),
    ...(isMostCommon ? [`Most common, ${rows.length} rows`] : []),
  ];
}

const describeDate = ({ listedDate }: Origin) => (listedDate ? `listed ${listedDate}` : "no listing date");

function describeLimits(field: string): string {
  if (field !== "list_price" && field !== "sqft" && field !== "beds" && field !== "baths") return "";
  const { min, max } = LIMITS[field];
  return `${formatValue(field, min)} to ${formatValue(field, max)}`;
}
