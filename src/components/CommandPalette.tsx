import { Moon, Plus, Search, Sun } from 'lucide-preact';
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

  return (
    <div
      class="modal-backdrop"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div class="modal-card command-palette" role="dialog" aria-modal="true">
        <form
          class="command-input-row"
          onSubmit={(e) => {
            e.preventDefault();
            if (q.trim()) {
              onSearchDrive(q.trim());
              onClose();
            }
          }}
        >
          <Search size={15} />
          <input
            ref={inputRef}
            class="grow"
            type="text"
            placeholder="Search Google Drive, jump to a tab, or run a command..."
            value={q}
            onInput={(e) => setQ((e.target as HTMLInputElement).value)}
          />
          <span class="kbd">ESC</span>
        </form>

        <div class="modal-body command-list">
          {q.trim() && (
            <button
              type="button"
              class="command-item"
              onClick={() => {
                onSearchDrive(q.trim());
                onClose();
              }}
            >
              <Search size={14} />
              <span>Search Google Drive for “{q.trim()}”</span>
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
              <KindIcon kind={item.kind} mimeType={item.mimeType} name={item.name} size={15} />
              <span>{item.name}</span>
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
            <Plus size={15} /> Create new Doc / Sheet / Folder
          </button>
          <button
            type="button"
            class="command-item"
            onClick={() => {
              onSetTheme('dark');
              onClose();
            }}
          >
            <Moon size={15} /> Use dark theme
          </button>
          <button
            type="button"
            class="command-item"
            onClick={() => {
              onSetTheme('light');
              onClose();
            }}
          >
            <Sun size={15} /> Use light theme
          </button>
        </div>
      </div>
    </div>
  );
}
