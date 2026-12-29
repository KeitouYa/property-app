"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { type FormEvent, useRef, useState } from "react";
import type { ImportResult } from "@/lib/importing/import-file";
import { FILE_TOO_BIG, MAX_FILE_BYTES } from "@/lib/importing/limits";
import type { ImportSummary } from "@/lib/importing/list";
import { formatCount, formatLocalTime, formatReady } from "./format";
import { LocalTime } from "./local-time";
import { NameInput } from "./name-input";

const NO_ANSWER = "No answer from the server. Refresh the page to see if it worked before you try again.";

interface Message {
  kind: "ok" | "error";
  text: string;
}

/** Upload form and import history. Both need the person's name, which is asked once. */
export function ImportPanel({ imports }: { imports: ImportSummary[] }) {
  const router = useRouter();
  const nameInput = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState<Message | null>(null);

  /** Sends a request and shows what happened. `onDone` returns the text to show, if any. */
  async function send<T>(what: string, url: string, init: RequestInit, onDone: (answer: T) => string | null) {
    setBusy(what);
    setMessage(null);
    try {
      const response = await fetch(url, { method: "POST", ...init });
      const answer = await response.json().catch(() => null);
      if (response.ok && answer) {
        const text = onDone(answer);
        if (text) setMessage({ kind: "ok", text });
      } else setMessage({ kind: "error", text: answer?.error ?? (response.status === 413 ? FILE_TOO_BIG : NO_ANSWER) });
    } catch {
      setMessage({ kind: "error", text: NO_ANSWER });
    } finally {
      setBusy(null);
      router.refresh();
    }
  }

  async function upload(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const body = new FormData(form);
    const file = body.get("file") as File;
    if (file.size > MAX_FILE_BYTES) {
      setMessage({ kind: "error", text: FILE_TOO_BIG });
      return;
    }
    await send<ImportResult>("upload", "/api/imports", { body }, (result) => {
      if (result.status === "already-imported") return describeRepeat(result);
      router.push(`/imports/${result.id}`);
      return null;
    });
    (form.elements.namedItem("file") as HTMLInputElement).value = "";
  }

  async function undo({ id, fileName }: ImportSummary) {
    if (!nameInput.current!.reportValidity()) return;
    setBusy(id);
    setMessage(null);
    const preview: { answers?: number; error?: string } = await fetch(`/api/imports/${id}/undo`)
      .then((response) => response.json())
      .catch(() => ({}));
    setBusy(null);
    if (preview.answers === undefined) return setMessage({ kind: "error", text: preview.error ?? NO_ANSWER });
    const lost =
      preview.answers === 0
        ? "No answers are lost."
        : `${formatCount(preview.answers, "answer")} will no longer count, because the data behind ${preview.answers === 1 ? "it" : "them"} is gone.`;
    if (!confirm(`Undo ${fileName}? Its rows are taken out of the houses. ${lost} The history stays.`)) return;
    const body = JSON.stringify({ name: nameInput.current!.value });
    await send(id, `/api/imports/${id}/undo`, { body }, () => `Undid ${fileName}.`);
  }

  return (
    <>
      <section>
        <h2>Import a file</h2>
        <form onSubmit={upload}>
          <NameInput ref={nameInput} />
          <label>
            CSV file, up to 4 MB
            <input name="file" type="file" accept=".csv,text/csv" required />
          </label>
          <button disabled={busy !== null}>{busy === "upload" ? "Importing…" : "Import"}</button>
        </form>
        <p role="status" className={message?.kind}>
          {message?.text}
        </p>
      </section>

      <section>
        <h2>Imports</h2>
        {imports.length === 0 && <p>No files yet.</p>}
        <ul className="imports">
          {imports.map((item) => (
            <li key={item.id}>
              {item.status === "done" ? (
                <Link href={`/imports/${item.id}`}>{item.fileName}</Link>
              ) : (
                <strong>{item.fileName}</strong>
              )}
              <span className="note">
                <LocalTime at={item.importedAt} />, {item.uploadedBy ?? "unknown"}
              </span>
              <span>{describeStatus(item)}</span>
              {item.status === "done" && item.readyAfter && (
                <span>Houses ready to use after this import: {formatReady(item.readyAfter)}</span>
              )}
              {item.status === "done" && item.missingColumns.length > 0 && (
                <span>Missing columns: {item.missingColumns.join(", ")}</span>
              )}
              {item.status === "done" && item.unrecognizedColumns.length > 0 && (
                <span>Columns we didn&apos;t recognize: {item.unrecognizedColumns.join(", ")}</span>
              )}
              {item.status === "done" && (
                <button type="button" className="quiet" disabled={busy !== null} onClick={() => undo(item)}>
                  {busy === item.id ? "Undoing…" : "Undo"}
                </button>
              )}
            </li>
          ))}
        </ul>
      </section>
    </>
  );
}

function describeRepeat({ fileName, importedAt }: Extract<ImportResult, { status: "already-imported" }>): string {
  return `Nothing was added. This file was already imported as ${fileName} on ${formatLocalTime(new Date(importedAt))}.`;
}

function describeStatus({ status, error, undoneBy, rows, houses, waiting, lookAlikeSets }: ImportSummary): string {
  if (status === "failed") return `Failed. ${error}`;
  if (status === "undone") return `Undone by ${undoneBy}. Its ${rows} rows are no longer used.`;
  const open = `Waiting for a person: ${formatCount(waiting, "house")}. Look-alikes: ${formatCount(lookAlikeSets, "set")}.`;
  return `Rows: ${rows}. Houses: ${houses}. ${open}`;
}
