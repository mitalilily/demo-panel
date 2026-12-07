/**
 * One CSV cell: quoted, inner quotes doubled, and formula-neutralised. A cell
 * that starts with = + - @ (or a tab/CR) is run as a formula when the file is
 * opened in Excel or Sheets, so it is prefixed with an apostrophe — the value
 * reads the same but is never executed.
 */
export function csvCell(value: unknown): string {
  let text = String(value ?? "");
  if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return `"${text.replace(/"/g, '""')}"`;
}

/** Joins rows of cells into CSV text with CRLF line endings, as Excel expects. */
export function toCsv(rows: unknown[][]): string {
  return rows.map((row) => row.map(csvCell).join(",")).join("\r\n");
}
