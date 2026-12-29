# Implementation Plan

Goal: a manager imports a messy file, sees what was fixed and what needs a decision, and analysts export data they can trace back to its source.

Stack: Next.js (UI and API), Neon Postgres, Vercel. Cleaning rules are plain TypeScript with no Next.js or database code.

Each step ends deployed, with its tests passing. Open decisions are listed at the end and are settled before the step that needs them.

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

### 4. Schema and import (done 2026-12-29)
Tables for imports, raw rows, houses, the change log and review items. Upload a file through the app and save it in one transaction. Show missing and unrecognized columns, and stop if address, city or state is missing. An import can be undone. Plain SQL, no library.
- **Check:** against Postgres in Docker, never Neon: a failure partway through leaves no imported data, two uploads of the same file at once create one import, and a failed file can be retried. Then import the messy file on the live site.
- **Could go wrong:** a query runs on a different connection, outside the transaction; tests point at the live database; files over Vercel's 4.5 MB limit.

### 5. Import report (done 2026-12-29)
One screen per import: what arrived, what was fixed, what needs a decision, counts by problem type before and after, and quality by source next to its last file. The weekly number is how many houses are ready to use. It's saved after each import.
- **Check:** counts on screen match counts queried from the database. The screen works at phone width.
- **Could go wrong:** counting rows in one place and houses in another.

### 6. Review queue and history (done 2026-12-29)
Approve, reject or edit an item. Each house shows where its values came from and every change.
- **Who decided:** a typed name, saved with each answer. There is no login, so it's a record, not proof.
- **Also needed:** later imports and undo must respect a person's answer. No answers exist before this step, so step 4 doesn't handle them.
- **Check:** make each kind of decision, refresh, and confirm it was saved and logged. Do the same at phone width. Test that a decision and its log entry save together.
- **Could go wrong:** a later import silently overwrites a person's decision; two people decide the same item.

### 7. Export (done 2026-12-29)
Download all houses as a CSV file for Excel. Each one says if it's ready, what is still open, and which houses look like it. A value that is waiting for a person is left empty, with the possible values next to it.
- **Check:** the counts in the file match the home page, and every empty value is explained. Open a file with formulas in Excel and see that none of them runs.
- **Could go wrong:** analysts treat unresolved values as trusted; spreadsheet formulas hidden in imported text.

### 8. One path through the site
Each page worked, but they didn't connect. Now a menu is on every page, and each page says where you are, what just happened and what to do next.
- **The path:** import a file, see what's wrong, fix houses from a numbered list, download. After saving, you stay on the house and see what you saved and if the house is ready.
- **A later file:** shows how many houses are new, how many we already had, how many rows were left out, and the ready number before and after.
- **A house that comes back:** says who decided what, and which file or undo is the reason we ask again.
- **Not changed:** the data rules and the database.
- **Check:** walk the whole path with two files at phone width and on a computer. Every number must match the home page.
- **Could go wrong:** two pages count the same thing in different ways; after saving it isn't clear if it worked.

### 9. Second file and submission
- **Check:** import a new file with different problems, go through the whole flow on the live site, on desktop and at phone width, and follow the README from a fresh clone.
- **Could go wrong:** the new file exposes a weak rule late. Leave time for fixes, the video and the logs.

## Test database

Tests run on Postgres in Docker on the laptop, and on a Postgres service inside the GitHub Actions job. They refuse to start if the database address isn't local. The double-upload test needs two connections at once, which PGlite can't provide.

## Open decisions

None left. The last one was settled on 2026-12-29: the export has every house, and marks the ones with open problems.
