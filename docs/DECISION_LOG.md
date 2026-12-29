# Decision Log

## The user and the problem, in my own words

A manager imports listing files and checks the problems. Analysts decide which houses to buy and what to offer. It works if everyone uses the same data as new files come in, and can see where each value came from and why.

## Five decisions I made

**1. When to merge rows (product)**
- **Decision:** Only when street, unit, city and state all match. If the unit is missing or the ZIPs differ, a person decides.
- **Options:** `id`, similar details, street, or full address. **Why:** 20 ids are used for different houses, and a wrong merge can hide one.

**2. What to do with look-alikes (product)**
- **Decision:** 90 rows have another house's details but a different address. They stay separate until a person decides.
- **Options:** merge them, or flag them. **Why:** They are clearly related, but the data can't show which address is wrong.

**3. How imports are saved (technical)**
- **Decision:** All or nothing, in one transaction. The database lets the same file in only once.
- **Options:** save row by row, check in code, or in the database. **Why:** Half an import damages trust, and code can miss two at once.

**4. How changes are recorded (technical)**
- **Decision:** Record who or what made each change, the old and new value, and why. Imported rows never change.
- **Options:** build the history now, or add it later. **Why:** History that wasn't recorded can't be recovered.

**5. Where it runs (hosting)**
- **Decision:** Next.js on Vercel with Neon Postgres.
- **Options:** this, or an always-on server. **Why:** Real transactions with less setup. A server is better for large files and long jobs.

**Also decided** ([all rules](RULES.md)): fix only what is certain. If sources disagree, a person decides. The weekly number is houses ready to use.

## Assumptions

- **Analysts are the second user.** The brief only describes a manager. If I'm wrong, the export matters less.
- **All addresses are in the US.** Other countries need other rules.

## What I cut

- **Login and a settings page:** a typed name with each decision and one rules file are enough for now.
- **Choosing a price automatically:** only 3 houses needed it, and offers depend on the price.

## What broke

The first GitHub run failed: Linux rejected a lockfile made on Windows. Package changes are now checked in a Linux container.

## Hosting and cost

Free plans on Vercel and Neon, $0 a month. A company would pay Vercel at least $20. With 1,000 people, saving gets slow first: changes run one at a time, about 15 a second on my laptop. Then Neon's free hours run out, in about 17 days. This is an estimate, not a load test.

## If I had one more week

1. **Login,** because anyone with the link can change data now.
2. **The rare cases in the [README](../README.md#known-limitations),** because nobody is told when they happen.
3. **An address check,** to help settle look-alikes. It only works with real addresses, so it comes last.
