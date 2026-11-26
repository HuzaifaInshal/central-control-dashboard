import type { CompactDoc, DocBlock, DocSpan } from './types.js';

interface RawTextStyle {
  bold?: boolean | null;
  italic?: boolean | null;
  underline?: boolean | null;
  weightedFontFamily?: { fontFamily?: string | null } | null;
  link?: { url?: string | null } | null;
}

interface RawParagraphElement {
  textRun?: {
    content?: string | null;
    textStyle?: RawTextStyle | null;
  } | null;
  horizontalRule?: Record<string, unknown> | null;
  inlineObjectElement?: Record<string, unknown> | null;
  equation?: Record<string, unknown> | null;
  footnoteReference?: Record<string, unknown> | null;
}

interface RawParagraph {
  elements?: RawParagraphElement[] | null;
  paragraphStyle?: {
    namedStyleType?: string | null;
  } | null;
  bullet?: {
    listId?: string | null;
    nestingLevel?: number | null;
  } | null;
}

interface RawStructuralElement {
  paragraph?: RawParagraph | null;
  table?: {
    tableRows?: Array<{
      tableCells?: Array<{
        content?: RawStructuralElement[] | null;
      }> | null;
    }> | null;
  } | null;
  sectionBreak?: Record<string, unknown> | null;
}

export interface RawGoogleDoc {
  documentId?: string | null;
  title?: string | null;
  revisionId?: string | null;
  lists?: Record<
    string,
    {
      listProperties?: {
        nestingLevels?: Array<{
          glyphType?: string | null;
          glyphSymbol?: string | null;
        }> | null;
      } | null;
    }
  > | null;
  body?: {
    content?: RawStructuralElement[] | null;
  } | null;
}

const HEADING_MAP: Record<string, 1 | 2 | 3 | 4 | 5 | 6> = {
  TITLE: 1,
  SUBTITLE: 2,
  HEADING_1: 1,
  HEADING_2: 2,
  HEADING_3: 3,
  HEADING_4: 4,
  HEADING_5: 5,
  HEADING_6: 6,
};

const MONO_FONTS = new Set([
  'Courier New',
  'Consolas',
  'Roboto Mono',
  'Source Code Pro',
  'Fira Code',
  'JetBrains Mono',
  'monospace',
]);

function isOrderedList(
  doc: RawGoogleDoc,
  listId: string | null | undefined,
  nesting: number,
): boolean {
  if (!listId || !doc.lists) return false;
  const levels = doc.lists[listId]?.listProperties?.nestingLevels;
  const glyphType = levels?.[nesting]?.glyphType;
  if (!glyphType) return false;
  return glyphType !== 'GLYPH_TYPE_UNSPECIFIED' && glyphType !== 'BULLET';
}

function extractSpans(
  elements: RawParagraphElement[] | null | undefined,
  onComplex: () => void,
): { spans: DocSpan[]; hasHr: boolean } {
  const spans: DocSpan[] = [];
  let hasHr = false;

  if (!elements) return { spans, hasHr };

  for (const el of elements) {
    if (el.horizontalRule) {
      hasHr = true;
      continue;
    }
    if (el.inlineObjectElement || el.equation || el.footnoteReference) {
      onComplex();
      continue;
    }
    const tr = el.textRun;
    if (!tr || !tr.content) continue;

    // Strip trailing newline added by Google Docs paragraph termination
    const cleanText = tr.content.replace(/\n$/, '');
    if (!cleanText) continue;

    const style = tr.textStyle ?? {};
    const fontName = style.weightedFontFamily?.fontFamily ?? '';
    const span: DocSpan = { text: cleanText };
    if (style.bold) span.bold = true;
    if (style.italic) span.italic = true;
    if (style.underline) span.underline = true;
    if (MONO_FONTS.has(fontName)) span.code = true;
    if (style.link?.url) span.link = style.link.url;

    // Merge adjacent spans with identical formatting
    const prev = spans[spans.length - 1];
    if (
      prev &&
      Boolean(prev.bold) === Boolean(span.bold) &&
      Boolean(prev.italic) === Boolean(span.italic) &&
      Boolean(prev.underline) === Boolean(span.underline) &&
      Boolean(prev.code) === Boolean(span.code) &&
      prev.link === span.link
    ) {
      prev.text += span.text;
    } else {
      spans.push(span);
    }
  }

  return { spans, hasHr };
}

export function mapGoogleDocToCompact(doc: RawGoogleDoc): CompactDoc {
  const blocks: DocBlock[] = [];
  let hasComplexElements = false;
  const markComplex = () => {
    hasComplexElements = true;
  };

  const content = doc.body?.content ?? [];

  for (const item of content) {
    if (item.paragraph) {
      const p = item.paragraph;
      const { spans, hasHr } = extractSpans(p.elements, markComplex);

      if (hasHr) {
        blocks.push({ type: 'hr' });
      }

      if (p.bullet) {
        const nesting = p.bullet.nestingLevel ?? 0;
        const ordered = isOrderedList(doc, p.bullet.listId, nesting);
        blocks.push({
          type: 'list-item',
          ordered,
          nesting,
          spans,
        });
        continue;
      }

      const namedStyle = p.paragraphStyle?.namedStyleType ?? 'NORMAL_TEXT';
      const headingLevel = HEADING_MAP[namedStyle];
      if (headingLevel && spans.length > 0) {
        blocks.push({
          type: 'heading',
          level: headingLevel,
          spans,
        });
      } else if (spans.length > 0) {
        blocks.push({
          type: 'paragraph',
          spans,
        });
      }
      continue;
    }

    if (item.table?.tableRows) {
      const rows: DocSpan[][][] = [];
      for (const row of item.table.tableRows) {
        const cellList: DocSpan[][] = [];
        for (const cell of row.tableCells ?? []) {
          const cellSpans: DocSpan[] = [];
          for (const inner of cell.content ?? []) {
            if (inner.paragraph) {
              const { spans } = extractSpans(inner.paragraph.elements, markComplex);
              if (cellSpans.length > 0 && spans.length > 0) {
                cellSpans.push({ text: '\n' });
              }
              cellSpans.push(...spans);
            } else if (inner.table) {
              markComplex();
            }
          }
          cellList.push(cellSpans);
        }
        rows.push(cellList);
      }
      blocks.push({ type: 'table', rows });
    }
  }

  return {
    id: doc.documentId ?? '',
    title: doc.title ?? 'Untitled Document',
    revisionId: doc.revisionId ?? undefined,
    hasComplexElements,
    blocks,
  };
}
