import { BProgress } from '@bprogress/core';
import { ChevronRight, ExternalLink, Folder, Pencil, Plus, RefreshCw, Trash2 } from 'lucide-preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import type { DriveItem, DriveListResponse } from '../../shared/types.js';
import { KindIcon } from '../components/Icons.js';
import { api, formatBytes } from '../lib/api.js';
import { formatDate, friendlyMime, isMediaOrText } from '../lib/driveItem.js';

interface Props {
  folderId: string;
  onFolderChange: (folderId: string, folderName?: string) => void;
  onOpenFile: (item: DriveItem) => void;
  onRequestNew: (folderId: string, folderName: string) => void;
  globalSearch: string;
  onGlobalSearchChange: (val: string) => void;
  refreshTick: number;
  onSelectItem: (item: DriveItem | null) => void;
}

type FilterMode = 'all' | 'workspace' | 'folders' | 'media' | 'other';

let progressConfigured = false;
function ensureProgressConfigured() {
  if (progressConfigured) return;
  BProgress.configure({
    showSpinner: false,
    trickleSpeed: 150,
    speed: 220,
    minimum: 0.08,
  });
  progressConfigured = true;
}

export function DriveView({
  folderId,
  onFolderChange,
  onOpenFile,
  onRequestNew,
  globalSearch,
  onGlobalSearchChange,
  refreshTick,
  onSelectItem,
}: Props) {
  const [filterMode, setFilterMode] = useState<FilterMode>('all');
  const [data, setData] = useState<DriveListResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [selected, setSelected] = useState<DriveItem | null>(null);
  const loadSeqRef = useRef(0);

  async function loadFolder(targetFolder: string, query: string) {
    const seq = ++loadSeqRef.current;
    ensureProgressConfigured();
    BProgress.start();
    setError('');
    setLoading(true);
    try {
      const fresh = await api.listDrive(targetFolder, query);
      if (seq !== loadSeqRef.current) return;
      setData(fresh);
      setSelected((prev) => {
        const next = fresh.items.find((i) => i.id === prev?.id) ?? fresh.items[0] ?? null;
        onSelectItem(next);
        return next;
      });
    } catch (err) {
      if (seq !== loadSeqRef.current) return;
      setError(err instanceof Error ? err.message : 'Failed to load Drive');
    } finally {
      if (seq === loadSeqRef.current) {
        setLoading(false);
        BProgress.done();
      }
    }
  }

  useEffect(() => {
    void loadFolder(folderId, globalSearch);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [folderId, globalSearch, refreshTick]);

  async function handleRename(item: DriveItem) {
    const next = window.prompt('New name:', item.name);
    if (!next || next.trim() === item.name) return;
    try {
      await api.renameDriveItem(item.id, next.trim());
      await loadFolder(folderId, globalSearch);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Rename failed');
    }
  }

  async function handleTrash(item: DriveItem) {
    if (!window.confirm(`Move "${item.name}" to Google Drive Trash?`)) return;
    try {
      await api.trashDriveItem(item.id);
      if (selected?.id === item.id) {
        setSelected(null);
        onSelectItem(null);
      }
      await loadFolder(folderId, globalSearch);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Trash failed');
    }
  }

  function openItem(item: DriveItem) {
    if (item.kind === 'folder') {
      onGlobalSearchChange('');
      onFolderChange(item.id, item.name);
    } else if (item.kind === 'doc' || item.kind === 'sheet' || isMediaOrText(item)) {
      onOpenFile(item);
    } else if (item.webViewLink) {
      window.open(item.webViewLink, '_blank', 'noopener,noreferrer');
    }
  }

  function selectItem(item: DriveItem) {
    setSelected(item);
    onSelectItem(item);
  }

  const currentFolderName =
    data?.breadcrumbs?.[data.breadcrumbs.length - 1]?.name ?? 'My Drive';
  const allItems = data?.items ?? [];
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
    <div class={`drive-view${loading ? ' is-navigating' : ''}`} aria-busy={loading}>
      <div class="view-header">
        <div class="breadcrumbs" aria-live="polite">
          <Folder size={14} class="view-header-icon" aria-hidden="true" />
          {loading && <RefreshCw size={13} class="spin crumb-loading" />}
          {(data?.breadcrumbs ?? [{ id: 'root', name: 'My Drive' }]).map((b, idx, arr) => (
            <span key={b.id} class="crumb-wrap">
              {idx > 0 && <ChevronRight size={12} class="crumb-sep" aria-hidden="true" />}
              <button
                type="button"
                class={`crumb-btn${idx === arr.length - 1 ? ' current' : ''}`}
                onClick={() => {
                  onGlobalSearchChange('');
                  onFolderChange(b.id, b.name);
                }}
                disabled={idx === arr.length - 1 && !globalSearch}
              >
                {b.name}
              </button>
            </span>
          ))}
        </div>

        <div class="view-actions">
          {globalSearch && (
            <button type="button" class="btn" onClick={() => onGlobalSearchChange('')}>
              Clear search
            </button>
          )}
          <button
            type="button"
            class="btn"
            onClick={() => void loadFolder(folderId, globalSearch)}
            disabled={loading}
          >
            <RefreshCw size={13} class={loading ? 'spin' : ''} />
            {loading ? 'Refreshing…' : 'Refresh'}
          </button>
          <button
            type="button"
            class="btn primary"
            onClick={() => onRequestNew(folderId, currentFolderName)}
          >
            <Plus size={14} /> New
          </button>
        </div>
      </div>

      <div class="drive-body">
        <div class="drive-toolbar">
          <div class="filter-pills">
            {(
              [
                ['all', 'All files'],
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
          <span class="item-count">
            {loading
              ? 'Loading…'
              : `${visibleItems.length} ${visibleItems.length === 1 ? 'item' : 'items'}`}
          </span>
        </div>

        {error && <div class="alert error">{error}</div>}

        <div class={`file-table-wrap${loading ? ' is-loading' : ''}`}>
          <div class="file-row file-header-row">
            <div class="grow">Name</div>
            <div class="file-meta-col">Type</div>
            <div class="file-meta-col">Modified</div>
            <div class="file-meta-col file-size-col">Size</div>
            <div class="file-actions-col">Actions</div>
          </div>

          {loading && !data && (
            <div class="file-row empty-row muted">Loading Drive items…</div>
          )}
          {data && visibleItems.length === 0 && (
            <div class="file-row empty-row muted">No matching files or folders here.</div>
          )}

          {visibleItems.map((item) => {
            const isSel = selected?.id === item.id;
            return (
              <div
                key={item.id}
                class={`file-row${isSel ? ' selected' : ''}`}
                onClick={() => selectItem(item)}
                onDblClick={() => openItem(item)}
              >
                <KindIcon kind={item.kind} mimeType={item.mimeType} name={item.name} size={17} />
                <div class="grow file-name-cell">
                  <div class="item-title">{item.name}</div>
                  <div class="muted file-sub">
                    {friendlyMime(item)}
                    {item.sizeBytes ? ` · ${formatBytes(item.sizeBytes)}` : ''}
                  </div>
                </div>
                <div class="file-meta-col">{friendlyMime(item)}</div>
                <div class="file-meta-col">{formatDate(item.modifiedTime)}</div>
                <div class="file-meta-col file-size-col">
                  {item.sizeBytes ? formatBytes(item.sizeBytes) : '—'}
                </div>
                <div class="file-actions-col" onClick={(e) => e.stopPropagation()}>
                  <div class="file-action-btns">
                    <button
                      type="button"
                      class="icon-btn ghost"
                      onClick={() => openItem(item)}
                      title="Open"
                      aria-label={`Open ${item.name}`}
                    >
                      <ExternalLink size={13} />
                    </button>
                    <button
                      type="button"
                      class="icon-btn ghost"
                      onClick={() => void handleRename(item)}
                      title="Rename"
                      aria-label={`Rename ${item.name}`}
                    >
                      <Pencil size={13} />
                    </button>
                    <button
                      type="button"
                      class="icon-btn ghost danger"
                      onClick={() => void handleTrash(item)}
                      title="Move to Trash"
                      aria-label={`Move ${item.name} to Trash`}
                    >
                      <Trash2 size={13} />
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
