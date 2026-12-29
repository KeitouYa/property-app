# Decision Log

Work in progress, updated 2026-12-29. Open questions are in [PLAN.md](PLAN.md).

## The user and the problem, in my own words

A manager at a property company imports the files and checks the problems, and analysts use the data to decide which houses are worth buying and how much to offer. The data comes from five sources with typos and numbers that don't match, so nobody trusts anyone else's. It works if new files keep coming in and everyone still uses the same clean data, and can see where each value came from and why it changed.

## Five decisions I made

### 1. When to merge rows (product)
- **Decision:** Merge only when street address, unit, city and state all match. A missing unit or conflicting ZIPs goes to a person.
- **Options:** match on `id`, similar details, street address alone, or full address.
- **Why:** 20 ids are reused for different houses, and 90 rows copy another house's details. A wrong merge can hide a real house, so I accept missing some duplicates.

### 2. What to do with look-alike rows (product)
- **Decision:** Keep those 90 rows separate, labeled "identical details, different address", for a person to decide.
- **Options:** merge them into the 30 houses they resemble, or flag them.
- **Why:** They are clearly related, but the data can't show which one is wrong.

### 3. How imports are saved (technical)
- **Decision:** One transaction per import, with a unique file fingerprint so the same file only imports once.
- **Options:** save rows one by one, check for repeats in code, or let the database enforce it.
- **Why:** Half an import would damage trust, and code can miss two uploads at once.

### 4. How changes are recorded (technical)
- **Decision:** Record who or what made each change, the old and new value, and why. Imported rows are never changed.
- **Options:** build history in now, or add it later.
- **Why:** History that wasn't recorded can't be recovered.

### 5. Where it runs (hosting)
- **Decision:** Next.js, Neon Postgres and Vercel.
- **Options:** this stack, or one always-on server with Postgres.
- **Why:** It supports real transactions with less setup. A server suits large files and long jobs better.

### Smaller decisions
- Fix a value only when the right one is certain ([full rules](RULES.md)). Unclear dates are the exception: they follow the file's pattern and are marked as inferred.
- If rows of one house disagree, a person decides. I dropped a "most common and newest" price rule because it affected only 3 houses, and offers depend on price.
- A newer price from the same source goes by listing date, not upload order, so an old file uploaded late can't win. A listing date in the future is a typo, so it counts as missing.
- A new file can't replace a value we already have, or a person's answer. If it disagrees, a person decides.
- A bad import can be undone, instead of holding every file for approval. Answers that relied only on that file are dropped, the rest stay.
- The weekly number is houses ready to use: nothing missing and nothing waiting for a person. Look-alikes are counted separately, because they cover 119 of 120 houses.
- The export has all houses, not only the ready ones, so none disappears without anyone knowing. Values that are waiting for a person are empty, so nobody uses a wrong price by accident.
- Unknown cities are flagged, not queued, so new files don't fill the review queue.
- Tests only run on a local Postgres, never on Neon.

## Assumptions

- **Analysts are the second user.** The brief only describes a manager. If this is wrong, the export matters less.
- **All addresses are in the US.** Other countries would need different rules.
- **The clean file is correct.** Only tests use it.

## What I cut

- **Settings page:** one rules file is enough for now.
- **Address validation API:** these addresses are invented.

## What broke

The first GitHub Actions run failed because Linux rejected a lockfile made on Windows. I fixed it in a Linux container, and now check every package change there.

## Hosting and cost

Vercel and Neon free plans, $0 per month. What breaks first at 1,000 users: to fill in.

## If I had one more week

To fill in.
