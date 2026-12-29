"use client";

import { type FormEvent, useState } from "react";
import { NameInput } from "@/app/name-input";
import { LIMITS } from "@/lib/cleaning/rules";
import { fieldLabel } from "@/lib/cleaning/text";
import { PLACE_FIELDS } from "@/lib/merging/house";
import type { AnswerInput } from "@/lib/review/answer";
import type { Choice } from "@/lib/review/question";
import { fieldName, formatValue } from "@/lib/review/text";
import { type FormProps, SaveRow } from "./save-row";
import { useAnswer } from "./use-answer";

/** Picks one of the values, types another one, or leaves it empty. */
export function ValueForm({ question, leave, isChange }: FormProps) {
  const { choices, wrong, rule } = question;
  const field = question.field!;
  const label = fieldLabel(field);
  const isText = PLACE_FIELDS.includes(field) || field === "property_type";
  const isAboutArv = rule === "price-vs-arv" && field === "list_price";
  const { name, busy, error, setError, isWarned, send, clear } = useAnswer(question);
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

  const choose = (value: string) => {
    setPicked(value);
    clear();
  };
  const radio = (value: string) => ({
    type: "radio",
    name: "answer",
    value,
    checked: picked === value,
    onChange: () => choose(value),
  });
  const text = (value: string, content: string, change: (text: string) => void) => ({
    value: content,
    maxLength: 200,
    inputMode: isText ? undefined : ("decimal" as const),
    "aria-describedby": "error",
    onChange: (event: { target: { value: string } }) => {
      change(event.target.value);
      choose(value);
    },
  });

  return (
    <form onSubmit={submit}>
      <fieldset>
        <legend className="hidden">Your answer</legend>
        {choices.length + wrong.length > 0 && (
          <table className="choices">
            <thead>
              <tr>
                <th scope="col">{fieldName(field)}</th>
                <th scope="col">Source</th>
                <th scope="col">Listing date</th>
              </tr>
            </thead>
            {choices.map((choice, i) => (
              // The whole block can be tapped, not only the small circle.
              <tbody key={i} className="pick" onClick={() => choose(String(i))}>
                {rowsOf(choice).map((row, n, rows) => (
                  <tr key={n}>
                    {n === 0 && (
                      <td rowSpan={rows.length} className="value">
                        <label>
                          <input {...radio(String(i))} />
                          <span>
                            {isAboutArv && "The price is right: "}
                            <strong>{formatValue(field, choice.value)}</strong>
                            {choice.note && choices.length > 1 && <span className="soft">{choice.note}</span>}
                          </span>
                        </label>
                      </td>
                    )}
                    <td>{row.source ?? "No source"}</td>
                    <td>{row.listedDate ?? "No date"}</td>
                  </tr>
                ))}
              </tbody>
            ))}
            {wrong.map((row, i) => (
              <tbody key={i}>
                <tr>
                  <td className="value">
                    &quot;{row.original}&quot;
                    <span className="soft">{row.why}</span>
                  </td>
                  <td>{row.source ?? "No source"}</td>
                  <td>{row.listedDate ?? "No date"}</td>
                </tr>
              </tbody>
            ))}
          </table>
        )}
        <div className="choice">
          <input {...radio("type")} id="type" />
          <span>
            <label htmlFor="type">{choices.length > 0 ? `Type another ${label}` : `Type the real ${label}`}</label>
            <input {...text("type", typed, setTyped)} aria-label={`The right ${label}`} />
            <span className="soft">{describeLimits(field)}</span>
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
            {field === "unit" ? "The house has no unit" : "I don't know, leave it empty"}
            {field !== "unit" && <span className="soft">The house stays not ready. If a later file has the {label}, we ask again</span>}
          </span>
        </label>
      </fieldset>
      <NameInput ref={name} />
      <p id="error" role="alert" className="error">
        {error}
      </p>
      <SaveRow busy={busy} leave={leave} isChange={isChange} label={isWarned ? "Save anyway" : "Save"} />
    </form>
  );
}

/** One line per listing. A value that a person typed has none. */
function rowsOf({ rows, by }: Choice): { source: string | null; listedDate: string | null }[] {
  return rows.length > 0 ? rows : [{ source: `Typed by ${by}`, listedDate: "" }];
}

function describeLimits(field: string): string {
  if (field !== "list_price" && field !== "sqft" && field !== "beds" && field !== "baths") return "";
  const { min, max } = LIMITS[field];
  return `${formatValue(field, min)} to ${formatValue(field, max)}`;
}
