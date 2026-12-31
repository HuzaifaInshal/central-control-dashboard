import { drive as createDriveClient } from '@googleapis/drive';
import {
  CATEGORY_FOLDER_NAME,
  CATEGORY_GRAPH_FILE_NAME,
  CATEGORY_INDEX_FILE_NAME,
  createEmptyGraph,
  createEmptyIndex,
  normalizeGraph,
  normalizeIndex,
  type CategorizerState,
  type CategoryFileIndex,
  type CategoryGraph,
} from '../../shared/categories.js';
import type { OAuth2Client } from './googleAuth.js';

const MIME_FOLDER = 'application/vnd.google-apps.folder';
const MIME_JSON = 'application/json';

interface StoreRefs {
  folderId: string;
  graphFileId?: string;
  indexFileId?: string;
}

const refsCache = new Map<string, StoreRefs>();

type DriveClient = ReturnType<typeof createDriveClient>;

function escapeDriveQuery(input: string): string {
  return input.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
}

function isNotFound(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const e = err as { code?: number | string; status?: number; response?: { status?: number } };
  return e.code === 404 || e.code === '404' || e.status === 404 || e.response?.status === 404;
}

function cacheKey(userKey: string): string {
  return userKey || '__default__';
}

async function ensureFolder(drive: DriveClient): Promise<string> {
  const listed = await drive.files.list({
    q: `name = '${escapeDriveQuery(CATEGORY_FOLDER_NAME)}' and mimeType = '${MIME_FOLDER}' and 'root' in parents and trashed = false`,
    fields: 'files(id,name)',
    pageSize: 1,
    spaces: 'drive',
  });
  const existing = listed.data.files?.[0]?.id;
  if (existing) return existing;

  const created = await drive.files.create({
    requestBody: {
      name: CATEGORY_FOLDER_NAME,
      mimeType: MIME_FOLDER,
    },
    fields: 'id',
  });
  const id = created.data.id;
  if (!id) throw new Error('Failed to create category storage folder in Google Drive');
  return id;
}

async function resolveRefs(
  drive: DriveClient,
  userKey: string,
  force = false,
): Promise<StoreRefs> {
  const key = cacheKey(userKey);
  if (!force) {
    const cached = refsCache.get(key);
    if (cached) return cached;
  }

  const folderId = await ensureFolder(drive);
  const listed = await drive.files.list({
    q: `'${escapeDriveQuery(folderId)}' in parents and trashed = false`,
    fields: 'files(id,name,mimeType)',
    pageSize: 100,
    spaces: 'drive',
  });

  const refs: StoreRefs = { folderId };
  for (const file of listed.data.files ?? []) {
    if (file.name === CATEGORY_GRAPH_FILE_NAME && file.id) refs.graphFileId = file.id;
    if (file.name === CATEGORY_INDEX_FILE_NAME && file.id) refs.indexFileId = file.id;
  }
  refsCache.set(key, refs);
  return refs;
}

async function readJsonFile(drive: DriveClient, fileId?: string): Promise<unknown | null> {
  if (!fileId) return null;
  try {
    const res = await drive.files.get(
      { fileId, alt: 'media' },
      { responseType: 'text' },
    );
    const text = typeof res.data === 'string' ? res.data : String(res.data ?? '');
    if (!text.trim()) return null;
    return JSON.parse(text) as unknown;
  } catch (err) {
    if (isNotFound(err)) return null;
    throw err;
  }
}

async function writeJsonFile(
  drive: DriveClient,
  userKey: string,
  kind: 'graph' | 'index',
  data: unknown,
): Promise<string> {
  const body = JSON.stringify(data, null, 2);
  const fileName = kind === 'graph' ? CATEGORY_GRAPH_FILE_NAME : CATEGORY_INDEX_FILE_NAME;
  let refs = await resolveRefs(drive, userKey);
  let fileId = kind === 'graph' ? refs.graphFileId : refs.indexFileId;

  if (fileId) {
    try {
      await drive.files.update({
        fileId,
        media: { mimeType: MIME_JSON, body },
        fields: 'id,modifiedTime',
      });
      return fileId;
    } catch (err) {
      if (!isNotFound(err)) throw err;
      refs = await resolveRefs(drive, userKey, true);
      fileId = kind === 'graph' ? refs.graphFileId : refs.indexFileId;
    }
  }

  if (fileId) {
    await drive.files.update({
      fileId,
      media: { mimeType: MIME_JSON, body },
      fields: 'id,modifiedTime',
    });
  } else {
    const created = await drive.files.create({
      requestBody: {
        name: fileName,
        mimeType: MIME_JSON,
        parents: [refs.folderId],
      },
      media: { mimeType: MIME_JSON, body },
      fields: 'id',
    });
    const createdId = created.data.id;
    if (!createdId) throw new Error(`Failed to create ${fileName} in Google Drive`);
    fileId = createdId;
    if (kind === 'graph') refs.graphFileId = createdId;
    else refs.indexFileId = createdId;
    refsCache.set(cacheKey(userKey), refs);
  }
  return fileId;
}

export function createCategoryDrive(auth: OAuth2Client): DriveClient {
  return createDriveClient({ version: 'v3', auth });
}

export async function readCategorizerState(
  drive: DriveClient,
  userKey: string,
): Promise<CategorizerState> {
  const refs = await resolveRefs(drive, userKey);
  // Both JSON blobs are read in parallel: graph load is 2 Drive reads, never N doc reads.
  const [rawGraph, rawIndex] = await Promise.all([
    readJsonFile(drive, refs.graphFileId),
    readJsonFile(drive, refs.indexFileId),
  ]);
  return {
    graph: rawGraph ? normalizeGraph(rawGraph) : createEmptyGraph(),
    index: rawIndex ? normalizeIndex(rawIndex) : createEmptyIndex(),
  };
}

export async function writeCategoryGraph(
  drive: DriveClient,
  userKey: string,
  graph: CategoryGraph,
): Promise<CategoryGraph> {
  const next: CategoryGraph = { ...graph, updatedAt: new Date().toISOString() };
  await writeJsonFile(drive, userKey, 'graph', next);
  return next;
}

export async function writeCategoryIndex(
  drive: DriveClient,
  userKey: string,
  index: CategoryFileIndex,
): Promise<CategoryFileIndex> {
  const next: CategoryFileIndex = { ...index, updatedAt: new Date().toISOString() };
  await writeJsonFile(drive, userKey, 'index', next);
  return next;
}

export async function readIndexOnly(
  drive: DriveClient,
  userKey: string,
): Promise<CategoryFileIndex> {
  const refs = await resolveRefs(drive, userKey);
  const rawIndex = await readJsonFile(drive, refs.indexFileId);
  return rawIndex ? normalizeIndex(rawIndex) : createEmptyIndex();
}
