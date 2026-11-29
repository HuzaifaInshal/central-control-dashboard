import { useEffect, useState } from 'preact/hooks';
import type { DriveItem, DriveListResponse } from '../../shared/types.js';
import { KindIcon } from '../components/Icons.js';
import { api, formatBytes } from '../lib/api.js';
import { readCache, writeCache } from '../lib/cache.js';

interface Props {
  onOpenFile: (item: DriveItem) => void;
  globalSearch: string;
  onGlobalSearchChange: (val: string) => void;
  createOpenTick: number;
}

type FilterMode = 'all' | 'workspace' | 'folders' | 'other';
type CreatableKind = 'folder' | 'doc' | 'sheet';

const fetchedThisSession = new Set<string>();

function friendlyMime(item: DriveItem): string {
  if (item.kind !== 'file') return item.kind === 'doc' ? 'Doc' : item.kind === 'sheet' ? 'Sheet' : 'Folder';
  const m = item.mimeType;
  if (m === 'application/vnd.google-apps.presentation') return 'Slides';
  if (m === 'application/vnd.google-apps.form') return 'Form';
  if (m === 'application/pdf') return 'PDF';
  if (m.startsWith('image/')) return 'Image';
  if (m.startsWith('video/')) return 'Video';
  if (m.startsWith('audio/')) return 'Audio';
  if (m.startsWith('text/') || m === 'application/json') return 'Text';
  return 'File';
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

function formatDate(iso: string): string {
  if (!iso) return '—';
  return iso.slice(0, 10);
}

export function DriveView({
  onOpenFile,
  globalSearch,
  onGlobalSearchChange,
  createOpenTick,
}: Props) {
  const [folderId, setFolderId] = useState('root');
  const [filterMode, setFilterMode] = useState<FilterMode>('all');
  const [data, setData] = useState<DriveListResponse | null>(null);
  const [fromCache, setFromCache] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const [selected, setSelected] = useState<DriveItem | null>(null);
  const [showCreateBar, setShowCreateBar] = useState(false);
  const [newName, setNewName] = useState('');
  const [newKind, setNewKind] = useState<CreatableKind>('sheet');
  const [creating, setCreating] = useState(false);

  const [previewItem, setPreviewItem] = useState<DriveItem | null>(null);
  const [previewText, setPreviewText] = useState<string | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);

  useEffect(() => {
    if (createOpenTick > 0) {
      setShowCreateBar((v) => !v);
    }
  }, [createOpenTick]);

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
      if (fresh.items.length > 0) {
        setSelected((prev) => fresh.items.find((i) => i.id === prev?.id) ?? fresh.items[0]);
      } else {
        setSelected(null);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load Drive');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadFolder(folderId, globalSearch, false);
  }, [folderId, globalSearch]);

  async function handleCreate(e: Event) {
    e.preventDefault();
    const trimmed = newName.trim();
    if (!trimmed || globalSearch) return;
    setCreating(true);
    setError('');
    try {
      const { item } = await api.createDriveItem(trimmed, newKind, folderId);
      setNewName('');
      setShowCreateBar(false);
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
      await loadFolder(folderId, globalSearch, true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Rename failed');
    }
  }

  async function handleTrash(item: DriveItem) {
    if (!window.confirm(`Move "${item.name}" to Google Drive Trash?`)) return;
    try {
      await api.trashDriveItem(item.id);
      if (selected?.id === item.id) setSelected(null);
      await loadFolder(folderId, globalSearch, true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Trash failed');
    }
  }

  async function openOtherFile(item: DriveItem) {
    setPreviewItem(item);
    setPreviewText(null);
    setError('');
    if (!isLikelyTextFile(item)) return;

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

  function openItem(item: DriveItem) {
    if (item.kind === 'folder') {
      onGlobalSearchChange('');
      setFolderId(item.id);
    } else if (item.kind === 'doc' || item.kind === 'sheet') {
      onOpenFile(item);
    } else {
      void openOtherFile(item);
    }
  }

  const allItems = data?.items ?? [];
  const quickFolders = allItems.filter((i) => i.kind === 'folder').slice(0, 3);
  const visibleItems = allItems.filter((item) => {
    if (filterMode === 'all') return true;
    if (filterMode === 'folders') return item.kind === 'folder';
    if (filterMode === 'workspace') return item.kind === 'doc' || item.kind === 'sheet';
    return item.kind === 'file';
  });

  return (
    <div class="drive-grid">
      <div class="drive-main">
        {/* Mobile search + create bar */}
        <div class="row" style={{ justifyContent: 'space-between' }}>
          <div class="breadcrumbs">
            {(data?.breadcrumbs ?? [{ id: 'root', name: 'My Drive' }]).map((b, idx, arr) => (
              <span key={b.id} class="row" style={{ gap: '4px' }}>
                {idx > 0 && <span class="muted">/</span>}
                <button
                  type="button"
                  class="ghost"
                  style={{ padding: '2px 8px', minHeight: '30px', fontWeight: idx === arr.length - 1 ? 700 : 500 }}
                  onClick={() => {
                    onGlobalSearchChange('');
                    setFolderId(b.id);
                  }}
                  disabled={idx === arr.length - 1 && !globalSearch}
                >
                  {b.name}
                </button>
              </span>
            ))}
          </div>
          <div class="row">
            {fromCache && <span class="badge blue">Cached</span>}
            {globalSearch && (
              <button type="button" onClick={() => onGlobalSearchChange('')}>
                Clear Search
              </button>
            )}
            <button
              type="button"
              onClick={() => void loadFolder(folderId, globalSearch, true)}
              disabled={loading}
            >
              {loading ? 'Syncing...' : '↻ Sync'}
            </button>
          </div>
        </div>

        {/* Mobile inline search */}
        <form
          class="card row mobile-only"
          onSubmit={(e) => {
            e.preventDefault();
          }}
        >
          <input
            class="grow"
            type="search"
            placeholder="Search all Drive files..."
            value={globalSearch}
            onInput={(e) => onGlobalSearchChange((e.target as HTMLInputElement).value)}
          />
          <button
            type="button"
            class="primary"
            onClick={() => setShowCreateBar((v) => !v)}
          >
            + New
          </button>
        </form>

        {/* Create Drawer */}
        {showCreateBar && !globalSearch && (
          <form class="card row" onSubmit={handleCreate}>
            <select
              value={newKind}
              onChange={(e) => setNewKind((e.target as HTMLSelectElement).value as CreatableKind)}
              aria-label="New item type"
            >
              <option value="sheet">Google Sheet</option>
              <option value="doc">Google Doc</option>
              <option value="folder">Folder</option>
            </select>
            <input
              class="grow"
              type="text"
              placeholder="Name in current folder..."
              value={newName}
              onInput={(e) => setNewName((e.target as HTMLInputElement).value)}
            />
            <button type="submit" class="primary" disabled={creating || !newName.trim()}>
              {creating ? 'Creating...' : 'Create'}
            </button>
            <button type="button" onClick={() => setShowCreateBar(false)}>
              Cancel
            </button>
          </form>
        )}

        {/* Filter Pills */}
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
              class={`pill${filterMode === mode ? ' active' : ''}`}
              onClick={() => setFilterMode(mode)}
            >
              {label}
            </button>
          ))}
        </div>

        {/* Pinned / Quick Folders */}
        {!globalSearch && filterMode === 'all' && quickFolders.length > 0 && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
            <div style={{ fontWeight: 600, fontSize: '13px', color: 'var(--muted)' }}>
              Quick Folders
            </div>
            <div class="pinned-row">
              {quickFolders.map((folder) => (
                <div
                  key={folder.id}
                  class="pinned-card"
                  onClick={() => openItem(folder)}
                >
                  <KindIcon kind="folder" />
                  <span class="item-title" style={{ fontSize: '13px' }}>
                    {folder.name}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Text Preview Card */}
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
                  padding: '12px',
                  background: 'var(--surface-2)',
                  border: '1px solid var(--border)',
                  borderRadius: '8px',
                  overflowX: 'auto',
                  maxHeight: '42dvh',
                  fontSize: '12px',
                  whiteSpace: 'pre-wrap',
                }}
              >
                {previewText}
              </pre>
            )}
            {!previewLoading && previewText === null && (
              <div class="alert info">
                Binary files are not auto-downloaded to save mobile data. Use “Open in Drive ↗” to
                view or download.
              </div>
            )}
          </div>
        )}

        {error && <div class="alert error">{error}</div>}

        {/* File Table */}
        <div class="file-table-wrap">
          <div
            class="file-row"
            style={{
              background: 'var(--surface-2)',
              cursor: 'default',
              fontSize: '12px',
              fontWeight: 600,
              color: 'var(--muted)',
              padding: '8px 14px',
            }}
          >
            <div class="grow">Name</div>
            <div class="file-meta-col">Type</div>
            <div class="file-meta-col">Last Modified</div>
            <div class="file-meta-col" style={{ width: '74px' }}>Size</div>
            <div style={{ width: '132px', textAlign: 'right' }}>Actions</div>
          </div>

          {loading && !data && <div class="file-row muted">Loading Drive items...</div>}
          {data && visibleItems.length === 0 && (
            <div class="file-row muted">No matching files or folders here.</div>
          )}

          {visibleItems.map((item) => {
            const isSel = selected?.id === item.id;
            return (
              <div
                key={item.id}
                class={`file-row${isSel ? ' selected' : ''}`}
                onClick={() => {
                  setSelected(item);
                  if (item.kind === 'folder' || window.innerWidth < 1140) {
                    openItem(item);
                  }
                }}
                onDblClick={() => openItem(item)}
              >
                <KindIcon kind={item.kind} mimeType={item.mimeType} />
                <div class="grow" style={{ minWidth: 0 }}>
                  <div class="item-title">{item.name}</div>
                  <div class="muted" style={{ fontSize: '11px' }}>
                    {friendlyMime(item)}
                    {item.sizeBytes ? ` · ${formatBytes(item.sizeBytes)}` : ''}
                  </div>
                </div>
                <div class="file-meta-col">{friendlyMime(item)}</div>
                <div class="file-meta-col">{formatDate(item.modifiedTime)}</div>
                <div class="file-meta-col" style={{ width: '74px' }}>
                  {item.sizeBytes ? formatBytes(item.sizeBytes) : '—'}
                </div>
                <div
                  class="row"
                  style={{ gap: '4px', flexShrink: 0 }}
                  onClick={(e) => e.stopPropagation()}
                >
                  <button
                    type="button"
                    style={{ padding: '4px 8px', minHeight: '30px', fontSize: '12px' }}
                    onClick={() => openItem(item)}
                  >
                    Open
                  </button>
                  <button
                    type="button"
                    style={{ padding: '4px 8px', minHeight: '30px', fontSize: '12px' }}
                    onClick={() => void handleRename(item)}
                    title="Rename"
                  >
                    Rename
                  </button>
                  <button
                    type="button"
                    class="danger"
                    style={{ padding: '4px 8px', minHeight: '30px', fontSize: '12px' }}
                    onClick={() => void handleTrash(item)}
                    title="Move to Trash"
                  >
                    Trash
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Right Details Inspector (Desktop >= 1140px) */}
      <aside class="inspector-pane" aria-label="File Details">
        <div style={{ fontWeight: 700, fontSize: '14px', borderBottom: '1px solid var(--border)', paddingBottom: '10px' }}>
          Details
        </div>

        {!selected ? (
          <div class="muted">Select a file or folder to inspect its metadata and quick actions.</div>
        ) : (
          <>
            <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '8px', padding: '12px 8px', background: 'var(--surface-2)', borderRadius: '10px', border: '1px solid var(--border)', textAlign: 'center' }}>
              <div style={{ transform: 'scale(1.6)', margin: '6px 0' }}>
                <KindIcon kind={selected.kind} mimeType={selected.mimeType} />
              </div>
              <div style={{ fontWeight: 700, wordBreak: 'break-word' }}>{selected.name}</div>
              <div class="muted">Modified {formatDate(selected.modifiedTime)}</div>
              <div class="row" style={{ justifyContent: 'center', gap: '4px' }}>
                <span class="badge blue">{friendlyMime(selected)}</span>
                {(selected.kind === 'doc' || selected.kind === 'sheet') && (
                  <span class="badge green">Editable</span>
                )}
              </div>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', fontSize: '12px' }}>
              <div class="row" style={{ justifyContent: 'space-between' }}>
                <span class="muted">Type</span>
                <strong>{friendlyMime(selected)}</strong>
              </div>
              <div class="row" style={{ justifyContent: 'space-between' }}>
                <span class="muted">Size</span>
                <strong>{selected.sizeBytes ? formatBytes(selected.sizeBytes) : 'Workspace File'}</strong>
              </div>
              <div class="row" style={{ justifyContent: 'space-between' }}>
                <span class="muted">Modified</span>
                <strong>{formatDate(selected.modifiedTime)}</strong>
              </div>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
              <button
                type="button"
                class="primary"
                style={{ width: '100%' }}
                onClick={() => openItem(selected)}
              >
                {selected.kind === 'folder'
                  ? 'Open Folder'
                  : selected.kind === 'doc' || selected.kind === 'sheet'
                    ? 'Open & Edit'
                    : isLikelyTextFile(selected)
                      ? 'Preview Text'
                      : 'View File Info'}
              </button>
              {selected.webViewLink && (
                <a href={selected.webViewLink} target="_blank" rel="noopener noreferrer">
                  <button type="button" style={{ width: '100%' }}>
                    Open Native ↗
                  </button>
                </a>
              )}
              <div class="row">
                <button type="button" class="grow" onClick={() => void handleRename(selected)}>
                  Rename
                </button>
                <button type="button" class="danger grow" onClick={() => void handleTrash(selected)}>
                  Trash
                </button>
              </div>
            </div>
          </>
        )}
      </aside>
    </div>
  );
}
