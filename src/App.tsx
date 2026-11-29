import { useEffect, useRef, useState } from 'preact/hooks';
import type { DriveItem } from '../shared/types.js';
import { BrandLogo, KindIcon } from './components/Icons.js';
import { api, type BandwidthStats, formatBytes, subscribeBandwidth } from './lib/api.js';
import { DocView } from './views/DocView.js';
import { DriveView } from './views/DriveView.js';
import { SheetView } from './views/SheetView.js';
import { YouTubeView } from './views/YouTubeView.js';

type MainTab = 'drive' | 'file' | 'youtube';

function initialsFromEmail(email: string | null): string {
  if (!email) return 'LH';
  const local = email.split('@')[0] || 'LH';
  return local.slice(0, 2).toUpperCase();
}

export function App() {
  const [authState, setAuthState] = useState<'loading' | 'signed-out' | 'signed-in'>('loading');
  const [email, setEmail] = useState<string | null>(null);
  const [authError, setAuthError] = useState('');
  const [tab, setTab] = useState<MainTab>('drive');
  const [activeFile, setActiveFile] = useState<DriveItem | null>(null);
  const [bw, setBw] = useState<BandwidthStats>({ downBytes: 0, upBytes: 0, requests: 0 });
  const [globalSearch, setGlobalSearch] = useState('');
  const [createOpenTick, setCreateOpenTick] = useState(0);

  const searchRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const unsub = subscribeBandwidth(setBw);

    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setTab('drive');
        searchRef.current?.focus();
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
    setActiveFile(null);
  }

  function openFile(item: DriveItem) {
    setActiveFile(item);
    setTab('file');
  }

  return (
    <div class="app-shell">
      <header class="topbar">
        <div class="brand" style={{ cursor: 'pointer' }} onClick={() => setTab('drive')}>
          <BrandLogo />
          <span>LiteHub</span>
        </div>

        {authState === 'signed-in' && (
          <form
            class="global-search"
            onSubmit={(e) => {
              e.preventDefault();
              setTab('drive');
            }}
          >
            <span class="muted">🔍</span>
            <input
              ref={searchRef}
              type="search"
              placeholder="Search Drive files, Docs, Sheets..."
              value={globalSearch}
              onInput={(e) => {
                setGlobalSearch((e.target as HTMLInputElement).value);
                if (tab !== 'drive') setTab('drive');
              }}
            />
            <span class="kbd">⌘K</span>
          </form>
        )}

        <div class="row" style={{ gap: '8px' }}>
          {authState === 'signed-in' && (
            <button
              type="button"
              class="primary hide-mobile"
              onClick={() => {
                setTab('drive');
                setCreateOpenTick((n) => n + 1);
              }}
            >
              + New
            </button>
          )}
          <span class="meter" title={`${bw.requests} API requests · ↑ ${formatBytes(bw.upBytes)}`}>
            ↓ {formatBytes(bw.downBytes)}
          </span>
          {authState === 'signed-in' && (
            <>
              <div class="avatar-pill hide-mobile" title={email ?? 'Signed in'}>
                <span class="avatar-circle">{initialsFromEmail(email)}</span>
                <span>{email ? email.split('@')[0] : 'Account'}</span>
              </div>
              <button type="button" onClick={() => void handleLogout()}>
                Sign out
              </button>
            </>
          )}
        </div>
      </header>

      {authState === 'loading' && (
        <main class="main-content">
          <div class="card muted" style={{ maxWidth: '420px', margin: '48px auto', textAlign: 'center' }}>
            Checking session...
          </div>
        </main>
      )}

      {authState === 'signed-out' && (
        <main class="main-content">
          <div
            class="card"
            style={{
              maxWidth: '460px',
              margin: '48px auto',
              padding: '28px 24px',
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
              Browse all Drive files, read &amp; edit Google Docs and Sheets, and check YouTube
              transcripts &amp; queues from one ultra-low-data workspace.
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
        <div class="workspace-layout">
          <aside class="sidebar" aria-label="Workspace Navigation">
            <div class="sidebar-nav">
              <button
                type="button"
                class={`sidebar-btn${tab === 'drive' ? ' active' : ''}`}
                onClick={() => setTab('drive')}
              >
                <KindIcon kind="folder" />
                <span>All Files (Drive)</span>
              </button>
              <button
                type="button"
                class={`sidebar-btn${tab === 'file' ? ' active' : ''}`}
                onClick={() => setTab('file')}
                disabled={!activeFile}
              >
                <KindIcon kind={activeFile?.kind ?? 'doc'} />
                <span class="item-title">
                  {activeFile ? activeFile.name : 'Active Doc / Sheet'}
                </span>
              </button>
              <button
                type="button"
                class={`sidebar-btn${tab === 'youtube' ? ' active' : ''}`}
                onClick={() => setTab('youtube')}
              >
                <span style={{ width: '20px', textAlign: 'center' }}>▶</span>
                <span>YouTube Hub</span>
              </button>
            </div>

            <div class="saver-card">
              <div class="saver-title">Data Saver Active</div>
              <div class="saver-sub">
                {formatBytes(bw.downBytes)} down · {bw.requests} requests this session
              </div>
              <button
                type="button"
                onClick={() => {
                  setTab('drive');
                }}
              >
                IndexedDB Cache Ready
              </button>
            </div>
          </aside>

          <main class="main-content">
            <div style={{ display: tab === 'drive' ? 'block' : 'none' }}>
              <DriveView
                onOpenFile={openFile}
                globalSearch={globalSearch}
                onGlobalSearchChange={setGlobalSearch}
                createOpenTick={createOpenTick}
              />
            </div>

            {activeFile && (
              <div style={{ display: tab === 'file' ? 'block' : 'none' }}>
                {activeFile.kind === 'doc' ? (
                  <DocView
                    docId={activeFile.id}
                    initialName={activeFile.name}
                    onBack={() => setTab('drive')}
                  />
                ) : (
                  <SheetView
                    sheetId={activeFile.id}
                    initialName={activeFile.name}
                    onBack={() => setTab('drive')}
                  />
                )}
              </div>
            )}

            <div style={{ display: tab === 'youtube' ? 'block' : 'none' }}>
              <YouTubeView />
            </div>
          </main>

          <nav class="mobile-nav" aria-label="Mobile Navigation">
            <button
              type="button"
              class={tab === 'drive' ? 'active' : ''}
              onClick={() => setTab('drive')}
            >
              <span>Drive</span>
            </button>
            <button
              type="button"
              class={tab === 'file' ? 'active' : ''}
              onClick={() => setTab('file')}
              disabled={!activeFile}
            >
              <span>{activeFile ? (activeFile.kind === 'doc' ? 'Doc' : 'Sheet') : 'Workspace'}</span>
            </button>
            <button
              type="button"
              class={tab === 'youtube' ? 'active' : ''}
              onClick={() => setTab('youtube')}
            >
              <span>YouTube</span>
            </button>
          </nav>
        </div>
      )}
    </div>
  );
}
