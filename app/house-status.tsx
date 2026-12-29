import Link from "next/link";
import { fieldLabel } from "@/lib/cleaning/text";
import { joinWords } from "@/lib/review/problem";
import type { HouseState } from "@/lib/review/state";

export function ReadyPill({ state: { waiting, missing } }: { state: HouseState }) {
  return waiting.length + missing.length === 0 ? <span className="pill">Ready to use</span> : <span className="pill wait">Not ready yet</span>;
}

export function describeMissing(missing: HouseState["missing"]): string {
  return `Missing: ${joinWords(missing.map(fieldLabel))}. A later file can fill ${missing.length === 1 ? "it" : "them"} in.`;
}

/** Whether the house can be used and, if not, why. */
export function HouseStatus({ state }: { state: HouseState }) {
  return (
    <div className="status">
      <p>
        <ReadyPill state={state} />
      </p>
      {state.missing.length > 0 && <p>{describeMissing(state.missing)}</p>}
      {state.waiting.map(({ id, text }) => (
        <p key={id}>
          Still to decide: <Link href={`/review/${id}`}>{text}</Link>
        </p>
      ))}
    </div>
  );
}
