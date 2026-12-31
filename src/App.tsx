import {
  Files,
  Info,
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
  Tags,
  X,
} from 'lucide-preact';
import { lazy, Suspense } from 'preact/compat';
import { useEffect, useState } from 'preact/hooks';
import type { DriveItem } from '../shared/types.js';
import { CommandPalette, type UiTheme } from './components/CommandPalette.js';
import { FileExplorer } from './components/FileExplorer.js';
import { BrandLogo, GoogleMark, KindIcon } from './components/Icons.js';
import { NewFileModal } from './components/NewFileModal.js';
import { api, formatBytes } from './lib/api.js';
import { formatDate, friendlyMime, isMediaOrText } from './lib/driveItem.js';
import { DriveView } from './views/DriveView.js';

const DocView = lazy(() => import('./views/DocView.js').then((m) => ({ default: m.DocView })));
const SheetView = lazy(() => import('./views/SheetView.js').then((m) => ({ default: m.SheetView })));
const MediaFileView = lazy(() =>
  import('./views/MediaFileView.js').then((m) => ({ default: m.MediaFileView })),
);
const CategoriesView = lazy(() =>
  import('./views/CategoriesView.js').then((m) => ({ default: m.CategoriesView })),
);

const LEFT_MIN = 196;
const LEFT_MAX = 460;
const RIGHT_MIN = 214;
const RIGHT_MAX = 440;

interface ResizeStartEvent {
  button: number;
  pointerType: string;
  clientX: number;
  preventDefault: () => void;
}

function loadInitialTheme(): UiTheme {
  const saved = localStorage.getItem('gdriveapp_theme');
  if (saved === 'dark' || saved === 'light') return saved;
  return 'dark';
}

function isMobileViewport(): boolean {
  return window.matchMedia('(max-width: 1023px)').matches;
}

