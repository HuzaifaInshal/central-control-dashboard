import { drive as createDriveClient } from '@googleapis/drive';
import type { VercelRequest, VercelResponse } from '@vercel/node';
import type { DriveItem, DriveKind } from '../../shared/types.js';
import { requireGoogleAuth } from '../_lib/googleAuth.js';
import { getQueryParam, readJsonBody, sendError, sendJson } from '../_lib/http.js';

const MIME_FOLDER = 'application/vnd.google-apps.folder';
const MIME_DOC = 'application/vnd.google-apps.document';
const MIME_SHEET = 'application/vnd.google-apps.spreadsheet';

function toDriveKind(mimeType: string): DriveKind {
  if (mimeType === MIME_FOLDER) return 'folder';
  if (mimeType === MIME_DOC) return 'doc';
  if (mimeType === MIME_SHEET) return 'sheet';
  return 'file';
}

function escapeDriveQuery(input: string): string {
  return input.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
}

export default async function handler(req: VercelRequest, res: VercelResponse): Promise<void> {
  const session = await requireGoogleAuth(req, res);
  if (!session) {
    sendError(res, 401, 'Unauthorized');
    return;
  }

  const drive = createDriveClient({ version: 'v3', auth: session.auth });

  if (req.method === 'GET') {
    const folderId = getQueryParam(req, 'folderId') || 'root';
    const search = (getQueryParam(req, 'q') || '').trim();

    try {
      const q = search
        ? `trashed = false and name contains '${escapeDriveQuery(search)}'`
        : `'${escapeDriveQuery(folderId)}' in parents and trashed = false`;

      const listRes = await drive.files.list({
        q,
        orderBy: 'folder,modifiedTime desc',
        pageSize: 100,
        fields: 'files(id,name,mimeType,modifiedTime,parents,size,webViewLink)',
        includeItemsFromAllDrives: false,
        supportsAllDrives: false,
      });

      const items: DriveItem[] = (listRes.data.files ?? []).map((f) => ({
        id: f.id ?? '',
        name: f.name ?? 'Untitled',
        kind: toDriveKind(f.mimeType ?? ''),
        mimeType: f.mimeType ?? '',
        modifiedTime: f.modifiedTime ?? '',
        sizeBytes: f.size ? Number(f.size) : undefined,
        webViewLink: f.webViewLink ?? undefined,
        parents: f.parents ?? undefined,
      }));

      const breadcrumbs: Array<{ id: string; name: string }> = [];
      if (!search && folderId !== 'root') {
        let rootId = 'root';
        try {
          const rootRes = await drive.files.get({ fileId: 'root', fields: 'id' });
          rootId = rootRes.data.id ?? 'root';
        } catch {
          // ignore; fall back to the 'root' alias
        }

        let cursor: string | undefined = folderId;
        for (let depth = 0; depth < 6 && cursor && cursor !== 'root' && cursor !== rootId; depth++) {
          const metaRes: {
            data: { id?: string | null; name?: string | null; parents?: string[] | null };
          } = await drive.files.get({
            fileId: cursor,
            fields: 'id,name,parents',
          });
          const data = metaRes.data;
          if (!data.id) break;
          // The Drive root has no parents: it is represented by the synthetic My Drive crumb below.
          if (!data.parents?.length) break;
          breadcrumbs.unshift({ id: data.id, name: data.name ?? 'Folder' });
          cursor = data.parents[0];
        }
      }
      breadcrumbs.unshift({ id: 'root', name: search ? `Search: "${search}"` : 'My Drive' });

      sendJson(res, 200, { folderId, breadcrumbs, items });
    } catch (err) {
      sendError(res, 500, err instanceof Error ? err.message : 'Failed to list Drive files');
    }
    return;
  }

  if (req.method === 'POST') {
    try {
      const body = await readJsonBody<{
        name?: string;
        kind?: 'folder' | 'doc' | 'sheet';
        parentId?: string;
      }>(req);

      const name = (body.name ?? '').trim();
      const kind = body.kind;
      const parentId = body.parentId || 'root';

      if (!name) {
        sendError(res, 400, 'Name is required');
        return;
      }
      if (kind !== 'folder' && kind !== 'doc' && kind !== 'sheet') {
        sendError(res, 400, 'kind must be folder, doc, or sheet');
        return;
      }

      const mimeType =
        kind === 'folder' ? MIME_FOLDER : kind === 'doc' ? MIME_DOC : MIME_SHEET;

      const created = await drive.files.create({
        requestBody: {
          name,
          mimeType,
          parents: parentId === 'root' ? undefined : [parentId],
        },
        fields: 'id,name,mimeType,modifiedTime,parents,webViewLink',
      });

      const f = created.data;
      const item: DriveItem = {
        id: f.id ?? '',
        name: f.name ?? name,
        kind,
        mimeType: f.mimeType ?? mimeType,
        modifiedTime: f.modifiedTime ?? new Date().toISOString(),
        webViewLink: f.webViewLink ?? undefined,
        parents: f.parents ?? undefined,
      };

      sendJson(res, 201, { item });
    } catch (err) {
      sendError(res, 500, err instanceof Error ? err.message : 'Failed to create Drive item');
    }
    return;
  }

  sendError(res, 405, 'Method not allowed');
}
