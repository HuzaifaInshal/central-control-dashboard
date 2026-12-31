import {
  AlertTriangle,
  ExternalLink,
  FileText,
  FolderPlus,
  Link2,
  Pencil,
  Plus,
  RefreshCw,
  Tags,
  Trash2,
  Unlink,
  X,
} from 'lucide-preact';
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import {
  h1Headings,
  type CategoriesAction,
  type CategoriesResponse,
  type CategorizerState,
  type CategoryFileIndex,
  type CategoryGraph,
  type CategoryNode,
  type FileIndexEntry,
  type OutlineRefreshResponse,
} from '../../shared/categories.js';
import type { DriveItem } from '../../shared/types.js';
import { CategoryFlowCanvas } from '../components/CategoryFlowCanvas.js';
import {
  CategoryFolderPicker,
  CategoryFormModal,
  type CategoryFormValues,
} from '../components/CategoryModals.js';
import { KindIcon } from '../components/Icons.js';
import { api, type CategoriesActionRequest } from '../lib/api.js';

interface Props {
  onOpenFile: (item: DriveItem) => void;
}

const SYNC_BATCH_SIZE = 4;
const AUTO_SYNC_LIMIT = 24;

type ActionResult =
  | { response: CategoriesResponse; error: '' }
  | { response: null; error: string };

interface SyncInfo {
  active: boolean;
  done: number;
  total: number;
  failed: number;
}

function nodeIdForCategory(id: string): string {
  return `category:${id}`;
}

function nodeIdForFile(id: string): string {
  return `file:${id}`;
}

function categoryIdFromNodeId(nodeId: string | null): string | null {
  if (!nodeId || !nodeId.startsWith('category:')) return null;
  return nodeId.slice('category:'.length);
}

function fileIdFromNodeId(nodeId: string | null): string | null {
  if (!nodeId || !nodeId.startsWith('file:')) return null;
  return nodeId.slice('file:'.length);
}

function referencedFileIds(graph: CategoryGraph): string[] {
  const ids: string[] = [];
  const seen = new Set<string>();
  for (const edge of graph.edges) {
    if (edge.targetType !== 'file' || seen.has(edge.target)) continue;
    seen.add(edge.target);
    ids.push(edge.target);
  }
  return ids;
}

function missingDocIds(state: CategorizerState): string[] {
  return referencedFileIds(state.graph).filter((fileId) => {
    const entry = state.index.files[fileId];
    return entry?.kind === 'doc' && !entry.outlineSyncedAt && !entry.outlineError;
  });
}

function allDocIds(state: CategorizerState): string[] {
  return referencedFileIds(state.graph).filter(
    (fileId) => state.index.files[fileId]?.kind === 'doc',
  );
}

function categoryName(graph: CategoryGraph, id: string): string {
  return graph.categories.find((category) => category.id === id)?.name ?? 'Unknown category';
}

function kindLabelFor(entry?: FileIndexEntry): string {
  if (!entry) return 'File';
  if (entry.kind === 'doc') return 'Google Doc';
  if (entry.kind === 'sheet') return 'Google Sheet';
  if (entry.mimeType === 'application/pdf') return 'PDF';
  if (entry.mimeType.startsWith('image/')) return 'Image';
  return 'File';
}

function driveItemFromEntry(fileId: string, entry?: FileIndexEntry): DriveItem {
  return {
    id: fileId,
    name: entry?.name ?? 'Untitled',
    kind: entry?.kind ?? 'file',
    mimeType: entry?.mimeType ?? '',
    modifiedTime: entry?.modifiedTime ?? '',
    webViewLink: entry?.webViewLink,
  };
}

function chunkList<T>(items: T[], size: number): T[][] {
  const chunks: T[][] = [];
  for (let index = 0; index < items.length; index += size) {
    chunks.push(items.slice(index, index + size));
  }
  return chunks;
}

