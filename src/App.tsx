import {
  Files,
  LogOut,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  PanelRightClose,
  PanelRightOpen,
  Plus,
  RefreshCw,
  Search,
  Sun,
  X,
} from 'lucide-preact';
import { lazy, Suspense } from 'preact/compat';
import { useEffect, useState } from 'preact/hooks';
import type { DriveItem } from '../shared/types.js';
import { CommandPalette, type UiTheme } from './components/CommandPalette.js';
import { FileExplorer } from './components/FileExplorer.js';
import { BrandLogo, KindIcon } from './components/Icons.js';
import { NewFileModal } from './components/NewFileModal.js';
import { api, formatBytes } from './lib/api.js';
import { formatDate, friendlyMime, isMediaOrText } from './lib/driveItem.js';
import { DriveView } from './views/DriveView.js';

const DocView = lazy(() => import('./views/DocView.js').then((m) => ({ default: m.DocView })));
const SheetView = lazy(() => import('./views/SheetView.js').then((m) => ({ default: m.SheetView })));
const MediaFileView = lazy(() =>
  import('./views/MediaFileView.js').then((m) => ({ default: m.MediaFileView })),
);

function loadInitialTheme(): UiTheme {
  const saved = localStorage.getItem('gdriveapp_theme');
  if (saved === 'dark' || saved === 'light') return saved;
  return 'dark';
}

