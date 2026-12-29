"use client";

import Link from "next/link";
import { type ReactNode, useState } from "react";

/** Says that something happened, because a browser can start a download without showing much. */
export function DownloadButton({ children }: { children: ReactNode }) {
  const [isStarted, setStarted] = useState(false);
  return (
    <>
      <a href="/api/export" className="button" onClick={() => setStarted(true)}>
        {children}
      </a>
      <p role="status" className="banner">
        {isStarted && (
          <>
            <strong>✓ The download has started.</strong> Look in your downloads folder. When you get a new file, import it on <Link href="/">Home</Link>.
          </>
        )}
      </p>
    </>
  );
}
