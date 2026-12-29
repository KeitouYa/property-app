import { afterEach, expect, test } from "vitest";
import { describeReady, describeWaiting, formatLocalTime, formatShare, formatUtcTime } from "@/app/format";

test("a share is rounded like people do it", () => {
  expect(formatShare(69, 120)).toBe("69 of 120 (58%)");
  expect(formatShare(68, 120)).toBe("68 of 120 (57%)");
  expect(formatShare(0, 0)).toBe("0 of 0");
  // Every share up to 200, compared with whole numbers, which can't have rounding mistakes
  for (let total = 1; total <= 200; total++) {
    for (let part = 0; part <= total; part++) {
      const percent = Math.floor((200 * part + total) / (2 * total));
      expect(formatShare(part, total)).toBe(`${part} of ${total} (${percent}%)`);
    }
  }
});

test("says how many houses are ready and how many need a decision", () => {
  expect(describeReady({ ready: 70, total: 120 })).toBe("70 of 120 houses (58%) are ready to use");
  expect(describeReady({ ready: 1, total: 1 })).toBe("1 of 1 house (100%) is ready to use");
  expect(describeWaiting(13, 13)).toBe("13 houses need a decision from you");
  expect(describeWaiting(1, 1)).toBe("1 house needs a decision from you");
  // One house can need two, and two houses with different ZIPs need one together.
  expect(describeWaiting(12, 13)).toBe("12 houses need 13 decisions from you");
  expect(describeWaiting(2, 1)).toBe("2 houses need 1 decision from you");
});

const zone = process.env.TZ;
afterEach(() => {
  if (zone === undefined) delete process.env.TZ;
  else process.env.TZ = zone;
});

test.each([
  ["America/Los_Angeles", "2026-12-29 18:05"],
  ["America/New_York", "2026-12-29 21:05"],
  ["Asia/Shanghai", "2026-12-30 10:05"],
])("a time in %s", (timeZone, text) => {
  process.env.TZ = timeZone;
  const at = new Date("2026-12-30T02:05:59Z");
  expect(formatLocalTime(at)).toBe(text);
  expect(formatUtcTime(at)).toBe("2026-12-30 02:05 UTC");
});
