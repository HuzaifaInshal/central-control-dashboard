import { randomUUID } from 'node:crypto';
import type { VercelRequest, VercelResponse } from '@vercel/node';
import {
  CATEGORY_FOLDER_NAME,
  wouldCreateCategoryCycle,
  type AssignFileInput,
  type CategoryEdge,
  type CategoryFileIndex,
  type CategoryGraph,
  type CategoryNode,
  type CategorizerState,
} from '../../shared/categories.js';
import type { DriveKind } from '../../shared/types.js';
import {
  createCategoryDrive,
  readCategorizerState,
  writeCategoryGraph,
  writeCategoryIndex,
} from '../_lib/categoriesStore.js';
import { requireGoogleAuth } from '../_lib/googleAuth.js';
import { readJsonBody, sendError, sendJson } from '../_lib/http.js';

const MIME_FOLDER = 'application/vnd.google-apps.folder';
const MIME_DOC = 'application/vnd.google-apps.document';
const MIME_SHEET = 'application/vnd.google-apps.spreadsheet';
const MAX_FOLDER_FILES = 2000;
const MAX_FOLDER_DIRS = 200;

class HttpError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

type DriveClient = ReturnType<typeof createCategoryDrive>;

function escapeDriveQuery(input: string): string {
  return input.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
}

function toDriveKind(mimeType: string): DriveKind {
  if (mimeType === MIME_FOLDER) return 'folder';
  if (mimeType === MIME_DOC) return 'doc';
  if (mimeType === MIME_SHEET) return 'sheet';
  return 'file';
}

