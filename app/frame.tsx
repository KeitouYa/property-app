import Link from "next/link";
import type { ReactNode } from "react";
import { countDecisions } from "@/lib/review/queue";
import { Menu, type Place } from "./menu";

/** Every page is inside this, so the number in the menu is new each time. A shared layout would keep an old one. */
export async function Frame({ current, children }: { current?: Place; children: ReactNode }) {
  // Without the number the menu still works.
  const toFix = await countDecisions().catch(() => 0);
  return (
    <>
      <Menu current={current} toFix={toFix} />
      <main>{children}</main>
    </>
  );
}

/** For a page that has nothing to show before the first import. */
export function NothingYet() {
  return (
    <>
      <h1>Nothing here yet</h1>
      <section className="next">
        <p>Import a file first.</p>
        <Link href="/" className="button">
          Go to import
        </Link>
      </section>
    </>
  );
}
