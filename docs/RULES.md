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
| No street address | Reject | Empty |
| ZIP with 4 extra digits | Fix | First 5 digits |
| ZIP blank or not 5 digits | Flag: needs info | Empty |
| ZIP doesn't belong to the state | Person | Both kept |
| Number with formatting, such as `$144,000.0` or `2,630 sqft` | Fix | Plain number |
| Price or sqft isn't a number | Person | Empty |
| Another number field can't be read | Flag | Empty |
| Any other value missing, such as beds, baths, sqft or price | Flag: needs info | Empty |
| Date that can only be read one way | Fix | `YYYY-MM-DD` |
| Date with an unclear day and month, file has a consistent pattern | Fix, marked **inferred** | `YYYY-MM-DD` |
| Date with an unclear day and month, no consistent pattern | Flag | Empty |
| Date can't be read | Flag | Empty |
| Days listed is longer than the time since the listing date | Flag | Both kept |
| Unknown source, property type or status | Flag | Kept |

**Missing values** are filled from another row of the same house first (step 3). If a value is still missing, the house shows "needs info" and which field.

**Consistent pattern** means at least 5 dates in the file can only be read one way, and all of them agree. Dashes and slashes are checked separately. In the messy file, dashes are DD-MM (25 of 25) and slashes are MM/DD (19 of 19).

## Limits

| Check | Goes to a person if | Clean value |
| --- | --- | --- |
| Price | under $10,000 or over $5,000,000 | Empty until decided |
| Sqft | under 300 or over 10,000 | Empty until decided |
| Price compared with ARV | under 20% or over 150% of ARV | Price kept. ARV is only an estimate, so the person checks both |

The limits are a judgment, not an industry standard.

## Across rows (step 3)

| Problem | Action |
| --- | --- |
| Street address, unit, city and state all match | Merge |
| Same address but one row has no unit, or two valid ZIPs conflict | Person |
| Identical details, different address | Person, kept separate |
| Same `id` on different houses | `id` is never used to match |
| Believable prices that disagree | Open |
| Listing dates that disagree | Open |

## Not checked

Beds, baths, year built and lot size have no limits yet, so a house with 50 beds would pass.
