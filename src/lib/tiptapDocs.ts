import type { JSONContent } from '@tiptap/core';
import type { DocAlign, DocBlock, DocSpan } from '../../shared/types.js';

function spansToTiptapNodes(spans: DocSpan[]): JSONContent[] {
  const nodes: JSONContent[] = [];
  for (const s of spans) {
    if (!s.text) continue;
    const marks: Array<{ type: string; attrs?: Record<string, unknown> }> = [];
    if (s.bold) marks.push({ type: 'bold' });
    if (s.italic) marks.push({ type: 'italic' });
    if (s.underline) marks.push({ type: 'underline' });
    if (s.strike) marks.push({ type: 'strike' });
    if (s.code) marks.push({ type: 'code' });
    if (s.color) marks.push({ type: 'textStyle', attrs: { color: s.color } });
    if (s.bg) marks.push({ type: 'highlight', attrs: { color: s.bg } });
    if (s.link) marks.push({ type: 'link', attrs: { href: s.link, target: '_blank' } });

    nodes.push({
      type: 'text',
      text: s.text,
      ...(marks.length > 0 ? { marks } : {}),
    });
  }
  return nodes;
}

export function compactBlocksToTiptap(blocks: DocBlock[]): JSONContent {
  const content: JSONContent[] = [];
  let i = 0;

  while (i < blocks.length) {
    const b = blocks[i];

    if (b.type === 'hr') {
      content.push({ type: 'horizontalRule' });
      i++;
      continue;
    }

    if (b.type === 'heading') {
      content.push({
        type: 'heading',
        attrs: { level: b.level, ...(b.align ? { textAlign: b.align } : {}) },
        content: spansToTiptapNodes(b.spans),
      });
      i++;
      continue;
    }

    if (b.type === 'paragraph') {
      content.push({
        type: 'paragraph',
        attrs: b.align ? { textAlign: b.align } : undefined,
        content: spansToTiptapNodes(b.spans),
      });
      i++;
      continue;
    }

    if (b.type === 'list-item') {
      const ordered = b.ordered;
      const listItems: JSONContent[] = [];
      while (i < blocks.length) {
        const cur = blocks[i];
        if (cur.type !== 'list-item' || cur.ordered !== ordered) break;
        listItems.push({
          type: 'listItem',
          content: [
            {
              type: 'paragraph',
              content: spansToTiptapNodes(cur.spans),
            },
          ],
        });
        i++;
      }
      content.push({
        type: ordered ? 'orderedList' : 'bulletList',
        content: listItems,
      });
      continue;
    }

    if (b.type === 'table') {
      content.push({
        type: 'table',
        content: b.rows.map((row) => ({
          type: 'tableRow',
          content: row.map((cellSpans) => ({
            type: 'tableCell',
            content: [
              {
                type: 'paragraph',
                content: spansToTiptapNodes(cellSpans),
              },
            ],
          })),
        })),
      });
      i++;
      continue;
    }

    i++;
  }

  return {
    type: 'doc',
    content: content.length > 0 ? content : [{ type: 'paragraph' }],
  };
}

function tiptapInlineToSpans(nodes: JSONContent[] | undefined): DocSpan[] {
  const spans: DocSpan[] = [];
  for (const n of nodes ?? []) {
    if (n.type === 'hardBreak') {
      spans.push({ text: '\n' });
      continue;
    }
    if (n.type !== 'text' || !n.text) continue;
    const span: DocSpan = { text: n.text };
    for (const m of n.marks ?? []) {
      if (m.type === 'bold') span.bold = true;
      else if (m.type === 'italic') span.italic = true;
      else if (m.type === 'underline') span.underline = true;
      else if (m.type === 'strike') span.strike = true;
      else if (m.type === 'code') span.code = true;
      else if (m.type === 'textStyle' && typeof m.attrs?.color === 'string') {
        span.color = m.attrs.color;
      } else if (m.type === 'highlight' && typeof m.attrs?.color === 'string') {
        span.bg = m.attrs.color;
      } else if (m.type === 'link' && typeof m.attrs?.href === 'string') {
        span.link = m.attrs.href;
      }
    }
    spans.push(span);
  }
  return spans;
}

