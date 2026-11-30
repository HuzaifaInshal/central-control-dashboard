import { EyeOff, Moon, PlaySquare, Plus, Search, Sun } from 'lucide-preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import type { DriveItem } from '../../shared/types.js';
import { KindIcon } from './Icons.js';

export type UiTheme = 'light' | 'dark' | 'stealth';

interface Props {
  open: boolean;
  openTabs: DriveItem[];
  onClose: () => void;
  onSelectTab: (item: DriveItem) => void;
  onSearchDrive: (q: string) => void;
  onNewFile: () => void;
  onSetTheme: (theme: UiTheme) => void;
  onToggleResearch: () => void;
}

export function CommandPalette({
  open,
  openTabs,
  onClose,
  onSelectTab,
  onSearchDrive,
  onNewFile,
  onSetTheme,
  onToggleResearch,
}: Props) {
  const [q, setQ] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    setQ('');
    requestAnimationFrame(() => inputRef.current?.focus());
  }, [open]);

  if (!open) return null;

  const trimmed = q.trim().toLowerCase();
  const matchedTabs = openTabs.filter((t) => !trimmed || t.name.toLowerCase().includes(trimmed));

  return (
    <div
      class="modal-backdrop"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      onKeyDown={(e) => {
        if (e.key === 'Escape') onClose();
      }}
    >
      <div class="modal-card" style={{ maxWidth: '560px' }} role="dialog" aria-modal="true">
        <form
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '8px',
            padding: '10px 14px',
            borderBottom: '1px solid var(--border)',
          }}
          onSubmit={(e) => {
            e.preventDefault();
            if (q.trim()) {
              onSearchDrive(q.trim());
              onClose();
            }
          }}
        >
          <Search size={16} />
          <input
            ref={inputRef}
            class="grow"
            style={{ border: 'none', outline: 'none', background: 'transparent' }}
            type="text"
            placeholder="Search Google Drive, jump to open tab, or run action..."
            value={q}
            onInput={(e) => setQ((e.target as HTMLInputElement).value)}
          />
          <span class="kbd">ESC</span>
        </form>

        <div class="modal-body" style={{ padding: '10px', gap: '4px', maxHeight: '60dvh', overflowY: 'auto' }}>
          {q.trim() && (
            <button
              type="button"
              class="ghost"
              style={{ justifyContent: 'flex-start', width: '100%' }}
              onClick={() => {
                onSearchDrive(q.trim());
                onClose();
              }}
            >
              <Search size={15} />
              <span>Search Google Drive for “{q.trim()}”</span>
            </button>
          )}

          {matchedTabs.length > 0 && (
            <div class="muted" style={{ padding: '4px 8px', fontWeight: 600 }}>
              Open Tabs
            </div>
          )}
          {matchedTabs.map((item) => (
            <button
              key={item.id}
              type="button"
              class="ghost privacy-row"
              style={{ justifyContent: 'flex-start', width: '100%' }}
              onClick={() => {
                onSelectTab(item);
                onClose();
              }}
            >
              <KindIcon kind={item.kind} mimeType={item.mimeType} name={item.name} size={16} />
              <span class="privacy-mask">{item.name}</span>
            </button>
          ))}

          <div class="muted" style={{ padding: '6px 8px 2px', fontWeight: 600 }}>
            Quick Actions
          </div>
          <button
            type="button"
            class="ghost"
            style={{ justifyContent: 'flex-start', width: '100%' }}
            onClick={() => {
              onClose();
              onNewFile();
            }}
          >
            <Plus size={15} /> Create New Doc / Sheet / Folder
          </button>
          <button
            type="button"
            class="ghost"
            style={{ justifyContent: 'flex-start', width: '100%' }}
            onClick={() => {
              onToggleResearch();
              onClose();
            }}
          >
            <PlaySquare size={15} /> Toggle Research / Media Side Drawer
          </button>
          <button
            type="button"
            class="ghost"
            style={{ justifyContent: 'flex-start', width: '100%' }}
            onClick={() => {
              onSetTheme('light');
              onClose();
            }}
          >
            <Sun size={15} /> Switch to Light Mode
          </button>
          <button
            type="button"
            class="ghost"
            style={{ justifyContent: 'flex-start', width: '100%' }}
            onClick={() => {
              onSetTheme('dark');
              onClose();
            }}
          >
            <Moon size={15} /> Switch to Dark Mode
          </button>
          <button
            type="button"
            class="ghost"
            style={{ justifyContent: 'flex-start', width: '100%' }}
            onClick={() => {
              onSetTheme('stealth');
              onClose();
            }}
          >
            <EyeOff size={15} /> Switch to Ultra Non-Visible Stealth Mode
          </button>
        </div>
      </div>
    </div>
  );
}
