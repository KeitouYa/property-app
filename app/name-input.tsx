"use client";

import { type Ref, useEffect, useState } from "react";
import { MAX_NAME_LENGTH } from "@/lib/importing/limits";

const NAME_KEY = "reviewer-name";

/** The person's name, which is saved with everything they do. The browser remembers it. */
export function NameInput({ ref }: { ref?: Ref<HTMLInputElement> }) {
  const [name, setName] = useState("");
  // The server doesn't know the name, so it can only be filled in after the page has loaded.
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => setName((typed) => typed || (localStorage.getItem(NAME_KEY) ?? "")), []);

  return (
    <label>
      Your name
      <input
        ref={ref}
        name="name"
        required
        maxLength={MAX_NAME_LENGTH}
        autoComplete="name"
        value={name}
        onChange={(event) => {
          setName(event.target.value);
          localStorage.setItem(NAME_KEY, event.target.value.trim());
        }}
      />
    </label>
  );
}
