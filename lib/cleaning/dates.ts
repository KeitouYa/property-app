import { MIN_CLEAR_DATES } from "./rules";

type Separator = "-" | "/";
type Order = "day-first" | "month-first";

export interface DatePattern {
  /** null when the file has no consistent pattern. */
  order: Order | null;
  agree: number;
  total: number;
}

/** Dashes and slashes are learned separately. */
export type DatePatterns = Record<Separator, DatePattern>;

export type ReadDate =
  | { kind: "clear"; date: string }
  | { kind: "unclear"; separator: Separator; dayFirst: string; monthFirst: string }
  | { kind: "unreadable" };

/** YYYY-MM-DD, or null if there is no such day. */
function toIso(year: number, month: number, day: number): string | null {
  const date = new Date(Date.UTC(year, month - 1, day));
  const exists = date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
  return exists ? date.toISOString().slice(0, 10) : null;
}

export function readDate(text: string): ReadDate {
  const yearFirst = /^(\d{4})([-/])(\d{1,2})\2(\d{1,2})$/.exec(text);
  if (yearFirst) {
    const date = toIso(Number(yearFirst[1]), Number(yearFirst[3]), Number(yearFirst[4]));
    return date ? { kind: "clear", date } : { kind: "unreadable" };
  }

  const yearLast = /^(\d{1,2})([-/])(\d{1,2})\2(\d{4})$/.exec(text);
  if (!yearLast) return { kind: "unreadable" };

  const [first, second, year] = [Number(yearLast[1]), Number(yearLast[3]), Number(yearLast[4])];
  const dayFirst = toIso(year, second, first);
  const monthFirst = toIso(year, first, second);
  if (dayFirst && monthFirst && dayFirst !== monthFirst) {
    return { kind: "unclear", separator: yearLast[2] as Separator, dayFirst, monthFirst };
  }
  const date = dayFirst ?? monthFirst;
  return date ? { kind: "clear", date } : { kind: "unreadable" };
}

/** Learns day and month order from the dates in a file that can only be read one way. */
export function learnDatePatterns(texts: string[]): DatePatterns {
  const count = {
    "-": { "day-first": 0, "month-first": 0 },
    "/": { "day-first": 0, "month-first": 0 },
  };
  for (const text of texts) {
    const match = /^(\d{1,2})([-/])(\d{1,2})\2\d{4}$/.exec(text.trim());
    if (!match || readDate(text.trim()).kind !== "clear") continue;
    const separator = match[2] as Separator;
    if (Number(match[1]) > 12) count[separator]["day-first"] += 1;
    if (Number(match[3]) > 12) count[separator]["month-first"] += 1;
  }

  const pattern = (separator: Separator): DatePattern => {
    const dayFirst = count[separator]["day-first"];
    const monthFirst = count[separator]["month-first"];
    const total = dayFirst + monthFirst;
    const agree = Math.max(dayFirst, monthFirst);
    const consistent = agree === total && total >= MIN_CLEAR_DATES;
    return { order: consistent ? (dayFirst > 0 ? "day-first" : "month-first") : null, agree, total };
  };
  return { "-": pattern("-"), "/": pattern("/") };
}

export function daysBetween(from: string, to: string): number {
  return (Date.parse(to) - Date.parse(from)) / 86_400_000;
}
