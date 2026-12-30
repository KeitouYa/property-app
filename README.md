# Property Data

Helps a property company with five listing sources turn messy files into one list of houses people can trust.

**Live URL:** https://property-app-lac.vercel.app (no login)  
**Track:** 3, Messy Property Data  
**Video walkthrough:** [Watch the video (3 min)](https://github.com/KeitouYa/property-app/issues/1)  
**Documents:** [Decision log](docs/DECISION_LOG.md) · [Cleaning rules](docs/RULES.md) · [AI log](docs/AI_LOG.md) · [AI transcript](docs/ai-transcript.md)  
**Time:** Dec 28, 2026, 11:34 PM to Dec 29, 2026, 3:51 PM PST. About 5 hours of my own work with practice, not counting AI time.

## The problem

The same house arrives with different prices and typos, so nobody trusts anyone else's numbers. Managers need to see what is wrong with a file, and analysts need values they can explain before making an offer.

## What I built

1. **Import** a CSV. The app fixes what it's sure about, merges rows of the same house, and counts each problem before and after.
2. **Fix** what is left. A person decides one house at a time, and sees what each source says.
3. **Download** every house for Excel. Each one says if it's ready, and values nobody has decided yet are empty.

**Try it:** the live site already has example data. On **Home**, click **See the houses**, decide one, then open the house to see its history.

## Where to find each requirement

| What the brief asks for | Where to look | Code |
| --- | --- | --- |
| Import the messy file | [Home](https://property-app-lac.vercel.app) | `lib/importing` |
| Problem counts, before and after | [Home](https://property-app-lac.vercel.app), then open the import | `lib/reporting` |
| Duplicates, by a rule I can explain | [Merge rule](docs/RULES.md#merging-rows-into-one-house) | `lib/merging` |
| Review queue: approve, reject or edit | [Fix](https://property-app-lac.vercel.app/review) | `lib/review` |
| Export clean data | [Download](https://property-app-lac.vercel.app/download) | `lib/exporting` |
| Who changed what, and why | [Houses](https://property-app-lac.vercel.app/houses), then open one | `lib/review` |

## Key decisions

- **Don't guess.** A value is fixed only when the right one is certain. If sources disagree, a person decides.
- **Merge only on street, unit, city and state.** A wrong merge can hide a real house, so look-alikes stay separate.
- **A new file can't change a person's answer.** If it disagrees, we ask again. More in the [decision log](docs/DECISION_LOG.md) and the [rules](docs/RULES.md).

## Architecture

- **Next.js on Vercel, Postgres on Neon:** one app for pages and API, with real transactions. Free plans, $0 a month.
- **Rules** are plain TypeScript without database code. Each import, decision and undo is one transaction.

## Running locally

```
# Needs Node 22 and Docker
git clone https://github.com/KeitouYa/property-app.git
cd property-app
npm ci
cp .env.example .env.local
npm run db:up
npm run dev
```

Open http://localhost:3000 and import `data/messy-properties.csv`. The only variable is `DATABASE_URL`, set for Docker in the example file. For another database, run `db/schema.sql` first.

## Tests

`npm test` runs 466 tests for the rules, imports, undo, decisions, report and export, on a local database only.

## AI usage

Claude Code wrote the code, after a practice version earlier on Dec 28. See the [AI log](docs/AI_LOG.md).

## Known limitations

- There is no login, so anyone with the link can import, decide or undo.
- If you change an address you corrected before, rows that joined the house since then move with it.
- A price someone typed isn't checked against an ARV that arrives later.
- A row with no house number becomes another house each time a new file has it.
- Only US addresses and CSV files up to 4 MB. Cities it doesn't know are kept and flagged.
