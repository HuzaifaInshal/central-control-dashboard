import { docs as createDocsClient } from '@googleapis/docs';
import type { VercelRequest, VercelResponse } from '@vercel/node';
import { mapGoogleDocToCompact, type RawGoogleDoc } from '../../shared/docsMapper.js';
import { requireGoogleAuth } from '../_lib/googleAuth.js';
import { getQueryParam, sendError, sendJson } from '../_lib/http.js';

export default async function handler(req: VercelRequest, res: VercelResponse): Promise<void> {
  if (req.method !== 'GET') {
    sendError(res, 405, 'Method not allowed');
    return;
  }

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

  try {
    const docs = createDocsClient({ version: 'v1', auth: session.auth });
    const docRes = await docs.documents.get({
      documentId: id,
    });

    const compact = mapGoogleDocToCompact(docRes.data as RawGoogleDoc);
    sendJson(res, 200, compact);
  } catch (err) {
    sendError(res, 500, err instanceof Error ? err.message : 'Failed to read Google Doc');
  }
}
