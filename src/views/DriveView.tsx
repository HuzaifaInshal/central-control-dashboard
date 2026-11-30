import { ExternalLink, Pencil, Plus, RefreshCw, Trash2 } from 'lucide-preact';
import { useEffect, useState } from 'preact/hooks';
import type { DriveItem, DriveListResponse } from '../../shared/types.js';
import { KindIcon } from '../components/Icons.js';
import { api, formatBytes } from '../lib/api.js';
import { readCache, writeCache } from '../lib/cache.js';

interface Props {
  onOpenFile: (item: DriveItem) => void;
  onRequestNew: (folderId: string, folderName: string) => void;
  globalSearch: string;
  onGlobalSearchChange: (val: string) => void;
  refreshTick: number;
}

type FilterMode = 'all' | 'workspace' | 'folders' | 'media' | 'other';

const fetchedThisSession = new Set<string>();

function friendlyMime(item: DriveItem): string {
  if (item.kind === 'folder') return 'Folder';
  if (item.kind === 'doc') return 'Google Doc';
  if (item.kind === 'sheet') return 'Google Sheet';
  const m = item.mimeType;
  if (m === 'application/vnd.google-apps.presentation') return 'Slides';
  if (m === 'application/vnd.google-apps.form') return 'Form';
  if (m === 'application/pdf' || /\.pdf$/i.test(item.name)) return 'PDF';
  if (m.startsWith('image/') || /\.(png|jpe?g|gif|webp|svg|avif)$/i.test(item.name)) return 'Image';
  if (m.startsWith('video/')) return 'Video';
  if (m.startsWith('audio/')) return 'Audio';
  if (m.startsWith('text/') || m === 'application/json') return 'Text';
  return 'File';
}

function isMediaOrText(item: DriveItem): boolean {
  if (item.mimeType === 'application/pdf' || item.mimeType.startsWith('image/')) return true;
  if (
    item.mimeType.startsWith('text/') ||
    item.mimeType === 'application/json' ||
    item.mimeType === 'application/xml'
  ) {
    return true;
  }
  return /\.(pdf|png|jpe?g|gif|webp|svg|avif|txt|md|csv|json|xml|yaml|yml|log|ts|tsx|js|py|html|css)$/i.test(
    item.name,
  );
}

function formatDate(iso: string): string {
  if (!iso) return '—';
  return iso.slice(0, 10);
}

