import {
  ChevronDown,
  ChevronRight,
  ChevronsDownUp,
  FolderTree,
  Plus,
  RefreshCw,
  Search,
  X,
} from 'lucide-preact';
import { useEffect, useState } from 'preact/hooks';
import type { DriveItem } from '../../shared/types.js';
import { api } from '../lib/api.js';
import { KindIcon } from './Icons.js';

interface Props {
  refreshTick: number;
  activeFolderId: string;
  activeFileId: string | null;
  onNavigateFolder: (folderId: string, folderName: string) => void;
  onOpenFile: (item: DriveItem) => void;
  onRequestNew: () => void;
  onSelectItem: (item: DriveItem | null) => void;
  onRefresh: () => void;
}

export function FileExplorer({
  refreshTick,
  activeFolderId,
  activeFileId,
  onNavigateFolder,
  onOpenFile,
  onRequestNew,
  onSelectItem,
  onRefresh,
}: Props) {
  const [rootItems, setRootItems] = useState<DriveItem[]>([]);
  const [children, setChildren] = useState<Record<string, DriveItem[]>>({});
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const [loading, setLoading] = useState(false);
  const [loadingIds, setLoadingIds] = useState<Record<string, boolean>>({});
  const [error, setError] = useState('');
  const [filter, setFilter] = useState('');

  useEffect(() => {
    let cancelled = false;

    async function loadAll() {
      setLoading(true);
      setError('');
      try {
        const res = await api.listDrive('root', '');
        if (cancelled) return;
        setRootItems(res.items);

        const openIds = Object.keys(expanded).filter((id) => expanded[id]);
        for (const id of openIds) {
          const childRes = await api.listDrive(id, '');
          if (cancelled) return;
          setChildren((prev) => ({ ...prev, [id]: childRes.items }));
        }
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : 'Failed to load files');
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    void loadAll();
    return () => {
      cancelled = true;
    };
    // `expanded` intentionally excluded: reloading on every expand would be noisy.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [refreshTick]);

  async function loadChildren(folderId: string) {
    setLoadingIds((prev) => ({ ...prev, [folderId]: true }));
    try {
      const res = await api.listDrive(folderId, '');
      setChildren((prev) => ({ ...prev, [folderId]: res.items }));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load folder');
    } finally {
      setLoadingIds((prev) => ({ ...prev, [folderId]: false }));
    }
  }

  async function setFolderExpanded(folderId: string, next: boolean) {
    setExpanded((prev) => ({ ...prev, [folderId]: next }));
    if (next && !children[folderId]) {
      await loadChildren(folderId);
    }
  }

  function handleFolderClick(item: DriveItem) {
    onSelectItem(item);
    onNavigateFolder(item.id, item.name);
    if (!expanded[item.id]) {
      void setFolderExpanded(item.id, true);
    }
  }

  function handleFileClick(item: DriveItem) {
    onSelectItem(item);
    onOpenFile(item);
  }

  function collapseAll() {
    setExpanded({});
  }

  const q = filter.trim().toLowerCase();

  function hasMatch(item: DriveItem): boolean {
    if (!q) return true;
    if (item.name.toLowerCase().includes(q)) return true;
    if (item.kind === 'folder' && children[item.id]) {
      return (children[item.id] ?? []).some(hasMatch);
    }
    return false;
  }

  function renderItems(items: DriveItem[], depth: number) {
    return items.filter(hasMatch).map((item) => {
      const isFolder = item.kind === 'folder';
      const isOpen = Boolean(expanded[item.id]);
      const isActive = isFolder
        ? activeFolderId === item.id
        : activeFileId === item.id;

      return (
        <div key={item.id}>
          <div
            class={`tree-row${isActive ? ' active' : ''}`}
            style={{ paddingLeft: `${8 + depth * 14}px` }}
            onClick={() =>
              isFolder ? handleFolderClick(item) : handleFileClick(item)
            }
            title={item.name}
          >
            {isFolder ? (
              <button
                type="button"
                class="tree-chevron"
                aria-label={isOpen ? 'Collapse folder' : 'Expand folder'}
                onClick={(e) => {
                  e.stopPropagation();
                  void setFolderExpanded(item.id, !isOpen);
                }}
              >
                {isOpen ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
              </button>
            ) : (
              <span class="tree-chevron-spacer" />
            )}
            <KindIcon kind={item.kind} mimeType={item.mimeType} name={item.name} size={15} />
            <span class="tree-label">{item.name}</span>
          </div>

          {isFolder && isOpen && (
            <div>
              {loadingIds[item.id] && !children[item.id] && (
                <div
                  class="tree-empty tree-loading"
                  style={{ paddingLeft: `${22 + (depth + 1) * 14}px` }}
                >
                  <RefreshCw size={11} class="spin" /> Loading...
                </div>
              )}
              {children[item.id] && children[item.id].length === 0 && (
                <div
                  class="tree-empty"
                  style={{ paddingLeft: `${22 + (depth + 1) * 14}px` }}
                >
                  Empty folder
                </div>
              )}
              {children[item.id] && renderItems(children[item.id], depth + 1)}
            </div>
          )}
        </div>
      );
    });
  }

  return (
    <div class="file-explorer">
      <div class="sidebar-header">
        <div class="sidebar-tabs">
          <span class="sidebar-tab active">
            <FolderTree size={13} />
            <span>Files</span>
          </span>
        </div>
        <div class="sidebar-actions">
          <button
            type="button"
            class="icon-btn ghost"
            onClick={onRequestNew}
            title="New file or folder"
            aria-label="New file or folder"
          >
            <Plus size={15} />
          </button>
          <button
            type="button"
            class="icon-btn ghost"
            onClick={collapseAll}
            title="Collapse all folders"
            aria-label="Collapse all folders"
          >
            <ChevronsDownUp size={14} />
          </button>
          <button
            type="button"
            class="icon-btn ghost"
            onClick={onRefresh}
            title="Refresh files"
            aria-label="Refresh files"
            disabled={loading}
          >
            <RefreshCw size={14} class={loading ? 'spin' : ''} />
          </button>
        </div>
      </div>

      <div class="sidebar-search">
        <Search size={13} />
        <input
          type="text"
          placeholder="Filter files…"
          aria-label="Filter files"
          value={filter}
          onInput={(e) => setFilter((e.target as HTMLInputElement).value)}
          spellcheck={false}
          autoComplete="off"
        />
        {filter && (
          <button
            type="button"
            class="sidebar-search-clear"
            onClick={() => setFilter('')}
            aria-label="Clear file filter"
            title="Clear filter"
          >
            <X size={12} />
          </button>
        )}
      </div>

      <div class="tree-scroll">
        <div
          class={`tree-row tree-root${activeFolderId === 'root' ? ' active' : ''}`}
          onClick={() => onNavigateFolder('root', 'My Drive')}
        >
          <ChevronDown size={13} />
          <KindIcon kind="folder" size={15} />
          <span class="tree-label">My Drive</span>
          {loading && <RefreshCw size={11} class="spin tree-loading-icon" />}
        </div>

        {error && <div class="tree-error">{error}</div>}
        {loading && rootItems.length === 0 && (
          <div class="tree-loading-state">
            <RefreshCw size={12} class="spin" />
            <span>Loading Drive…</span>
          </div>
        )}
        {!loading && rootItems.length === 0 && !error && (
          <div class="tree-loading-state">No files yet</div>
        )}

        <div class="tree-children">{renderItems(rootItems, 1)}</div>
      </div>
    </div>
  );
}
