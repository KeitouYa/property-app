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

## How I verified the work

To fill in.

## What I did without AI

To fill in.

## Full history

To fill in: the exported Claude Code history.
