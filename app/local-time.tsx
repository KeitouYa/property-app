"use client";

import { useSyncExternalStore } from "react";
import { formatLocalTime, formatUtcTime } from "./format";

const neverChanges = () => () => {};

/** A time in the reader's own time zone. The server doesn't know it, so it sends UTC and the browser replaces that. */
export function LocalTime({ at }: { at: Date }) {
  const isBrowser = useSyncExternalStore(neverChanges, () => true, () => false);
  return <time dateTime={at.toISOString()}>{isBrowser ? formatLocalTime(at) : formatUtcTime(at)}</time>;
}
