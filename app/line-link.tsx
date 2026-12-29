import Link from "next/link";
import type { ReactNode } from "react";

interface Props {
  href: string;
  title: string;
  /** Its place in a numbered list, or "✓" when it is done. */
  number?: ReactNode;
  children: ReactNode;
}

/** One line of a list. The whole line can be tapped. */
export function LineLink({ href, title, number, children }: Props) {
  return (
    <li>
      <Link href={href} className={number === undefined ? "line" : "line numbered"}>
        {number !== undefined && <span className="number">{number}</span>}
        <strong>{title}</strong>
        <span className="what">{children}</span>
        <span className="go" aria-hidden>
          ›
        </span>
      </Link>
    </li>
  );
}
