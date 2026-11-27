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
  startIndex?: number | null;
  endIndex?: number | null;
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
  let hasTables = false;
  const markComplex = () => {
    hasComplexElements = true;
  };

  const content = doc.body?.content ?? [];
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
      hasTables = true;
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
    bodyEndIndex,
    hasComplexElements,
    canEditFull: !hasComplexElements && !hasTables,
    blocks,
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
    let line: string | null = null;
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
    }
    if (line === null) continue;
    if (parts.length > 0) {
      const prev = blocks[i - 1];
      const bothList = prev?.type === 'list-item' && b.type === 'list-item';
      parts.push(bothList ? '\n' : '\n\n');
    }
    parts.push(line);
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

export function buildDocBatchRequests(
  blocks: DocBlock[],
  bodyEndIndex: number,
  mode: 'replace' | 'append',
): Array<Record<string, unknown>> {
  const requests: Array<Record<string, unknown>> = [];
  const safeEnd = Math.max(2, bodyEndIndex);

  if (mode === 'replace' && safeEnd > 2) {
    requests.push({
      deleteContentRange: {
        range: { startIndex: 1, endIndex: safeEnd - 1 },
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
      location: { index: insertAt },
      text: fullText,
    },
  });

  // Reset paragraph & inline styles on the newly inserted text
  if (mode === 'append') {
    requests.push({
      deleteParagraphBullets: {
        range: { startIndex: firstBlockStart, endIndex: lastParaEnd },
      },
    });
  }

  requests.push({
    updateParagraphStyle: {
      range: { startIndex: firstBlockStart, endIndex: lastParaEnd },
      paragraphStyle: { namedStyleType: 'NORMAL_TEXT' },
      fields: 'namedStyleType',
    },
  });

  if (lastTextEnd > firstBlockStart) {
    requests.push({
      updateTextStyle: {
        range: { startIndex: firstBlockStart, endIndex: lastTextEnd },
        textStyle: { bold: false, italic: false, underline: false },
        fields: 'bold,italic,underline,weightedFontFamily,link',
      },
    });
  }

  for (const item of blockRanges) {
    if (item.block.type === 'heading') {
      requests.push({
        updateParagraphStyle: {
          range: { startIndex: item.start, endIndex: item.paraEnd },
          paragraphStyle: { namedStyleType: `HEADING_${item.block.level}` },
          fields: 'namedStyleType',
        },
      });
    }

    for (const { span, start, end } of item.spans) {
      if (!span.bold && !span.italic && !span.underline && !span.code && !span.link) continue;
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
      if (span.code) {
        textStyle.weightedFontFamily = { fontFamily: 'Courier New' };
        fields.push('weightedFontFamily');
      }
      if (span.link) {
        textStyle.link = { url: span.link };
        fields.push('link');
      }
      requests.push({
        updateTextStyle: {
          range: { startIndex: start, endIndex: end },
          textStyle,
          fields: fields.join(','),
        },
      });
    }
  }

  // Group contiguous list-items of the same ordered/unordered type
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
        range: {
          startIndex: blockRanges[listIdx].start,
          endIndex: blockRanges[endIdx].paraEnd,
        },
        bulletPreset: ordered ? 'NUMBERED_DECIMAL_ALPHA_ROMAN' : 'BULLET_DISC_CIRCLE_SQUARE',
      },
    });
    listIdx = endIdx + 1;
  }

  return requests;
}
