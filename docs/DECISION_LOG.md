# Decision Log

Work in progress, updated 2026-12-29. Open questions are in [PLAN.md](PLAN.md).

## The user and the problem, in my own words

A manager at a property company imports the files and checks the problems, and analysts use the data to decide which houses are worth buying and how much to offer. The data comes from five sources with typos and numbers that don't match, so nobody trusts anyone else's. It works if new files keep coming in and everyone still uses the same clear data, and can see where each value came from and why it changed.

## Five decisions I made

1. **Decision (product):** Merge rows automatically only when street address, unit, city and state all match. A missing unit or two conflicting valid ZIPs goes to a person.
   **Options:** match on `id`, similar details, street address alone, or full address.
   **Why:** 20 ids are reused for different houses, and 90 rows copy another house's details. A wrong merge can hide a real house, so I accept missing some duplicates.

2. **Decision (product):** Keep those 90 rows separate, labeled "identical details, different address", for a person to decide.
   **Options:** merge them into the 30 houses they resemble, or keep and flag them.
   **Why:** The rows are clearly related, but the data can't show which one is wrong.

3. **Decision (technical):** Each import is one transaction, and a unique file fingerprint in the database stops the same file importing twice.
   **Options:** save rows one by one, check for repeats in code, or let the database enforce it.
   **Why:** Half an import would damage trust, and a check in code can miss two uploads at once.

4. **Decision (technical):** Record every change from the start: who or what made it, old value, new value and why. Imported rows are kept as they arrived.
   **Options:** build history in now, or add it later.
   **Why:** History that wasn't recorded can't be recovered.

5. **Decision (hosting):** Next.js, Neon Postgres and Vercel.
   **Options:** this stack, or one always-on server with Postgres.
   **Why:** It supports real transactions and needs less setup. A server suits large files and long jobs better.

**Smaller decisions**
- Blank and 4-digit ZIPs count as missing, not as a conflict.
- Unknown cities, dates and sources are flagged, not guessed.
- Cleaning rules are plain code with one rules file, separate from the app.
- Tests only run on a local Postgres, never on Neon.

## Assumptions

- **Analysts are the second user.** The brief only describes a manager. If this is wrong, the export matters less.
- **All addresses are in the US.** Other countries would need different rules.
- **The clean file is correct.** Only tests use it, never the app.

## What I cut

- **Settings page:** one rules file is enough for now.
- **Address validation API:** these addresses are invented.

## What broke

The first GitHub Actions run failed at `npm ci`. The lockfile was made on Windows, and Linux rejected it. I fixed it in a Linux container, and every package change now gets a Linux install check.

## Hosting and cost

Live on Vercel with Neon. Cost and what breaks first at 1,000 users: to fill in.

## If I had one more week

To fill in.
