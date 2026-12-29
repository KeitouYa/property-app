# Implementation Plan

Goal: a manager imports a messy file, sees what was fixed and what needs a decision, and analysts export data they can trace back to its source.

Stack: Next.js (UI and API), Neon Postgres, Vercel. Cleaning rules are plain TypeScript with no Next.js or database code.

Each step ends deployed, with its tests passing. Open decisions (O4 to O10) are listed at the end and are settled before the step that needs them.

## Steps

### 1. Skeleton (done 2026-12-29)
Live at https://property-app-lac.vercel.app.

Next.js app on Vercel, reading one value from Neon: one table, one row, `GET /api/health`, and a home page that shows the value. Copy in the two CSV files. GitHub Actions runs lint, tests and the build on every push. The build also catches type errors.
- **Check:** run it locally first. Lint, tests and the build pass on GitHub. Open the public URL and see the value. Redeploy and see the same value. Compare hashes to show the original CSVs are unchanged.
- **Could go wrong:** wrong or missing environment variables; the page is cached at build time, so it looks like it reads the database when it doesn't. To rule that out, change the value in Neon and refresh.

### 2. Clean and flag single rows (done 2026-12-29)
Pure functions for city, ZIP, dates, numbers, address parts and limits. Aliases and limits live in one rules file. Each change returns the field, old value, new value and reason. The full list is in [RULES.md](RULES.md).
- **Check:** unit tests for each rule, including values this file doesn't have (`St.`, `Road`, `North`, `Apt A`, `#A`, unknown city). Run all 187 rows and compare counts with the earlier analysis.
- **Could go wrong:** rules fitted to this file only; a guess that should have been a flag.

### 3. Match and merge rows (done 2026-12-29)
Merge only when street address, unit, city and state all match. Send missing units and conflicting valid ZIPs to a person. Label look-alikes "identical details, different address". Fill missing values from another row of the same house, and mark what is still missing as "needs info". If rows disagree, a person decides.
- **Check:** tests for the same address in two cities, Unit A and Unit B, a missing unit, and a ZIP conflict. The messy file gives 30 merged groups and 29 look-alike sets. Merged values are compared with the clean file, in tests only.
- **Could go wrong:** merging two real houses, which is worse than missing a duplicate.

### 4. Schema and import
Tables for imports, raw rows, houses, the change log and review items. Upload a file through the app and save it in one transaction. Show missing and unrecognized columns, and stop if address, city or state is missing.
- **Needs:** O4, O5, O6, O10
- **Check:** against Postgres in Docker, never Neon: a failure partway through leaves no imported data, two uploads of the same file at once create one import, and a failed file can be retried. Then import the messy file on the live site.
- **Could go wrong:** a query runs on a different connection, outside the transaction; tests point at the live database; files over Vercel's 4.5 MB limit.

### 5. Import report
One screen: what arrived, what was fixed, what needs a decision, counts by problem type before and after, and quality by source.
- **Needs:** O7
- **Check:** counts on screen match counts queried from the database. The screen works at phone width.
- **Could go wrong:** counting rows in one place and houses in another.

### 6. Review queue and history
Approve, reject or edit an item. Each house shows where its values came from and every change.
- **Needs:** O8
- **Check:** make each kind of decision, refresh, and confirm it was saved and logged. Do the same at phone width. Test that a decision and its log entry save together.
- **Could go wrong:** a later import silently overwrites a person's decision; two people decide the same item.

### 7. Export
Download the clean data as CSV, with unresolved values clearly marked.
- **Needs:** O9
- **Check:** row count matches the database, and a flagged house shows its flag in the file.
- **Could go wrong:** analysts treat unresolved values as trusted; spreadsheet formulas hidden in imported text.

### 8. Second file and submission
- **Check:** import a new file with different problems, go through the whole flow on the live site, on desktop and at phone width, and follow the README from a fresh clone.
- **Could go wrong:** the new file exposes a weak rule late. Leave time for fixes, the video and the logs.

## Test database

Tests run on Postgres in Docker on the laptop, and on a Postgres service inside the GitHub Actions job. They refuse to start if the database address isn't local. The double-upload test needs two connections at once, which PGlite can't provide.

## Open decisions

| # | Question | Needed by |
| --- | --- | --- |
| O4 | How a bad import is kept away from good data: hold it for approval, allow undo, or both. | Step 4 |
| O5 | What happens when a new file has a house we already have with different values. | Step 4 |
| O6 | Whether a file re-saved in Excel can count as a new import. Proposed: accept this for now. | Step 4 |
| O7 | The quality number a manager tracks each week. | Step 5 |
| O8 | How we record who made a decision, since reviewers must get in without a login wall. | Step 6 |
| O9 | Whether the export includes houses with unresolved items (marked), or leaves them out. | Step 7 |
| O10 | How the code talks to Postgres after the skeleton: plain SQL or a library such as Drizzle. | Step 4 |
