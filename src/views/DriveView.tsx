import { useEffect, useState } from 'preact/hooks';
import type { DriveItem, DriveListResponse } from '../../shared/types.js';
import { KindIcon } from '../components/Icons.js';
import { api, formatBytes } from '../lib/api.js';
import { readCache, writeCache } from '../lib/cache.js';

interface Props {
  onOpenFile: (item: DriveItem) => void;
}

type FilterMode = 'all' | 'workspace' | 'folders' | 'other';
type CreatableKind = 'folder' | 'doc' | 'sheet';

const fetchedThisSession = new Set<string>();

function friendlyMime(item: DriveItem): string {
  if (item.kind !== 'file') return item.kind.toUpperCase();
  const m = item.mimeType;
  if (m === 'application/vnd.google-apps.presentation') return 'SLIDES';
  if (m === 'application/vnd.google-apps.form') return 'FORM';
  if (m === 'application/pdf') return 'PDF';
  if (m.startsWith('image/')) return 'IMAGE';
  if (m.startsWith('video/')) return 'VIDEO';
  if (m.startsWith('audio/')) return 'AUDIO';
  if (m.startsWith('text/') || m === 'application/json') return 'TEXT';
  return 'FILE';
}

function isLikelyTextFile(item: DriveItem): boolean {
  if (item.mimeType.startsWith('text/')) return true;
  if (
    item.mimeType === 'application/json' ||
    item.mimeType === 'application/xml' ||
    item.mimeType === 'application/javascript'
  ) {
    return true;
  }
  return /\.(txt|md|csv|json|xml|yaml|yml|log|ini|ts|tsx|js|py|html|css)$/i.test(item.name);
}

