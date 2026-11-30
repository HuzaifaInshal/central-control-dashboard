import { hexToRgb, rgbToHex } from './docsMapper.js';
import type {
  CompactSheet,
  SheetCellEdit,
  SheetCellStyle,
  SheetStyleEdit,
  SheetTabInfo,
} from './types.js';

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

export interface RawSheetCellFormat {
  textFormat?: {
    bold?: boolean | null;
    italic?: boolean | null;
    underline?: boolean | null;
    strikethrough?: boolean | null;
    foregroundColor?: { red?: number | null; green?: number | null; blue?: number | null } | null;
  } | null;
  backgroundColor?: { red?: number | null; green?: number | null; blue?: number | null } | null;
  horizontalAlignment?: string | null;
  numberFormat?: { pattern?: string | null } | null;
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
  gridRows?: Array<{
    values?: Array<{ userEnteredFormat?: RawSheetCellFormat | null }> | null;
  }>;
  colWidths?: number[];
}

function parseCellFormat(fmt: RawSheetCellFormat | null | undefined): SheetCellStyle | null {
  if (!fmt) return null;
  const style: SheetCellStyle = {};
  let hasAny = false;

  if (fmt.textFormat?.bold) {
    style.bold = true;
    hasAny = true;
  }
  if (fmt.textFormat?.italic) {
    style.italic = true;
    hasAny = true;
  }
  if (fmt.textFormat?.underline) {
    style.underline = true;
    hasAny = true;
  }
  if (fmt.textFormat?.strikethrough) {
    style.strike = true;
    hasAny = true;
  }
  const fg = rgbToHex(fmt.textFormat?.foregroundColor);
  if (fg && fg !== '#000000') {
    style.color = fg;
    hasAny = true;
  }
  const bg = rgbToHex(fmt.backgroundColor);
  if (bg && bg !== '#ffffff') {
    style.bg = bg;
    hasAny = true;
  }
  if (fmt.horizontalAlignment === 'CENTER') {
    style.align = 'center';
    hasAny = true;
  } else if (fmt.horizontalAlignment === 'RIGHT') {
    style.align = 'right';
    hasAny = true;
  } else if (fmt.horizontalAlignment === 'LEFT') {
    style.align = 'left';
    hasAny = true;
  }
  if (fmt.numberFormat?.pattern) {
    style.numberFormat = fmt.numberFormat.pattern;
    hasAny = true;
  }

  return hasAny ? style : null;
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

  const colCount = Math.max(maxCols, 8);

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

  const styles: Record<string, SheetCellStyle> = {};
  let hasStyles = false;
  if (input.gridRows) {
    for (let r = 0; r < input.gridRows.length; r++) {
      const rowCells = input.gridRows[r]?.values ?? [];
      for (let c = 0; c < rowCells.length; c++) {
        const parsed = parseCellFormat(rowCells[c]?.userEnteredFormat);
        if (parsed) {
          styles[`${input.startRow + r}:${c + 1}`] = parsed;
          hasStyles = true;
        }
      }
    }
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
    ...(hasStyles ? { styles } : {}),
    ...(input.colWidths?.length ? { colWidths: input.colWidths } : {}),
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

export function buildSheetStyleRequests(
  sheetId: number,
  styleEdits: SheetStyleEdit[],
): Array<Record<string, unknown>> {
  const requests: Array<Record<string, unknown>> = [];

  for (const item of styleEdits) {
    if (item.row < 1 || item.col < 1) continue;
    const s = item.style;
    const userEnteredFormat: Record<string, unknown> = {};
    const fields: string[] = [];

    const textFormat: Record<string, unknown> = {};
    let hasTextFmt = false;
    if (s.bold !== undefined) {
      textFormat.bold = s.bold;
      fields.push('userEnteredFormat.textFormat.bold');
      hasTextFmt = true;
    }
    if (s.italic !== undefined) {
      textFormat.italic = s.italic;
      fields.push('userEnteredFormat.textFormat.italic');
      hasTextFmt = true;
    }
    if (s.underline !== undefined) {
      textFormat.underline = s.underline;
      fields.push('userEnteredFormat.textFormat.underline');
      hasTextFmt = true;
    }
    if (s.strike !== undefined) {
      textFormat.strikethrough = s.strike;
      fields.push('userEnteredFormat.textFormat.strikethrough');
      hasTextFmt = true;
    }
    if (s.color) {
      const rgb = hexToRgb(s.color);
      if (rgb) {
        textFormat.foregroundColor = rgb;
        fields.push('userEnteredFormat.textFormat.foregroundColor');
        hasTextFmt = true;
      }
    }
    if (hasTextFmt) {
      userEnteredFormat.textFormat = textFormat;
    }

    if (s.bg) {
      const rgb = hexToRgb(s.bg);
      if (rgb) {
        userEnteredFormat.backgroundColor = rgb;
        fields.push('userEnteredFormat.backgroundColor');
      }
    }

    if (s.align) {
      userEnteredFormat.horizontalAlignment =
        s.align === 'center' ? 'CENTER' : s.align === 'right' ? 'RIGHT' : 'LEFT';
      fields.push('userEnteredFormat.horizontalAlignment');
    }

    if (s.numberFormat !== undefined) {
      userEnteredFormat.numberFormat = s.numberFormat
        ? { type: 'NUMBER', pattern: s.numberFormat }
        : { type: 'TEXT' };
      fields.push('userEnteredFormat.numberFormat');
    }

    if (fields.length === 0) continue;

    requests.push({
      repeatCell: {
        range: {
          sheetId,
          startRowIndex: item.row - 1,
          endRowIndex: item.row,
          startColumnIndex: item.col - 1,
          endColumnIndex: item.col,
        },
        cell: { userEnteredFormat },
        fields: fields.join(','),
      },
    });
  }

  return requests;
}
