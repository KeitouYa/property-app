import { redirect } from "next/navigation";
import { readQueue } from "@/lib/review/queue";

export const dynamic = "force-dynamic";

/** Opens the first set of houses that look alike. */
export default async function LookAlikes() {
  const { lookAlikes } = await readQueue();
  redirect(lookAlikes[0] ? `/review/${lookAlikes[0]}` : "/review/done");
}