export function CategoriesView({ onOpenFile }: Props) {
  const [state, setState] = useState<CategorizerState | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [actionError, setActionError] = useState('');
  const [notice, setNotice] = useState('');
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [actionBusy, setActionBusy] = useState(false);
  const [activeTabIndex, setActiveTabIndex] = useState(0);
  const [refreshingFileId, setRefreshingFileId] = useState<string | null>(null);
  const [outlineError, setOutlineError] = useState('');
  const [syncInfo, setSyncInfo] = useState<SyncInfo>({
    active: false,
    done: 0,
    total: 0,
    failed: 0,
  });

  const [parentPick, setParentPick] = useState('');
  const [childPick, setChildPick] = useState('');
  const [fileCategoryPick, setFileCategoryPick] = useState('');

  const [catModal, setCatModal] = useState<{
    mode: 'create' | 'edit';
    categoryId?: string;
    initial?: CategoryFormValues;
    busy: boolean;
    error: string;
  } | null>(null);

  const [folderPicker, setFolderPicker] = useState<{
    categoryId: string;
    categoryName: string;
    busy: boolean;
    error: string;
  } | null>(null);

  const stateRef = useRef<CategorizerState | null>(null);
  const actionBusyRef = useRef(false);
  const syncingRef = useRef(false);
  const didAutoSyncRef = useRef(false);

  function applyState(next: CategorizerState) {
    stateRef.current = next;
    setState(next);
  }

  function mergeRefreshResult(res: OutlineRefreshResponse) {
    const current = stateRef.current;
    if (!current) return;
    const files = { ...current.index.files };
    const changedIds = [...res.refreshed, ...res.errors.map((item) => item.fileId)];
    for (const fileId of changedIds) {
      const entry = res.index.files[fileId];
      if (entry) files[fileId] = entry;
    }
    applyState({
      graph: current.graph,
      index: { ...current.index, files, updatedAt: res.index.updatedAt },
    });
  }

  async function runOutlineSync(fileIds: string[]) {
    if (syncingRef.current || fileIds.length === 0) return;
    syncingRef.current = true;
    const chunks = chunkList(fileIds, SYNC_BATCH_SIZE);
    let done = 0;
    let failed = 0;
    setSyncInfo({ active: true, done: 0, total: fileIds.length, failed: 0 });

    try {
      for (const batch of chunks) {
        try {
          const res = await api.refreshCategoryOutlines(batch);
          mergeRefreshResult(res);
          failed += res.errors.length;
        } catch {
          failed += batch.length;
        }
        done += batch.length;
        setSyncInfo({ active: true, done, total: fileIds.length, failed });
      }
    } finally {
      syncingRef.current = false;
      setSyncInfo({ active: false, done, total: fileIds.length, failed });
      if (failed > 0) {
        setNotice(
          `${failed} outline${failed === 1 ? '' : 's'} could not be loaded. Select a document to retry it.`,
        );
      }
    }
  }

  async function performAction(payload: CategoriesAction): Promise<ActionResult> {
    const current = stateRef.current;
    if (!current) return { response: null, error: 'Category data is not loaded yet.' };
    if (actionBusyRef.current) {
      return { response: null, error: 'Another category action is still running.' };
    }
    actionBusyRef.current = true;
    setActionBusy(true);
    setActionError('');
    try {
      const request: CategoriesActionRequest = {
        ...payload,
        expectedRevision: current.graph.revision,
      };
      const response = await api.categoriesAction(request);
      applyState({ graph: response.graph, index: response.index });
      return { response, error: '' };
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Category update failed';
      if (message.includes('Category graph changed elsewhere')) {
        try {
          const fresh = await api.getCategories();
          applyState(fresh);
          setActionError('The category graph changed elsewhere. Reloaded the latest version.');
          return { response: null, error: 'The graph changed elsewhere and was reloaded.' };
        } catch {
          // Fall through to the original error.
        }
      }
      setActionError(message);
      return { response: null, error: message };
    } finally {
      actionBusyRef.current = false;
      setActionBusy(false);
    }
  }

  async function loadState(options?: { initial?: boolean }) {
    setError('');
    setLoading(true);
    try {
      const fresh = await api.getCategories();
      applyState(fresh);
      if (options?.initial) {
        didAutoSyncRef.current = false;
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load categories');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadState({ initial: true });
  }, []);

  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(''), 5000);
    return () => window.clearTimeout(timer);
  }, [notice]);

  useEffect(() => {
    setActiveTabIndex(0);
    setParentPick('');
    setChildPick('');
    setFileCategoryPick('');
    setOutlineError('');
  }, [selectedNodeId]);

  const missingCount = state ? missingDocIds(state).length : 0;
  const docCount = state ? allDocIds(state).length : 0;

  useEffect(() => {
    if (!state || didAutoSyncRef.current || syncingRef.current) return;
    didAutoSyncRef.current = true;
    const missing = missingDocIds(state);
    if (missing.length > 0 && missing.length <= AUTO_SYNC_LIMIT) {
      void runOutlineSync(missing);
    }
  }, [state]);

  const selectedCategoryId = categoryIdFromNodeId(selectedNodeId);
  const selectedFileId = fileIdFromNodeId(selectedNodeId);

  const selectedCategory: CategoryNode | null = useMemo(() => {
    if (!state || !selectedCategoryId) return null;
    return state.graph.categories.find((category) => category.id === selectedCategoryId) ?? null;
  }, [state, selectedCategoryId]);

  const selectedFileEntry: FileIndexEntry | undefined = useMemo(() => {
    if (!state || !selectedFileId) return undefined;
    return state.index.files[selectedFileId];
  }, [state, selectedFileId]);

  const selectedCategoryParents = useMemo(() => {
    if (!state || !selectedCategoryId) return [];
    return state.graph.edges.filter(
      (edge) => edge.targetType === 'category' && edge.target === selectedCategoryId,
    );
  }, [state, selectedCategoryId]);

  const selectedCategoryChildren = useMemo(() => {
    if (!state || !selectedCategoryId) return [];
    return state.graph.edges.filter(
      (edge) => edge.targetType === 'category' && edge.source === selectedCategoryId,
    );
  }, [state, selectedCategoryId]);

  const selectedCategoryFileEdges = useMemo(() => {
    if (!state || !selectedCategoryId) return [];
    return state.graph.edges.filter(
      (edge) => edge.targetType === 'file' && edge.source === selectedCategoryId,
    );
  }, [state, selectedCategoryId]);

  const selectedFileCategoryEdges = useMemo(() => {
    if (!state || !selectedFileId) return [];
    return state.graph.edges.filter(
      (edge) => edge.targetType === 'file' && edge.target === selectedFileId,
    );
  }, [state, selectedFileId]);

  if (loading && !state) {
    return (
      <div class="categories-view">
        <div class="view-header">
          <div class="cat-header-title">
            <Tags size={15} class="view-header-icon" />
            <span>Categories</span>
          </div>
        </div>
        <div class="cat-centered-state">
          <RefreshCw size={18} class="spin" />
          <span>Loading category map from Google Drive…</span>
        </div>
      </div>
    );
  }

  async function handleCategorySubmit(values: CategoryFormValues) {
    if (!catModal) return;
    setCatModal((modal) => (modal ? { ...modal, busy: true, error: '' } : modal));
    const result =
      catModal.mode === 'create'
        ? await performAction({
            action: 'createCategory',
            name: values.name,
            color: values.color,
            description: values.description,
          })
        : await performAction({
            action: 'updateCategory',
            id: catModal.categoryId!,
            name: values.name,
            color: values.color,
            description: values.description,
          });

    if (result.response) {
      if (catModal.mode === 'create' && result.response.category) {
        setSelectedNodeId(nodeIdForCategory(result.response.category.id));
      }
      setCatModal(null);
    } else {
      setCatModal((modal) =>
        modal ? { ...modal, busy: false, error: result.error } : modal,
      );
    }
  }

  async function handleDeleteCategory(category: CategoryNode) {
    if (
      !window.confirm(
        `Delete category “${category.name}”? Its hierarchy links and file assignments will be removed; files stay in Google Drive.`,
      )
    ) {
      return;
    }
    const result = await performAction({ action: 'deleteCategory', id: category.id });
    if (result.response) {
      if (selectedNodeId === nodeIdForCategory(category.id)) setSelectedNodeId(null);
      else if (selectedFileId && !result.response.index.files[selectedFileId]) {
        setSelectedNodeId(null);
      }
      setNotice(`Deleted category “${category.name}”.`);
    }
  }

  async function handleRemoveEdge(edgeId: string) {
    const result = await performAction({ action: 'removeCategoryEdge', edgeId });
    if (result.response) {
      if (selectedNodeId && selectedNodeId.startsWith('file:') && !result.response.graph.edges.some((e) => e.targetType === 'file' && e.target === selectedFileId)) {
        setSelectedNodeId(null);
      }
    }
  }

  async function handleAddParent() {
    if (!selectedCategoryId || !parentPick) return;
    const result = await performAction({
      action: 'addCategoryEdge',
      source: parentPick,
      target: selectedCategoryId,
    });
    if (result.response) {
      setParentPick('');
      setNotice('Updated category hierarchy.');
    }
  }

  async function handleAddChild() {
    if (!selectedCategoryId || !childPick) return;
    const result = await performAction({
      action: 'addCategoryEdge',
      source: selectedCategoryId,
      target: childPick,
    });
    if (result.response) {
      setChildPick('');
      setNotice('Updated category hierarchy.');
    }
  }

  async function handleRemoveFileAssignment(fileId: string) {
    const result = await performAction({ action: 'removeFile', fileId });
    if (result.response) {
      if (selectedNodeId === nodeIdForFile(fileId)) setSelectedNodeId(null);
    }
  }

  async function handleFileCategoryAdd(fileId: string, categoryId: string) {
    if (!state || !categoryId) return;
    const entry = state.index.files[fileId];
    const fileItem = driveItemFromEntry(fileId, entry);
    const result = await performAction({
      action: 'assignFile',
      categoryId,
      file: {
        id: fileItem.id,
        name: fileItem.name,
        kind: fileItem.kind,
        mimeType: fileItem.mimeType,
        modifiedTime: entry?.modifiedTime,
        webViewLink: entry?.webViewLink,
      },
    });
    if (result.response) {
      setFileCategoryPick('');
      setNotice(`Added file to ${categoryName(result.response.graph, categoryId)}.`);
    }
  }

  async function handleAssignFolder(folderId: string, folderName: string, recursive: boolean) {
    if (!folderPicker) return;
    setFolderPicker((picker) => (picker ? { ...picker, busy: true, error: '' } : picker));
    const result = await performAction({
      action: 'assignFolder',
      categoryId: folderPicker.categoryId,
      folderId,
      recursive,
    });
    if (!result.response) {
      setFolderPicker((picker) =>
        picker ? { ...picker, busy: false, error: result.error } : picker,
      );
      return;
    }
    const assigned = result.response.assignedCount ?? 0;
    setFolderPicker(null);
    setNotice(
      `Assigned ${assigned} file${assigned === 1 ? '' : 's'} from “${folderName}” to ${folderPicker.categoryName}.`,
    );
    const missing = missingDocIds({ graph: result.response.graph, index: result.response.index });
    if (missing.length > 0 && missing.length <= AUTO_SYNC_LIMIT) {
      void runOutlineSync(missing);
    }
  }

  async function handleAssignFile(file: DriveItem) {
    if (!folderPicker) return;
    setFolderPicker((picker) => (picker ? { ...picker, busy: true, error: '' } : picker));
    const result = await performAction({
      action: 'assignFile',
      categoryId: folderPicker.categoryId,
      file: {
        id: file.id,
        name: file.name,
        kind: file.kind,
        mimeType: file.mimeType,
        modifiedTime: file.modifiedTime,
        webViewLink: file.webViewLink,
      },
    });
    if (!result.response) {
      setFolderPicker((picker) =>
        picker ? { ...picker, busy: false, error: result.error } : picker,
      );
      return;
    }
    const categoryLabel = folderPicker.categoryName;
    setFolderPicker(null);
    setNotice(`Assigned “${file.name}” to ${categoryLabel}.`);
    const entry = result.response.index.files[file.id];
    if (
      file.kind === 'doc' &&
      entry &&
      !entry.outlineSyncedAt &&
      !entry.outlineError
    ) {
      void runOutlineSync([file.id]);
    }
  }

  async function handleRefreshOutline(fileId: string) {
    if (syncingRef.current || refreshingFileId) return;
    setRefreshingFileId(fileId);
    setOutlineError('');
    try {
      const res = await api.refreshCategoryOutlines([fileId]);
      mergeRefreshResult(res);
      if (res.errors.length > 0) setOutlineError(res.errors[0].message);
    } catch (err) {
      setOutlineError(err instanceof Error ? err.message : 'Failed to refresh outline');
    } finally {
      setRefreshingFileId(null);
    }
  }

  function handleSyncButton() {
    if (!state || syncingRef.current) return;
    const missing = missingDocIds(state);
    const ids = missing.length > 0 ? missing : allDocIds(state);
    if (ids.length === 0) {
      setNotice('No Google Docs are assigned to categories yet.');
      return;
    }
    void runOutlineSync(ids);
  }

  const graph = state?.graph;
  const index = state?.index;
  const hasCategories = (graph?.categories.length ?? 0) > 0;
  const emptyGraph = hasCategories === false;
  const referencedCount = graph ? referencedFileIds(graph).length : 0;
  const syncButtonLabel = syncInfo.active
    ? `Syncing ${syncInfo.done}/${syncInfo.total}…`
    : missingCount > 0
      ? `Sync outlines (${missingCount})`
      : 'Sync outlines';

  const availableParentCategories =
    graph && selectedCategoryId
      ? graph.categories.filter(
          (category) =>
            category.id !== selectedCategoryId &&
            !selectedCategoryParents.some((edge) => edge.source === category.id),
        )
      : [];

  const availableChildCategories =
    graph && selectedCategoryId
      ? graph.categories.filter(
          (category) =>
            category.id !== selectedCategoryId &&
            !selectedCategoryChildren.some((edge) => edge.target === category.id),
        )
      : [];

  const activeFileTabs = selectedFileEntry?.tabs ?? [];
  const activeTab =
    activeFileTabs[Math.min(activeTabIndex, Math.max(0, activeFileTabs.length - 1))];
  const activeTabH1 = activeTab ? h1Headings(activeTab) : [];

  return (
    <div class="categories-view" aria-busy={actionBusy}>
      <div class="view-header cat-header">
        <div class="cat-header-title">
          <Tags size={15} class="view-header-icon" />
          <span class="cat-header-name">Categories</span>
          <span class="cat-header-meta">
            {graph?.categories.length ?? 0} categor
            {(graph?.categories.length ?? 0) === 1 ? 'y' : 'ies'} · {referencedCount} file
            {referencedCount === 1 ? '' : 's'}
            {docCount > 0 ? ` · ${docCount} doc${docCount === 1 ? '' : 's'}` : ''}
          </span>
        </div>
        <div class="view-actions">
          <button
            type="button"
            class="btn"
            onClick={handleSyncButton}
            disabled={syncInfo.active || actionBusy || !state}
            title="Load or refresh document tabs and Heading 1 outlines"
          >
            <RefreshCw size={13} class={syncInfo.active ? 'spin' : ''} />
            {syncButtonLabel}
          </button>
          <button
            type="button"
            class="btn"
            onClick={() => void loadState()}
            disabled={loading || actionBusy}
          >
            <RefreshCw size={13} class={loading ? 'spin' : ''} />
            Reload
          </button>
          <button
            type="button"
            class="btn primary"
            onClick={() => setCatModal({ mode: 'create', busy: false, error: '' })}
            disabled={actionBusy}
          >
            <Plus size={14} /> New category
          </button>
        </div>
      </div>

      {(error || actionError || notice) && (
        <div class="cat-banners">
          {error && (
            <div class="alert error">
              <AlertTriangle size={14} />
              <span>{error}</span>
            </div>
          )}
          {actionError && (
            <div class="alert error">
              <AlertTriangle size={14} />
              <span>{actionError}</span>
            </div>
          )}
          {notice && <div class="alert info">{notice}</div>}
        </div>
      )}

      <div class={`categories-body${selectedNodeId ? ' has-selection' : ''}`}>
        <aside class="cat-rail" aria-label="Category list">
          <div class="cat-rail-head">
            <span>Categories</span>
            <button
              type="button"
              class="icon-btn ghost"
              onClick={() => setCatModal({ mode: 'create', busy: false, error: '' })}
              title="New category"
              aria-label="New category"
              disabled={actionBusy}
            >
              <Plus size={14} />
            </button>
          </div>
          <div class="cat-rail-list">
            {(graph?.categories ?? []).length === 0 ? (
              <div class="cat-rail-empty">No categories yet.</div>
            ) : (
              (graph?.categories ?? []).map((category) => {
                const directFiles = (graph?.edges ?? []).filter(
                  (edge) => edge.targetType === 'file' && edge.source === category.id,
                ).length;
                const active = selectedCategoryId === category.id;
                return (
                  <button
                    key={category.id}
                    type="button"
                    class={`cat-rail-row${active ? ' active' : ''}`}
                    onClick={() => setSelectedNodeId(nodeIdForCategory(category.id))}
                  >
                    <span
                      class="cat-rail-dot"
                      style={{ background: category.color || 'var(--accent)' }}
                    />
                    <span class="cat-rail-name">{category.name}</span>
                    <span class="cat-rail-count">{directFiles}</span>
                  </button>
                );
              })
            )}
          </div>
          <div class="cat-rail-foot">
            <div>Stored in Google Drive</div>
            <div class="cat-rail-path">.gdriveapp / graph.json</div>
          </div>
        </aside>

        <section class="cat-canvas-wrap" aria-label="Category graph">
          {graph && index && (
            <CategoryFlowCanvas
              graph={graph}
              index={index}
              selectedNodeId={selectedNodeId}
              onSelectNode={setSelectedNodeId}
            />
          )}

          {emptyGraph && (
            <div class="cat-empty-overlay">
              <div class="cat-empty-card">
                <span class="cat-empty-icon">
                  <Tags size={22} />
                </span>
                <h3>Map your categories</h3>
                <p>
                  Create categories, relate them into a hierarchy, then assign folders or
                  individual files from Google Drive.
                </p>
                <button
                  type="button"
                  class="btn primary"
                  onClick={() => setCatModal({ mode: 'create', busy: false, error: '' })}
                >
                  <Plus size={14} /> Create first category
                </button>
              </div>
            </div>
          )}

          {syncInfo.active && (
            <div class="cat-sync-chip">
              <RefreshCw size={12} class="spin" />
              <span>
                Syncing document outlines… {syncInfo.done}/{syncInfo.total}
              </span>
            </div>
          )}
          {!syncInfo.active && missingCount > AUTO_SYNC_LIMIT && (
            <div class="cat-sync-chip">
              <AlertTriangle size={12} />
              <span>{missingCount} docs need outlines — use “Sync outlines”</span>
            </div>
          )}
          {!syncInfo.active && syncInfo.failed > 0 && (
            <div class="cat-sync-chip error">
              <AlertTriangle size={12} />
              <span>{syncInfo.failed} outline(s) failed</span>
            </div>
          )}
        </section>

        <aside class="cat-inspector" aria-label="Selected node details">
          {!selectedNodeId && (
            <div class="cat-inspector-empty">
              <Tags size={20} />
              <p>Select a category or file node to inspect it.</p>
              <span>
                Category nodes can be linked into a hierarchy. Click a document leaf to see its
                tabs and Heading 1 outline.
              </span>
            </div>
          )}

          {selectedNodeId && !selectedCategory && !selectedFileId && (
            <div class="cat-inspector-empty">
              <p>This node is no longer part of the graph.</p>
            </div>
          )}

          {selectedCategory && graph && index && (
            <div class="cat-inspector-content">
              <div class="cat-inspector-head">
                <div class="cat-inspector-title-wrap">
                  <span
                    class="cat-inspector-dot"
                    style={{ background: selectedCategory.color || 'var(--accent)' }}
                  />
                  <div class="cat-inspector-title">
                    <span class="cat-inspector-kicker">Category</span>
                    <h3>{selectedCategory.name}</h3>
                  </div>
                </div>
                <div class="cat-inspector-head-actions">
                  <button
                    type="button"
                    class="icon-btn ghost"
                    title="Edit category"
                    aria-label="Edit category"
                    onClick={() =>
                      setCatModal({
                        mode: 'edit',
                        categoryId: selectedCategory.id,
                        initial: {
                          name: selectedCategory.name,
                          color: selectedCategory.color ?? '#8b5cf6',
                          description: selectedCategory.description ?? '',
                        },
                        busy: false,
                        error: '',
                      })
                    }
                    disabled={actionBusy}
                  >
                    <Pencil size={13} />
                  </button>
                  <button
                    type="button"
                    class="icon-btn ghost danger"
                    title="Delete category"
                    aria-label="Delete category"
                    onClick={() => void handleDeleteCategory(selectedCategory)}
                    disabled={actionBusy}
                  >
                    <Trash2 size={13} />
                  </button>
                  <button
                    type="button"
                    class="icon-btn ghost cat-inspector-close"
                    title="Close details"
                    aria-label="Close details"
                    onClick={() => setSelectedNodeId(null)}
                  >
                    <X size={13} />
                  </button>
                </div>
              </div>

              {selectedCategory.description && (
                <p class="cat-inspector-desc">{selectedCategory.description}</p>
              )}

              <div class="cat-stat-row">
                <span>
                  <strong>{selectedCategoryParents.length}</strong> parents
                </span>
                <span>
                  <strong>{selectedCategoryChildren.length}</strong> children
                </span>
                <span>
                  <strong>{selectedCategoryFileEdges.length}</strong> files
                </span>
              </div>

              <button
                type="button"
                class="btn primary cat-wide-btn"
                onClick={() =>
                  setFolderPicker({
                    categoryId: selectedCategory.id,
                    categoryName: selectedCategory.name,
                    busy: false,
                    error: '',
                  })
                }
                disabled={actionBusy}
              >
                <FolderPlus size={13} /> Assign files or folder…
              </button>

              <section class="cat-inspector-section">
                <h4>Hierarchy</h4>
                <div class="cat-rel-block">
                  <div class="cat-rel-label">Parents</div>
                  {selectedCategoryParents.length === 0 && (
                    <div class="cat-rel-empty">Top-level category</div>
                  )}
                  {selectedCategoryParents.map((edge) => (
                    <div key={edge.id} class="cat-rel-row">
                      <button
                        type="button"
                        class="cat-rel-link"
                        onClick={() => setSelectedNodeId(nodeIdForCategory(edge.source))}
                      >
                        {categoryName(graph, edge.source)}
                      </button>
                      <button
                        type="button"
                        class="icon-btn ghost cat-mini-btn"
                        title="Remove parent relationship"
                        aria-label="Remove parent relationship"
                        onClick={() => void handleRemoveEdge(edge.id)}
                        disabled={actionBusy}
                      >
                        <Unlink size={12} />
                      </button>
                    </div>
                  ))}
                  <div class="cat-inline-add">
                    <select
                      class="cat-select"
                      value={parentPick}
                      onChange={(e) =>
                        setParentPick((e.currentTarget as HTMLSelectElement).value)
                      }
                      disabled={actionBusy || availableParentCategories.length === 0}
                    >
                      <option value="">Add parent category…</option>
                      {availableParentCategories.map((category) => (
                        <option key={category.id} value={category.id}>
                          {category.name}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      class="btn btn-sm"
                      onClick={() => void handleAddParent()}
                      disabled={!parentPick || actionBusy}
                    >
                      <Link2 size={12} /> Add
                    </button>
                  </div>
                </div>

                <div class="cat-rel-block">
                  <div class="cat-rel-label">Children</div>
                  {selectedCategoryChildren.length === 0 && (
                    <div class="cat-rel-empty">No subcategories yet</div>
                  )}
                  {selectedCategoryChildren.map((edge) => (
                    <div key={edge.id} class="cat-rel-row">
                      <button
                        type="button"
                        class="cat-rel-link"
                        onClick={() => setSelectedNodeId(nodeIdForCategory(edge.target))}
                      >
                        {categoryName(graph, edge.target)}
                      </button>
                      <button
                        type="button"
                        class="icon-btn ghost cat-mini-btn"
                        title="Remove child relationship"
                        aria-label="Remove child relationship"
                        onClick={() => void handleRemoveEdge(edge.id)}
                        disabled={actionBusy}
                      >
                        <Unlink size={12} />
                      </button>
                    </div>
                  ))}
                  <div class="cat-inline-add">
                    <select
                      class="cat-select"
                      value={childPick}
                      onChange={(e) =>
                        setChildPick((e.currentTarget as HTMLSelectElement).value)
                      }
                      disabled={actionBusy || availableChildCategories.length === 0}
                    >
                      <option value="">Add child category…</option>
                      {availableChildCategories.map((category) => (
                        <option key={category.id} value={category.id}>
                          {category.name}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      class="btn btn-sm"
                      onClick={() => void handleAddChild()}
                      disabled={!childPick || actionBusy}
                    >
                      <Link2 size={12} /> Add
                    </button>
                  </div>
                </div>
              </section>

              <section class="cat-inspector-section">
                <h4>
                  Assigned files <span class="cat-section-count">{selectedCategoryFileEdges.length}</span>
                </h4>
                {selectedCategoryFileEdges.length === 0 ? (
                  <div class="cat-rel-empty">
                    No files yet. Assign a Drive folder to populate this category.
                  </div>
                ) : (
                  <div class="cat-file-list">
                    {selectedCategoryFileEdges.map((edge) => {
                      const entry = index.files[edge.target];
                      return (
                        <div key={edge.id} class="cat-file-row">
                          <button
                            type="button"
                            class="cat-file-row-main"
                            onClick={() => setSelectedNodeId(nodeIdForFile(edge.target))}
                          >
                            <KindIcon
                              kind={entry?.kind ?? 'file'}
                              mimeType={entry?.mimeType ?? ''}
                              name={entry?.name ?? ''}
                              size={13}
                            />
                            <span class="cat-file-row-name">
                              {entry?.name ?? edge.target}
                            </span>
                          </button>
                          <button
                            type="button"
                            class="icon-btn ghost cat-mini-btn"
                            title="Remove file from graph"
                            aria-label="Remove file from graph"
                            onClick={() => void handleRemoveFileAssignment(edge.target)}
                            disabled={actionBusy}
                          >
                            <Unlink size={12} />
                          </button>
                        </div>
                      );
                    })}
                  </div>
                )}
              </section>
            </div>
          )}

          {selectedFileId && state && (
            <div class="cat-inspector-content">
              <div class="cat-inspector-head">
                <div class="cat-inspector-title-wrap">
                  <span class="cat-inspector-file-icon">
                    <KindIcon
                      kind={selectedFileEntry?.kind ?? 'file'}
                      mimeType={selectedFileEntry?.mimeType ?? ''}
                      name={selectedFileEntry?.name ?? ''}
                      size={17}
                    />
                  </span>
                  <div class="cat-inspector-title">
                    <span class="cat-inspector-kicker">
                      {kindLabelFor(selectedFileEntry)}
                    </span>
                    <h3>{selectedFileEntry?.name ?? selectedFileId}</h3>
                  </div>
                </div>
                <div class="cat-inspector-head-actions">
                  <button
                    type="button"
                    class="icon-btn ghost cat-inspector-close"
                    title="Close details"
                    aria-label="Close details"
                    onClick={() => setSelectedNodeId(null)}
                  >
                    <X size={13} />
                  </button>
                </div>
              </div>

              <div class="cat-stat-row">
                <span>
                  <strong>{selectedFileCategoryEdges.length}</strong> categories
                </span>
                {selectedFileEntry?.kind === 'doc' && (
                  <>
                    <span>
                      <strong>{activeFileTabs.length}</strong> tabs
                    </span>
                    <span>
                      <strong>
                        {activeFileTabs.reduce(
                          (sum, tab) => sum + h1Headings(tab).length,
                          0,
                        )}
                      </strong>{' '}
                      H1
                    </span>
                  </>
                )}
              </div>

              <div class="cat-inspector-action-row">
                <button
                  type="button"
                  class="btn primary cat-grow-btn"
                  onClick={() =>
                    onOpenFile(driveItemFromEntry(selectedFileId, selectedFileEntry))
                  }
                >
                  <ExternalLink size={13} /> Open in workspace
                </button>
                {selectedFileEntry?.webViewLink && (
                  <a
                    class="btn cat-icon-link"
                    href={selectedFileEntry.webViewLink}
                    target="_blank"
                    rel="noopener noreferrer"
                    title="Open in Google Drive"
                    aria-label="Open in Google Drive"
                  >
                    <ExternalLink size={13} />
                  </a>
                )}
              </div>

              <section class="cat-inspector-section">
                <h4>Categories</h4>
                {selectedFileCategoryEdges.length === 0 ? (
                  <div class="cat-rel-empty">Not assigned to any category.</div>
                ) : (
                  <div class="cat-chip-list">
                    {selectedFileCategoryEdges.map((edge) => (
                      <div key={edge.id} class="cat-membership-chip">
                        <button
                          type="button"
                          class="cat-membership-link"
                          onClick={() => setSelectedNodeId(nodeIdForCategory(edge.source))}
                        >
                          <span
                            class="cat-rail-dot"
                            style={{
                              background:
                                graph?.categories.find((c) => c.id === edge.source)?.color ||
                                'var(--accent)',
                            }}
                          />
                          {categoryName(state.graph, edge.source)}
                        </button>
                        <button
                          type="button"
                          class="cat-membership-remove"
                          title="Remove from category"
                          aria-label="Remove from category"
                          onClick={() => void handleRemoveEdge(edge.id)}
                          disabled={actionBusy}
                        >
                          <Unlink size={11} />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
                <div class="cat-inline-add">
                  <select
                    class="cat-select"
                    value={fileCategoryPick}
                    onChange={(e) =>
                      setFileCategoryPick((e.currentTarget as HTMLSelectElement).value)
                    }
                    disabled={actionBusy || (graph?.categories.length ?? 0) === 0}
                  >
                    <option value="">Add to category…</option>
                    {(state.graph.categories ?? [])
                      .filter(
                        (category) =>
                          !selectedFileCategoryEdges.some(
                            (edge) => edge.source === category.id,
                          ),
                      )
                      .map((category) => (
                        <option key={category.id} value={category.id}>
                          {category.name}
                        </option>
                      ))}
                  </select>
                  <button
                    type="button"
                    class="btn btn-sm"
                    onClick={() => void handleFileCategoryAdd(selectedFileId, fileCategoryPick)}
                    disabled={!fileCategoryPick || actionBusy}
                  >
                    <Link2 size={12} /> Add
                  </button>
                </div>
              </section>

              {selectedFileEntry?.kind === 'doc' ? (
                <section class="cat-inspector-section cat-doc-outline-section">
                  <div class="cat-outline-head">
                    <h4>Document tabs &amp; Heading 1 outline</h4>
                    <button
                      type="button"
                      class="btn btn-sm"
                      onClick={() => void handleRefreshOutline(selectedFileId)}
                      disabled={refreshingFileId === selectedFileId || syncInfo.active}
                      title="Refresh tabs and headings from the Google Doc"
                    >
                      <RefreshCw
                        size={12}
                        class={
                          refreshingFileId === selectedFileId || syncInfo.active ? 'spin' : ''
                        }
                      />
                      Refresh
                    </button>
                  </div>

                  {outlineError && <div class="alert error">{outlineError}</div>}

                  {!selectedFileEntry.outlineSyncedAt && !selectedFileEntry.outlineError && (
                    <div class="cat-outline-state">
                      <RefreshCw size={13} class="spin" />
                      <span>Outline pending. Click Refresh to load this document now.</span>
                    </div>
                  )}

                  {selectedFileEntry.outlineError && !selectedFileEntry.outlineSyncedAt && (
                    <div class="cat-outline-state error">
                      <AlertTriangle size={13} />
                      <span>{selectedFileEntry.outlineError}</span>
                    </div>
                  )}

                  {activeFileTabs.length > 0 && (
                    <>
                      <div class="cat-doc-tabs" role="tablist" aria-label="Document tabs">
                        {activeFileTabs.map((tab, index) => (
                          <button
                            key={tab.tabId ?? `${tab.title}-${index}`}
                            type="button"
                            role="tab"
                            aria-selected={index === activeTabIndex}
                            class={`cat-doc-tab${index === activeTabIndex ? ' active' : ''}`}
                            onClick={() => setActiveTabIndex(index)}
                            title={tab.title}
                          >
                            <FileText size={11} />
                            <span>{tab.title}</span>
                            <span class="cat-doc-tab-count">{h1Headings(tab).length}</span>
                          </button>
                        ))}
                      </div>

                      <div class="cat-h1-panel">
                        <div class="cat-h1-heading">
                          <span>Heading 1</span>
                          <span class="cat-h1-tab-name">{activeTab?.title}</span>
                        </div>
                        {activeTabH1.length === 0 ? (
                          <div class="cat-rel-empty">No Heading 1 blocks in this tab.</div>
                        ) : (
                          <ol class="cat-h1-list">
                            {activeTabH1.map((heading, index) => (
                              <li key={`${heading.blockIndex}-${index}`}>
                                <span class="cat-h1-index">{index + 1}</span>
                                <span>{heading.text}</span>
                              </li>
                            ))}
                          </ol>
                        )}
                      </div>

                      {selectedFileEntry.outlineSyncedAt && (
                        <div class="cat-outline-synced">
                          Outline synced{' '}
                          {new Date(selectedFileEntry.outlineSyncedAt).toLocaleString()}
                        </div>
                      )}
                    </>
                  )}

                  {activeFileTabs.length === 0 && selectedFileEntry.outlineSyncedAt && (
                    <div class="cat-rel-empty">This document has no tabs stored.</div>
                  )}
                </section>
              ) : (
                <section class="cat-inspector-section">
                  <h4>Document outline</h4>
                  <div class="cat-rel-empty">
                    Tabs and Heading 1 outlines are available for Google Docs.
                  </div>
                </section>
              )}
            </div>
          )}
        </aside>
      </div>

      <CategoryFormModal
        open={Boolean(catModal)}
        mode={catModal?.mode ?? 'create'}
        initial={catModal?.initial}
        busy={catModal?.busy ?? false}
        error={catModal?.error ?? ''}
        onClose={() => setCatModal(null)}
        onSubmit={(values) => void handleCategorySubmit(values)}
      />

      <CategoryFolderPicker
        open={Boolean(folderPicker)}
        categoryName={folderPicker?.categoryName ?? ''}
        busy={folderPicker?.busy ?? false}
        error={folderPicker?.error ?? ''}
        onClose={() => setFolderPicker(null)}
        onAssign={(folderId, folderName, recursive) =>
          void handleAssignFolder(folderId, folderName, recursive)
        }
        onAssignFile={(file) => void handleAssignFile(file)}
      />
    </div>
  );
}
