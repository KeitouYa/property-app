# AI Log

## Tools I used

- **Claude Code, first session:** wrote the code, tests and SQL, and drafted these docs from my notes.
- **Claude Code, second session:** built a practice version, then coached me through this one. It wrote most of my prompts, suggested many decisions, added to my notes, checked the first session's work and edited the video.

Both started on Opus 5.5 and switched to Opus 5.6.

## Three prompts that mattered (worded by the second session)

1. **Check all 30 clean records, not two.** I wanted to know how it decided which rows are duplicates. It found its own mistake: 20 ids are used for different houses, not 24. It had counted "Avenue" and "Ave" as different addresses.
2. **Go by the listing date, not the import order.** It wanted the last file uploaded to have the newest price. The second session saw that an old file can be uploaded late, so I changed the rule.
3. **Show me one of those breaks.** It had broken the import code in 10 ways and said the tests caught all 10. When I asked to see one, it corrected that to 9: for the tenth, every test passed and only an unhandled error stopped the run.

## Where the AI was wrong

Besides those three:

- **It ignored the city.** Its first merge rule compared only the street, so the same address in two cities would become one house. The second session raised that case. Now the unit, city and state must match too.
- **A test hid a problem.** The test for the clean file skipped two columns, so it passed while all 30 rows were flagged. The practice version had the same problem, so I asked it to import that file.
- **A report looked like progress.** It counted rows before and houses after, so "prices disagree" went from 9 to 3 with nothing decided. The second session saw it in the mockup. Both now count houses: 3 and 3.
- **An answer got lost.** After merging two houses, a ZIP picked from the second address was dropped right after saving, and all tests passed. The AI found it with random imports, answers and undos, checked after every step. It now has its own test.

## How I verified the work

**Myself**
- On the live site I imported the file, refreshed, sent it twice, undid it and compared the numbers.
- I answered houses there and found what tests can't: there was no menu, and I couldn't tell if an answer was saved. That led to a redesign.
- I asked for a second file with new problems. The AI predicted what happens to each of the 16 rows, I imported it, and all matched.

**By the AI, with results I looked at**
- Merged houses against the clean file: 417 of 420 values match, and the other 3 are prices a person decides.
- The second session recounted the report from the original CSV. It also found three bugs in the code, such as a corrected ZIP that the next file didn't recognize.
- 466 tests pass. In the last round, they caught all 11 bugs the AI put in on purpose.

## What I did without AI

- I set up my GitHub, Neon and Vercel accounts, ran the SQL in Neon, and tried the live site by hand.
- I described the user and the hardest parts myself, after seeing the second session's example. I made the final call on decisions.

I wouldn't trust AI to decide which value is right. It gives rules that sound good without evidence. I'd also check its counts another way, and ask for proof when it says it checked everything.

## Full history

First session: [ai-transcript.md](ai-transcript.md), messages and replies only. Second session, in Chinese: [part 1](ai-transcript-2-1.md), [part 2](ai-transcript-2-2.md), [part 3](ai-transcript-2-3.md).
