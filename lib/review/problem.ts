import { readNumber } from "../cleaning/numbers";
import { fieldLabel, tidySpaces } from "../cleaning/text";
import type { House, HouseField, Value } from "../merging/house";
import { type Asked, type ComparedHouse, describeChoice, newestFirst, ruleOf } from "./question";
import { fieldName, formatStreet, formatValue } from "./text";

const PLURALS: Partial<Record<HouseField, string>> = {
  address: "addresses", city: "cities", beds: "beds", baths: "baths", sqft: "sizes", lot_sqft: "lot sizes", year_built: "building years",
};
export const pluralOf = (field: HouseField) => PLURALS[field] ?? `${fieldLabel(field)}s`;

/** "a, b and c", or with another last word */
export function joinWords(words: string[], last = "and"): string {
  return words.length < 2 ? words.join("") : `${words.slice(0, -1).join(", ")} ${last} ${words.at(-1)}`;
}

const howOften = (times: number) => (times === 1 ? "once" : times === 2 ? "twice" : `${times} times`);

/** The values a person can choose from, the one with the newest listing first. */
export function possibleValues(house: House, field: HouseField): Value[] {
  return house.fields[field].candidates
    .map((value) => describeChoice(house, field, value))
    .sort((a, b) => newestFirst(a.rows[0], b.rows[0]))
    .map((choice) => choice.value);
}

/** Values we can't use, as people read them: "$12" or "\"call me\"" */
function wrongValues(house: House, field: HouseField): string[] {
  const texts = house.fields[field].values
    .filter((v) => v.state === "wrong")
    .map(({ row }) => {
      const original = tidySpaces(row.raw[field] ?? "");
      const number = readNumber(original, field);
      return number ? formatValue(field, number.value) : `"${original}"`;
    });
  return [...new Set(texts)];
}

/**
 * What is wrong, in a few words: "Price: $322,000 or $341,000". `about` is the house whose page it is on.
 * Without it, it is about the first one, like in the list of houses to fix.
 */
export function describeProblem({ question, houses }: Asked, about = houses[0]?.id): string {
  const { kind, reason } = question;
  if (houses.length === 0) return "This house is no longer here";
  if (kind === "look-alike") return describeOthers("Looks like", houses);
  if (kind === "missing-unit") return describeMissingUnit(houses, about);
  if (kind === "zip-conflict") return reason;

  const field = question.field!;
  const { house } = houses[0];
  const show = (name: HouseField) => joinWords(possibleValues(house, name).map((value) => formatValue(name, value)), "or");
  switch (ruleOf(question)) {
    case "rows-disagree":
      return `${fieldName(field)}: ${show(field)}`;
    case "price-vs-arv":
      return `Price ${show("list_price")} doesn't fit the ARV of ${show("arv_estimate")}`;
    case "outside-limit":
      return `${fieldName(field)}: ${joinWords(wrongValues(house, field))} can't be right`;
    case "number-unreadable":
      return `${fieldName(field)}: can't read ${joinWords(wrongValues(house, field))}`;
    case "place-missing":
      return `${fieldName(field)} is missing`;
    case "address-incomplete":
      return `Address: "${show(field)}" isn't complete`;
    default:
      return reason;
  }
}

function describeOthers(start: string, [, ...others]: ComparedHouse[]): string {
  return `${start} ${others.length === 1 ? formatStreet(others[0].house) : `${others.length} other houses`}`;
}

/** Only the listing without a unit misses something. The others could be the one it is about. */
function describeMissingUnit(houses: ComparedHouse[], about: string): string {
  const unitOf = ({ house }: ComparedHouse) => house.fields.unit.value;
  const self = houses.find((house) => house.id === about);
  if (self && unitOf(self) !== null) return "Another listing at this address has no unit. It could be this one";
  const units = houses.flatMap((house) => unitOf(house) ?? []);
  return `The unit is missing. It could be ${units.length > 4 ? `one of ${units.length} units` : joinWords(units.map((unit) => `Unit ${unit}`), "or")}`;
}

/** What happened, and what we ask. For a house that was asked about before, only the question. */
export function describeStory({ question, houses }: Asked, isAgain: boolean): { story: string; ask: string } {
  const { kind, reason } = question;
  if (houses.length === 0) return { story: "", ask: "" };
  if (kind !== "value") {
    const ask = houses.length > 2 ? "Which ones are the same house?" : "Is this the same house?";
    if (kind === "look-alike") return { story: "These houses have different addresses, but exactly the same details. One can be a typo of the other.", ask };
    if (kind === "missing-unit") return { story: "We got this address with and without a unit.", ask };
    return { story: `${reason}.`, ask };
  }

  const field = question.field!;
  const label = fieldLabel(field);
  const { house } = houses[0];
  const again = howOften(house.rows.length);
  const wrong = joinWords(wrongValues(house, field));
  const [value] = possibleValues(house, field);
  switch (ruleOf(question)) {
    case "rows-disagree":
      if (isAgain && possibleValues(house, field).length === 1) return { story: "", ask: "Should we use it?" };
      return {
        story: isAgain ? "" : `We got this house ${again}, and the ${pluralOf(field)} don't match.`,
        ask: "Which one should we use?",
      };
    case "outside-limit":
      return { story: `We got this house ${again}, and the ${label} says ${wrong}. That can't be right.`, ask: `Do you know the real ${label}?` };
    case "number-unreadable":
      return { story: `We got this house ${again}, and the ${label} says ${wrong}. We can't read that as a number.`, ask: `Do you know the real ${label}?` };
    case "price-vs-arv": {
      const [price, arv] = (["list_price", "arv_estimate"] as const).map((name) => possibleValues(house, name)[0]);
      const percent = Math.round((Number(price) * 100) / Number(arv));
      const story = `The price is ${formatValue("list_price", price)} and the ARV is ${formatValue("arv_estimate", arv)}. The price is ${percent}% of the ARV, so one of them can be wrong.`;
      return { story, ask: "Which one is wrong?" };
    }
    case "place-missing":
      return { story: `The ${label} is missing, and we need it to know which house this is.`, ask: `Do you know the ${label}?` };
    case "state-unknown":
      return { story: `${reason}.`, ask: "Do you know the real state?" };
    case "zip-state-mismatch":
      return { story: `${reason}.`, ask: "Which one?" };
    case "address-incomplete":
      return { story: `The address says "${value}". It needs a house number and a street.`, ask: "Do you know the full address?" };
    default:
      return { story: `${reason}.`, ask: `What is the right ${label}?` };
  }
}
