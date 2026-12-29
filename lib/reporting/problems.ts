import { fieldLabel } from "../cleaning/text";
import type { Finding } from "../cleaning/types";
import { HOUSE_FIELDS } from "../merging/house";

/** What the open questions and the import history say about one house with rows from a file. */
export interface HouseInFile {
  /** The house it is in now. A person can merge two houses from one file. */
  houseId: string;
  /** Found in this file's rows of the house. `emptied` means the value was missing or unusable. */
  findings: (Pick<Finding, "rule" | "field"> & { action: Finding["action"]; emptied: boolean })[];
  /** At least one of this file's rows joined another row. */
  merged: boolean;
  /** Fields that have no value now. */
  emptyFields: string[];
  openQuestions: Question[];
  /** Raised by this file or already open when it arrived, and solved or not since. */
  questionsFromFile: Question[];
}

interface Question {
  rule: string;
  field: string | null;
}

/** Counted in houses, so before and after can be compared. */
export interface Problem {
  label: string;
  before: number;
  after: number;
  outcome: string;
  group: ProblemGroup;
}

/** What a person has to do about it now. "missing" can't be fixed here, and "marked" was kept as it is. */
export type ProblemGroup = "waiting" | "missing" | "done" | "marked";

/** What happens to a problem. The report lists them in this order. */
const KINDS = ["merged", "fixed", "inferred", "info", "person", "marked"] as const;
type Kind = (typeof KINDS)[number];

/** Problems of the house as a whole. No single row has them. */
const HOUSE_RULES = ["rows-disagree", "price-vs-arv", "missing-unit", "zip-conflict"];

export function countProblems(houses: HouseInFile[]): Problem[] {
  const counts = new Map<string, { kind: Kind; before: number; open: Set<string>; asked: Set<string> }>();
  for (const house of houses) {
    for (const [label, { kind, field }] of problemsOf(house)) {
      const count = counts.get(label) ?? { kind, before: 0, open: new Set(), asked: new Set() };
      count.before += 1;
      if (isOpen(house, label, kind, field)) count.open.add(house.houseId);
      if (isAsked(house, label)) count.asked.add(house.houseId);
      counts.set(label, count);
    }
  }
  return [...counts]
    .sort(
      ([labelA, a], [labelB, b]) =>
        KINDS.indexOf(a.kind) - KINDS.indexOf(b.kind) || b.before - a.before || labelA.localeCompare(labelB),
    )
    .map(([label, { kind, before, open, asked }]) => ({
      label,
      before,
      after: open.size,
      outcome: describe(kind, before, open.size, asked.size),
      group: groupOf(kind, open.size, asked.size),
    }));
}

function groupOf(kind: Kind, after: number, asked: number): ProblemGroup {
  if (kind === "marked") return "marked";
  if (after === 0) return "done";
  return asked > 0 ? "waiting" : "missing";
}

/** Each problem once, however many rows have it. */
function problemsOf(house: HouseInFile): Map<string, { kind: Kind; field: string | null }> {
  const problems = new Map<string, { kind: Kind; field: string | null }>();
  if (house.merged) problems.set("Same house more than once", { kind: "merged", field: null });
  for (const finding of house.findings) {
    problems.set(labelOf(finding.rule, finding.field), { kind: kindOf(finding), field: finding.field });
  }
  for (const { rule, field } of house.questionsFromFile) {
    if (HOUSE_RULES.includes(rule)) problems.set(labelOf(rule, field), { kind: "person", field });
  }
  return problems;
}

function kindOf({ rule, action, field, emptied }: HouseInFile["findings"][number]): Kind {
  if (rule === "date-inferred") return "inferred";
  if (action === "fix") return "fixed";
  if (action === "person") return "person";
  // Another row can fill a field of the house. Listing dates and sources belong to one row.
  return emptied && (HOUSE_FIELDS as readonly string[]).includes(field) ? "info" : "marked";
}

function isOpen(house: HouseInFile, label: string, kind: Kind, field: string | null): boolean {
  switch (kind) {
    case "merged":
    case "fixed":
    case "inferred":
      return false;
    case "marked":
      return true;
    case "person":
      // Left empty by a person, so nobody is asked, but the value is still missing.
      return isAsked(house, label) || (isEmpty(house, field) && !hasQuestion(house, field));
    case "info":
      // With a question about the field, the house is counted under that problem instead.
      return isEmpty(house, field) && !hasQuestion(house, field);
  }
}

const isEmpty = (house: HouseInFile, field: string | null) => field !== null && house.emptyFields.includes(field);
const hasQuestion = (house: HouseInFile, field: string | null) => house.openQuestions.some((q) => q.field === field);
const isAsked = (house: HouseInFile, label: string) =>
  house.openQuestions.some((question) => labelOf(question.rule, question.field) === label);

/** `asked` is how many of `after` are waiting for a person. */
function describe(kind: Kind, before: number, after: number, asked: number): string {
  switch (kind) {
    case "merged":
      return "Merged";
    case "fixed":
      return "Fixed";
    case "inferred":
      return "Inferred from the file's pattern";
    case "marked":
      return "Kept and marked";
    case "info":
      if (after === 0) return "Filled from another row";
      return after < before ? "Some filled from another row, the rest needs info" : "Needs info";
    case "person":
      if (after === 0) return "Solved";
      return after < before ? `Some solved. The rest: ${restOf(after, asked).toLowerCase()}` : restOf(after, asked);
  }
}

function restOf(after: number, asked: number): string {
  if (asked === after) return "Waiting for a person";
  return asked === 0 ? "Needs info" : "Waiting for a person or needs info";
}

function labelOf(rule: string, field: string | null): string {
  const name = fieldLabel(field ?? "");
  const Name = name.charAt(0).toUpperCase() + name.slice(1);
  switch (rule) {
    case "address-abbreviation":
    case "address-format":
    case "address-unit":
      return "Address format";
    case "address-incomplete":
      return "Address without a house number or street";
    case "city-alias":
    case "city-format":
      return "City name";
    case "state-format":
      return "State format";
    case "text-format":
      return `${Name} name`;
    case "number-format":
      return "Number format";
    case "zip-plus4":
      return "ZIP with extra digits";
    case "date-format":
      return "Date format";
    case "date-inferred":
      return "Unclear day and month";
    case "date-future":
    case "date-unclear":
    case "date-unreadable":
      return "Listing date can't be used";
    case "days-listed-conflict":
      return "Days listed doesn't fit the date";
    case "place-missing":
    case "value-missing":
      return `${Name} missing`;
    case "number-unreadable":
      return `${Name} can't be read`;
    case "outside-limit":
      return `${Name} clearly wrong`;
    case "state-unknown":
    case "value-unknown":
      return `${Name} not recognized`;
    case "unit-mismatch":
      return "Two different units in one row";
    case "zip-state-mismatch":
      return "ZIP isn't in the state";
    case "price-vs-arv":
      return "Price doesn't fit the ARV";
    case "rows-disagree":
      return `${Name}: rows disagree`;
    case "missing-unit":
      return "Same address, with and without a unit";
    case "zip-conflict":
      return "Same address, but different ZIPs";
    default:
      return rule;
  }
}
