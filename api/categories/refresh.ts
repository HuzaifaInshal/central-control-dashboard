import { docs as createDocsClient } from '@googleapis/docs';
import type { VercelRequest, VercelResponse } from '@vercel/node';
import {
  extractDocOutline,
  referencedFileIds,
  type FileIndexEntry,
  type OutlineRefreshResponse,
} from '../../shared/categories.js';
import { mapGoogleDocToCompact, type RawGoogleDoc } from '../../shared/docsMapper.js';
import {
  createCategoryDrive,
  readCategorizerState,
  writeCategoryIndex,
} from '../_lib/categoriesStore.js';
import { requireGoogleAuth } from '../_lib/googleAuth.js';
import { readJsonBody, sendError, sendJson } from '../_lib/http.js';

const MAX_BATCH = 8;
const DOC_MIME = 'application/vnd.google-apps.document';

async function mapWithConcurrency<T, R>(
  items: T[],
  concurrency: number,
  worker: (item: T) => Promise<R>,
): Promise<R[]> {
  const results: R[] = new Array(items.length);
  let cursor = 0;
  async function run() {
    while (cursor < items.length) {
      const index = cursor++;
      results[index] = await worker(items[index]);
    }
  }
  const workers = Array.from(
    { length: Math.min(concurrency, Math.max(1, items.length)) },
    () => run(),
  );
  await Promise.all(workers);
  return results;
}

function strArray(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const ids = new Set<string>();
  for (const item of value) {
    if (typeof item === 'string' && item.trim()) ids.add(item.trim());
  }
  return [...ids];
}

export default async function handler(req: VercelRequest, res: VercelResponse): Promise<void> {
  const auth = await requireGoogleAuth(req, res);
  if (!auth) {
    sendError(res, 401, 'Unauthorized');
    return;
  }

  if (req.method !== 'POST') {
    sendError(res, 405, 'Method not allowed');
    return;
  }

  try {
    const body = await readJsonBody<{ fileIds?: unknown; limit?: unknown }>(req);
    const drive = createCategoryDrive(auth.auth);
    const userKey = auth.session.email ?? 'default';
    const state = await readCategorizerState(drive, userKey);
    const referenced = new Set(referencedFileIds(state.graph));

    const requestedIds = strArray(body.fileIds);
    const limitRaw = typeof body.limit === 'number' ? body.limit : 4;
    const limit = Math.min(MAX_BATCH, Math.max(1, Math.trunc(limitRaw) || 4));

    let targets: string[];
    if (requestedIds.length > 0) {
      targets = requestedIds
        .filter((id) => {
          if (!referenced.has(id)) return false;
          const entry = state.index.files[id];
          return !entry || entry.kind === 'doc';
        })
        .slice(0, limit);
    } else {
      targets = referencedFileIds(state.graph)
        .filter((id) => {
          const entry = state.index.files[id];
          return entry?.kind === 'doc' && !entry.outlineSyncedAt && !entry.outlineError;
        })
        .slice(0, limit);
    }

    const docs = createDocsClient({ version: 'v1', auth: auth.auth });
    const files = { ...state.index.files };
    const refreshed: string[] = [];
    const errors: Array<{ fileId: string; message: string }> = [];

    type RefreshOutcome =
      | { fileId: string; ok: true; compact: ReturnType<typeof mapGoogleDocToCompact> }
      | { fileId: string; ok: false; error: string };
    const outcomes = await mapWithConcurrency<string, RefreshOutcome>(
      targets,
      3,
      async (fileId) => {
        try {
          const docRes = await docs.documents.get({
            documentId: fileId,
            includeTabsContent: true,
          });
          const compact = mapGoogleDocToCompact(docRes.data as RawGoogleDoc);
          return { fileId, ok: true, compact };
        } catch (err) {
          return {
            fileId,
            ok: false,
            error: err instanceof Error ? err.message : 'Failed to read document',
          };
        }
      },
    );

    const now = new Date().toISOString();
    for (const outcome of outcomes) {
      const previous: FileIndexEntry | undefined = files[outcome.fileId];
      if (!outcome.ok) {
        errors.push({ fileId: outcome.fileId, message: outcome.error });
        const failedEntry: FileIndexEntry = previous
          ? { ...previous, outlineError: outcome.error }
          : {
              fileId: outcome.fileId,
              name: 'Document',
              kind: 'doc',
              mimeType: DOC_MIME,
              tabs: [],
              outlineError: outcome.error,
            };
        files[outcome.fileId] = failedEntry;
        continue;
      }

      const compact = outcome.compact;
      const nextEntry: FileIndexEntry = {
        ...(previous ?? {
          fileId: outcome.fileId,
          kind: 'doc' as const,
          mimeType: DOC_MIME,
          tabs: [],
        }),
        fileId: outcome.fileId,
        name: compact.title || previous?.name || 'Untitled Document',
        kind: 'doc',
        mimeType: previous?.mimeType || DOC_MIME,
        tabs: extractDocOutline(compact),
        outlineSyncedAt: now,
      };
      delete nextEntry.outlineError;
      files[outcome.fileId] = nextEntry;
      refreshed.push(outcome.fileId);
    }

    let savedIndex = state.index;
    if (outcomes.length > 0) {
      savedIndex = await writeCategoryIndex(drive, userKey, {
        ...state.index,
        files,
        updatedAt: now,
      });
    }

    const remaining = referencedFileIds(state.graph).filter((id) => {
      const entry = savedIndex.files[id];
      return entry?.kind === 'doc' && !entry.outlineSyncedAt && !entry.outlineError;
    }).length;

    const response: OutlineRefreshResponse = {
      index: savedIndex,
      refreshed,
      errors,
      remaining,
    };
    sendJson(res, 200, response);
  } catch (err) {
    sendError(res, 500, err instanceof Error ? err.message : 'Failed to refresh document outlines');
  }
}