export function App() {
  const [authState, setAuthState] = useState<'loading' | 'signed-out' | 'signed-in'>('loading');
  const [email, setEmail] = useState<string | null>(null);
  const [authError, setAuthError] = useState('');

  const [theme, setTheme] = useState<UiTheme>(loadInitialTheme);
  const [leftOpen, setLeftOpen] = useState(true);
  const [rightOpen, setRightOpen] = useState(true);

  const [openTabs, setOpenTabs] = useState<DriveItem[]>([]);
  const [activePane, setActivePane] = useState<string>('drive');
  const [folderId, setFolderId] = useState('root');
  const [selectedItem, setSelectedItem] = useState<DriveItem | null>(null);

  const [globalSearch, setGlobalSearch] = useState('');
  const [cmdOpen, setCmdOpen] = useState(false);
  const [newModal, setNewModal] = useState<{ open: boolean; folderId: string; folderName: string }>({
    open: false,
    folderId: 'root',
    folderName: 'My Drive',
  });
  const [refreshTick, setRefreshTick] = useState(0);

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    localStorage.setItem('gdriveapp_theme', theme);
  }, [theme]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCmdOpen((v) => !v);
      }
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'p') {
        e.preventDefault();
        setCmdOpen(true);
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
      window.removeEventListener('keydown', onKeyDown);
    };
  }, []);

  async function handleLogout() {
    await api.logout();
    setAuthState('signed-out');
    setEmail(null);
    setOpenTabs([]);
    setActivePane('drive');
    setFolderId('root');
    setSelectedItem(null);
  }

  function openFileTab(item: DriveItem) {
    setOpenTabs((prev) => (prev.some((t) => t.id === item.id) ? prev : [...prev, item]));
    setActivePane(item.id);
    setSelectedItem(item);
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

  function navigateFolder(id: string) {
    setGlobalSearch('');
    setFolderId(id);
    setActivePane('drive');
  }

  const activeFileItem = openTabs.find((t) => t.id === activePane) ?? null;
  const detailItem = activePane === 'drive' ? selectedItem : activeFileItem;

  return (
    <div class="app-shell">
      <header class="titlebar">
        <div class="titlebar-left">
          <button
            type="button"
            class="icon-btn ghost"
            onClick={() => setLeftOpen((v) => !v)}
            title={leftOpen ? 'Collapse file explorer' : 'Expand file explorer'}
          >
            {leftOpen ? <PanelLeftClose size={15} /> : <PanelLeftOpen size={15} />}
          </button>
          <div class="brand" onClick={() => navigateFolder('root')}>
            <BrandLogo />
            <span>GDriveApp</span>
          </div>
        </div>

        <div class="titlebar-center">
          {authState === 'signed-in' && (
            <button type="button" class="cmd-trigger" onClick={() => setCmdOpen(true)}>
              <span class="cmd-trigger-label">
                <Search size={13} /> Search files or run a command...
              </span>
              <span class="kbd">⌘K</span>
            </button>
          )}
        </div>

        <div class="titlebar-right">
          <button
            type="button"
            class="icon-btn ghost"
            onClick={() => setTheme((t) => (t === 'dark' ? 'light' : 'dark'))}
            title={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
          >
            {theme === 'dark' ? <Sun size={15} /> : <Moon size={15} />}
          </button>
          {authState === 'signed-in' && (
            <>
              <button
                type="button"
                class="icon-btn ghost"
                onClick={() => setRightOpen((v) => !v)}
                title={rightOpen ? 'Collapse details sidebar' : 'Expand details sidebar'}
              >
                {rightOpen ? <PanelRightClose size={15} /> : <PanelRightOpen size={15} />}
              </button>
              <button
                type="button"
                class="icon-btn ghost"
                onClick={() => void handleLogout()}
                title={email ? `Sign out (${email})` : 'Sign out'}
              >
                <LogOut size={15} />
              </button>
            </>
          )}
        </div>
      </header>

      {authState === 'loading' && (
        <main class="auth-stage">
          <div class="login-card">
            <div class="muted">Checking Google session...</div>
          </div>
        </main>
      )}

      {authState === 'signed-out' && (
        <main class="auth-stage">
          <div class="login-card">
            <BrandLogo size={44} />
            <h1>GDriveApp</h1>
            <p class="muted">
              Connect your Google Drive to browse folders, create documents and spreadsheets, and
              view files in a workspace inspired by Obsidian.
            </p>
            {authError && <div class="alert error">Login error: {authError}</div>}
            <a href="/api/auth/login" class="login-link">
              <button type="button" class="btn primary login-btn">
                Sign in with Google
              </button>
            </a>
          </div>
        </main>
      )}

      {authState === 'signed-in' && (
        <>
          <div class="workspace-body">
            <nav class="ribbon" aria-label="Primary navigation">
              <div class="ribbon-group">
                <button
                  type="button"
                  class={`ribbon-btn${activePane === 'drive' ? ' active' : ''}`}
                  onClick={() => {
                    navigateFolder(folderId);
                    setLeftOpen(true);
                  }}
                  title="My Drive"
                >
                  <Files size={18} />
                </button>
                <button
                  type="button"
                  class="ribbon-btn"
                  onClick={() => setCmdOpen(true)}
                  title="Search or command palette (⌘K)"
                >
                  <Search size={18} />
                </button>
                <button
                  type="button"
                  class="ribbon-btn"
                  onClick={() => setNewModal({ open: true, folderId, folderName: 'My Drive' })}
                  title="Create new"
                >
                  <Plus size={18} />
                </button>
                <button
                  type="button"
                  class="ribbon-btn"
                  onClick={() => setRefreshTick((n) => n + 1)}
                  title="Refresh Drive"
                >
                  <RefreshCw size={16} />
                </button>
              </div>

              <div class="ribbon-group">
                <button
                  type="button"
                  class={`ribbon-btn${leftOpen ? ' active' : ''}`}
                  onClick={() => setLeftOpen((v) => !v)}
                  title={leftOpen ? 'Hide file explorer' : 'Show file explorer'}
                >
                  {leftOpen ? <PanelLeftClose size={16} /> : <PanelLeftOpen size={16} />}
                </button>
                <button
                  type="button"
                  class={`ribbon-btn${rightOpen ? ' active' : ''}`}
                  onClick={() => setRightOpen((v) => !v)}
                  title={rightOpen ? 'Hide details sidebar' : 'Show details sidebar'}
                >
                  {rightOpen ? <PanelRightClose size={16} /> : <PanelRightOpen size={16} />}
                </button>
              </div>
            </nav>

            <aside class={`sidebar-left${leftOpen ? ' open' : ''}`} aria-label="File explorer">
              <FileExplorer
                refreshTick={refreshTick}
                activeFolderId={activePane === 'drive' ? folderId : ''}
                activeFileId={activePane !== 'drive' ? activePane : null}
                onNavigateFolder={(id) => navigateFolder(id)}
                onOpenFile={openFileTab}
                onRequestNew={() =>
                  setNewModal({ open: true, folderId: 'root', folderName: 'My Drive' })
                }
                onSelectItem={setSelectedItem}
                onRefresh={() => setRefreshTick((n) => n + 1)}
              />
            </aside>

            {leftOpen && (
              <div class="sidebar-scrim" onClick={() => setLeftOpen(false)} aria-hidden="true" />
            )}

            <main class="workspace-center">
              <div class="tab-strip" role="tablist">
                <button
                  type="button"
                  role="tab"
                  class={`ws-tab${activePane === 'drive' ? ' active' : ''}`}
                  onClick={() => setActivePane('drive')}
                >
                  <Files size={13} />
                  <span>My Drive</span>
                </button>

                {openTabs.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    role="tab"
                    class={`ws-tab${activePane === item.id ? ' active' : ''}`}
                    onClick={() => setActivePane(item.id)}
                  >
                    <KindIcon
                      kind={item.kind}
                      mimeType={item.mimeType}
                      name={item.name}
                      size={13}
                    />
                    <span class="ws-tab-title">{item.name}</span>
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
              </div>

              <div class="workspace-stage">
                <div
                  class="stage-pane"
                  style={{ display: activePane === 'drive' ? 'block' : 'none' }}
                >
                  <DriveView
                    folderId={folderId}
                    onFolderChange={navigateFolder}
                    onOpenFile={openFileTab}
                    onRequestNew={(fId, fName) =>
                      setNewModal({ open: true, folderId: fId, folderName: fName })
                    }
                    globalSearch={globalSearch}
                    onGlobalSearchChange={setGlobalSearch}
                    refreshTick={refreshTick}
                    onSelectItem={setSelectedItem}
                  />
                </div>

                {openTabs.map((item) => (
                  <div
                    key={item.id}
                    class="stage-pane"
                    style={{ display: activePane === item.id ? 'block' : 'none' }}
                  >
                    <Suspense
                      fallback={<div class="loading-note">Loading workspace editor...</div>}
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
              </div>
            </main>

            <aside class={`sidebar-right${rightOpen ? ' open' : ''}`} aria-label="Details">
              <div class="sidebar-header">
                <span class="sidebar-title">Details</span>
                <button
                  type="button"
                  class="icon-btn ghost"
                  onClick={() => setRightOpen(false)}
                  title="Close details"
                >
                  <X size={14} />
                </button>
              </div>

              <div class="details-body">
                {!detailItem ? (
                  <div class="details-empty">Select a file or folder to see its details.</div>
                ) : (
                  <>
                    <div class="details-hero">
                      <KindIcon
                        kind={detailItem.kind}
                        mimeType={detailItem.mimeType}
                        name={detailItem.name}
                        size={34}
                      />
                      <div class="details-name">{detailItem.name}</div>
                      <div class="details-badges">
                        <span class="badge accent">{friendlyMime(detailItem)}</span>
                        {(detailItem.kind === 'doc' || detailItem.kind === 'sheet') && (
                          <span class="badge green">Editable</span>
                        )}
                      </div>
                    </div>

                    <div class="details-rows">
                      <div class="details-row">
                        <span class="muted">Type</span>
                        <strong>{friendlyMime(detailItem)}</strong>
                      </div>
                      <div class="details-row">
                        <span class="muted">Size</span>
                        <strong>
                          {detailItem.sizeBytes
                            ? formatBytes(detailItem.sizeBytes)
                            : 'Workspace file'}
                        </strong>
                      </div>
                      <div class="details-row">
                        <span class="muted">Modified</span>
                        <strong>{formatDate(detailItem.modifiedTime)}</strong>
                      </div>
                      <div class="details-row">
                        <span class="muted">Open in</span>
                        <strong>
                          {detailItem.kind === 'doc'
                            ? 'Docs editor'
                            : detailItem.kind === 'sheet'
                              ? 'Sheets editor'
                              : isMediaOrText(detailItem)
                                ? 'File viewer'
                                : detailItem.kind === 'folder'
                                  ? 'Folder'
                                  : 'Google Drive'}
                        </strong>
                      </div>
                    </div>

                    {detailItem.webViewLink && (
                      <a
                        class="btn details-link-btn"
                        href={detailItem.webViewLink}
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        Open in Google Drive ↗
                      </a>
                    )}
                  </>
                )}
              </div>
            </aside>
          </div>

          <footer class="statusbar">
            <div class="statusbar-left">
              <span>{activeFileItem ? activeFileItem.name : 'My Drive'}</span>
              <span class="statusbar-dot">•</span>
              <span>{openTabs.length} open tabs</span>
            </div>
            <div class="statusbar-right">
              {email && <span>{email}</span>}
              <span class="statusbar-dot">•</span>
              <span>GDriveApp</span>
            </div>
          </footer>
        </>
      )}

      <NewFileModal
        open={newModal.open}
        folderId={newModal.folderId}
        folderName={newModal.folderName}
        onClose={() => setNewModal((m) => ({ ...m, open: false }))}
        onCreated={(item) => {
          setRefreshTick((n) => n + 1);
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
      />
    </div>
  );
}