export function App() {
  const [authState, setAuthState] = useState<'loading' | 'signed-out' | 'signed-in'>('loading');
  const [email, setEmail] = useState<string | null>(null);
  const [authError, setAuthError] = useState('');

  const [theme, setTheme] = useState<UiTheme>(loadInitialTheme);
  const [leftOpen, setLeftOpen] = useState(() => !isMobileViewport());
  const [rightOpen, setRightOpen] = useState(() => !isMobileViewport());
  const [leftWidth, setLeftWidth] = useState(256);
  const [rightWidth, setRightWidth] = useState(250);

  const [openTabs, setOpenTabs] = useState<DriveItem[]>([]);
  const [activePane, setActivePane] = useState<string>('drive');
  const [categoriesOpen, setCategoriesOpen] = useState(false);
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
    const mobileQuery = window.matchMedia('(max-width: 1023px)');
    const onBreakpointChange = () => {
      if (mobileQuery.matches) {
        setLeftOpen(false);
        setRightOpen(false);
      }
    };
    mobileQuery.addEventListener('change', onBreakpointChange);
    return () => mobileQuery.removeEventListener('change', onBreakpointChange);
  }, []);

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
    setCategoriesOpen(false);
    setFolderId('root');
    setSelectedItem(null);
  }

  function openFileTab(item: DriveItem) {
    setOpenTabs((prev) => (prev.some((t) => t.id === item.id) ? prev : [...prev, item]));
    setActivePane(item.id);
    setSelectedItem(item);
    if (isMobileViewport()) setLeftOpen(false);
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
    if (isMobileViewport()) setLeftOpen(false);
  }

  function openCategories() {
    setSelectedItem(null);
    setCategoriesOpen(true);
    setActivePane('categories');
    setLeftOpen(false);
    setRightOpen(false);
  }

  function closeCategories() {
    setCategoriesOpen(false);
    setActivePane((current) => (current === 'categories' ? 'drive' : current));
  }

  function toggleLeftSidebar() {
    const next = !leftOpen;
    if (next && isMobileViewport()) setRightOpen(false);
    setLeftOpen(next);
  }

  function toggleRightSidebar() {
    const next = !rightOpen;
    if (next && isMobileViewport()) setLeftOpen(false);
    setRightOpen(next);
  }

  function beginResize(side: 'left' | 'right', event: ResizeStartEvent) {
    if (event.button !== 0 && event.pointerType === 'mouse') return;
    event.preventDefault();

    const startX = event.clientX;
    const startWidth = side === 'left' ? leftWidth : rightWidth;
    const min = side === 'left' ? LEFT_MIN : RIGHT_MIN;
    const max = side === 'left' ? LEFT_MAX : RIGHT_MAX;

    const previousCursor = document.body.style.cursor;
    const previousSelect = document.body.style.userSelect;
    document.body.style.cursor = 'col-resize';
    document.body.style.userSelect = 'none';

    const handleMove = (moveEvent: PointerEvent) => {
      const delta = moveEvent.clientX - startX;
      const raw = side === 'left' ? startWidth + delta : startWidth - delta;
      const next = Math.max(min, Math.min(max, Math.round(raw)));
      if (side === 'left') setLeftWidth(next);
      else setRightWidth(next);
    };

    const cleanup = () => {
      window.removeEventListener('pointermove', handleMove);
      window.removeEventListener('pointerup', cleanup);
      window.removeEventListener('pointercancel', cleanup);
      document.body.style.cursor = previousCursor;
      document.body.style.userSelect = previousSelect;
    };

    window.addEventListener('pointermove', handleMove);
    window.addEventListener('pointerup', cleanup);
    window.addEventListener('pointercancel', cleanup);
  }

  const activeFileItem = openTabs.find((t) => t.id === activePane) ?? null;
  const detailItem = activePane === 'drive' ? selectedItem : activeFileItem;
  const activePaneLabel =
    activePane === 'categories'
      ? 'Categories'
      : activeFileItem
        ? activeFileItem.name
        : 'My Drive';

  const themeToggle = (
    <button
      type="button"
      class="icon-btn ghost"
      onClick={() => setTheme((t) => (t === 'dark' ? 'light' : 'dark'))}
      title={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
      aria-label={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
    >
      {theme === 'dark' ? <Sun size={15} /> : <Moon size={15} />}
    </button>
  );

  return (
    <div class={`app-shell${authState === 'signed-in' ? '' : ' auth-shell'}`}>
      {authState !== 'signed-in' && (
        <main class="auth-stage">
          <div class="auth-theme-toggle">{themeToggle}</div>
          {authState === 'loading' ? (
            <div class="auth-loading">
              <RefreshCw size={16} class="spin" />
              <span>Checking Google session...</span>
            </div>
          ) : (
            <div class="login-wrap">
              <div class="login-hero">
                <div class="login-logo">
                  <BrandLogo size={38} />
                </div>
                <h1>GDriveApp</h1>
                <p>
                  Your Google Drive workspace, with an Obsidian-style desktop interface.
                </p>
              </div>

              <section class="login-card">
                <h2>Sign in to your workspace</h2>
                <p class="login-desc">
                  Continue with Google to browse folders, edit Docs and Sheets, and view files in
                  one place.
                </p>

                {authError && (
                  <div class="alert error" role="alert">
                    Login error: {authError}
                  </div>
                )}

                <a href="/api/auth/login" class="google-signin-btn">
                  <GoogleMark size={18} />
                  <span>Continue with Google</span>
                </a>

                <div class="login-note">
                  <Info size={14} />
                  <span>
                    Requests access to your Google Drive files and account email. Your tokens stay
                    in an encrypted, HttpOnly server session cookie and are never exposed to the
                    browser UI.
                  </span>
                </div>
              </section>

              <p class="login-footnote">
                GDriveApp connects directly to your Google Drive account.
              </p>
            </div>
          )}
        </main>
      )}

      {authState === 'signed-in' && (
        <>
          <nav class="ribbon" aria-label="Primary navigation">
            <button
              type="button"
              class="ribbon-brand"
              onClick={() => {
                navigateFolder('root');
                if (!isMobileViewport()) setLeftOpen(true);
              }}
              aria-label="GDriveApp — My Drive"
            >
              <BrandLogo size={22} />
            </button>

            <div class="ribbon-main">
              <button
                type="button"
                class={`ribbon-btn${activePane === 'drive' ? ' active' : ''}`}
                onClick={() => {
                  navigateFolder(folderId);
                  if (!isMobileViewport()) setLeftOpen(true);
                }}
                aria-label="My Drive"
              >
                <Files size={18} />
                <span class="ow-tooltip" role="tooltip">
                  My Drive
                </span>
              </button>

              <button
                type="button"
                class={`ribbon-btn${activePane === 'categories' ? ' active' : ''}`}
                onClick={openCategories}
                aria-label="Categories"
              >
                <Tags size={18} />
                <span class="ow-tooltip" role="tooltip">
                  Categories
                </span>
              </button>

              <button
                type="button"
                class="ribbon-btn"
                onClick={() => setCmdOpen(true)}
                aria-label="Quick switcher and search"
              >
                <Search size={18} />
                <span class="ow-tooltip" role="tooltip">
                  Search files
                  <kbd class="ow-tooltip-kbd">Ctrl/⌘ K</kbd>
                </span>
              </button>

              <button
                type="button"
                class="ribbon-btn"
                onClick={() =>
                  setNewModal({ open: true, folderId, folderName: 'My Drive' })
                }
                aria-label="Create new"
              >
                <Plus size={18} />
                <span class="ow-tooltip" role="tooltip">
                  New document, sheet or folder
                </span>
              </button>

              <button
                type="button"
                class="ribbon-btn"
                onClick={() => setRefreshTick((n) => n + 1)}
                aria-label="Refresh Drive"
              >
                <RefreshCw size={17} />
                <span class="ow-tooltip" role="tooltip">
                  Refresh Drive
                </span>
              </button>

              <div class="ribbon-divider" aria-hidden="true" />

              <button
                type="button"
                class="ribbon-btn"
                onClick={() => setTheme((t) => (t === 'dark' ? 'light' : 'dark'))}
                aria-label={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
              >
                {theme === 'dark' ? <Sun size={17} /> : <Moon size={17} />}
                <span class="ow-tooltip" role="tooltip">
                  {theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
                </span>
              </button>
            </div>

            <div class="ribbon-bottom">
              <button
                type="button"
                class={`ribbon-btn${leftOpen ? ' active' : ''}`}
                onClick={toggleLeftSidebar}
                aria-label={leftOpen ? 'Collapse file explorer' : 'Expand file explorer'}
              >
                {leftOpen ? <PanelLeftClose size={17} /> : <PanelLeftOpen size={17} />}
                <span class="ow-tooltip" role="tooltip">
                  {leftOpen ? 'Collapse file explorer' : 'Expand file explorer'}
                </span>
              </button>
              <button
                type="button"
                class={`ribbon-btn${rightOpen ? ' active' : ''}`}
                onClick={toggleRightSidebar}
                aria-label={rightOpen ? 'Collapse details sidebar' : 'Expand details sidebar'}
              >
                {rightOpen ? <PanelRightClose size={17} /> : <PanelRightOpen size={17} />}
                <span class="ow-tooltip" role="tooltip">
                  {rightOpen ? 'Collapse details sidebar' : 'Expand details sidebar'}
                </span>
              </button>
            </div>
          </nav>

          {leftOpen && (
            <div class="sidebar-frame sidebar-frame-left" style={{ width: `${leftWidth}px` }}>
              <aside class="sidebar-left open" aria-label="File explorer">
                <FileExplorer
                  refreshTick={refreshTick}
                  activeFolderId={activePane === 'drive' ? folderId : ''}
                  activeFileId={
                    activePane !== 'drive' && activePane !== 'categories' ? activePane : null
                  }
                  onNavigateFolder={(id) => navigateFolder(id)}
                  onOpenFile={openFileTab}
                  onRequestNew={() =>
                    setNewModal({ open: true, folderId: 'root', folderName: 'My Drive' })
                  }
                  onSelectItem={setSelectedItem}
                  onRefresh={() => setRefreshTick((n) => n + 1)}
                />
              </aside>
              <div
                class="resize-handle resize-handle-left"
                role="separator"
                aria-orientation="vertical"
                aria-label="Resize left sidebar"
                title="Drag to resize"
                onPointerDown={(e) => beginResize('left', e)}
              >
                <span />
              </div>
            </div>
          )}

          <main class="workspace-center">
            <div class="tab-strip">
              <div class="tab-strip-scroll" role="tablist" aria-label="Open tabs">
                <button
                  type="button"
                  role="tab"
                  aria-selected={activePane === 'drive'}
                  class={`ws-tab${activePane === 'drive' ? ' active' : ''}`}
                  onClick={() => setActivePane('drive')}
                >
                  <Files size={14} />
                  <span class="ws-tab-title">My Drive</span>
                </button>

                {categoriesOpen && (
                  <button
                    type="button"
                    role="tab"
                    aria-selected={activePane === 'categories'}
                    class={`ws-tab${activePane === 'categories' ? ' active' : ''}`}
                    onClick={() => setActivePane('categories')}
                  >
                    <Tags size={14} />
                    <span class="ws-tab-title">Categories</span>
                    <span
                      class="ws-tab-close"
                      onClick={(e) => {
                        e.stopPropagation();
                        closeCategories();
                      }}
                      title="Close tab"
                    >
                      <X size={13} />
                    </span>
                  </button>
                )}

                {openTabs.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    role="tab"
                    aria-selected={activePane === item.id}
                    class={`ws-tab${activePane === item.id ? ' active' : ''}`}
                    onClick={() => setActivePane(item.id)}
                  >
                    <KindIcon
                      kind={item.kind}
                      mimeType={item.mimeType}
                      name={item.name}
                      size={14}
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
                      <X size={13} />
                    </span>
                  </button>
                ))}
              </div>
              <div class="tab-strip-add">
                <button
                  type="button"
                  class="icon-btn"
                  onClick={() =>
                    setNewModal({ open: true, folderId, folderName: 'My Drive' })
                  }
                  title="New document, sheet or folder"
                  aria-label="New document, sheet or folder"
                >
                  <Plus size={16} />
                </button>
              </div>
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

              {categoriesOpen && (
                <div
                  class="stage-pane"
                  style={{ display: activePane === 'categories' ? 'block' : 'none' }}
                >
                  <Suspense fallback={<div class="loading-note">Loading categories...</div>}>
                    <CategoriesView onOpenFile={openFileTab} />
                  </Suspense>
                </div>
              )}

              {openTabs.map((item) => (
                <div
                  key={item.id}
                  class="stage-pane"
                  style={{ display: activePane === item.id ? 'block' : 'none' }}
                >
                  <Suspense fallback={<div class="loading-note">Loading workspace editor...</div>}>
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

            <footer class="statusbar" aria-label="Status bar">
              <div class="statusbar-left">
                <span class="statusbar-status">
                  <span class="statusbar-status-dot" aria-hidden="true" />
                  <span>{activePaneLabel}</span>
                </span>
                <span class="statusbar-sep" aria-hidden="true" />
                <span>
                  {openTabs.length} open tab{openTabs.length === 1 ? '' : 's'}
                </span>
              </div>
              <div class="statusbar-right">
                {email && <span class="statusbar-email">{email}</span>}
                {email && <span class="statusbar-sep" aria-hidden="true" />}
                <span class="statusbar-app">GDriveApp</span>
                <span class="statusbar-sep" aria-hidden="true" />
                <button
                  type="button"
                  class="statusbar-logout"
                  onClick={() => void handleLogout()}
                  title={email ? `Sign out (${email})` : 'Sign out'}
                >
                  <LogOut size={11} />
                  <span>Logout</span>
                </button>
              </div>
            </footer>
          </main>

          {(leftOpen || rightOpen) && (
            <div
              class="sidebar-scrim"
              onClick={() => {
                setLeftOpen(false);
                setRightOpen(false);
              }}
              aria-hidden="true"
            />
          )}

          {rightOpen && (
            <div class="sidebar-frame sidebar-frame-right" style={{ width: `${rightWidth}px` }}>
              <aside class="sidebar-right open" aria-label="Details">
                <div class="sidebar-header">
                  <span class="sidebar-tab sidebar-tab-static">
                    <Info size={13} />
                    <span>Details</span>
                  </span>
                  <div class="sidebar-actions">
                    <button
                      type="button"
                      class="icon-btn ghost"
                      onClick={() => setRightOpen(false)}
                      title="Close details"
                      aria-label="Close details"
                    >
                      <X size={14} />
                    </button>
                  </div>
                </div>

                <div class="sidebar-context">
                  <span>
                    {detailItem
                      ? detailItem.kind === 'folder'
                        ? `Folder · ${detailItem.name}`
                        : friendlyMime(detailItem)
                      : 'Nothing selected'}
                  </span>
                </div>

                <div class="details-body">
                  {!detailItem ? (
                    <div class="details-empty">
                      <Info size={20} />
                      <p>Select a file or folder to see its details.</p>
                    </div>
                  ) : (
                    <>
                      <div class="details-hero">
                        <span class="details-icon">
                          <KindIcon
                            kind={detailItem.kind}
                            mimeType={detailItem.mimeType}
                            name={detailItem.name}
                            size={30}
                          />
                        </span>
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
              <div
                class="resize-handle resize-handle-right"
                role="separator"
                aria-orientation="vertical"
                aria-label="Resize right sidebar"
                title="Drag to resize"
                onPointerDown={(e) => beginResize('right', e)}
              >
                <span />
              </div>
            </div>
          )}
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
