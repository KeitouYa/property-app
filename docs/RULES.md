# Cleaning Rules

**Fix a value only when we're sure what the right value is. Otherwise don't guess.** Unclear dates are the one agreed exception: they follow the file's own pattern and are marked as inferred.

| Action | What happens |
| --- | --- |
| **Fix** | Changed automatically and logged |
| **Flag** | The row stays in and the field is marked. Nobody has to act |
| **Person** | Goes to the review queue |
| **Reject** | The row is kept out of the clean data, with a reason |

The original value is always kept. Every change and flag records the field, old value, new value and reason. Aliases and limits live in `lib/cleaning/rules.ts`.

## Single rows

| Problem | Action | Clean value |
| --- | --- | --- |
| City capitals or extra spaces | Fix | Standard spelling |
| Known city misspelling or short form, such as `Kansas Cty` in MO | Fix | Standard spelling |
| Unknown city | Flag | Kept |
| City or state missing | Person | Empty |
| State not recognized | Person | Empty |
| State in lowercase or written in full | Fix | 2-letter code |
| Address capitals, extra spaces or periods | Fix | Tidied |
| `Street`, `Road`, `North` and similar | Fix | Standard abbreviation |
| Unit inside the address, such as `Apt A` or `#A` | Fix | Moved to its own field |
| No house number, such as `Oak St`, or no street | Person, never merged automatically | Kept |
| No street address | Reject | Empty |
| ZIP with 4 extra digits | Fix | First 5 digits |
| ZIP blank or not 5 digits | Flag: needs info | Empty |
| ZIP doesn't belong to the state | Person | Both kept |
| Number with formatting, such as `$144,000.0` or `2,630 sqft` | Fix | Plain number |
| Price or sqft can't be read as a number, such as `$1.2M` or `call agent` | Person | Empty. `$1.2M` can be rounded, so we don't convert it |
| Another number field can't be read | Flag | Empty |
| Any other value missing, such as beds, baths, sqft or price | Flag: needs info | Empty |
| Date that can only be read one way | Fix | `YYYY-MM-DD` |
| Date with an unclear day and month, file has a consistent pattern | Fix, marked **inferred** | `YYYY-MM-DD` |
| Date with an unclear day and month, no consistent pattern | Flag | Empty |
| Date can't be read | Flag | Empty |
| Listing date is after the import date | Flag: counts as missing | Empty |
| Days listed is longer than the time since the listing date | Flag | Both kept |
| Other name for a known source, such as `Legacy System` | Fix | Standard name |
| Unknown source, property type or status | Flag | Kept |

**Consistent pattern** means at least 5 dates in the file can only be read one way, and all of them agree. Dashes and slashes are checked separately. In the messy file, dashes are DD-MM (25 of 25) and slashes are MM/DD (19 of 19).

## Limits

| Check | Outside the limit if | Action | Clean value |
| --- | --- | --- | --- |
| Price | under $10,000 or over $5,000,000 | Person | Empty until decided |
| Sqft | under 300 or over 10,000 | Person | Empty until decided |
| Beds, baths | over 20 | Flag | Empty |
| Year built | before 1700, or later than next year | Flag | Empty |
| Price compared with ARV | under 20% or over 150% of ARV | Person | Price kept. ARV is only an estimate, so the person checks both |

The limits are a judgment, not an industry standard.

## Merging rows into one house

Rows become one house when street address, unit, city and state all match, ignoring capitals. `id` is never used.

| The rows | What the house gets |
| --- | --- |
| Agree | That value |
| One is missing or clearly wrong | The value from the other rows, marked as filled |
| Disagree | Nothing until a **person** decides. They see each value with its sources and dates, newest first |
| Have no usable value | "Needs info" and the field, or a **person** if a price or sqft was clearly wrong or can't be read |

- **Price updates:** if one source sent several prices, only the usable one with the newest listing date counts. The order files were uploaded never matters, so an old file uploaded late can't win. If the dates are the same, missing or in the future, a person decides.
- **Status, days listed and listing date** change over time, so the house has no single value. They are shown with each listing, its source and price.
- **Rows are never overwritten.** The house points to the row value we picked. Every other value stays, with its source and why it wasn't used, so a merge can be undone.
- **The ARV check** runs again on the values the house ends up with.

## When a new file has a house we already have

The same merge rules run on the old and new rows together.

