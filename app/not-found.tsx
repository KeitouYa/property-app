import Link from "next/link";
import { Frame } from "./frame";

export const dynamic = "force-dynamic";

export default function NotFound() {
  return (
    <Frame>
      <h1>This page doesn&apos;t exist</h1>
      <section className="next">
        <p>The link may be old, or an import was undone.</p>
        <Link href="/" className="button">
          Go to Home
        </Link>
      </section>
    </Frame>
  );
}
