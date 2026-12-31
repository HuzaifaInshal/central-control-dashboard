import {
  Check,
  ChevronRight,
  Folder,
  FolderPlus,
  Plus,
  RefreshCw,
  Tags,
  X,
} from 'lucide-preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { CATEGORY_FOLDER_NAME } from '../../shared/categories.js';
import type { DriveItem, DriveListResponse } from '../../shared/types.js';
import { api } from '../lib/api.js';
import { KindIcon } from './Icons.js';

export interface CategoryFormValues {
  name: string;
  color: string;
  description: string;
}

const COLOR_SWATCHES = [
  { label: 'Violet', value: '#8b5cf6' },
  { label: 'Blue', value: '#60a5fa' },
  { label: 'Teal', value: '#2dd4bf' },
  { label: 'Green', value: '#4ade80' },
  { label: 'Amber', value: '#fbbf24' },
  { label: 'Rose', value: '#fb7185' },
  { label: 'Slate', value: '#94a3b8' },
];

interface FormModalProps {
  open: boolean;
  mode: 'create' | 'edit';
  initial?: CategoryFormValues;
  busy: boolean;
  error: string;
  onClose: () => void;
  onSubmit: (values: CategoryFormValues) => void;
}

export function CategoryFormModal({
  open,
  mode,
  initial,
  busy,
  error,
  onClose,
  onSubmit,
}: FormModalProps) {
  const [name, setName] = useState('');
  const [color, setColor] = useState(COLOR_SWATCHES[0].value);
  const [description, setDescription] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    setName(initial?.name ?? '');
    setColor(initial?.color ?? COLOR_SWATCHES[0].value);
    setDescription(initial?.description ?? '');
    requestAnimationFrame(() => {
      inputRef.current?.focus();
      inputRef.current?.select();
    });
  }, [open, initial?.name, initial?.color, initial?.description]);

  if (!open) return null;

  function handleSubmit(e: Event) {
    e.preventDefault();
    const trimmed = name.trim();
    if (!trimmed) return;
    onSubmit({ name: trimmed, color, description: description.trim() });
  }

  return (
    <div class="modal-backdrop" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <form class="modal-card cat-modal" onSubmit={handleSubmit}>
        <div class="modal-header">
          <div class="modal-heading">
            <span class="modal-icon">
              <Tags size={17} />
            </span>
            <div>
              <h2 class="modal-title">
                {mode === 'create' ? 'New category' : 'Edit category'}
              </h2>
              <p class="modal-desc">
                Categories can nest under multiple parents and contain documents or files.
              </p>
            </div>
          </div>
          <button
            type="button"
            class="icon-btn ghost"
            onClick={onClose}
            aria-label="Close"
            title="Close"
          >
            <X size={15} />
          </button>
        </div>

        <div class="modal-body">
          {error && <div class="alert error">{error}</div>}
          <label class="field-group cat-field">
            <span class="field-label">Name</span>
            <input
              ref={inputRef}
              type="text"
              value={name}
              placeholder="e.g. Research, Client Work, Inbox"
              onInput={(e) => setName((e.currentTarget as HTMLInputElement).value)}
              required
              maxLength={160}
            />
          </label>

          <div class="field-group cat-field">
            <span class="field-label">Accent color</span>
            <div class="cat-color-row">
              {COLOR_SWATCHES.map((swatch) => {
                const active = color === swatch.value;
                return (
                  <button
                    key={swatch.value}
                    type="button"
                    class={`cat-color-swatch${active ? ' active' : ''}`}
                    style={{ '--swatch': swatch.value }}
                    onClick={() => setColor(swatch.value)}
                    title={swatch.label}
                    aria-label={swatch.label}
                    aria-pressed={active}
                  >
                    {active && <Check size={12} />}
                  </button>
                );
              })}
            </div>
          </div>

          <label class="field-group cat-field">
            <span class="field-label">Description (optional)</span>
            <textarea
              value={description}
              rows={3}
              placeholder="What belongs in this category?"
              onInput={(e) =>
                setDescription((e.currentTarget as HTMLTextAreaElement).value)
              }
            />
          </label>

          <div class="modal-actions">
            <button type="button" class="btn" onClick={onClose} disabled={busy}>
              Cancel
            </button>
            <button type="submit" class="btn primary" disabled={busy || !name.trim()}>
              {busy ? 'Saving…' : mode === 'create' ? 'Create category' : 'Save changes'}
            </button>
          </div>
        </div>
      </form>
    </div>
  );
}

interface FolderPickerProps {
  open: boolean;
  categoryName: string;
  busy: boolean;
  error: string;
  onClose: () => void;
  onAssign: (folderId: string, folderName: string, recursive: boolean) => void;
  onAssignFile: (file: DriveItem) => void;
}