- **If they disagree,** a person decides. Until then nobody can use what we had before: the house page says it isn't decided, and the download leaves it empty.
- **If the new row has a different ZIP,** the house we have stays as it is. The new row becomes a separate house, and a person decides. Later rows join whichever house has the same address and the same ZIP.
- **If a person corrected the ZIP or the state,** later rows with the right one belong to the same house, and so do rows with the old mistake.
- **Undoing an import** takes its rows out of the houses and works the values out again from the rows that are left. The rows and the history stay, and the file can be imported again. What happens to answers is [below](#undoing-an-import-that-has-answers).
- **A file saved again in Excel** counts as a new import. Its values match what we have, so no houses or questions are added. The exception is a row without a house number: it can't be matched, so it becomes another house.

## Not merged automatically

A **person** decides:

| Case | Why |
| --- | --- |
| Same address, but a row has no unit | It could be any of the units |
| Same address, but two valid ZIPs | They could be two houses |
| No house number, city or state | We can't tell which house it is |
| Identical details, different address | Related, but we can't tell which is wrong. "Details" means year built, lot size, ARV, repair and rent |

## When a person answers

- **Choices:** pick a value a source sent, type one, or leave it empty. A typed value follows the same rules and limits as an imported one.
- **ZIP that doesn't belong to the state:** the person can correct the ZIP, the state or both. A ZIP and a state that don't match are never saved, whatever the question was.
- **Price far from the ARV:** the person gets a warning and can save it anyway, or correct the ARV instead.
- **A new file can't change an answer.** If it has a value the person hasn't seen for that house, they are asked again. This includes a newer price from the same source.
- **Left empty:** the house needs info. If a later file has a value, a person is asked before it's used.
- **Same house:** the houses become one, with the address the person keeps. Later rows with either address join it. If the prices differ, that's a new question.
- **Different units** at one address can't be the same house, so that isn't saved, and the download never points from one to the other.
- **Not the same house:** they stay separate and aren't asked about again, unless another house with the same details arrives.
- **Changing an answer** is allowed. Both answers stay in the history.
- **Two people:** the first answer counts. The second person sees who answered and what, and theirs isn't saved.

### Undoing an import that has answers

The site first says how many answers will no longer count. They stay in the history.

| The answer | After the undo |
| --- | --- |
| Picked a value only that file had | Dropped, and asked again if the other rows still disagree |
| Picked a value another file also has | Stays |
| Typed, or left empty | Stays while the house has rows from another file |
| Same house or not | Stays while both houses still have rows |

## Columns

- **Address, city or state is missing:** the import stops.
- **Any other column is missing:** reported once for the file. No row is flagged, but a house with no price still shows "needs info".
- **Columns we don't recognize** are listed, so the manager can rename them and import again.
- **Empty columns without a name** are ignored. If one has values, it's listed by its place, such as `column 22`.
- **A separate `unit` column** is used if there is one. If it doesn't match the unit in the address, a person checks it.

## The report

- **Ready to use:** a house with nothing missing and nothing waiting for a person. Look-alikes are counted separately and don't affect it. If no file has a column, such as baths, that value is missing.
- **Ready before and after a file:** all our houses, counted just before and right after the import. What people decide between two files counts as before the second one.
- **Problems before and after** are both counted in houses. Before is when the file arrived, and after is now. Houses a person merged count as one in after, and a value a person left empty is still a problem.
- **Source quality:** the share of a source's rows with a value that is missing, clearly wrong or can't be read. Formatting we fixed and days listed don't count. It's shown next to the source's last file, without a verdict.

## The export

Every house is one row in a CSV file.

- **`readiness`:** ready to use, waiting for a person, missing information, or both of the last two.
- **`still_open`:** what a person has to decide, with the possible values and their sources, and what is missing.
- **A value that is waiting for a person is left empty,** even when the house still shows the one from before. If a price doesn't fit the ARV, or a ZIP the state, both are empty. If one address has two ZIPs, the ZIP is empty.
- **`look_alikes`:** the houses it could be the same as. They don't affect `readiness`.
- **`listings`:** the source, status and date of each listing, newest first. **`details`** links to the house page, which shows where each value came from.
- **Text can't run as a formula.** If it starts like one, with `=`, `+`, `-` or `@`, it gets a `'` in front.
- **Excel guesses types in CSV files,** so it shows a ZIP like 02134 as 2134. The file itself has all 5 digits.

## Not checked

Lot size, ARV, repair, rent and days listed have no limits.
