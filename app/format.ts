import type { ReadyCount } from "@/lib/reporting/readiness";

/** Always UTC, so the server and every browser show the same text. */
export function formatTime(date: Date): string {
  return `${date.toISOString().slice(0, 16).replace("T", " ")} UTC`;
}

/** "21 of 39 (54%)" */
export function formatShare(part: number, total: number): string {
  return total === 0 ? "0 of 0" : `${part} of ${total} (${Math.round((part / total) * 100)}%)`;
}

export function formatReady({ ready, total }: ReadyCount): string {
  return formatShare(ready, total);
}

/** "1 house", "2 houses" */
export function formatCount(count: number, word: string): string {
  return `${count.toLocaleString("en-US")} ${word}${count === 1 ? "" : "s"}`;
}
