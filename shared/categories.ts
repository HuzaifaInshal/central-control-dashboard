import type { CompactDoc, DriveItem, DriveKind } from './types.js';

export const CATEGORY_GRAPH_VERSION = 1;
export const CATEGORY_INDEX_VERSION = 1;
export const CATEGORY_FOLDER_NAME = '.gdriveapp';
export const CATEGORY_GRAPH_FILE_NAME = 'graph.json';
export const CATEGORY_INDEX_FILE_NAME = 'doc-index.json';

export interface CategoryNode {
  id: string;
  name: string;
  color?: string;
  description?: string;
  createdAt: string;
  updatedAt: string;
}

export type CategoryEdgeTargetType = 'category' | 'file';

export interface CategoryEdge {
  id: string;
  /** Always a category id. */
  source: string;
  /** A category id when targetType is 'category', otherwise a Drive file id. */
  target: string;
  targetType: CategoryEdgeTargetType;
}

export interface CategoryGraph {
  version: number;
  revision: number;
  updatedAt: string;
  categories: CategoryNode[];
  edges: CategoryEdge[];
}

export interface OutlineHeading {
  level: 1 | 2 | 3 | 4 | 5 | 6;
  text: string;
  blockIndex: number;
}

export interface OutlineTab {
  tabId?: string;
  title: string;
  nestingLevel?: number;
  headings: OutlineHeading[];
}

export interface FileIndexEntry {
  fileId: string;
  name: string;
  kind: DriveKind;
  mimeType: string;
  modifiedTime?: string;
  webViewLink?: string;
  missing?: boolean;
  tabs: OutlineTab[];
  outlineSyncedAt?: string;
  outlineError?: string;
}

export interface CategoryFileIndex {
  version: number;
  updatedAt: string;
  files: Record<string, FileIndexEntry>;
}

export interface CategorizerState {
  graph: CategoryGraph;
  index: CategoryFileIndex;
}

export interface AssignFileInput {
  id: string;
  name: string;
  kind: DriveKind;
  mimeType: string;
  modifiedTime?: string;
  webViewLink?: string;
}

export type CategoriesAction =
  | { action: 'createCategory'; name: string; color?: string; description?: string }
  | {
      action: 'updateCategory';
      id: string;
      name?: string;
      color?: string;
      description?: string;
    }
  | { action: 'deleteCategory'; id: string }
  | { action: 'addCategoryEdge'; source: string; target: string }
  | { action: 'removeCategoryEdge'; edgeId: string }
  | { action: 'assignFile'; categoryId: string; file: AssignFileInput }
  | {
      action: 'assignFolder';
      categoryId: string;
      folderId: string;
      recursive?: boolean;
    }
  | { action: 'removeFile'; fileId: string };

export interface CategoriesResponse extends CategorizerState {
  assignedCount?: number;
  category?: CategoryNode;
}

export interface OutlineRefreshResponse {
  index: CategoryFileIndex;
  refreshed: string[];
  errors: Array<{ fileId: string; message: string }>;
  remaining: number;
}

export function createEmptyGraph(): CategoryGraph {
  return {
    version: CATEGORY_GRAPH_VERSION,
    revision: 0,
    updatedAt: new Date().toISOString(),
    categories: [],
    edges: [],
  };
}

