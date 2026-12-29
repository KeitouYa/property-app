"use client";

import { useRouter } from "next/navigation";
import { type FormEvent, useState } from "react";
import { formatCount } from "@/app/format";
import { NameInput } from "@/app/name-input";

const NO_ANSWER = "No answer from the server. Open Home again to see if it worked before you try again.";

/** Asks first, with how many answers would be lost. */
export function UndoBox({ id, fileName }: { id: string; fileName: string }) {
  const router = useRouter();
  const url = `/api/imports/${id}/undo`;
  /** How many answers no longer count after an undo. null until they ask for it. */
  const [lost, setLost] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function ask() {
    setBusy(true);
    setError(null);
    const preview: { answers?: number; error?: string } | null = await fetch(url)
      .then((response) => response.json())
      .catch(() => null);
    setBusy(false);
    if (preview?.answers === undefined) return setError(preview?.error ?? NO_ANSWER);
    setLost(preview.answers);
  }

  async function undo(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const body = JSON.stringify({ name: new FormData(event.currentTarget).get("name") });
    setBusy(true);
    setError(null);
    const result: { status?: string; error?: string } | null = await fetch(url, { method: "POST", body })
      .then((response) => response.json())
      .catch(() => null);
    if (result?.status === "undone") return router.push(`/?undone=${id}`);
    setBusy(false);
    setError(result?.error ?? NO_ANSWER);
  }

  const message = (
    <p role="alert" className="error">
      {error}
    </p>
  );
  if (lost === null) {
    return (
      <div>
        {message}
        <button className="quiet" disabled={busy} onClick={ask}>
          Undo this import
        </button>
      </div>
    );
  }
  return (
    <form onSubmit={undo} className="banner warn">
      <p>
        <strong>Undo {fileName}?</strong> Its rows are taken out of your houses.{" "}
        {lost === 0 ? "No answers are lost." : `${formatCount(lost, "answer")} will no longer count, because the data behind ${lost === 1 ? "it" : "them"} is gone.`}{" "}
        The history stays.
      </p>
      <NameInput />
      {message}
      <p className="row">
        <button disabled={busy}>{busy ? "Undoing…" : "Undo the import"}</button>
        <button type="button" className="quiet" disabled={busy} onClick={() => setLost(null)}>
          Keep it
        </button>
      </p>
    </form>
  );
}
