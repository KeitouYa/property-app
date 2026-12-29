# AI Log

Work in progress. Sections marked "to fill in" are finished before submitting.

## Tools I used

- **Claude Code** (Claude Opus 5.5, then Opus 5.6): analyzing the data, planning, writing code and tests, and checking the results.

## Three prompts that mattered

To fill in.

## Where the AI was wrong

- **Counting reused ids:** the AI said 24 ids were reused for different houses. The correct number is 20, because its script treated "Avenue" and "Ave" as different addresses. It found the mistake when I asked how it had decided which rows were true duplicates and to check all 30 clean records, not two.
- **Ignoring the city:** its first matching rule compared only the street address, so it would have merged the same address in two cities. I caught this by asking about that case. This file has no such rows, but a new one could. The rule now needs street address, unit, city and state to match.
- **A test that hid a problem:** its first test on the clean file, `properties.csv`, skipped the source and listing date columns. It passed even though all 30 rows were being flagged. This came out when I asked it to import that file, expecting almost nothing to be flagged. The test now checks that no row is flagged at all.
- **Overstating a check:** it broke the import code in 10 ways and told me the tests caught all 10. When I asked to see one myself, it corrected that. Nine made a test fail. The tenth removed the code that handles a lost database connection: every test still passed, and only an unhandled error made the run fail. CI would still go red, but no test names the problem.
- **A table that made an open problem look fixed:** its first report design counted rows before cleaning and houses after. "Prices disagree" went from 9 to 3, as if six had been fixed, but it was the same 3 houses and nobody had decided anything. I caught this in the mockup, before it was built. Both numbers now count houses, so it shows 3 and 3.
- **Answers its own tests missed:** in the review queue, if I merged two houses and then picked a ZIP that only the second address had, my answer was dropped right after it was saved. All its tests passed. It found this with a second kind of check: random imports, answers and undos, compared after every step with working everything out again from the start. The case now has its own test.

## How I verified the work

To fill in.

## What I did without AI

To fill in.

## Full history

To fill in: the exported Claude Code history.
