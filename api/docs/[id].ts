import { docs as createDocsClient } from '@googleapis/docs';
import type { VercelRequest, VercelResponse } from '@vercel/node';
import {
  buildDocBatchRequests,
  buildSpanStyleRequest,
  mapGoogleDocToCompact,
  markdownToBlocks,
  type RawGoogleDoc,
  type RawStructuralElement,
} from '../../shared/docsMapper.js';
import type { DocBlock, DocSpan } from '../../shared/types.js';
import { requireGoogleAuth } from '../_lib/googleAuth.js';
import { getQueryParam, readJsonBody, sendError, sendJson } from '../_lib/http.js';

interface RawDocTabLike {
  tabProperties?: { tabId?: string | null } | null;
  documentTab?: {
    body?: { content?: RawStructuralElement[] | null } | null;
  } | null;
  childTabs?: RawDocTabLike[] | null;
}

function pickTabContent(doc: RawGoogleDoc, tabId?: string): RawStructuralElement[] {
  const tabs = (doc as RawGoogleDoc & { tabs?: RawDocTabLike[] | null }).tabs;
  if (tabs?.length) {
    const flat: RawDocTabLike[] = [];
    const walk = (list?: RawDocTabLike[] | null) => {
      for (const tab of list ?? []) {
        flat.push(tab);
        if (tab.childTabs?.length) walk(tab.childTabs);
      }
    };
    walk(tabs);
    const tab = tabId
      ? flat.find((t) => t.tabProperties?.tabId === tabId)
      : flat[0];
    if (tab) return tab.documentTab?.body?.content ?? [];
  }
  return doc.body?.content ?? [];
}

const ALIGN_TO_DOCS: Record<string, string> = {
  left: 'START',
  center: 'CENTER',
  right: 'END',
  justify: 'JUSTIFIED',
};

async function writeBlocksWithTables(
  docs: ReturnType<typeof createDocsClient>,
  documentId: string,
  blocks: DocBlock[],
  bodyEndIndex: number,
  revisionId?: string,
  tabId?: string,
): Promise<void> {
  const tabScope = tabId ? { tabId } : {};
  // Step 1: Clear body and insert text blocks + empty tables in reverse order at index 1
  const step1: Array<Record<string, unknown>> = [];
  if (bodyEndIndex > 2) {
    step1.push({
      deleteContentRange: { range: { startIndex: 1, endIndex: bodyEndIndex - 1, ...tabScope } },
    });
  }

  for (let i = blocks.length - 1; i >= 0; i--) {
    const b = blocks[i];
    if (b.type === 'table') {
      const rowCount = Math.max(1, b.rows.length);
      const colCount = Math.max(1, b.rows[0]?.length ?? 1);
      step1.push({
        insertTable: {
          rows: rowCount,
          columns: colCount,
          location: { index: 1, ...tabScope },
        },
      });
    } else {
      const text =
        b.type === 'hr'
          ? '---'
          : b.spans.map((s) => s.text).join('');
      const suffix = i < blocks.length - 1 ? '\n' : '';
      if (text + suffix) {
        step1.push({
          insertText: {
            location: { index: 1, ...tabScope },
            text: text + suffix,
          },
        });
      }
    }
  }

  if (step1.length > 0) {
    await docs.documents.batchUpdate({
      documentId,
      requestBody: {
        requests: step1,
        ...(revisionId ? { writeControl: { requiredRevisionId: revisionId } } : {}),
      },
    });
  }

  // Step 2: Inspect created structure, style non-table blocks, then populate table cells descending
  const midDoc = (
    await docs.documents.get({ documentId, includeTabsContent: true })
  ).data as RawGoogleDoc;
  const content = pickTabContent(midDoc, tabId);
  const step2: Array<Record<string, unknown>> = [];

  const nonTableBlocks = blocks.filter((b) => b.type !== 'table');
  const tableBlocks = blocks.filter((b): b is Extract<DocBlock, { type: 'table' }> => b.type === 'table');

  const bodyParagraphs = content.filter((el) => Boolean(el.paragraph));
  let pCursor = 0;

  for (const b of nonTableBlocks) {
    // Match the next paragraph whose text corresponds to this block
    const targetText = b.type === 'hr' ? '---' : b.spans.map((s) => s.text).join('');
    while (pCursor < bodyParagraphs.length) {
      const pEl = bodyParagraphs[pCursor];
      const pText = (pEl.paragraph?.elements ?? [])
        .map((e) => e.textRun?.content ?? '')
        .join('')
        .replace(/\n$/, '');
      pCursor++;
      if (pText !== targetText && targetText !== '') continue;

      const start = pEl.startIndex ?? 1;
      const end = pEl.endIndex ?? start + 1;
      if (b.type === 'heading' || (b.type === 'paragraph' && b.align)) {
        const paragraphStyle: Record<string, unknown> = {};
        const fields: string[] = [];
        if (b.type === 'heading') {
          paragraphStyle.namedStyleType = `HEADING_${b.level}`;
          fields.push('namedStyleType');
        }
        if (b.align) {
          paragraphStyle.alignment = ALIGN_TO_DOCS[b.align];
          fields.push('alignment');
        }
        step2.push({
          updateParagraphStyle: {
            range: { startIndex: start, endIndex: end, ...tabScope },
            paragraphStyle,
            fields: fields.join(','),
          },
        });
      }
      if (b.type === 'list-item') {
        step2.push({
          createParagraphBullets: {
            range: { startIndex: start, endIndex: end, ...tabScope },
            bulletPreset: b.ordered ? 'NUMBERED_DECIMAL_ALPHA_ROMAN' : 'BULLET_DISC_CIRCLE_SQUARE',
          },
        });
      }
      if (b.type !== 'hr') {
        let offset = start;
        for (const span of b.spans) {
          const sEnd = offset + span.text.length;
          if (sEnd > offset) {
            const req = buildSpanStyleRequest(span, offset, sEnd, tabId);
            if (req) step2.push(req);
          }
          offset = sEnd;
        }
      }
      break;
    }
  }

  // Collect all table cells and insert in descending startIndex order so earlier indices stay valid
  const cellJobs: Array<{ startIndex: number; spans: DocSpan[] }> = [];
  const docTables = content.filter((el) => Boolean(el.table?.tableRows));
  for (let tIdx = 0; tIdx < Math.min(docTables.length, tableBlocks.length); tIdx++) {
    const rawRows = docTables[tIdx].table?.tableRows ?? [];
    const srcRows = tableBlocks[tIdx].rows;
    for (let r = 0; r < Math.min(rawRows.length, srcRows.length); r++) {
      const rawCells = rawRows[r].tableCells ?? [];
      const srcCells = srcRows[r];
      for (let c = 0; c < Math.min(rawCells.length, srcCells.length); c++) {
        const cellPara = rawCells[c].content?.[0];
        const cellStart = cellPara?.startIndex ?? rawCells[c].startIndex;
        if (typeof cellStart === 'number' && srcCells[c]?.length) {
          cellJobs.push({ startIndex: cellStart, spans: srcCells[c] });
        }
      }
    }
  }

  cellJobs.sort((a, b) => b.startIndex - a.startIndex);
  for (const job of cellJobs) {
    const cellText = job.spans.map((s) => s.text).join('');
    if (!cellText) continue;
    step2.push({
      insertText: {
        location: { index: job.startIndex, ...tabScope },
        text: cellText,
      },
    });
    let offset = job.startIndex;
    for (const span of job.spans) {
      const sEnd = offset + span.text.length;
      if (sEnd > offset) {
        const req = buildSpanStyleRequest(span, offset, sEnd, tabId);
        if (req) step2.push(req);
      }
      offset = sEnd;
    }
  }

  if (step2.length > 0) {
    await docs.documents.batchUpdate({
      documentId,
      requestBody: { requests: step2 },
    });
  }
}

