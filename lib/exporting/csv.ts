export type Cell = string | number | null;

/**
 * Where a spreadsheet could read the start of a formula: at the start of a cell, or after a character
 * that starts a new cell in some versions of Excel. Spaces and invisible characters in front don't stop it.
 */
const FORMULA_START = /(^|[,;\t\r\n])(?=[\s\p{C}]*[=+\-@＝＋－＠])/gu;

/** A CSV file that is safe to open in Excel. Text that looks like a formula gets a ' in front, so it stays text. */
export function toCsv(rows: Cell[][]): string {
  const lines = rows.map((row) => row.map(formatCell).join(","));
  // Without the mark at the start, Excel shows letters like ñ wrong.
  return `\uFEFF${lines.join("\r\n")}\r\n`;
}

function formatCell(cell: Cell): string {
  if (typeof cell !== "string") return String(cell ?? "");
  return `"${cell.replace(FORMULA_START, "$1'").replaceAll('"', '""')}"`;
}
