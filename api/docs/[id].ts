import { docs as createDocsClient } from '@googleapis/docs';
import type { VercelRequest, VercelResponse } from '@vercel/node';
import {
  buildDocBatchRequests,
  mapGoogleDocToCompact,
  markdownToBlocks,
  type RawGoogleDoc,
} from '../../shared/docsMapper.js';
import { requireGoogleAuth } from '../_lib/googleAuth.js';
import { getQueryParam, readJsonBody, sendError, sendJson } from '../_lib/http.js';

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
      const docRes = await docs.documents.get({ documentId: id });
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
        requiredRevisionId?: string;
      }>(req);

      const mode = body.mode === 'append' ? 'append' : 'replace';
      const markdown = typeof body.markdown === 'string' ? body.markdown : '';
      if (mode === 'append' && !markdown.trim()) {
        sendError(res, 400, 'Nothing to append');
        return;
      }

      const currentRes = await docs.documents.get({ documentId: id });
      const currentCompact = mapGoogleDocToCompact(currentRes.data as RawGoogleDoc);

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

      if (mode === 'replace' && !currentCompact.canEditFull) {
        sendError(
          res,
          400,
          'Document contains tables or embedded objects; use Append mode to avoid overwriting them.',
        );
        return;
      }

      const blocks = markdownToBlocks(markdown);
      const requests = buildDocBatchRequests(blocks, currentCompact.bodyEndIndex, mode);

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

      const updatedRes = await docs.documents.get({ documentId: id });
      sendJson(res, 200, mapGoogleDocToCompact(updatedRes.data as RawGoogleDoc));
    } catch (err) {
      sendError(res, 500, err instanceof Error ? err.message : 'Failed to update Google Doc');
    }
    return;
  }

  sendError(res, 405, 'Method not allowed');
}
