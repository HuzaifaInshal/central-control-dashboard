import {
  Eye,
  EyeOff,
  FolderOpen,
  LogOut,
  Moon,
  PanelRight,
  PlaySquare,
  Plus,
  Search,
  Sun,
  X,
} from 'lucide-preact';
import { lazy, Suspense } from 'preact/compat';
import { useEffect, useState } from 'preact/hooks';
import type { DriveItem } from '../shared/types.js';
import { CommandPalette, type UiTheme } from './components/CommandPalette.js';
import { BrandLogo, KindIcon } from './components/Icons.js';
import { NewFileModal } from './components/NewFileModal.js';
import { api, type BandwidthStats, formatBytes, subscribeBandwidth } from './lib/api.js';
import { DriveView } from './views/DriveView.js';
import { YouTubeView } from './views/YouTubeView.js';

const DocView = lazy(() => import('./views/DocView.js').then((m) => ({ default: m.DocView })));
const SheetView = lazy(() => import('./views/SheetView.js').then((m) => ({ default: m.SheetView })));
const MediaFileView = lazy(() =>
  import('./views/MediaFileView.js').then((m) => ({ default: m.MediaFileView })),
);

type ActivePane = 'drive' | 'youtube' | string; // string = opened file id

function loadInitialTheme(): UiTheme {
  const saved = localStorage.getItem('litehub_theme');
  if (saved === 'dark' || saved === 'stealth' || saved === 'light') return saved;
  return 'light';
}