export function CategoryFolderPicker({
  open,
  categoryName,
  busy,
  error,
  onClose,
  onAssign,
  onAssignFile,
}: FolderPickerProps) {
  const [folderId, setFolderId] = useState('root');
  const [recursive, setRecursive] = useState(true);
  const [data, setData] = useState<DriveListResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState('');

  useEffect(() => {
    if (!open) return;
    setFolderId('root');
    setRecursive(true);
    setData(null);
    setLoadError('');
  }, [open]);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setLoading(true);
    setData(null);
    setLoadError('');
    api
      .listDrive(folderId, '')
      .then((res) => {
        if (cancelled) return;
        setData(res);
      })
      .catch((err) => {
        if (cancelled) return;
        setLoadError(err instanceof Error ? err.message : 'Failed to list folders');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [open, folderId]);

  if (!open) return null;

  const folders = (data?.items ?? []).filter(
    (item) => item.kind === 'folder' && item.name !== CATEGORY_FOLDER_NAME,
  );
  const files = (data?.items ?? []).filter((item) => item.kind !== 'folder');
  const currentName =
    data?.breadcrumbs?.[data.breadcrumbs.length - 1]?.name ?? 'My Drive';
  const fileCount = files.length;

  return (
    <div class="modal-backdrop" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div class="modal-card cat-modal cat-folder-modal">
        <div class="modal-header">
          <div class="modal-heading">
            <span class="modal-icon">
              <FolderPlus size={17} />
            </span>
            <div>
              <h2 class="modal-title">Assign from Drive to “{categoryName}”</h2>
              <p class="modal-desc">
                Browse Google Drive to assign all files in a folder, or assign an
                individual document or file as a leaf.
              </p>
            </div>
          </div>
          <button
            type="button"
            class="icon-btn ghost"
            onClick={onClose}
            aria-label="Close"
            title="Close"
          >
            <X size={15} />
          </button>
        </div>

        <div class="cat-folder-body">
          <div class="cat-folder-crumbs">
            {(data?.breadcrumbs ?? [{ id: 'root', name: 'My Drive' }]).map((crumb, index, arr) => (
              <span key={crumb.id} class="cat-folder-crumb-wrap">
                {index > 0 && <ChevronRight size={12} class="cat-folder-crumb-sep" />}
                <button
                  type="button"
                  class="cat-folder-crumb"
                  disabled={index === arr.length - 1}
                  onClick={() => setFolderId(crumb.id)}
                >
                  {crumb.name}
                </button>
              </span>
            ))}
          </div>

          {(error || loadError) && (
            <div class="alert error cat-folder-alert">{error || loadError}</div>
          )}

          <div class="cat-folder-list-wrap">
            {loading && !data ? (
              <div class="cat-folder-state">
                <RefreshCw size={14} class="spin" />
                <span>Loading Drive items…</span>
              </div>
            ) : folders.length === 0 && files.length === 0 ? (
              <div class="cat-folder-state">
                <Folder size={16} />
                <span>This folder is empty. You can still assign it.</span>
              </div>
            ) : (
              <>
                {folders.length > 0 && (
                  <div class="cat-folder-list">
                    {folders.map((folder) => (
                      <button
                        key={folder.id}
                        type="button"
                        class="cat-folder-row"
                        onClick={() => setFolderId(folder.id)}
                      >
                        <Folder size={15} class="cat-folder-row-icon" />
                        <span class="cat-folder-row-name">{folder.name}</span>
                        <ChevronRight size={14} class="cat-folder-row-chevron" />
                      </button>
                    ))}
                  </div>
                )}

                {files.length > 0 && (
                  <>
                    <div class="cat-folder-subhead">Files in this folder</div>
                    <div class="cat-folder-list">
                      {files.map((file) => (
                        <div key={file.id} class="cat-folder-file-row">
                          <KindIcon
                            kind={file.kind}
                            mimeType={file.mimeType}
                            name={file.name}
                            size={15}
                          />
                          <span class="cat-folder-file-name" title={file.name}>
                            {file.name}
                          </span>
                          <button
                            type="button"
                            class="btn btn-sm"
                            onClick={() => onAssignFile(file)}
                            disabled={busy}
                            title={`Assign ${file.name} to ${categoryName}`}
                          >
                            <Plus size={12} /> Assign
                          </button>
                        </div>
                      ))}
                    </div>
                  </>
                )}
              </>
            )}
          </div>

          <label class="cat-folder-recursive">
            <input
              type="checkbox"
              checked={recursive}
              onChange={(e) => setRecursive((e.currentTarget as HTMLInputElement).checked)}
            />
            <span>Include files in all subfolders</span>
          </label>

          <div class="cat-folder-summary">
            <strong>{currentName}</strong>
            <span>
              {fileCount} direct file{fileCount === 1 ? '' : 's'} in this folder
            </span>
          </div>

          <div class="modal-actions">
            <button type="button" class="btn" onClick={onClose} disabled={busy}>
              Cancel
            </button>
            <button
              type="button"
              class="btn primary"
              disabled={busy || loading}
              onClick={() => onAssign(folderId, currentName, recursive)}
            >
              {busy ? (
                <>
                  <RefreshCw size={13} class="spin" /> Assigning…
                </>
              ) : (
                <>
                  <FolderPlus size={13} /> Assign this folder
                </>
              )}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
