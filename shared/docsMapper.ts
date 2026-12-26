import type { CompactDoc, CompactDocTab, DocAlign, DocBlock, DocSpan } from './types.js';

interface RawRgbColor {
  red?: number | null;
  green?: number | null;
  blue?: number | null;
}

interface RawOptionalColor {
  color?: { rgbColor?: RawRgbColor | null } | null;
}

interface RawTextStyle {
  bold?: boolean | null;
  italic?: boolean | null;
  underline?: boolean | null;
  strikethrough?: boolean | null;
  foregroundColor?: RawOptionalColor | null;
  backgroundColor?: RawOptionalColor | null;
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
    alignment?: string | null;
  } | null;
  bullet?: {
    listId?: string | null;
    nestingLevel?: number | null;
  } | null;
}

export interface RawStructuralElement {
  startIndex?: number | null;
  endIndex?: number | null;
  paragraph?: RawParagraph | null;
  table?: {
    tableRows?: Array<{
      tableCells?: Array<{
        startIndex?: number | null;
        content?: RawStructuralElement[] | null;
      }> | null;
    }> | null;
  } | null;
  sectionBreak?: Record<string, unknown> | null;
}

export type RawDocLists = Record<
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

export interface RawDocTab {
  tabProperties?: {
    tabId?: string | null;
    title?: string | null;
    index?: number | null;
    nestingLevel?: number | null;
    parentTabId?: string | null;
  } | null;
  documentTab?: {
    body?: {
      content?: RawStructuralElement[] | null;
    } | null;
    lists?: RawDocLists;
  } | null;
  childTabs?: RawDocTab[] | null;
}