export function DriveView({ onOpenFile }: Props) {
  const [folderId, setFolderId] = useState('root');
  const [searchInput, setSearchInput] = useState('');
  const [activeSearch, setActiveSearch] = useState('');
  const [filterMode, setFilterMode] = useState<FilterMode>('all');
  const [data, setData] = useState<DriveListResponse | null>(null);
  const [fromCache, setFromCache] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const [newName, setNewName] = useState('');
  const [newKind, setNewKind] = useState<CreatableKind>('sheet');
  const [creating, setCreating] = useState(false);

  const [previewItem, setPreviewItem] = useState<DriveItem | null>(null);
  const [previewText, setPreviewText] = useState<string | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);

  async function loadFolder(targetFolder: string, query: string, forceNetwork = false) {
    setError('');
    const cacheKey = query ? `drive:search:${query}` : `drive:folder:${targetFolder}`;

    if (!forceNetwork) {
      const cached = await readCache<DriveListResponse>(cacheKey);
      if (cached) {
        setData(cached.data);
        setFromCache(true);
        if (fetchedThisSession.has(cacheKey)) {
          return;
        }
      }
    }

    setLoading(true);
    try {
      const fresh = await api.listDrive(targetFolder, query);
      setData(fresh);
      setFromCache(false);
      fetchedThisSession.add(cacheKey);
      await writeCache(cacheKey, fresh);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load Drive');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadFolder(folderId, activeSearch, false);
  }, [folderId, activeSearch]);

  async function handleCreate(e: Event) {
    e.preventDefault();
    const trimmed = newName.trim();
    if (!trimmed || activeSearch) return;
    setCreating(true);
    setError('');
    try {
      const { item } = await api.createDriveItem(trimmed, newKind, folderId);
      setNewName('');
      await loadFolder(folderId, '', true);
      if (item.kind === 'sheet' || item.kind === 'doc') {
        onOpenFile(item);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Create failed');
    } finally {
      setCreating(false);
    }
  }

  async function handleRename(item: DriveItem) {
    const next = window.prompt('New name:', item.name);
    if (!next || next.trim() === item.name) return;
    try {
      await api.renameDriveItem(item.id, next.trim());
      await loadFolder(folderId, activeSearch, true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Rename failed');
    }
  }

  async function handleTrash(item: DriveItem) {
    if (!window.confirm(`Move "${item.name}" to Google Drive Trash?`)) return;
    try {
      await api.trashDriveItem(item.id);
      await loadFolder(folderId, activeSearch, true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Trash failed');
    }
  }

  async function handleOpenOtherFile(item: DriveItem) {
    setPreviewItem(item);
    setPreviewText(null);
    setError('');

    if (!isLikelyTextFile(item)) {
      return;
    }

    setPreviewLoading(true);
    try {
      const res = await api.previewDriveFile(item.id);
      setPreviewText(res.content);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Preview unavailable');
    } finally {
      setPreviewLoading(false);
    }
  }

  function formatDate(iso: string): string {
    if (!iso) return '';
    return iso.slice(0, 10);
  }

  const visibleItems = (data?.items ?? []).filter((item) => {
    if (filterMode === 'all') return true;
    if (filterMode === 'folders') return item.kind === 'folder';
    if (filterMode === 'workspace') return item.kind === 'doc' || item.kind === 'sheet';
    return item.kind === 'file';
  });

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
      <form
        class="card row"
        onSubmit={(e) => {
          e.preventDefault();
          setActiveSearch(searchInput.trim());
        }}
      >
        <input
          class="grow"
          type="search"
          placeholder="Search all Drive files & folders..."
          value={searchInput}
          onInput={(e) => setSearchInput((e.target as HTMLInputElement).value)}
        />
        <button type="submit" class="primary" disabled={loading}>
          Search
        </button>
        {activeSearch && (
          <button
            type="button"
            onClick={() => {
              setSearchInput('');
              setActiveSearch('');
            }}
          >
            Clear
          </button>
        )}
      </form>

      {!activeSearch && (
        <form class="card row" onSubmit={handleCreate}>
          <select
            value={newKind}
            onChange={(e) => setNewKind((e.target as HTMLSelectElement).value as CreatableKind)}
            aria-label="New item type"
          >
            <option value="sheet">New Sheet</option>
            <option value="doc">New Doc</option>
            <option value="folder">New Folder</option>
          </select>
          <input
            class="grow"
            type="text"
            placeholder="Create in current folder..."
            value={newName}
            onInput={(e) => setNewName((e.target as HTMLInputElement).value)}
          />
          <button type="submit" class="success" disabled={creating || !newName.trim()}>
            {creating ? '...' : '+ Create'}
          </button>
        </form>
      )}

      <div class="card row" style={{ justifyContent: 'space-between' }}>
        <div class="breadcrumbs">
          {(data?.breadcrumbs ?? [{ id: 'root', name: 'My Drive' }]).map((b, idx, arr) => (
            <span key={b.id} class="row" style={{ gap: '4px' }}>
              {idx > 0 && <span class="muted">/</span>}
              <button
                type="button"
                class="ghost"
                style={{ padding: '2px 6px', minHeight: '28px' }}
                onClick={() => {
                  setActiveSearch('');
                  setSearchInput('');
                  setFolderId(b.id);
                }}
                disabled={idx === arr.length - 1 && !activeSearch}
              >
                {b.name}
              </button>
            </span>
          ))}
        </div>
        <div class="row">
          {fromCache && <span class="badge">Cached</span>}
          <button
            type="button"
            onClick={() => void loadFolder(folderId, activeSearch, true)}
            disabled={loading}
          >
            {loading ? 'Syncing...' : '↻ Sync'}
          </button>
        </div>
      </div>

      <div class="row" style={{ gap: '6px' }}>
        {(
          [
            ['all', 'All Files'],
            ['workspace', 'Docs & Sheets'],
            ['folders', 'Folders'],
            ['other', 'Other Files'],
          ] as const
        ).map(([mode, label]) => (
          <button
            key={mode}
            type="button"
            class={filterMode === mode ? 'primary' : ''}
            onClick={() => setFilterMode(mode)}
          >
            {label}
          </button>
        ))}
      </div>

      {previewItem && (
        <div class="card" style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
          <div class="row" style={{ justifyContent: 'space-between' }}>
            <div>
              <strong>{previewItem.name}</strong>
              <div class="muted">
                {friendlyMime(previewItem)}
                {previewItem.sizeBytes ? ` · ${formatBytes(previewItem.sizeBytes)}` : ''}
              </div>
            </div>
            <div class="row">
              {previewItem.webViewLink && (
                <a href={previewItem.webViewLink} target="_blank" rel="noopener noreferrer">
                  <button type="button" class="primary">
                    Open in Drive ↗
                  </button>
                </a>
              )}
              <button
                type="button"
                onClick={() => {
                  setPreviewItem(null);
                  setPreviewText(null);
                }}
              >
                Close
              </button>
            </div>
          </div>
          {previewLoading && <div class="muted">Loading text preview...</div>}
          {previewText !== null && (
            <pre
              style={{
                margin: 0,
                padding: '10px',
                background: 'var(--bg)',
                border: '1px solid var(--border)',
                borderRadius: '6px',
                overflowX: 'auto',
                maxHeight: '45dvh',
                fontSize: '12px',
                whiteSpace: 'pre-wrap',
              }}
            >
              {previewText}
            </pre>
          )}
          {!previewLoading && previewText === null && (
            <div class="muted">
              Binary files are not auto-downloaded to save mobile data. Use “Open in Drive ↗” to
              view or download.
            </div>
          )}
        </div>
      )}

      {error && <div class="alert error">{error}</div>}

      <div class="card" style={{ padding: 0 }}>
        {loading && !data && <div class="list-item muted">Loading Drive items...</div>}
        {data && visibleItems.length === 0 && (
          <div class="list-item muted">No matching files or folders here.</div>
        )}
        {visibleItems.map((item) => (
          <div key={item.id} class="list-item">
            <KindIcon kind={item.kind} />
            <div
              class="grow"
              style={{ cursor: 'pointer' }}
              onClick={() => {
                if (item.kind === 'folder') {
                  setActiveSearch('');
                  setSearchInput('');
                  setFolderId(item.id);
                } else if (item.kind === 'doc' || item.kind === 'sheet') {
                  onOpenFile(item);
                } else {
                  void handleOpenOtherFile(item);
                }
              }}
            >
              <div class="item-title">{item.name}</div>
              <div class="muted">
                {friendlyMime(item)}
                {item.sizeBytes ? ` · ${formatBytes(item.sizeBytes)}` : ''}
                {item.modifiedTime ? ` · ${formatDate(item.modifiedTime)}` : ''}
              </div>
            </div>
            <button type="button" onClick={() => void handleRename(item)} title="Rename">
              Rename
            </button>
            <button type="button" class="danger" onClick={() => void handleTrash(item)} title="Trash">
              Trash
            </button>
          </div>
        ))}
      </div>
    </div>
  );
}
