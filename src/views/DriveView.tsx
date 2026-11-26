import { useEffect, useState } from 'preact/hooks';
import type { DriveItem, DriveKind, DriveListResponse } from '../../shared/types.js';
import { KindIcon } from '../components/Icons.js';
import { api } from '../lib/api.js';
import { readCache, writeCache } from '../lib/cache.js';

interface Props {
  onOpenFile: (item: DriveItem) => void;
}

const fetchedThisSession = new Set<string>();

export function DriveView({ onOpenFile }: Props) {
  const [folderId, setFolderId] = useState('root');
  const [searchInput, setSearchInput] = useState('');
  const [activeSearch, setActiveSearch] = useState('');
  const [data, setData] = useState<DriveListResponse | null>(null);
  const [fromCache, setFromCache] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const [newName, setNewName] = useState('');
  const [newKind, setNewKind] = useState<DriveKind>('sheet');
  const [creating, setCreating] = useState(false);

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

  function formatDate(iso: string): string {
    if (!iso) return '';
    return iso.slice(0, 10);
  }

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
          placeholder="Search Drive Docs & Sheets..."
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
            onChange={(e) => setNewKind((e.target as HTMLSelectElement).value as DriveKind)}
            aria-label="New item type"
          >
            <option value="sheet">New Sheet</option>
            <option value="doc">New Doc</option>
            <option value="folder">New Folder</option>
          </select>
          <input
            class="grow"
            type="text"
            placeholder={`Create in current folder...`}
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

      {error && <div class="alert error">{error}</div>}

      <div class="card" style={{ padding: 0 }}>
        {loading && !data && <div class="list-item muted">Loading Drive items...</div>}
        {data && data.items.length === 0 && (
          <div class="list-item muted">No folders, Docs, or Sheets found here.</div>
        )}
        {data?.items.map((item) => (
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
                } else {
                  onOpenFile(item);
                }
              }}
            >
              <div class="item-title">{item.name}</div>
              <div class="muted">
                {item.kind.toUpperCase()} {item.modifiedTime ? `· ${formatDate(item.modifiedTime)}` : ''}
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