export function App() {
  const [authState, setAuthState] = useState<'loading' | 'signed-out' | 'signed-in'>('loading');
  const [email, setEmail] = useState<string | null>(null);
  const [authError, setAuthError] = useState('');

  const [theme, setTheme] = useState<UiTheme>(loadInitialTheme);
  const [stealthMask, setStealthMask] = useState<boolean>(
    () => localStorage.getItem('litehub_stealth_mask') !== 'off',
  );

  const [openTabs, setOpenTabs] = useState<DriveItem[]>([]);
  const [activePane, setActivePane] = useState<ActivePane>('drive');
  const [researchDocked, setResearchDocked] = useState(false);

  const [bw, setBw] = useState<BandwidthStats>({ downBytes: 0, upBytes: 0, requests: 0 });
  const [globalSearch, setGlobalSearch] = useState('');
  const [cmdOpen, setCmdOpen] = useState(false);
  const [newModal, setNewModal] = useState<{ open: boolean; folderId: string; folderName: string }>({
    open: false,
    folderId: 'root',
    folderName: 'My Drive',
  });
  const [driveRefreshTick, setDriveRefreshTick] = useState(0);

  // Sync theme & stealth mask attributes onto <html>
  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    document.documentElement.setAttribute('data-stealth-mask', stealthMask ? 'on' : 'off');
    localStorage.setItem('litehub_theme', theme);
    localStorage.setItem('litehub_stealth_mask', stealthMask ? 'on' : 'off');
  }, [theme, stealthMask]);

  useEffect(() => {
    const unsub = subscribeBandwidth(setBw);

    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCmdOpen((v) => !v);
      } else if (e.altKey && e.key.toLowerCase() === 'p') {
        e.preventDefault();
        setTheme((prev) => (prev === 'stealth' ? 'light' : 'stealth'));
      }
    };
    window.addEventListener('keydown', onKeyDown);

    const params = new URLSearchParams(window.location.search);
    const err = params.get('auth_error');
    if (err) {
      setAuthError(err);
      window.history.replaceState({}, '', '/');
    }

    api
      .me()
      .then((res) => {
        if (res.authenticated) {
          setAuthState('signed-in');
          setEmail(res.email ?? null);
        } else {
          setAuthState('signed-out');
        }
      })
      .catch(() => setAuthState('signed-out'));

    return () => {
      unsub();
      window.removeEventListener('keydown', onKeyDown);
    };
  }, []);

  async function handleLogout() {
    await api.logout();
    setAuthState('signed-out');
    setEmail(null);
    setOpenTabs([]);
    setActivePane('drive');
  }

  function openFileTab(item: DriveItem) {
    setOpenTabs((prev) => (prev.some((t) => t.id === item.id) ? prev : [...prev, item]));
    setActivePane(item.id);
  }

  function closeFileTab(id: string) {
    setOpenTabs((prev) => {
      const next = prev.filter((t) => t.id !== id);
      if (activePane === id) {
        setActivePane(next.length > 0 ? next[next.length - 1].id : 'drive');
      }
      return next;
    });
  }

  const activeFileItem = openTabs.find((t) => t.id === activePane) ?? null;

  return (
    <div class="app-shell">
      {/* Global Top Bar */}
      <header class="topbar">
        <div class="brand" onClick={() => setActivePane('drive')}>
          <BrandLogo />
          <span>LiteHub</span>
        </div>

        {authState === 'signed-in' && (
          <button
            type="button"
            class="cmd-trigger hide-mobile"
            onClick={() => setCmdOpen(true)}
          >
            <span class="row" style={{ gap: '6px' }}>
              <Search size={14} /> Search Drive, switch tabs, or run command...
            </span>
            <span class="kbd">⌘K</span>
          </button>
        )}

        <div class="row" style={{ gap: '8px' }}>
          {authState === 'signed-in' && (
            <>
              <button
                type="button"
                class="primary hide-mobile"
                onClick={() => setNewModal({ open: true, folderId: 'root', folderName: 'My Drive' })}
              >
                <Plus size={14} /> New
              </button>

              <button
                type="button"
                class={`icon-btn hide-mobile${researchDocked ? ' primary' : ''}`}
                onClick={() => setResearchDocked((v) => !v)}
                title="Toggle Docked Research / YouTube Drawer"
              >
                <PanelRight size={16} />
              </button>
            </>
          )}

          {/* 3-Mode Theme Switcher */}
          <div class="theme-switch" role="group" aria-label="Appearance mode">
            <button
              type="button"
              class={theme === 'light' ? 'active' : ''}
              onClick={() => setTheme('light')}
              title="Light Mode"
            >
              <Sun size={13} />
              <span class="hide-mobile">Light</span>
            </button>
            <button
              type="button"
              class={theme === 'dark' ? 'active' : ''}
              onClick={() => setTheme('dark')}
              title="Dark Mode"
            >
              <Moon size={13} />
              <span class="hide-mobile">Dark</span>
            </button>
            <button
              type="button"
              class={theme === 'stealth' ? 'active' : ''}
              onClick={() => setTheme('stealth')}
              title="Ultra Non-Visible Public Privacy Mode (Alt+P)"
            >
              <EyeOff size={13} />
              <span class="hide-mobile">Stealth</span>
            </button>
          </div>

          {theme === 'stealth' && (
            <button
              type="button"
              class="icon-btn"
              onClick={() => setStealthMask((m) => !m)}
              title={stealthMask ? 'Blur Mask ON (hover to reveal)' : 'Blur Mask OFF (dim only)'}
            >
              {stealthMask ? <EyeOff size={14} /> : <Eye size={14} />}
            </button>
          )}

          <span class="meter" title={`${bw.requests} requests · ↑ ${formatBytes(bw.upBytes)}`}>
            ↓ {formatBytes(bw.downBytes)}
          </span>

          {authState === 'signed-in' && (
            <button
              type="button"
              class="icon-btn"
              onClick={() => void handleLogout()}
              title={email ? `Sign out (${email})` : 'Sign out'}
            >
              <LogOut size={15} />
            </button>
          )}
        </div>
      </header>

      {authState === 'loading' && (
        <main class="workspace-stage">
          <div class="card muted" style={{ maxWidth: '400px', margin: '48px auto', textAlign: 'center' }}>
            Checking Google Workspace session...
          </div>
        </main>
      )}

      {authState === 'signed-out' && (
        <main class="workspace-stage">
          <div
            class="card"
            style={{
              maxWidth: '460px',
              margin: '48px auto',
              padding: '30px 24px',
              textAlign: 'center',
              display: 'flex',
              flexDirection: 'column',
              gap: '14px',
              alignItems: 'center',
            }}
          >
            <BrandLogo />
            <h2 style={{ margin: 0, fontSize: '20px' }}>LiteHub Workspace</h2>
            <p class="muted" style={{ margin: 0 }}>
              Full-featured WYSIWYG Docs, interactive Sheets, PDF &amp; Image viewers, and
              data-saving YouTube research in one ultra-lightweight platform.
            </p>
            {authError && (
              <div class="alert error" style={{ width: '100%', textAlign: 'left' }}>
                Login error: {authError}
              </div>
            )}
            <a href="/api/auth/login" style={{ width: '100%' }}>
              <button type="button" class="primary" style={{ width: '100%', minHeight: '42px' }}>
                Sign in with Google
              </button>
            </a>
          </div>
        </main>
      )}

      {authState === 'signed-in' && (
        <div class="workspace-body">
          {/* Slim App Rail */}
          <aside class="app-rail" aria-label="App Navigation">
            <div class="rail-group">
              <button
                type="button"
                class={`rail-btn${activePane === 'drive' ? ' active' : ''}`}
                onClick={() => setActivePane('drive')}
                title="Google Drive Explorer"
              >
                <FolderOpen size={20} />
              </button>
              <button
                type="button"
                class={`rail-btn${activePane === 'youtube' ? ' active' : ''}`}
                onClick={() => setActivePane('youtube')}
                title="Research & Media Hub"
              >
                <PlaySquare size={20} />
              </button>
              <button
                type="button"
                class="rail-btn"
                onClick={() => setCmdOpen(true)}
                title="Command Palette (⌘K)"
              >
                <Search size={19} />
              </button>
              <button
                type="button"
                class="rail-btn"
                onClick={() => setNewModal({ open: true, folderId: 'root', folderName: 'My Drive' })}
                title="Create New File / Folder"
              >
                <Plus size={20} />
              </button>
            </div>

            <div class="rail-group">
              <button
                type="button"
                class={`rail-btn${researchDocked ? ' active' : ''}`}
                onClick={() => setResearchDocked((v) => !v)}
                title="Pin Research Side Drawer"
              >
                <PanelRight size={19} />
              </button>
            </div>
          </aside>

          {/* Center Multi-Tab Workspace */}
          <div class="workspace-center">
            {/* Browser-style Multi-Document Tab Strip */}
            <div class="tab-strip" role="tablist">
              <button
                type="button"
                role="tab"
                class={`ws-tab${activePane === 'drive' ? ' active' : ''}`}
                onClick={() => setActivePane('drive')}
              >
                <FolderOpen size={14} />
                <span>Drive</span>
              </button>

              {openTabs.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  role="tab"
                  class={`ws-tab privacy-row${activePane === item.id ? ' active' : ''}`}
                  onClick={() => setActivePane(item.id)}
                >
                  <KindIcon kind={item.kind} mimeType={item.mimeType} name={item.name} size={14} />
                  <span class="item-title privacy-mask" style={{ maxWidth: '130px' }}>
                    {item.name}
                  </span>
                  <span
                    class="ws-tab-close"
                    onClick={(e) => {
                      e.stopPropagation();
                      closeFileTab(item.id);
                    }}
                    title="Close tab"
                  >
                    <X size={12} />
                  </span>
                </button>
              ))}

              <button
                type="button"
                role="tab"
                class={`ws-tab${activePane === 'youtube' ? ' active' : ''}`}
                onClick={() => setActivePane('youtube')}
              >
                <PlaySquare size={14} />
                <span>Research</span>
              </button>
            </div>

            {/* Active Stage (keeps open tabs mounted to preserve edits & 0 KB switching!) */}
            <div class="workspace-stage">
              <div style={{ display: activePane === 'drive' ? 'block' : 'none' }}>
                <DriveView
                  onOpenFile={openFileTab}
                  onRequestNew={(fId, fName) =>
                    setNewModal({ open: true, folderId: fId, folderName: fName })
                  }
                  globalSearch={globalSearch}
                  onGlobalSearchChange={setGlobalSearch}
                  refreshTick={driveRefreshTick}
                />
              </div>

              {openTabs.map((item) => (
                <div key={item.id} style={{ display: activePane === item.id ? 'block' : 'none' }}>
                  <Suspense
                    fallback={
                      <div class="card muted" style={{ maxWidth: '360px', margin: '32px auto', textAlign: 'center' }}>
                        Loading workspace editor...
                      </div>
                    }
                  >
                    {item.kind === 'doc' ? (
                      <DocView
                        docId={item.id}
                        initialName={item.name}
                        onBack={() => setActivePane('drive')}
                      />
                    ) : item.kind === 'sheet' ? (
                      <SheetView
                        sheetId={item.id}
                        initialName={item.name}
                        onBack={() => setActivePane('drive')}
                      />
                    ) : (
                      <MediaFileView item={item} onBack={() => setActivePane('drive')} />
                    )}
                  </Suspense>
                </div>
              ))}

              <div style={{ display: activePane === 'youtube' ? 'block' : 'none' }}>
                <YouTubeView />
              </div>
            </div>
          </div>

          {/* Optional Docked Right Split Research Drawer */}
          <aside class={`research-drawer${researchDocked ? ' open' : ''}`}>
            <div class="row" style={{ justifyContent: 'space-between', marginBottom: '10px' }}>
              <strong style={{ fontSize: '13px' }}>Pinned Research Drawer</strong>
              <button type="button" class="icon-btn" onClick={() => setResearchDocked(false)}>
                <X size={14} />
              </button>
            </div>
            <YouTubeView compact />
          </aside>

          {/* Mobile Sticky Bottom Navigation */}
          <nav class="mobile-nav" aria-label="Mobile Navigation">
            <button
              type="button"
              class={activePane === 'drive' ? 'active' : ''}
              onClick={() => setActivePane('drive')}
            >
              <FolderOpen size={17} />
              <span>Drive</span>
            </button>
            <button
              type="button"
              class={activeFileItem ? 'active' : ''}
              disabled={openTabs.length === 0}
              onClick={() => {
                if (openTabs.length > 0 && !activeFileItem) {
                  setActivePane(openTabs[openTabs.length - 1].id);
                }
              }}
            >
              <KindIcon
                kind={activeFileItem?.kind ?? openTabs[0]?.kind ?? 'doc'}
                size={17}
              />
              <span>Tabs ({openTabs.length})</span>
            </button>
            <button
              type="button"
              class={activePane === 'youtube' ? 'active' : ''}
              onClick={() => setActivePane('youtube')}
            >
              <PlaySquare size={17} />
              <span>Research</span>
            </button>
            <button
              type="button"
              onClick={() => setCmdOpen(true)}
            >
              <Search size={17} />
              <span>Search</span>
            </button>
          </nav>
        </div>
      )}

      <NewFileModal
        open={newModal.open}
        folderId={newModal.folderId}
        folderName={newModal.folderName}
        onClose={() => setNewModal((m) => ({ ...m, open: false }))}
        onCreated={(item) => {
          setDriveRefreshTick((n) => n + 1);
          if (item.kind === 'doc' || item.kind === 'sheet') {
            openFileTab(item);
          }
        }}
      />

      <CommandPalette
        open={cmdOpen}
        openTabs={openTabs}
        onClose={() => setCmdOpen(false)}
        onSelectTab={(item) => setActivePane(item.id)}
        onSearchDrive={(q) => {
          setGlobalSearch(q);
          setActivePane('drive');
        }}
        onNewFile={() => setNewModal({ open: true, folderId: 'root', folderName: 'My Drive' })}
        onSetTheme={(t) => setTheme(t)}
        onToggleResearch={() => setResearchDocked((v) => !v)}
      />
    </div>
  );
}