export default async function handler(req: VercelRequest, res: VercelResponse): Promise<void> {
  const session = await requireGoogleAuth(req, res);
  if (!session) {
    sendError(res, 401, 'Unauthorized');
    return;
  }

  const id = getQueryParam(req, 'id');
  if (!id) {
    sendError(res, 400, 'Missing document id');
    return;
  }

  const docs = createDocsClient({ version: 'v1', auth: session.auth });

  if (req.method === 'GET') {
    try {
      const docRes = await docs.documents.get({ documentId: id, includeTabsContent: true });
      const compact = mapGoogleDocToCompact(docRes.data as RawGoogleDoc);
      sendJson(res, 200, compact);
    } catch (err) {
      sendError(res, 500, err instanceof Error ? err.message : 'Failed to read Google Doc');
    }
    return;
  }

  if (req.method === 'POST') {
    try {
      const body = await readJsonBody<{
        mode?: 'replace' | 'append';
        markdown?: string;
        blocks?: DocBlock[];
        requiredRevisionId?: string;
        tabId?: string;
      }>(req);

      const mode = body.mode === 'append' ? 'append' : 'replace';
      const blocks: DocBlock[] = Array.isArray(body.blocks)
        ? body.blocks
        : markdownToBlocks(typeof body.markdown === 'string' ? body.markdown : '');

      if (mode === 'append' && blocks.length === 0) {
        sendError(res, 400, 'Nothing to append');
        return;
      }

      const currentRes = await docs.documents.get({
        documentId: id,
        includeTabsContent: true,
      });
      const currentCompact = mapGoogleDocToCompact(currentRes.data as RawGoogleDoc);
      const targetTab =
        (body.tabId
          ? currentCompact.tabs.find((t) => t.tabId === body.tabId)
          : undefined) ?? (body.tabId ? undefined : currentCompact.tabs[0]);

      if (!targetTab) {
        sendError(res, 400, 'Document tab not found');
        return;
      }
      const tabId = targetTab.tabId;

      if (
        body.requiredRevisionId &&
        currentCompact.revisionId &&
        body.requiredRevisionId !== currentCompact.revisionId
      ) {
        sendError(
          res,
          409,
          'Document was modified elsewhere. Refresh first before saving to avoid overwriting changes.',
        );
        return;
      }

      if (mode === 'replace' && !targetTab.canEditFull) {
        sendError(
          res,
          400,
          'Document contains embedded images or equations; use Append mode to avoid overwriting them.',
        );
        return;
      }

      const hasTables = blocks.some((b) => b.type === 'table');
      if (mode === 'replace' && hasTables) {
        await writeBlocksWithTables(
          docs,
          id,
          blocks,
          targetTab.bodyEndIndex,
          currentCompact.revisionId,
          tabId,
        );
      } else {
        const requests = buildDocBatchRequests(blocks, targetTab.bodyEndIndex, mode, tabId);
        if (requests.length > 0) {
          await docs.documents.batchUpdate({
            documentId: id,
            requestBody: {
              requests,
              ...(currentCompact.revisionId
                ? { writeControl: { requiredRevisionId: currentCompact.revisionId } }
                : {}),
            },
          });
        }
      }

      const updatedRes = await docs.documents.get({
        documentId: id,
        includeTabsContent: true,
      });
      sendJson(res, 200, mapGoogleDocToCompact(updatedRes.data as RawGoogleDoc));
    } catch (err) {
      sendError(res, 500, err instanceof Error ? err.message : 'Failed to update Google Doc');
    }
    return;
  }

  sendError(res, 405, 'Method not allowed');
}
