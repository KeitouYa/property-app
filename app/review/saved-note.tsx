import Link from "next/link";
import { readQuestion } from "@/lib/review/question";

/** Confirms the answer that was just saved, with a way back in case it was a typo. */
export async function SavedNote({ id }: { id: string | undefined }) {
  const question = id ? await readQuestion(id) : null;
  if (question?.status !== "answered") return null;
  return (
    <p role="status" className="ok">
      Saved. {question.houses[0]?.address}: {question.answer?.text}. <Link href={`/review/${question.id}`}>Change</Link>
    </p>
  );
}
