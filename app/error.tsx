"use client";

import { Menu } from "./menu";

/** Shown when a page can't be made, for example because the database doesn't answer. */
export default function PageError() {
  return (
    <>
      <Menu />
      <main>
        <h1>This page could not be opened</h1>
        <section>
          <p>Nothing was changed. Try again in a minute.</p>
          <button onClick={() => location.reload()}>Try again</button>
        </section>
      </main>
    </>
  );
}
