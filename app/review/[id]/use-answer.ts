import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import type { AnswerInput, AnswerResult } from "@/lib/review/answer";
import type { QuestionView } from "@/lib/review/question";

const NO_ANSWER = "No answer from the server. Refresh the page to see if it was saved before you try again.";

/** Sends an answer and goes to the next question. Both forms use this. */
export function useAnswer(question: QuestionView, next: string) {
  const router = useRouter();
  const name = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** The unusual answer they were warned about. Sending the same one again saves it. */
  const [warned, setWarned] = useState<string | null>(null);

  async function send(input: AnswerInput) {
    const { id, version, seen } = question;
    const confirmed = warned === JSON.stringify(input);
    const body = JSON.stringify({ name: name.current!.value, version, seen, input, confirmed });
    setBusy(true);
    setError(null);
    try {
      const response = await fetch(`/api/questions/${id}`, { method: "POST", body });
      const result: (AnswerResult & { error?: undefined }) | { status?: undefined; error: string } | null =
        await response.json().catch(() => null);
      if (!result) setError(NO_ANSWER);
      else if (result.status === undefined) setError(result.error);
      else if (result.status === "saved") router.push(`${next}?saved=${id}`);
      else if (result.status === "answered") router.replace(`/review/${id}?late`);
      else if (result.status === "confirm") {
        setWarned(JSON.stringify(input));
        setError(result.message);
      } else if (result.status === "changed") {
        setError(result.message);
        router.refresh();
      }
    } catch {
      setError(NO_ANSWER);
    } finally {
      setBusy(false);
    }
  }

  function clear() {
    setError(null);
    setWarned(null);
  }

  return { name, busy, error, setError, isWarned: warned !== null, send, clear };
}