export function createEmptyIndex(): CategoryFileIndex {
  return {
    version: CATEGORY_INDEX_VERSION,
    updatedAt: new Date().toISOString(),
    files: {},
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function asString(value: unknown, fallback = ''): string {
  return typeof value === 'string' ? value : fallback;
}

export function normalizeGraph(raw: unknown): CategoryGraph {
  if (!isRecord(raw)) return createEmptyGraph();
  const categories: CategoryNode[] = [];
  const seenCategoryIds = new Set<string>();
  if (Array.isArray(raw.categories)) {
    for (const item of raw.categories) {
      if (!isRecord(item)) continue;
      const id = asString(item.id).trim();
      const name = asString(item.name).trim();
      if (!id || !name || seenCategoryIds.has(id)) continue;
      seenCategoryIds.add(id);
      const node: CategoryNode = {
        id,
        name,
        createdAt: asString(item.createdAt, new Date().toISOString()),
        updatedAt: asString(item.updatedAt, asString(item.createdAt, new Date().toISOString())),
      };
      if (typeof item.color === 'string' && item.color.trim()) node.color = item.color.trim();
      if (typeof item.description === 'string' && item.description.trim()) {
        node.description = item.description.trim();
      }
      categories.push(node);
    }
  }

  const categoryIds = new Set(categories.map((c) => c.id));
  const edges: CategoryEdge[] = [];
  const seen = new Set<string>();
  if (Array.isArray(raw.edges)) {
    for (const item of raw.edges) {
      if (!isRecord(item)) continue;
      const source = asString(item.source).trim();
      const target = asString(item.target).trim();
      const targetType = item.targetType === 'category' ? 'category' : 'file';
      if (!source || !target || !categoryIds.has(source)) continue;
      if (targetType === 'category' && (!categoryIds.has(target) || target === source)) continue;
      if (targetType === 'file' && target === source) continue;
      const key = `${source}|${targetType}|${target}`;
      if (seen.has(key)) continue;
      seen.add(key);
      edges.push({
        id: asString(item.id) || `edge_${key}`,
        source,
        target,
        targetType,
      });
    }
  }

  return {
    version: CATEGORY_GRAPH_VERSION,
    revision: typeof raw.revision === 'number' && Number.isFinite(raw.revision) ? raw.revision : 0,
    updatedAt: asString(raw.updatedAt, new Date().toISOString()),
    categories,
    edges,
  };
}

function normalizeOutlineTab(raw: unknown): OutlineTab | null {
  if (!isRecord(raw)) return null;
  const title = asString(raw.title, 'Tab');
  const headings: OutlineHeading[] = [];
  if (Array.isArray(raw.headings)) {
    for (const h of raw.headings) {
      if (!isRecord(h)) continue;
      const level = Number(h.level);
      const text = asString(h.text).trim();
      if (!text) continue;
      if (level < 1 || level > 6) continue;
      headings.push({
        level: Math.trunc(level) as OutlineHeading['level'],
        text,
        blockIndex:
          typeof h.blockIndex === 'number' && Number.isFinite(h.blockIndex)
            ? h.blockIndex
            : headings.length,
      });
    }
  }
  const tab: OutlineTab = { title, headings };
  if (typeof raw.tabId === 'string' && raw.tabId) tab.tabId = raw.tabId;
  if (typeof raw.nestingLevel === 'number') tab.nestingLevel = raw.nestingLevel;
  return tab;
}

export function normalizeIndex(raw: unknown): CategoryFileIndex {
  if (!isRecord(raw)) return createEmptyIndex();
  const files: Record<string, FileIndexEntry> = {};
  const rawFiles = isRecord(raw.files) ? raw.files : {};
  for (const [fileId, item] of Object.entries(rawFiles)) {
    if (!isRecord(item)) continue;
    const id = asString(item.fileId, fileId);
    if (!id) continue;
    const kindRaw = asString(item.kind, 'file');
    const kind: DriveKind =
      kindRaw === 'doc' || kindRaw === 'sheet' || kindRaw === 'folder'
        ? kindRaw
        : 'file';
    const tabs: OutlineTab[] = [];
    if (Array.isArray(item.tabs)) {
      for (const t of item.tabs) {
        const parsed = normalizeOutlineTab(t);
        if (parsed) tabs.push(parsed);
      }
    }
    const entry: FileIndexEntry = {
      fileId: id,
      name: asString(item.name, 'Untitled'),
      kind,
      mimeType: asString(item.mimeType),
      tabs,
    };
    if (typeof item.modifiedTime === 'string') entry.modifiedTime = item.modifiedTime;
    if (typeof item.webViewLink === 'string') entry.webViewLink = item.webViewLink;
    if (item.missing === true) entry.missing = true;
    if (typeof item.outlineSyncedAt === 'string') entry.outlineSyncedAt = item.outlineSyncedAt;
    if (typeof item.outlineError === 'string') entry.outlineError = item.outlineError;
    files[id] = entry;
  }
  return {
    version: CATEGORY_INDEX_VERSION,
    updatedAt: asString(raw.updatedAt, new Date().toISOString()),
    files,
  };
}

export function categoryParentIds(graph: CategoryGraph, categoryId: string): string[] {
  return graph.edges
    .filter((e) => e.targetType === 'category' && e.target === categoryId)
    .map((e) => e.source);
}

export function categoryChildIds(graph: CategoryGraph, categoryId: string): string[] {
  return graph.edges
    .filter((e) => e.targetType === 'category' && e.source === categoryId)
    .map((e) => e.target);
}

export function fileCategoryIds(graph: CategoryGraph, fileId: string): string[] {
  return graph.edges
    .filter((e) => e.targetType === 'file' && e.target === fileId)
    .map((e) => e.source);
}

export function referencedFileIds(graph: CategoryGraph): string[] {
  const ids = new Set<string>();
  for (const edge of graph.edges) {
    if (edge.targetType === 'file') ids.add(edge.target);
  }
  return [...ids];
}

/** Returns true if adding source -> target would introduce a cycle (or is a self-loop). */
export function wouldCreateCategoryCycle(
  edges: CategoryEdge[],
  source: string,
  target: string,
): boolean {
  if (source === target) return true;
  // Adding source -> target creates a cycle when target can already reach source.
  const adjacency = new Map<string, string[]>();
  for (const edge of edges) {
    if (edge.targetType !== 'category') continue;
    const list = adjacency.get(edge.source);
    if (list) list.push(edge.target);
    else adjacency.set(edge.source, [edge.target]);
  }
  const stack = [target];
  const visited = new Set<string>();
  while (stack.length > 0) {
    const current = stack.pop()!;
    if (current === source) return true;
    if (visited.has(current)) continue;
    visited.add(current);
    for (const next of adjacency.get(current) ?? []) stack.push(next);
  }
  return false;
}

export function extractDocOutline(compact: CompactDoc): OutlineTab[] {
  return compact.tabs.map((tab) => {
    const headings: OutlineHeading[] = [];
    tab.blocks.forEach((block, index) => {
      if (block.type !== 'heading') return;
      const text = block.spans
        .map((span) => span.text)
        .join('')
        .replace(/\s+/g, ' ')
        .trim();
      if (!text) return;
      headings.push({ level: block.level, text, blockIndex: index });
    });
    const outline: OutlineTab = { title: tab.title || 'Tab', headings };
    if (tab.tabId) outline.tabId = tab.tabId;
    if (typeof tab.nestingLevel === 'number') outline.nestingLevel = tab.nestingLevel;
    return outline;
  });
}

export function indexEntryFromDriveItem(item: DriveItem): FileIndexEntry {
  const entry: FileIndexEntry = {
    fileId: item.id,
    name: item.name,
    kind: item.kind,
    mimeType: item.mimeType,
    tabs: [],
  };
  if (item.modifiedTime) entry.modifiedTime = item.modifiedTime;
  if (item.webViewLink) entry.webViewLink = item.webViewLink;
  return entry;
}

export function indexEntryFromInput(input: AssignFileInput): FileIndexEntry {
  const entry: FileIndexEntry = {
    fileId: input.id,
    name: input.name,
    kind: input.kind,
    mimeType: input.mimeType,
    tabs: [],
  };
  if (input.modifiedTime) entry.modifiedTime = input.modifiedTime;
  if (input.webViewLink) entry.webViewLink = input.webViewLink;
  return entry;
}

/** Heading-1 items only, the outline level shown on doc leaf nodes. */
export function h1Headings(tab: OutlineTab): OutlineHeading[] {
  return tab.headings.filter((h) => h.level === 1);
}