function extractListBlocks(
  listNode: JSONContent,
  ordered: boolean,
  nesting: number,
  out: DocBlock[],
): void {
  for (const li of listNode.content ?? []) {
    if (li.type !== 'listItem' && li.type !== 'taskItem') continue;
    const checked = li.type === 'taskItem' ? Boolean(li.attrs?.checked) : undefined;
    for (const child of li.content ?? []) {
      if (child.type === 'paragraph') {
        const spans = tiptapInlineToSpans(child.content);
        if (li.type === 'taskItem') {
          const prefix = checked ? '[x] ' : '[ ] ';
          spans.unshift({ text: prefix });
        }
        out.push({
          type: 'list-item',
          ordered,
          ...(checked !== undefined ? { checked } : {}),
          nesting,
          spans,
        });
      } else if (child.type === 'bulletList') {
        extractListBlocks(child, false, Math.min(4, nesting + 1), out);
      } else if (child.type === 'orderedList') {
        extractListBlocks(child, true, Math.min(4, nesting + 1), out);
      } else if (child.type === 'taskList') {
        extractListBlocks(child, false, Math.min(4, nesting + 1), out);
      }
    }
  }
}

export function tiptapToCompactBlocks(doc: JSONContent): DocBlock[] {
  const blocks: DocBlock[] = [];

  for (const node of doc.content ?? []) {
    if (node.type === 'horizontalRule') {
      blocks.push({ type: 'hr' });
      continue;
    }

    if (node.type === 'heading') {
      const level = Math.min(6, Math.max(1, Number(node.attrs?.level ?? 1))) as
        | 1
        | 2
        | 3
        | 4
        | 5
        | 6;
      const align = node.attrs?.textAlign as DocAlign | undefined;
      blocks.push({
        type: 'heading',
        level,
        ...(align && align !== 'left' ? { align } : {}),
        spans: tiptapInlineToSpans(node.content),
      });
      continue;
    }

    if (node.type === 'paragraph') {
      const align = node.attrs?.textAlign as DocAlign | undefined;
      const spans = tiptapInlineToSpans(node.content);
      if (spans.length > 0) {
        blocks.push({
          type: 'paragraph',
          ...(align && align !== 'left' ? { align } : {}),
          spans,
        });
      }
      continue;
    }

    if (node.type === 'bulletList' || node.type === 'taskList') {
      extractListBlocks(node, false, 0, blocks);
      continue;
    }

    if (node.type === 'orderedList') {
      extractListBlocks(node, true, 0, blocks);
      continue;
    }

    if (node.type === 'codeBlock') {
      const text = (node.content ?? []).map((c) => c.text ?? '').join('');
      blocks.push({
        type: 'paragraph',
        spans: [{ text, code: true }],
      });
      continue;
    }

    if (node.type === 'table') {
      const rows: DocSpan[][][] = [];
      for (const r of node.content ?? []) {
        if (r.type !== 'tableRow') continue;
        const rowCells: DocSpan[][] = [];
        for (const c of r.content ?? []) {
          if (c.type !== 'tableCell' && c.type !== 'tableHeader') continue;
          const cellSpans: DocSpan[] = [];
          for (const inner of c.content ?? []) {
            if (inner.type === 'paragraph') {
              if (cellSpans.length > 0) cellSpans.push({ text: '\n' });
              cellSpans.push(...tiptapInlineToSpans(inner.content));
            }
          }
          rowCells.push(cellSpans);
        }
        rows.push(rowCells);
      }
      blocks.push({ type: 'table', rows });
    }
  }

  return blocks;
}
