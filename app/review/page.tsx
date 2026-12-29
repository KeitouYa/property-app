import { redirect } from "next/navigation";
import { readQueue } from "@/lib/review/queue";

export const dynamic = "force-dynamic";

/** Opens the first question that keeps a house from being ready. */
export default async function Review() {
  const { waiting } = await readQueue();
  redirect(waiting[0] ? `/review/${waiting[0]}` : "/review/done");
}
