import type {
  CategoriesAction,
  CategoriesResponse,
  CategorizerState,
  OutlineRefreshResponse,
} from '../../shared/categories.js';
import type {
  CompactDoc,
  CompactSheet,
  DocBlock,
  DriveItem,
  DriveKind,
  DriveListResponse,
  SheetCellEdit,
  SheetStyleEdit,
  SheetTabInfo,
} from '../../shared/types.js';

export type CategoriesActionRequest = CategoriesAction & { expectedRevision?: number };

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb.toFixed(1)} KB`;
  return `${(kb / 1024).toFixed(2)} MB`;
}

async function apiFetch<T>(url: string, init?: RequestInit): Promise<T> {
  const bodyStr = typeof init?.body === 'string' ? init.body : '';

  const res = await fetch(url, {
    ...init,
    credentials: 'same-origin',
    headers: {
      ...(bodyStr ? { 'Content-Type': 'application/json' } : {}),
      ...(init?.headers ?? {}),
    },
  });

  const text = await res.text();

  let parsed: unknown = null;
  try {
    parsed = text ? JSON.parse(text) : {};
  } catch {
    throw new Error(`Invalid JSON response (${res.status})`);
  }

  if (!res.ok) {
    const errMsg =
      (parsed as { error?: string } | null)?.error ?? `Request failed (${res.status})`;
    throw new Error(errMsg);
  }

  return parsed as T;
}

export const api = {
  me: () => apiFetch<{ authenticated: boolean; email?: string | null }>('/api/auth/me'),
  logout: () => apiFetch<{ ok: boolean }>('/api/auth/logout', { method: 'POST' }),

  listDrive: (folderId = 'root', q = '') => {
    const params = new URLSearchParams();
    if (q.trim()) params.set('q', q.trim());
    else params.set('folderId', folderId);
    return apiFetch<DriveListResponse>(`/api/drive?${params.toString()}`);
  },

  createDriveItem: (name: string, kind: DriveKind, parentId: string) =>
    apiFetch<{ item: DriveItem }>('/api/drive', {
      method: 'POST',
      body: JSON.stringify({ name, kind, parentId }),
    }),

  renameDriveItem: (id: string, name: string) =>
    apiFetch<{ item: DriveItem }>(`/api/drive/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify({ name }),
    }),

  trashDriveItem: (id: string) =>
    apiFetch<{ ok: boolean }>(`/api/drive/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),

  previewDriveFile: (id: string) =>
    apiFetch<{ id: string; name: string; mimeType: string; sizeBytes: number; content: string }>(
      `/api/drive/${encodeURIComponent(id)}`,
    ),

  fetchDriveBlob: async (id: string): Promise<{ blob: Blob; contentType: string }> => {
    const res = await fetch(`/api/drive/${encodeURIComponent(id)}?raw=1`, {
      credentials: 'same-origin',
    });
    if (!res.ok) {
      let msg = `Failed to load file (${res.status})`;
      try {
        const j = (await res.json()) as { error?: string };
        if (j.error) msg = j.error;
      } catch {
        // ignore
      }
      throw new Error(msg);
    }
    const blob = await res.blob();
    return {
      blob,
      contentType: res.headers.get('content-type') || blob.type || 'application/octet-stream',
    };
  },

  readDoc: (id: string) => apiFetch<CompactDoc>(`/api/docs/${encodeURIComponent(id)}`),

  saveDoc: (
    id: string,
    mode: 'replace' | 'append',
    blocks: DocBlock[],
    requiredRevisionId?: string,
    tabId?: string,
  ) =>
    apiFetch<CompactDoc>(`/api/docs/${encodeURIComponent(id)}`, {
      method: 'POST',
      body: JSON.stringify({ mode, blocks, requiredRevisionId, tabId }),
    }),

  readSheet: (id: string, sheet?: string, startRow = 1, pageSize = 100) => {
    const params = new URLSearchParams({
      startRow: String(startRow),
      pageSize: String(pageSize),
    });
    if (sheet) params.set('sheet', sheet);
    return apiFetch<CompactSheet>(`/api/sheets/${encodeURIComponent(id)}?${params.toString()}`);
  },

  updateSheetCells: (
    id: string,
    sheetTitle: string,
    edits: SheetCellEdit[],
    sheetId?: number,
    styleEdits?: SheetStyleEdit[],
  ) =>
    apiFetch<{ ok: boolean; updatedCells: number }>(
      `/api/sheets/${encodeURIComponent(id)}`,
      {
        method: 'POST',
        body: JSON.stringify({ action: 'updateCells', sheetTitle, sheetId, edits, styleEdits }),
      },
    ),

  appendSheetRow: (id: string, sheetTitle: string, values: string[]) =>
    apiFetch<{ ok: boolean }>(`/api/sheets/${encodeURIComponent(id)}`, {
      method: 'POST',
      body: JSON.stringify({ action: 'appendRow', sheetTitle, values }),
    }),

  addSheetTab: (id: string, title: string) =>
    apiFetch<{ ok: boolean; tab: SheetTabInfo }>(`/api/sheets/${encodeURIComponent(id)}`, {
      method: 'POST',
      body: JSON.stringify({ action: 'addTab', title }),
    }),

  getCategories: () => apiFetch<CategorizerState>('/api/categories'),

  categoriesAction: (payload: CategoriesActionRequest) =>
    apiFetch<CategoriesResponse>('/api/categories', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  refreshCategoryOutlines: (fileIds?: string[]) =>
    apiFetch<OutlineRefreshResponse>('/api/categories/refresh', {
      method: 'POST',
      body: JSON.stringify(fileIds && fileIds.length > 0 ? { fileIds } : {}),
    }),
};
