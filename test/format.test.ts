import { afterEach, expect, test } from "vitest";
import { formatLocalTime, formatShare, formatUtcTime } from "@/app/format";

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
