import type { ReadyCount } from "@/lib/reporting/readiness";

/** For the server, which doesn't know where the reader is. Pages use <LocalTime>. */
export function formatUtcTime(date: Date): string {
  return `${date.toISOString().slice(0, 16).replace("T", " ")} UTC`;
}

/** In the time zone of the computer it runs on, so only for the browser. */
export function formatLocalTime(date: Date): string {
  const two = (part: number) => String(part).padStart(2, "0");
  const day = [date.getFullYear(), two(date.getMonth() + 1), two(date.getDate())].join("-");
  return `${day} ${two(date.getHours())}:${two(date.getMinutes())}`;
}

const percentOf = (part: number, total: number) => (total === 0 ? 0 : Math.round((part * 100) / total));

/** "21 of 39 (54%)" */
export function formatShare(part: number, total: number): string {
  return total === 0 ? "0 of 0" : `${part} of ${total} (${percentOf(part, total)}%)`;
}

export function formatReady({ ready, total }: ReadyCount): string {
  return formatShare(ready, total);
}

/** "70 of 120 houses (58%) are ready to use" */
export function describeReady({ ready, total }: ReadyCount): string {
  return `${ready} of ${formatCount(total, "house")} (${percentOf(ready, total)}%) ${ready === 1 ? "is" : "are"} ready to use`;
}

/** "1 house", "2 houses" */
export function formatCount(count: number, word: string): string {
  return `${count.toLocaleString("en-US")} ${word}${count === 1 ? "" : "s"}`;
}

/** "13 houses need a decision from you", and how many decisions that is if a house needs more than one. */
export function describeWaiting(houses: number, decisions: number): string {
  const need = `${formatCount(houses, "house")} ${houses === 1 ? "needs" : "need"}`;
  return houses === decisions ? `${need} a decision from you` : `${need} ${formatCount(decisions, "decision")} from you`;
}
