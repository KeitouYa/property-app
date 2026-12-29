# Decision Log

Work in progress. Last updated 2026-12-29, during step 1 (skeleton). Open questions are in [PLAN.md](PLAN.md).

## The user and the problem, in my own words

A manager at a property company imports the files and checks the problems, and analysts use the data to decide which houses are worth buying and how much to offer. The data comes from five sources with typos and numbers that don't match, so nobody trusts anyone else's. It works if new files keep coming in and everyone still uses the same clear data, and can see where each value came from and why it changed.

## Five decisions I made

1. **Decision (product):** Merge rows automatically only when street address, unit, city and state all match after cleanup. If one row has no unit, or two valid ZIPs conflict, a person decides.
   **Options:** match on `id`; match on similar details; match on street address alone; match on the full address.
   **Why:** 20 ids are reused for different houses, and 90 rows copy another house's details. Street address alone would merge the same address in two cities. A wrong merge can hide a real house, so I accept missing some duplicates.

2. **Decision (product):** Keep the 90 look-alike rows separate, label them "identical details, different address", and send them to a person.
   **Options:** merge them into the 30 houses they resemble; keep them separate with a flag.
   **Why:** The matching details show the rows are related, but not which one is wrong. The streets are too scattered for a shared development to explain it.

3. **Decision (technical):** Each import is one transaction, and uploading the same file twice imports it once. A unique fingerprint of the file's contents, enforced by the database, blocks the second copy.
   **Options:** save rows as they are processed; check for repeats in code only; let the database enforce it.
   **Why:** A half-finished import would damage trust in the data. A check in code can miss two uploads arriving together.

4. **Decision (technical):** Design the change history into the schema from the start: who or what changed a value, old value, new value and why. Imported rows are kept as they arrived.
   **Options:** add history later; build it in now.
   **Why:** Every value has to be explainable later, and history that wasn't recorded can't be recovered.

5. **Decision (hosting):** Next.js for the UI and API, Neon Postgres, hosted on Vercel.
   **Options:** this stack; one always-on server with Postgres.
   **Why:** Neon supports normal Postgres transactions and keeps data across redeploys. An always-on server suits large files and long jobs better, but takes more setup than this project needs.

**Smaller decisions**
- ZIPs are stored as 5 digits. Blank and 4-digit ZIPs count as missing, not as a conflict.
- Cleaning rules are separate from Next.js and the database, so they are quick to test. Aliases and limits live in one rules file.
- Tests run on Postgres in Docker, never on Neon, and refuse any address that isn't local. PGlite was the lighter option, but it can't open the two connections the double-upload test needs.
- Unknown cities, date formats and sources are flagged, not guessed. Missing required columns stop the import.

## Assumptions

- **Analysts are the second user.** The brief only describes a manager. If this is wrong, the export and its warnings matter less.
- **All addresses are in the US.** Other countries would need different address and postcode rules.
- **The clean file is correct for its 30 houses.** It is used only to check results in tests, never by the app.

## What I cut

- **Settings page for rules:** one rules file is enough for now.
- **Address validation API:** useful with real data, but these addresses are invented.

## What broke

**While building**
- The first GitHub Actions run failed at `npm ci`. The lockfile was created on Windows, and Linux rejected how it listed one package (`picomatch`). A clean install on Windows had passed, so it gave false confidence. We reproduced the error in a Linux container, updated the lockfile there, and checked it on both systems. Every package change now gets a Linux install check before it is pushed.

**While analyzing the data**
- The first count of reused ids was 24. The correct number is 20, because "Avenue" and "Ave" had been treated as different addresses.
- The first matching rule ignored city, so it would have merged the same street address in two cities. This file has no such case, but a new one could.

## Hosting and cost

Planned: Vercel and Neon free plans. Cost and what breaks first at 1,000 users: to fill in after deploying.

## If I had one more week

To fill in at the end.
