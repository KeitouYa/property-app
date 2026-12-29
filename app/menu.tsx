import Link from "next/link";

export type Place = "home" | "fix" | "houses" | "download";

const LINKS: [Place, string, string][] = [
  ["home", "Home", "/"],
  ["fix", "Fix", "/review"],
  ["houses", "Houses", "/houses"],
  ["download", "Download", "/download"],
];

/** The same on every page. `toFix` is how many decisions are open. */
export function Menu({ current, toFix = 0 }: { current?: Place; toFix?: number }) {
  return (
    <header>
      <div>
        <span className="brand">Property Data</span>
        <nav aria-label="Menu">
          {LINKS.map(([place, name, href]) => (
            <Link key={place} href={href} aria-current={place === current ? "page" : undefined}>
              {name}
              {place === "fix" && toFix > 0 && (
                <span className="count">
                  {toFix}
                  <span className="hidden"> to decide</span>
                </span>
              )}
            </Link>
          ))}
        </nav>
      </div>
    </header>
  );
}
