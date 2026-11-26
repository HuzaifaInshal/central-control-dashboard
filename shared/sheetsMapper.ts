import type { CompactSheet, SheetCellEdit, SheetTabInfo } from './types.js';

export function columnIndexToLetter(col1Based: number): string {
  if (col1Based < 1 || !Number.isInteger(col1Based)) {
    throw new Error(`Invalid 1-based column index: ${col1Based}`);
  }
  let n = col1Based;
  let result = '';
  while (n > 0) {
    const rem = (n - 1) % 26;
    result = String.fromCharCode(65 + rem) + result;
    n = Math.floor((n - 1) / 26);
  }
  return result;
}

export function quoteSheetTitle(title: string): string {
  return `'${title.replace(/'/g, "''")}'`;
}

export function a1CellRef(sheetTitle: string, row1Based: number, col1Based: number): string {
  const col = columnIndexToLetter(col1Based);
  return `${quoteSheetTitle(sheetTitle)}!${col}${row1Based}`;
}

export interface BuildCompactSheetInput {
  id: string;
  title: string;
  tabs: SheetTabInfo[];
  activeTab: string;
  startRow: number;
  totalRows: number;
  displayValues: unknown[][];
  formulaValues?: unknown[][];
}

export function buildCompactSheet(input: BuildCompactSheetInput): CompactSheet {
  const rowCount = Math.max(input.displayValues.length, input.formulaValues?.length ?? 0);
  let maxCols = 0;
  for (const row of input.displayValues) {
    if (row.length > maxCols) maxCols = row.length;
  }
  if (input.formulaValues) {
    for (const row of input.formulaValues) {
      if (row.length > maxCols) maxCols = row.length;
    }
  }

  // Always show at least 5 columns so empty sheets are easy to start typing in
  const colCount = Math.max(maxCols, 5);

  const values: string[][] = [];
  const formulas: (string | null)[][] = [];
  let hasAnyFormula = false;

  for (let r = 0; r < rowCount; r++) {
    const valRow: string[] = [];
    const formRow: (string | null)[] = [];
    const rawDispRow = input.displayValues[r] ?? [];
    const rawFormRow = input.formulaValues?.[r] ?? [];

    for (let c = 0; c < colCount; c++) {
      const disp = rawDispRow[c] !== undefined && rawDispRow[c] !== null ? String(rawDispRow[c]) : '';
      const rawForm = rawFormRow[c] !== undefined && rawFormRow[c] !== null ? String(rawFormRow[c]) : '';
      const isFormula = rawForm.startsWith('=');
      if (isFormula) {
        hasAnyFormula = true;
        formRow.push(rawForm);
      } else {
        formRow.push(null);
      }
      valRow.push(disp);
    }

    values.push(valRow);
    formulas.push(formRow);
  }

  return {
    id: input.id,
    title: input.title,
    tabs: input.tabs,
    activeTab: input.activeTab,
    startRow: input.startRow,
    endRow: input.startRow + Math.max(rowCount - 1, 0),
    totalRows: input.totalRows,
    values,
    ...(hasAnyFormula ? { formulas } : {}),
  };
}

export function buildSheetBatchData(
  sheetTitle: string,
  edits: SheetCellEdit[],
): Array<{ range: string; values: string[][] }> {
  const deduped = new Map<string, SheetCellEdit>();
  for (const edit of edits) {
    if (edit.row < 1 || edit.col < 1) continue;
    deduped.set(`${edit.row}:${edit.col}`, edit);
  }

  return Array.from(deduped.values()).map((edit) => ({
    range: a1CellRef(sheetTitle, edit.row, edit.col),
    values: [[edit.value]],
  }));
}
