"use client";

import { type FormEvent, useState } from "react";
import { NameInput } from "@/app/name-input";
import { type FormProps, SaveRow } from "./save-row";
import { useAnswer } from "./use-answer";

/** Corrects the ZIP or the state. They are saved together, and only if they match. */
export function PlaceForm({ question, leave, isChange }: FormProps) {
  const { zip: oldZip, state: oldState } = question.houses[0].values;
  const { name, busy, error, setError, send, clear } = useAnswer(question);
  const [picked, setPicked] = useState("");
  const [zip, setZip] = useState(String(oldZip ?? ""));
  const [state, setState] = useState(String(oldState ?? ""));
  const unknown = question.rule === "zip-state-mismatch" ? "ZIP" : "state";

  function submit(event: FormEvent) {
    event.preventDefault();
    if (!picked) return setError("Choose an answer first.");
    send(picked === "place" ? { how: "place", zip, state } : { how: "empty" });
  }

  const choose = (value: string) => {
    setPicked(value);
    clear();
  };
  const radio = (value: string) => ({ type: "radio", name: "answer", value, checked: picked === value, onChange: () => choose(value) });
  const text = (value: string, change: (text: string) => void) => ({
    value,
    maxLength: 200,
    "aria-describedby": "error",
    onChange: (event: { target: { value: string } }) => {
      change(event.target.value);
      choose("place");
    },
  });

  return (
    <form onSubmit={submit}>
      <fieldset>
        <legend className="hidden">Your answer</legend>
        <table className="choices">
          <thead>
            <tr>
              <th scope="col">ZIP and state</th>
              <th scope="col">Source</th>
              <th scope="col">Listing date</th>
            </tr>
          </thead>
          <tbody>
            {question.wrong.map((row, i) => (
              <tr key={i}>
                <td className="value">{row.original}</td>
                <td>{row.source ?? "No source"}</td>
                <td>{row.listedDate ?? "No date"}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <div className="choice">
          <input {...radio("place")} id="place" />
          <span>
            <label htmlFor="place">Correct the ZIP or the state</label>
            <span className="pair">
              <label>
                ZIP
                <input {...text(zip, setZip)} inputMode="numeric" />
              </label>
              <label>
                State
                <input {...text(state, setState)} autoCapitalize="characters" />
              </label>
            </span>
            <span className="soft">Change the one that is wrong. We only save them if they match</span>
          </span>
        </div>
        <label className="choice">
          <input {...radio("empty")} />
          <span>
            I don&apos;t know, leave the {unknown} empty
            <span className="soft">The house stays not ready</span>
          </span>
        </label>
      </fieldset>
      <NameInput ref={name} />
      <p id="error" role="alert" className="error">
        {error}
      </p>
      <SaveRow busy={busy} leave={leave} isChange={isChange} />
    </form>
  );
}
