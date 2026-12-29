import { FileSearch, Moon, Plus, Search, Sun, X } from 'lucide-preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import type { DriveItem } from '../../shared/types.js';
import { KindIcon } from './Icons.js';

export type UiTheme = 'dark' | 'light';

interface Props {
  open: boolean;
  openTabs: DriveItem[];
  onClose: () => void;
  onSelectTab: (item: DriveItem) => void;
  onSearchDrive: (q: string) => void;
  onNewFile: () => void;
  onSetTheme: (theme: UiTheme) => void;
}

export function CommandPalette({
  open,
  openTabs,
  onClose,
  onSelectTab,
  onSearchDrive,
  onNewFile,
  onSetTheme,
}: Props) {
  const [q, setQ] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    setQ('');
    requestAnimationFrame(() => inputRef.current?.focus());
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  const trimmed = q.trim().toLowerCase();
  const matchedTabs = openTabs.filter((t) => !trimmed || t.name.toLowerCase().includes(trimmed));

  function searchDrive() {
    if (!q.trim()) return;
    onSearchDrive(q.trim());
    onClose();
  }

  return (
    <div
      class="modal-backdrop"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        class="modal-card command-palette"
        role="dialog"
        aria-modal="true"
        aria-label="Quick switcher"
      >
        <div class="modal-header">
          <div class="modal-heading">
            <span class="modal-icon">
              <FileSearch size={16} />
            </span>
            <div>
              <h2 class="modal-title">Quick switcher</h2>
              <p class="modal-desc">Search Google Drive, jump to an open tab, or run a command.</p>
            </div>
          </div>
          <button
            type="button"
            class="icon-btn ghost"
            onClick={onClose}
            aria-label="Close dialog"
            title="Close (Esc)"
          >
            <X size={16} />
          </button>
        </div>

        <div class="command-body">
          <form
            class="command-search"
            onSubmit={(e) => {
              e.preventDefault();
              searchDrive();
            }}
          >
            <Search size={16} class="command-search-icon" aria-hidden="true" />
            <input
              ref={inputRef}
              type="text"
              placeholder="Search Drive or type a command…"
              aria-label="Search Google Drive or run a command"
              value={q}
              onInput={(e) => setQ((e.target as HTMLInputElement).value)}
              spellcheck={false}
              autoComplete="off"
            />
            <span class="ow-kbd">Esc</span>
          </form>

          <div class="command-list" role="listbox" aria-label="Commands and open tabs">
            {q.trim() && (
              <button type="button" class="command-item" onClick={searchDrive}>
                <span class="command-item-icon">
                  <Search size={14} />
                </span>
                <span class="command-item-text">
                  <span class="command-item-title">Search Google Drive for “{q.trim()}”</span>
                  <span class="command-item-sub">Jump to files and folders matching your query</span>
                </span>
              </button>
            )}

            {matchedTabs.length > 0 && <div class="command-section-label">Open tabs</div>}
            {matchedTabs.map((item) => (
              <button
                key={item.id}
                type="button"
                class="command-item"
                onClick={() => {
                  onSelectTab(item);
                  onClose();
                }}
              >
                <span class="command-item-icon">
                  <KindIcon kind={item.kind} mimeType={item.mimeType} name={item.name} size={15} />
                </span>
                <span class="command-item-text">
                  <span class="command-item-title">{item.name}</span>
                  <span class="command-item-sub">Open tab</span>
                </span>
              </button>
            ))}

            <div class="command-section-label">Commands</div>
            <button
              type="button"
              class="command-item"
              onClick={() => {
                onClose();
                onNewFile();
              }}
            >
              <span class="command-item-icon">
                <Plus size={15} />
              </span>
              <span class="command-item-text">
                <span class="command-item-title">Create new Doc / Sheet / Folder</span>
                <span class="command-item-sub">Start from a blank file or template</span>
              </span>
            </button>
            <button
              type="button"
              class="command-item"
              onClick={() => {
                onSetTheme('dark');
                onClose();
              }}
            >
              <span class="command-item-icon">
                <Moon size={15} />
              </span>
              <span class="command-item-text">
                <span class="command-item-title">Use dark theme</span>
                <span class="command-item-sub">Obsidian dark workspace</span>
              </span>
            </button>
            <button
              type="button"
              class="command-item"
              onClick={() => {
                onSetTheme('light');
                onClose();
              }}
            >
              <span class="command-item-icon">
                <Sun size={15} />
              </span>
              <span class="command-item-text">
                <span class="command-item-title">Use light theme</span>
                <span class="command-item-sub">Bright workspace</span>
              </span>
            </button>
          </div>

          <div class="command-footer">
            <span class="command-footer-hint">
              <kbd class="ow-kbd">↵</kbd> search Drive
            </span>
            <span class="command-footer-hint">
              <kbd class="ow-kbd">Esc</kbd> close
            </span>
            <span class="command-footer-count">
              {openTabs.length} open tab{openTabs.length === 1 ? '' : 's'}
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}
