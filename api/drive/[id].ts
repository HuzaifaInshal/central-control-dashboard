import { drive as createDriveClient } from '@googleapis/drive';
import type { VercelRequest, VercelResponse } from '@vercel/node';
import { requireGoogleAuth } from '../_lib/googleAuth.js';
import { getQueryParam, readJsonBody, sendError, sendJson } from '../_lib/http.js';

const MAX_TEXT_PREVIEW_BYTES = 256 * 1024;
const MAX_RAW_MEDIA_BYTES = 4.2 * 1024 * 1024;

function isTextPreviewable(mimeType: string, name: string): boolean {
  if (mimeType.startsWith('text/')) return true;
  if (
    mimeType === 'application/json' ||
    mimeType === 'application/xml' ||
    mimeType === 'application/javascript'
  ) {
    return true;
  }
  return /\.(txt|md|csv|json|xml|yaml|yml|log|ini|ts|tsx|js|py|html|css)$/i.test(name);
}

function isMediaViewable(mimeType: string, name: string): boolean {
  if (mimeType === 'application/pdf' || mimeType.startsWith('image/')) return true;
  return /\.(pdf|png|jpe?g|gif|webp|svg|bmp|avif)$/i.test(name);
}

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

  if (req.method === 'GET') {
    const rawMode = getQueryParam(req, 'raw') === '1';

    try {
      const meta = await drive.files.get({
        fileId: id,
        fields: 'id,name,mimeType,size,modifiedTime,webViewLink',
      });
      const mimeType = meta.data.mimeType ?? 'application/octet-stream';
      const name = meta.data.name ?? 'file';
      const sizeBytes = meta.data.size ? Number(meta.data.size) : 0;

      if (rawMode) {
        if (!isMediaViewable(mimeType, name)) {
          sendError(res, 415, 'Inline viewer supports PDF and image files.');
          return;
        }
        if (sizeBytes > MAX_RAW_MEDIA_BYTES) {
          sendError(
            res,
            413,
            `File is ${(sizeBytes / (1024 * 1024)).toFixed(1)} MB (inline limit is 4.2 MB; open in Google Drive instead).`,
          );
          return;
        }
        const mediaRes = await drive.files.get(
          { fileId: id, alt: 'media' },
          { responseType: 'arraybuffer' },
        );
        const buf = Buffer.from(mediaRes.data as ArrayBuffer);
        res.status(200);
        res.setHeader('Content-Type', mimeType);
        res.setHeader('Content-Disposition', `inline; filename="${name.replace(/"/g, '')}"`);
        res.setHeader('Cache-Control', 'private, max-age=300');
        res.send(buf);
        return;
      }

      if (!isTextPreviewable(mimeType, name)) {
        sendError(res, 415, 'Preview is only supported for plain-text files to save mobile data.');
        return;
      }
      if (sizeBytes > MAX_TEXT_PREVIEW_BYTES) {
        sendError(
          res,
          413,
          `File is ${Math.round(sizeBytes / 1024)} KB (preview limit is 256 KB to protect mobile data).`,
        );
        return;
      }

      const contentRes = await drive.files.get(
        { fileId: id, alt: 'media' },
        { responseType: 'text' },
      );

      sendJson(res, 200, {
        id: meta.data.id ?? id,
        name,
        mimeType,
        sizeBytes,
        content: String(contentRes.data ?? ''),
      });
    } catch (err) {
      sendError(res, 500, err instanceof Error ? err.message : 'Failed to load file');
    }
    return;
  }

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
        fields: 'id,name,mimeType,modifiedTime,parents,size,webViewLink',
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