export function DriveView({
  onOpenFile,
  onRequestNew,
  globalSearch,
  onGlobalSearchChange,
  refreshTick,
}: Props) {
  const [folderId, setFolderId] = useState('root');
  const [filterMode, setFilterMode] = useState<FilterMode>('all');
  const [data, setData] = useState<DriveListResponse | null>(null);
  const [fromCache, setFromCache] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [selected, setSelected] = useState<DriveItem | null>(null);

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
    void loadFolder(folderId, globalSearch, refreshTick > 0);
  }, [folderId, globalSearch, refreshTick]);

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

  function openItem(item: DriveItem) {
    if (item.kind === 'folder') {
      onGlobalSearchChange('');
      setFolderId(item.id);
    } else if (item.kind === 'doc' || item.kind === 'sheet' || isMediaOrText(item)) {
      onOpenFile(item);
    } else if (item.webViewLink) {
      window.open(item.webViewLink, '_blank', 'noopener,noreferrer');
    }
  }

  const currentFolderName =
    data?.breadcrumbs?.[data.breadcrumbs.length - 1]?.name ?? 'My Drive';
  const allItems = data?.items ?? [];
  const quickFolders = allItems.filter((i) => i.kind === 'folder').slice(0, 3);
  const visibleItems = allItems.filter((item) => {
    if (filterMode === 'all') return true;
    if (filterMode === 'folders') return item.kind === 'folder';
    if (filterMode === 'workspace') return item.kind === 'doc' || item.kind === 'sheet';
    if (filterMode === 'media') {
      return (
        item.mimeType === 'application/pdf' ||
        item.mimeType.startsWith('image/') ||
        /\.(pdf|png|jpe?g|gif|webp|svg|avif)$/i.test(item.name)
      );
    }
    return item.kind === 'file';
  });

  return (
    <div class="drive-grid">
      <div class="drive-main">
        {/* Header Breadcrumbs & Actions */}
        <div class="row" style={{ justifyContent: 'space-between' }}>
          <div class="row privacy-surface" style={{ gap: '4px', flexWrap: 'wrap' }}>
            {(data?.breadcrumbs ?? [{ id: 'root', name: 'My Drive' }]).map((b, idx, arr) => (
              <span key={b.id} class="row" style={{ gap: '4px' }}>
                {idx > 0 && <span class="muted">/</span>}
                <button
                  type="button"
                  class="ghost privacy-mask"
                  style={{
                    padding: '2px 8px',
                    minHeight: '28px',
                    fontWeight: idx === arr.length - 1 ? 700 : 500,
                  }}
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
              class="primary mobile-only"
              onClick={() => onRequestNew(folderId, currentFolderName)}
            >
              <Plus size={14} /> New
            </button>
            <button
              type="button"
              onClick={() => void loadFolder(folderId, globalSearch, true)}
              disabled={loading}
            >
              <RefreshCw size={14} /> {loading ? 'Syncing...' : 'Sync'}
            </button>
          </div>
        </div>

        {/* Filter Pills */}
        <div class="row" style={{ gap: '6px' }}>
          {(
            [
              ['all', 'All Files'],
              ['workspace', 'Docs & Sheets'],
              ['media', 'PDF & Images'],
              ['folders', 'Folders'],
              ['other', 'Other'],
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

        {/* Quick Folders Row */}
        {!globalSearch && filterMode === 'all' && quickFolders.length > 0 && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
            <div class="muted" style={{ fontWeight: 600 }}>
              Quick Folders
            </div>
            <div class="pinned-row">
              {quickFolders.map((folder) => (
                <div
                  key={folder.id}
                  class="pinned-card privacy-row"
                  onClick={() => openItem(folder)}
                >
                  <KindIcon kind="folder" size={18} />
                  <span class="item-title privacy-mask" style={{ fontSize: '13px' }}>
                    {folder.name}
                  </span>
                </div>
              ))}
            </div>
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
              fontSize: '11.5px',
              fontWeight: 600,
              color: 'var(--muted)',
              padding: '8px 14px',
            }}
          >
            <div class="grow">Name</div>
            <div class="file-meta-col">Type</div>
            <div class="file-meta-col">Modified</div>
            <div class="file-meta-col" style={{ width: '74px' }}>
              Size
            </div>
            <div style={{ width: '104px', textAlign: 'right' }}>Actions</div>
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
                class={`file-row privacy-row${isSel ? ' selected' : ''}`}
                onClick={() => {
                  setSelected(item);
                  if (item.kind === 'folder' || window.innerWidth < 1160) {
                    openItem(item);
                  }
                }}
                onDblClick={() => openItem(item)}
              >
                <KindIcon kind={item.kind} mimeType={item.mimeType} name={item.name} size={18} />
                <div class="grow" style={{ minWidth: 0 }}>
                  <div class="item-title privacy-mask">{item.name}</div>
                  <div class="muted privacy-mask" style={{ fontSize: '11px' }}>
                    {friendlyMime(item)}
                    {item.sizeBytes ? ` · ${formatBytes(item.sizeBytes)}` : ''}
                  </div>
                </div>
                <div class="file-meta-col privacy-mask">{friendlyMime(item)}</div>
                <div class="file-meta-col privacy-mask">{formatDate(item.modifiedTime)}</div>
                <div class="file-meta-col privacy-mask" style={{ width: '74px' }}>
                  {item.sizeBytes ? formatBytes(item.sizeBytes) : '—'}
                </div>
                <div
                  class="row"
                  style={{ gap: '4px', flexShrink: 0, width: '104px', justifyContent: 'flex-end' }}
                  onClick={(e) => e.stopPropagation()}
                >
                  <button
                    type="button"
                    class="icon-btn"
                    onClick={() => openItem(item)}
                    title="Open"
                  >
                    <ExternalLink size={13} />
                  </button>
                  <button
                    type="button"
                    class="icon-btn"
                    onClick={() => void handleRename(item)}
                    title="Rename"
                  >
                    <Pencil size={13} />
                  </button>
                  <button
                    type="button"
                    class="icon-btn danger"
                    onClick={() => void handleTrash(item)}
                    title="Move to Trash"
                  >
                    <Trash2 size={13} />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Right Details Inspector */}
      <aside class="inspector-pane privacy-surface" aria-label="File Details">
        <div
          style={{
            fontWeight: 700,
            fontSize: '13.5px',
            borderBottom: '1px solid var(--border)',
            paddingBottom: '10px',
          }}
        >
          Details
        </div>

        {!selected ? (
          <div class="muted">Select a file or folder to inspect details and open it.</div>
        ) : (
          <>
            <div
              style={{
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                gap: '8px',
                padding: '14px 10px',
                background: 'var(--surface-2)',
                borderRadius: '10px',
                border: '1px solid var(--border)',
                textAlign: 'center',
              }}
            >
              <KindIcon
                kind={selected.kind}
                mimeType={selected.mimeType}
                name={selected.name}
                size={34}
              />
              <div class="privacy-mask" style={{ fontWeight: 700, wordBreak: 'break-word' }}>
                {selected.name}
              </div>
              <div class="muted privacy-mask">Modified {formatDate(selected.modifiedTime)}</div>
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
                <strong class="privacy-mask">{friendlyMime(selected)}</strong>
              </div>
              <div class="row" style={{ justifyContent: 'space-between' }}>
                <span class="muted">Size</span>
                <strong class="privacy-mask">
                  {selected.sizeBytes ? formatBytes(selected.sizeBytes) : 'Workspace File'}
                </strong>
              </div>
              <div class="row" style={{ justifyContent: 'space-between' }}>
                <span class="muted">Modified</span>
                <strong class="privacy-mask">{formatDate(selected.modifiedTime)}</strong>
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
                    : isMediaOrText(selected)
                      ? 'Open Viewer'
                      : 'Open in Google Drive ↗'}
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
