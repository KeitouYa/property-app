"use client";

import Link from "next/link";
import { type FormEvent, useState } from "react";
import { formatCount } from "@/app/format";
import { NameInput } from "@/app/name-input";
import { HOUSE_FIELDS, type HouseField } from "@/lib/merging/house";
import type { HouseCard, QuestionView } from "@/lib/review/question";
import { describeField } from "@/lib/review/text";
import { useAnswer } from "./use-answer";

/** Same house or not, for each house compared with the first one. */
export function SameHouseForm({ question, next }: { question: QuestionView; next: string }) {
  const [base, ...others] = question.houses;
  const { name, busy, error, setError, send, clear } = useAnswer(question, next);
  const [same, setSame] = useState<Record<string, boolean>>({});
  const [kept, setKept] = useState<string | null>(null);

  const together = [base, ...others.filter((house) => same[house.id])];
  const suggested = question.kind === "look-alike" ? base : mostComplete(together);
  const keep = together.find((house) => house.id === kept) ?? suggested;
  const different = HOUSE_FIELDS.filter((field) => field !== "address" && !isSameForAll(field, question.houses));

  function submit(event: FormEvent) {
    event.preventDefault();
    if (others.some((house) => same[house.id] === undefined)) return setError("Answer for each house first.");
    const ids = (isSame: boolean) => others.filter((house) => same[house.id] === isSame).map((house) => house.id);
    send({ how: "houses", same: ids(true), notSame: ids(false), keep: keep.id });
  }

  if (!base) return null;
  return (
    <form onSubmit={submit}>
      <p className="note">The same for all: {describeShared(question.houses)}</p>
      <div>
        <House house={base} fields={different} />
        {others.map((house) => (
          <fieldset key={house.id} className="house">
            <legend className="hidden">{house.address}</legend>
            <House house={house} fields={different} />
            <span className="pair">
              {[true, false].map((isSame) => (
                <label key={String(isSame)} className="option">
                  <input
                    type="radio"
                    name={`house-${house.id}`}
                    checked={same[house.id] === isSame}
                    onChange={() => {
                      setSame({ ...same, [house.id]: isSame });
                      clear();
                    }}
                  />
                  {isSame ? "Same house" : "Not the same"}
                </label>
              ))}
            </span>
          </fieldset>
        ))}
      </div>
      {together.length > 1 && (
        <label>
          Address to keep
          <select value={keep.id} onChange={(event) => setKept(event.target.value)}>
            {together.map((house) => (
              <option key={house.id} value={house.id}>
                {house.address}
              </option>
            ))}
          </select>
        </label>
      )}
      <NameInput ref={name} />
      <p role="alert" className="error">
        {error}
      </p>
      <p className="actions">
        <button disabled={busy}>{busy ? "Saving…" : "Save and next"}</button>
        <Link href={next}>Skip</Link>
      </p>
    </form>
  );
}

function House({ house, fields }: { house: HouseCard; fields: HouseField[] }) {
  return (
    <div className="house">
      <Link href={`/houses/${house.id}`}>{house.address}</Link>
      <span className="note">
        {formatCount(house.rows, "row")} from {house.sources.join(", ")}
      </span>
      {fields.length > 0 && <span className="note">{fields.map((field) => describeField(field, house.values[field])).join(" · ")}</span>}
    </div>
  );
}

const isSameForAll = (field: HouseField, houses: HouseCard[]) =>
  houses.every((house) => house.values[field] === houses[0].values[field]);

function describeShared(houses: HouseCard[]): string {
  const shared = HOUSE_FIELDS.filter((field) => isSameForAll(field, houses) && houses[0].values[field] !== null);
  return shared.map((field) => describeField(field, houses[0].values[field])).join(" · ");
}

/** An address with a unit and a ZIP says more than one without. */
function mostComplete(houses: HouseCard[]): HouseCard {
  const known = ({ values }: HouseCard) => Number(values.unit !== null) + Number(values.zip !== null);
  return houses.reduce((best, house) => (known(house) > known(best) ? house : best));
}
