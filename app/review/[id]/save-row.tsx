import Link from "next/link";
import type { QuestionView } from "@/lib/review/view";

export interface FormProps {
  question: QuestionView;
  /** Where to go without saving. */
  leave: string;
  isChange: boolean;
}

export function SaveRow({ busy, leave, isChange, label = "Save" }: Omit<FormProps, "question"> & { busy: boolean; label?: string }) {
  return (
    <p className="row links">
      <button disabled={busy}>{busy ? "Saving…" : label}</button>
      <Link href={leave}>{isChange ? "Keep the old answer" : "Skip for now"}</Link>
    </p>
  );
}