export interface RawGoogleDoc {
  documentId?: string | null;
  title?: string | null;
  revisionId?: string | null;
  lists?: RawDocLists;
  body?: {
    content?: RawStructuralElement[] | null;
  } | null;
  tabs?: RawDocTab[] | null;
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

const ALIGN_FROM_DOCS: Record<string, DocAlign> = {
  START: 'left',
  CENTER: 'center',
  END: 'right',
  JUSTIFIED: 'justify',
};

const ALIGN_TO_DOCS: Record<DocAlign, string> = {
  left: 'START',
  center: 'CENTER',
  right: 'END',
  justify: 'JUSTIFIED',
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

export function rgbToHex(rgb: RawRgbColor | null | undefined): string | undefined {
  if (!rgb) return undefined;
  if (rgb.red === undefined && rgb.green === undefined && rgb.blue === undefined) {
    return undefined;
  }
  const toHex = (v?: number | null) =>
    Math.round(Math.min(1, Math.max(0, v ?? 0)) * 255)
      .toString(16)
      .padStart(2, '0');
  return `#${toHex(rgb.red)}${toHex(rgb.green)}${toHex(rgb.blue)}`;
}

export function hexToRgb(hex: string): { red: number; green: number; blue: number } | null {
  const clean = hex.trim().replace(/^#/, '');
  if (/^[0-9a-fA-F]{6}$/.test(clean)) {
    return {
      red: Number.parseInt(clean.slice(0, 2), 16) / 255,
      green: Number.parseInt(clean.slice(2, 4), 16) / 255,
      blue: Number.parseInt(clean.slice(4, 6), 16) / 255,
    };
  }
  if (/^[0-9a-fA-F]{3}$/.test(clean)) {
    return {
      red: Number.parseInt(clean[0] + clean[0], 16) / 255,
      green: Number.parseInt(clean[1] + clean[1], 16) / 255,
      blue: Number.parseInt(clean[2] + clean[2], 16) / 255,
    };
  }
  return null;
}

function isOrderedList(
  lists: RawDocLists | undefined,
  listId: string | null | undefined,
  nesting: number,
): boolean {
  if (!listId || !lists) return false;
  const levels = lists[listId]?.listProperties?.nestingLevels;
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

    const cleanText = tr.content.replace(/\n$/, '');
    if (!cleanText) continue;

    const style = tr.textStyle ?? {};
    const fontName = style.weightedFontFamily?.fontFamily ?? '';
    const span: DocSpan = { text: cleanText };
    if (style.bold) span.bold = true;
    if (style.italic) span.italic = true;
    if (style.underline) span.underline = true;
    if (style.strikethrough) span.strike = true;
    if (MONO_FONTS.has(fontName)) span.code = true;
    const fg = rgbToHex(style.foregroundColor?.color?.rgbColor);
    if (fg && fg !== '#000000') span.color = fg;
    const bg = rgbToHex(style.backgroundColor?.color?.rgbColor);
    if (bg && bg !== '#ffffff') span.bg = bg;
    if (style.link?.url) span.link = style.link.url;

    const prev = spans[spans.length - 1];
    if (
      prev &&
      Boolean(prev.bold) === Boolean(span.bold) &&
      Boolean(prev.italic) === Boolean(span.italic) &&
      Boolean(prev.underline) === Boolean(span.underline) &&
      Boolean(prev.strike) === Boolean(span.strike) &&
      Boolean(prev.code) === Boolean(span.code) &&
      prev.color === span.color &&
      prev.bg === span.bg &&
      prev.link === span.link
    ) {
      prev.text += span.text;
    } else {
      spans.push(span);
    }
  }

  return { spans, hasHr };
}

function mapDocTabContent(
  content: RawStructuralElement[],
  lists: RawDocLists | undefined,
): Pick<CompactDocTab, 'blocks' | 'bodyEndIndex' | 'hasComplexElements' | 'canEditFull'> {
  const blocks: DocBlock[] = [];
  let hasComplexElements = false;
  const markComplex = () => {
    hasComplexElements = true;
  };

  const lastElement = content[content.length - 1];
  const bodyEndIndex = Math.max(2, lastElement?.endIndex ?? 2);

  for (const item of content) {
    if (item.sectionBreak && (item.startIndex ?? 0) > 0) {
      hasComplexElements = true;
    }
    if (item.paragraph) {
      const p = item.paragraph;
      const { spans, hasHr } = extractSpans(p.elements, markComplex);

      if (hasHr) {
        blocks.push({ type: 'hr' });
      }

      if (p.bullet) {
        const nesting = p.bullet.nestingLevel ?? 0;
        const ordered = isOrderedList(lists, p.bullet.listId, nesting);
        blocks.push({
          type: 'list-item',
          ordered,
          nesting,
          spans,
        });
        continue;
      }

      const namedStyle = p.paragraphStyle?.namedStyleType ?? 'NORMAL_TEXT';
      const align = p.paragraphStyle?.alignment
        ? ALIGN_FROM_DOCS[p.paragraphStyle.alignment]
        : undefined;
      const headingLevel = HEADING_MAP[namedStyle];
      if (headingLevel && spans.length > 0) {
        blocks.push({
          type: 'heading',
          level: headingLevel,
          ...(align && align !== 'left' ? { align } : {}),
          spans,
        });
      } else if (spans.length > 0) {
        blocks.push({
          type: 'paragraph',
          ...(align && align !== 'left' ? { align } : {}),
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
    blocks,
    bodyEndIndex,
    hasComplexElements,
    // Full WYSIWYG editing supports paragraphs, headings, lists, and tables;
    // only docs with embedded images/equations/section breaks fall back to Append mode.
    canEditFull: !hasComplexElements,
  };
}

function flattenRawTabs(tabs: RawDocTab[] | null | undefined, out: RawDocTab[] = []): RawDocTab[] {
  for (const tab of tabs ?? []) {
    out.push(tab);
    if (tab.childTabs?.length) flattenRawTabs(tab.childTabs, out);
  }
  return out;
}

/** Returns the raw body content of a specific document tab (or the first tab). */
export function getRawDocTabContent(
  doc: RawGoogleDoc,
  tabId?: string,
): { content: RawStructuralElement[]; lists?: RawDocLists } {
  if (doc.tabs?.length) {
    const flat = flattenRawTabs(doc.tabs);
    const tab = tabId
      ? flat.find((t) => t.tabProperties?.tabId === tabId)
      : flat[0];
    if (tab) {
      return {
        content: tab.documentTab?.body?.content ?? [],
        lists: tab.documentTab?.lists ?? doc.lists,
      };
    }
  }
  return { content: doc.body?.content ?? [], lists: doc.lists };
}

export function mapGoogleDocToCompact(doc: RawGoogleDoc): CompactDoc {
  const tabs: CompactDocTab[] = [];

  if (doc.tabs?.length) {
    for (const rawTab of flattenRawTabs(doc.tabs)) {
      const mapped = mapDocTabContent(
        rawTab.documentTab?.body?.content ?? [],
        rawTab.documentTab?.lists ?? doc.lists,
      );
      tabs.push({
        tabId: rawTab.tabProperties?.tabId ?? undefined,
        title: rawTab.tabProperties?.title ?? 'Tab',
        index: rawTab.tabProperties?.index ?? undefined,
        nestingLevel: rawTab.tabProperties?.nestingLevel ?? undefined,
        ...mapped,
      });
    }
  } else {
    const mapped = mapDocTabContent(doc.body?.content ?? [], doc.lists);
    tabs.push({
      title: doc.title ?? 'Document',
      ...mapped,
    });
  }

  const primary = tabs[0];
  return {
    id: doc.documentId ?? '',
    title: doc.title ?? 'Untitled Document',
    revisionId: doc.revisionId ?? undefined,
    bodyEndIndex: primary.bodyEndIndex,
    hasComplexElements: primary.hasComplexElements,
    canEditFull: primary.canEditFull,
    blocks: primary.blocks,
    tabs,
    activeTabId: primary.tabId,
  };
}

function spansToMarkdown(spans: DocSpan[]): string {
  return spans
    .map((s) => {
      let out = s.text;
      if (s.code) out = `\`${out}\``;
      if (s.bold && s.italic) out = `***${out}***`;
      else if (s.bold) out = `**${out}**`;
      else if (s.italic) out = `*${out}*`;
      if (s.link) out = `[${out}](${s.link})`;
      return out;
    })
    .join('');
}

export function blocksToMarkdown(blocks: DocBlock[]): string {
  const parts: string[] = [];
  for (let i = 0; i < blocks.length; i++) {
    const b = blocks[i];
    const prev = i > 0 ? blocks[i - 1] : null;
    let line = '';
    if (b.type === 'hr') {
      line = '---';
    } else if (b.type === 'heading') {
      line = `${'#'.repeat(b.level)} ${spansToMarkdown(b.spans)}`;
    } else if (b.type === 'paragraph') {
      line = spansToMarkdown(b.spans);
    } else if (b.type === 'list-item') {
      const indent = '  '.repeat(b.nesting);
      const marker = b.ordered ? '1.' : '-';
      line = `${indent}${marker} ${spansToMarkdown(b.spans)}`;
    } else {
      continue;
    }

    if (parts.length > 0) {
      const sep = prev?.type === 'list-item' && b.type === 'list-item' ? '\n' : '\n\n';
      parts.push(sep + line);
    } else {
      parts.push(line);
    }
  }
  return parts.join('');
}

function parseInlineMarkdown(line: string): DocSpan[] {
  const spans: DocSpan[] = [];
  const tokenRe =
    /\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)|`([^`]+)`|\*\*\*([^*]+)\*\*\*|\*\*([^*]+)\*\*|\*([^*]+)\*/g;
  let lastIndex = 0;

  for (const m of line.matchAll(tokenRe)) {
    const idx = m.index ?? 0;
    if (idx > lastIndex) {
      spans.push({ text: line.slice(lastIndex, idx) });
    }
    if (m[1] && m[2]) {
      spans.push({ text: m[1], link: m[2] });
    } else if (m[3]) {
      spans.push({ text: m[3], code: true });
    } else if (m[4]) {
      spans.push({ text: m[4], bold: true, italic: true });
    } else if (m[5]) {
      spans.push({ text: m[5], bold: true });
    } else if (m[6]) {
      spans.push({ text: m[6], italic: true });
    }
    lastIndex = idx + m[0].length;
  }

  if (lastIndex < line.length) {
    spans.push({ text: line.slice(lastIndex) });
  }
  return spans.length > 0 ? spans : [{ text: '' }];
}

export function markdownToBlocks(md: string): DocBlock[] {
  const blocks: DocBlock[] = [];
  const rawLines = md.replace(/\r\n/g, '\n').split('\n');

  for (const raw of rawLines) {
    const trimmed = raw.trim();
    if (!trimmed) continue;

    if (/^-{3,}$/.test(trimmed)) {
      blocks.push({ type: 'hr' });
      continue;
    }

    const hMatch = trimmed.match(/^(#{1,6})\s+(.*)$/);
    if (hMatch) {
      blocks.push({
        type: 'heading',
        level: hMatch[1].length as 1 | 2 | 3 | 4 | 5 | 6,
        spans: parseInlineMarkdown(hMatch[2]),
      });
      continue;
    }

    const bulletMatch = raw.match(/^(\s*)[-*]\s+(.*)$/);
    if (bulletMatch) {
      blocks.push({
        type: 'list-item',
        ordered: false,
        nesting: Math.min(4, Math.floor(bulletMatch[1].length / 2)),
        spans: parseInlineMarkdown(bulletMatch[2]),
      });
      continue;
    }

    const numMatch = raw.match(/^(\s*)\d+\.\s+(.*)$/);
    if (numMatch) {
      blocks.push({
        type: 'list-item',
        ordered: true,
        nesting: Math.min(4, Math.floor(numMatch[1].length / 2)),
        spans: parseInlineMarkdown(numMatch[2]),
      });
      continue;
    }

    blocks.push({
      type: 'paragraph',
      spans: parseInlineMarkdown(trimmed),
    });
  }

  return blocks;
}

export function buildSpanStyleRequest(
  span: DocSpan,
  startIndex: number,
  endIndex: number,
  tabId?: string,
): Record<string, unknown> | null {
  if (
    !span.bold &&
    !span.italic &&
    !span.underline &&
    !span.strike &&
    !span.code &&
    !span.color &&
    !span.bg &&
    !span.link
  ) {
    return null;
  }
  const textStyle: Record<string, unknown> = {};
  const fields: string[] = [];
  if (span.bold) {
    textStyle.bold = true;
    fields.push('bold');
  }
  if (span.italic) {
    textStyle.italic = true;
    fields.push('italic');
  }
  if (span.underline) {
    textStyle.underline = true;
    fields.push('underline');
  }
  if (span.strike) {
    textStyle.strikethrough = true;
    fields.push('strikethrough');
  }
  if (span.code) {
    textStyle.weightedFontFamily = { fontFamily: 'Courier New' };
    fields.push('weightedFontFamily');
  }
  if (span.color) {
    const rgb = hexToRgb(span.color);
    if (rgb) {
      textStyle.foregroundColor = { color: { rgbColor: rgb } };
      fields.push('foregroundColor');
    }
  }
  if (span.bg) {
    const rgb = hexToRgb(span.bg);
    if (rgb) {
      textStyle.backgroundColor = { color: { rgbColor: rgb } };
      fields.push('backgroundColor');
    }
  }
  if (span.link) {
    textStyle.link = { url: span.link };
    fields.push('link');
  }
  if (fields.length === 0) return null;
  return {
    updateTextStyle: {
      range: { startIndex, endIndex, ...(tabId ? { tabId } : {}) },
      textStyle,
      fields: fields.join(','),
    },
  };
}

export function buildDocBatchRequests(
  blocks: DocBlock[],
  bodyEndIndex: number,
  mode: 'replace' | 'append',
  tabId?: string,
): Array<Record<string, unknown>> {
  const requests: Array<Record<string, unknown>> = [];
  const safeEnd = Math.max(2, bodyEndIndex);
  const range = (startIndex: number, endIndex: number) => ({
    startIndex,
    endIndex,
    ...(tabId ? { tabId } : {}),
  });
  const location = (index: number) => ({
    index,
    ...(tabId ? { tabId } : {}),
  });

  if (mode === 'replace' && safeEnd > 2) {
    requests.push({
      deleteContentRange: {
        range: range(1, safeEnd - 1),
      },
    });
  }

  if (blocks.length === 0) {
    return requests;
  }

  const needsLeadingNewline = mode === 'append' && safeEnd > 2;
  const insertAt = mode === 'replace' ? 1 : safeEnd - 1;
  let cursor = insertAt + (needsLeadingNewline ? 1 : 0);
  const firstBlockStart = cursor;

  const lines: string[] = [];
  const blockRanges: Array<{
    block: DocBlock;
    start: number;
    paraEnd: number;
    spans: Array<{ span: DocSpan; start: number; end: number }>;
  }> = [];

  for (let i = 0; i < blocks.length; i++) {
    const block = blocks[i];
    const spans: DocSpan[] =
      block.type === 'hr'
        ? [{ text: '---' }]
        : block.type === 'table'
          ? [{ text: '' }]
          : block.spans;

    const spanPositions: Array<{ span: DocSpan; start: number; end: number }> = [];
    let lineText = '';
    for (const span of spans) {
      const sStart = cursor + lineText.length;
      lineText += span.text;
      const sEnd = cursor + lineText.length;
      if (sEnd > sStart) {
        spanPositions.push({ span, start: sStart, end: sEnd });
      }
    }

    const start = cursor;
    const paraEnd = cursor + lineText.length + 1;
    lines.push(lineText);
    blockRanges.push({ block, start, paraEnd, spans: spanPositions });
    cursor += lineText.length + (i < blocks.length - 1 ? 1 : 0);
  }

  const fullText = (needsLeadingNewline ? '\n' : '') + lines.join('\n');
  const lastTextEnd = cursor;
  const lastParaEnd = blockRanges[blockRanges.length - 1].paraEnd;

  requests.push({
    insertText: {
      location: location(insertAt),
      text: fullText,
    },
  });

  if (mode === 'append') {
    requests.push({
      deleteParagraphBullets: {
        range: range(firstBlockStart, lastParaEnd),
      },
    });
  }

  requests.push({
    updateParagraphStyle: {
      range: range(firstBlockStart, lastParaEnd),
      paragraphStyle: { namedStyleType: 'NORMAL_TEXT', alignment: 'START' },
      fields: 'namedStyleType,alignment',
    },
  });

  if (lastTextEnd > firstBlockStart) {
    requests.push({
      updateTextStyle: {
        range: range(firstBlockStart, lastTextEnd),
        textStyle: { bold: false, italic: false, underline: false, strikethrough: false },
        fields: 'bold,italic,underline,strikethrough,weightedFontFamily,foregroundColor,backgroundColor,link',
      },
    });
  }

  for (const item of blockRanges) {
    if (item.block.type === 'heading' || (item.block.type === 'paragraph' && item.block.align)) {
      const paragraphStyle: Record<string, unknown> = {};
      const fields: string[] = [];
      if (item.block.type === 'heading') {
        paragraphStyle.namedStyleType = `HEADING_${item.block.level}`;
        fields.push('namedStyleType');
      }
      if (item.block.align) {
        paragraphStyle.alignment = ALIGN_TO_DOCS[item.block.align];
        fields.push('alignment');
      }
      if (fields.length > 0) {
        requests.push({
          updateParagraphStyle: {
            range: range(item.start, item.paraEnd),
            paragraphStyle,
            fields: fields.join(','),
          },
        });
      }
    }

    for (const { span, start, end } of item.spans) {
      const req = buildSpanStyleRequest(span, start, end, tabId);
      if (req) requests.push(req);
    }
  }

  let listIdx = 0;
  while (listIdx < blockRanges.length) {
    const cur = blockRanges[listIdx];
    if (cur.block.type !== 'list-item') {
      listIdx++;
      continue;
    }
    const ordered = cur.block.ordered;
    let endIdx = listIdx;
    while (endIdx + 1 < blockRanges.length) {
      const nxt = blockRanges[endIdx + 1];
      if (nxt.block.type === 'list-item' && nxt.block.ordered === ordered) {
        endIdx++;
      } else {
        break;
      }
    }
    requests.push({
      createParagraphBullets: {
        range: range(blockRanges[listIdx].start, blockRanges[endIdx].paraEnd),
        bulletPreset: ordered ? 'NUMBERED_DECIMAL_ALPHA_ROMAN' : 'BULLET_DISC_CIRCLE_SQUARE',
      },
    });
    listIdx = endIdx + 1;
  }

  return requests;
}