function str(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

function requireName(value: unknown, label = 'Name'): string {
  const name = str(value).trim();
  if (!name) throw new HttpError(400, `${label} is required`);
  if (name.length > 160) throw new HttpError(400, `${label} is too long`);
  return name;
}

function pruneIndex(graph: CategoryGraph, index: CategoryFileIndex): CategoryFileIndex {
  const referenced = new Set<string>();
  for (const edge of graph.edges) {
    if (edge.targetType === 'file') referenced.add(edge.target);
  }
  const files: CategoryFileIndex['files'] = {};
  for (const [id, entry] of Object.entries(index.files)) {
    if (referenced.has(id)) files[id] = entry;
  }
  return { ...index, files };
}

async function listFolderFilesRecursive(
  drive: DriveClient,
  rootFolderId: string,
  recursive: boolean,
): Promise<AssignFileInput[]> {
  const files: AssignFileInput[] = [];
  const queue: string[] = [rootFolderId];
  const visitedFolders = new Set<string>();

  while (queue.length > 0 && files.length < MAX_FOLDER_FILES) {
    const folderId = queue.shift()!;
    if (visitedFolders.has(folderId)) continue;
    visitedFolders.add(folderId);

    let pageToken: string | undefined;
    do {
      const res = await drive.files.list({
        q: `'${escapeDriveQuery(folderId)}' in parents and trashed = false`,
        fields:
          'nextPageToken,files(id,name,mimeType,modifiedTime,webViewLink,parents)',
        pageSize: 1000,
        pageToken,
        spaces: 'drive',
      });

      for (const item of res.data.files ?? []) {
        if (!item.id) continue;
        const mimeType = item.mimeType ?? '';
        if (mimeType === MIME_FOLDER) {
          if (item.name === CATEGORY_FOLDER_NAME) continue;
          if (recursive && visitedFolders.size + queue.length < MAX_FOLDER_DIRS) {
            queue.push(item.id);
          }
          continue;
        }
        files.push({
          id: item.id,
          name: item.name ?? 'Untitled',
          kind: toDriveKind(mimeType),
          mimeType,
          modifiedTime: item.modifiedTime ?? undefined,
          webViewLink: item.webViewLink ?? undefined,
        });
        if (files.length >= MAX_FOLDER_FILES) break;
      }
      pageToken = res.data.nextPageToken ?? undefined;
    } while (pageToken && files.length < MAX_FOLDER_FILES);
  }

  return files;
}

function parseAssignFile(raw: unknown): AssignFileInput {
  if (!raw || typeof raw !== 'object') throw new HttpError(400, 'file is required');
  const item = raw as Record<string, unknown>;
  const id = str(item.id).trim();
  const name = str(item.name).trim() || 'Untitled';
  const mimeType = str(item.mimeType);
  if (!id) throw new HttpError(400, 'file.id is required');
  const kindRaw = str(item.kind);
  const kind: DriveKind =
    kindRaw === 'doc' || kindRaw === 'sheet' || kindRaw === 'folder' || kindRaw === 'file'
      ? kindRaw
      : toDriveKind(mimeType);
  return {
    id,
    name,
    kind,
    mimeType,
    modifiedTime: str(item.modifiedTime) || undefined,
    webViewLink: str(item.webViewLink) || undefined,
  };
}

function applyIndexEntries(
  index: CategoryFileIndex,
  files: AssignFileInput[],
): CategoryFileIndex {
  const nextFiles = { ...index.files };
  for (const file of files) {
    const prev = nextFiles[file.id];
    if (prev) {
      nextFiles[file.id] = {
        ...prev,
        name: file.name,
        kind: file.kind,
        mimeType: file.mimeType,
        modifiedTime: file.modifiedTime ?? prev.modifiedTime,
        webViewLink: file.webViewLink ?? prev.webViewLink,
        missing: undefined,
      };
    } else {
      const entry: CategoryFileIndex['files'][string] = {
        fileId: file.id,
        name: file.name,
        kind: file.kind,
        mimeType: file.mimeType,
        tabs: [],
      };
      if (file.modifiedTime) entry.modifiedTime = file.modifiedTime;
      if (file.webViewLink) entry.webViewLink = file.webViewLink;
      nextFiles[file.id] = entry;
    }
  }
  return { ...index, files: nextFiles };
}

function addFileEdge(
  graph: CategoryGraph,
  categoryId: string,
  fileId: string,
): { graph: CategoryGraph; added: boolean } {
  const exists = graph.edges.some(
    (e) => e.targetType === 'file' && e.source === categoryId && e.target === fileId,
  );
  if (exists) return { graph, added: false };
  const edge: CategoryEdge = {
    id: `edge_${randomUUID()}`,
    source: categoryId,
    target: fileId,
    targetType: 'file',
  };
  return { graph: { ...graph, edges: [...graph.edges, edge] }, added: true };
}

function bumpRevision(graph: CategoryGraph): CategoryGraph {
  return {
    ...graph,
    revision: graph.revision + 1,
    updatedAt: new Date().toISOString(),
  };
}

async function commitState(
  drive: DriveClient,
  userKey: string,
  state: CategorizerState,
  writeIndexFile: boolean,
): Promise<CategorizerState> {
  const nextGraph = bumpRevision(state.graph);
  const nextIndex: CategoryFileIndex = {
    ...state.index,
    updatedAt: new Date().toISOString(),
  };
  if (writeIndexFile) {
    const [savedGraph, savedIndex] = await Promise.all([
      writeCategoryGraph(drive, userKey, nextGraph),
      writeCategoryIndex(drive, userKey, nextIndex),
    ]);
    return { graph: savedGraph, index: savedIndex };
  }
  const savedGraph = await writeCategoryGraph(drive, userKey, nextGraph);
  return { graph: savedGraph, index: nextIndex };
}

export default async function handler(req: VercelRequest, res: VercelResponse): Promise<void> {
  const auth = await requireGoogleAuth(req, res);
  if (!auth) {
    sendError(res, 401, 'Unauthorized');
    return;
  }

  const drive = createCategoryDrive(auth.auth);
  const userKey = auth.session.email ?? 'default';

  if (req.method === 'GET') {
    try {
      const state = await readCategorizerState(drive, userKey);
      sendJson(res, 200, state);
    } catch (err) {
      sendError(res, 500, err instanceof Error ? err.message : 'Failed to load category graph');
    }
    return;
  }

  if (req.method !== 'POST') {
    sendError(res, 405, 'Method not allowed');
    return;
  }

  try {
    const body = await readJsonBody<Record<string, unknown>>(req);
    const action = str(body.action);
    const expectedRevision =
      typeof body.expectedRevision === 'number' && Number.isFinite(body.expectedRevision)
        ? body.expectedRevision
        : undefined;

    const state = await readCategorizerState(drive, userKey);
    if (expectedRevision !== undefined && expectedRevision !== state.graph.revision) {
      sendJson(res, 409, {
        error: `Category graph changed elsewhere (expected revision ${expectedRevision}, current ${state.graph.revision}). Reload before retrying.`,
      });
      return;
    }

    let nextState: CategorizerState = state;
    let writeIndexFile = false;
    let extra: Record<string, unknown> = {};

    if (action === 'createCategory') {
      const name = requireName(body.name);
      const now = new Date().toISOString();
      const node: CategoryNode = {
        id: `cat_${randomUUID()}`,
        name,
        createdAt: now,
        updatedAt: now,
      };
      const color = str(body.color).trim();
      const description = str(body.description).trim();
      if (color) node.color = color;
      if (description) node.description = description;
      nextState = {
        ...state,
        graph: { ...state.graph, categories: [...state.graph.categories, node] },
      };
      extra = { category: node };
    } else if (action === 'updateCategory') {
      const id = str(body.id).trim();
      const existing = state.graph.categories.find((c) => c.id === id);
      if (!existing) throw new HttpError(404, 'Category not found');
      const updated: CategoryNode = { ...existing, updatedAt: new Date().toISOString() };
      if (body.name !== undefined) updated.name = requireName(body.name);
      if (body.color !== undefined) {
        const color = str(body.color).trim();
        if (color) updated.color = color;
        else delete updated.color;
      }
      if (body.description !== undefined) {
        const description = str(body.description).trim();
        if (description) updated.description = description;
        else delete updated.description;
      }
      nextState = {
        ...state,
        graph: {
          ...state.graph,
          categories: state.graph.categories.map((c) => (c.id === id ? updated : c)),
        },
      };
    } else if (action === 'deleteCategory') {
      const id = str(body.id).trim();
      if (!state.graph.categories.some((c) => c.id === id)) {
        throw new HttpError(404, 'Category not found');
      }
      const graph: CategoryGraph = {
        ...state.graph,
        categories: state.graph.categories.filter((c) => c.id !== id),
        edges: state.graph.edges.filter(
          (e) => e.source !== id && !(e.targetType === 'category' && e.target === id),
        ),
      };
      nextState = { graph, index: pruneIndex(graph, state.index) };
      writeIndexFile = true;
    } else if (action === 'addCategoryEdge') {
      const source = str(body.source).trim();
      const target = str(body.target).trim();
      if (!source || !target) throw new HttpError(400, 'source and target are required');
      if (!state.graph.categories.some((c) => c.id === source)) {
        throw new HttpError(404, 'Parent category not found');
      }
      if (!state.graph.categories.some((c) => c.id === target)) {
        throw new HttpError(404, 'Child category not found');
      }
      if (
        state.graph.edges.some(
          (e) => e.targetType === 'category' && e.source === source && e.target === target,
        )
      ) {
        throw new HttpError(409, 'That category relationship already exists');
      }
      if (wouldCreateCategoryCycle(state.graph.edges, source, target)) {
        throw new HttpError(400, 'That relationship would create a cycle in the category hierarchy');
      }
      const edge: CategoryEdge = {
        id: `edge_${randomUUID()}`,
        source,
        target,
        targetType: 'category',
      };
      nextState = {
        ...state,
        graph: { ...state.graph, edges: [...state.graph.edges, edge] },
      };
    } else if (action === 'removeCategoryEdge') {
      const edgeId = str(body.edgeId).trim();
      if (!edgeId) throw new HttpError(400, 'edgeId is required');
      const existing = state.graph.edges.find((e) => e.id === edgeId);
      if (!existing) throw new HttpError(404, 'Edge not found');
      const graph: CategoryGraph = {
        ...state.graph,
        edges: state.graph.edges.filter((e) => e.id !== edgeId),
      };
      nextState = { graph, index: pruneIndex(graph, state.index) };
      writeIndexFile = true;
    } else if (action === 'assignFile') {
      const categoryId = str(body.categoryId).trim();
      if (!state.graph.categories.some((c) => c.id === categoryId)) {
        throw new HttpError(404, 'Category not found');
      }
      const file = parseAssignFile(body.file);
      if (file.kind === 'folder') throw new HttpError(400, 'Only files can be assigned to categories');
      const { graph } = addFileEdge(state.graph, categoryId, file.id);
      const index = applyIndexEntries(state.index, [file]);
      nextState = { graph, index };
      writeIndexFile = true;
    } else if (action === 'assignFolder') {
      const categoryId = str(body.categoryId).trim();
      if (!state.graph.categories.some((c) => c.id === categoryId)) {
        throw new HttpError(404, 'Category not found');
      }
      const folderId = str(body.folderId).trim();
      if (!folderId) throw new HttpError(400, 'folderId is required');
      const recursive = body.recursive !== false;
      const files = await listFolderFilesRecursive(drive, folderId, recursive);

      let graph = state.graph;
      for (const file of files) {
        graph = addFileEdge(graph, categoryId, file.id).graph;
      }
      const index = applyIndexEntries(state.index, files);
      nextState = { graph, index };
      writeIndexFile = true;
      extra = { assignedCount: files.length };
    } else if (action === 'removeFile') {
      const fileId = str(body.fileId).trim();
      if (!fileId) throw new HttpError(400, 'fileId is required');
      const graph: CategoryGraph = {
        ...state.graph,
        edges: state.graph.edges.filter(
          (e) => !(e.targetType === 'file' && e.target === fileId),
        ),
      };
      const index = pruneIndex(graph, state.index);
      nextState = { graph, index };
      writeIndexFile = true;
    } else {
      throw new HttpError(400, 'Unknown action');
    }

    if (writeIndexFile) {
      const saved = await commitState(drive, userKey, nextState, true);
      sendJson(res, 200, { ...saved, ...extra });
    } else {
      const saved = await commitState(drive, userKey, nextState, false);
      sendJson(res, 200, { ...saved, ...extra });
    }
  } catch (err) {
    if (err instanceof HttpError) {
      sendError(res, err.status, err.message);
      return;
    }
    sendError(res, 500, err instanceof Error ? err.message : 'Category graph update failed');
  }
}
