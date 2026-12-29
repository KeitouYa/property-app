"use client";

import { useRouter } from "next/navigation";
import { type FormEvent, useState } from "react";
import type { ImportResult } from "@/lib/importing/import-file";
import { FILE_TOO_BIG, MAX_FILE_BYTES } from "@/lib/importing/limits";
import { formatLocalTime } from "./format";
import { NameInput } from "./name-input";

const NO_ANSWER = "No answer from the server. Open Home again to see if the file is there before you try again.";

/** Uploads a file and opens the page about it. */
export function ImportForm() {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function upload(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const body = new FormData(event.currentTarget);
    if ((body.get("file") as File).size > MAX_FILE_BYTES) return setError(FILE_TOO_BIG);
    setBusy(true);
    setError(null);
    try {
      const response = await fetch("/api/imports", { method: "POST", body });
      const result: (ImportResult & { error?: string }) | null = await response.json().catch(() => null);
      if (response.ok && result?.status === "imported") return router.push(`/imports/${result.id}?new`);
      if (response.ok && result?.status === "already-imported") setError(describeRepeat(result));
      else setError(result?.error ?? (response.status === 413 ? FILE_TOO_BIG : NO_ANSWER));
      // A file that failed is in the list of files too.
      router.refresh();
    } catch {
      setError(NO_ANSWER);
    }
    setBusy(false);
  }

  return (
    <form onSubmit={upload}>
      <NameInput />
      <label>
        CSV file, up to 4 MB
        <input name="file" type="file" accept=".csv,text/csv" required />
      </label>
      <p role="alert" className="error">
        {error}
      </p>
      <button disabled={busy}>{busy ? "Importing…" : "Import"}</button>
    </form>
  );
}

function describeRepeat({ fileName, importedAt }: Extract<ImportResult, { status: "already-imported" }>): string {
  return `Nothing was added. This file was already imported as ${fileName} on ${formatLocalTime(new Date(importedAt))}.`;
}
