import { drive as createDriveClient } from '@googleapis/drive';
import type { VercelRequest, VercelResponse } from '@vercel/node';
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
    sendError(res, 400, 'Missing file id');
    return;
  }

  const drive = createDriveClient({ version: 'v3', auth: session.auth });

  if (req.method === 'PATCH') {
    try {
      const body = await readJsonBody<{
        name?: string;
        moveToParentId?: string;
        previousParentId?: string;
      }>(req);

      const updateParams: {
        fileId: string;
        requestBody?: { name?: string };
        addParents?: string;
        removeParents?: string;
        fields: string;
      } = {
        fileId: id,
        fields: 'id,name,mimeType,modifiedTime,parents',
      };

      if (body.name && body.name.trim()) {
        updateParams.requestBody = { name: body.name.trim() };
      }

      if (body.moveToParentId) {
        updateParams.addParents = body.moveToParentId;
        if (body.previousParentId) {
          updateParams.removeParents = body.previousParentId;
        } else {
          const meta = await drive.files.get({ fileId: id, fields: 'parents' });
          if (meta.data.parents?.length) {
            updateParams.removeParents = meta.data.parents.join(',');
          }
        }
      }

      const updated = await drive.files.update(updateParams);
      sendJson(res, 200, { item: updated.data });
    } catch (err) {
      sendError(res, 500, err instanceof Error ? err.message : 'Failed to update item');
    }
    return;
  }

  if (req.method === 'DELETE') {
    try {
      await drive.files.update({
        fileId: id,
        requestBody: { trashed: true },
        fields: 'id,trashed',
      });
      sendJson(res, 200, { ok: true, id });
    } catch (err) {
      sendError(res, 500, err instanceof Error ? err.message : 'Failed to move item to trash');
    }
    return;
  }

  sendError(res, 405, 'Method not allowed');
}
