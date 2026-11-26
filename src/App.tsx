import { useEffect, useState } from 'preact/hooks';
import type { DriveItem } from '../shared/types.js';
import { api, type BandwidthStats, formatBytes, subscribeBandwidth } from './lib/api.js';
import { DocView } from './views/DocView.js';
import { DriveView } from './views/DriveView.js';
import { SheetView } from './views/SheetView.js';
import { YouTubeView } from './views/YouTubeView.js';

type MainTab = 'drive' | 'file' | 'youtube';

export function App() {
  const [authState, setAuthState] = useState<'loading' | 'signed-out' | 'signed-in'>('loading');
  const [email, setEmail] = useState<string | null>(null);
  const [authError, setAuthError] = useState('');
  const [tab, setTab] = useState<MainTab>('drive');
  const [activeFile, setActiveFile] = useState<DriveItem | null>(null);
  const [bw, setBw] = useState<BandwidthStats>({ downBytes: 0, upBytes: 0, requests: 0 });

  useEffect(() => {
    const unsub = subscribeBandwidth(setBw);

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

    return unsub;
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
        <div class="brand">
          <span>LiteHub</span>
          <span class="meter" title={`${bw.requests} API requests this session`}>
            ↓ {formatBytes(bw.downBytes)} · ↑ {formatBytes(bw.upBytes)}
          </span>
        </div>
        {authState === 'signed-in' && (
          <div class="row">
            {email && <span class="muted">{email}</span>}
            <button type="button" onClick={() => void handleLogout()}>
              Sign out
            </button>
          </div>
        )}
      </header>

      {authState === 'loading' && (
        <main class="main-content">
          <div class="card muted">Checking session...</div>
        </main>
      )}

      {authState === 'signed-out' && (
        <main class="main-content">
          <div class="card" style={{ maxWidth: '480px', margin: '24px auto', textAlign: 'center' }}>
            <h2 style={{ marginTop: 0 }}>Ultra-Low-Data Google Workspace + YouTube</h2>
            <p class="muted">
              Browse Drive folders, read Google Docs, edit Google Sheets, and watch/read YouTube
              transcripts from one lightweight PWA designed for mobile data.
            </p>
            {authError && (
              <div class="alert error" style={{ marginBottom: '12px', textAlign: 'left' }}>
                Login error: {authError}
              </div>
            )}
            <a href="/api/auth/login">
              <button type="button" class="primary" style={{ width: '100%' }}>
                Sign in with Google
              </button>
            </a>
          </div>
        </main>
      )}

      {authState === 'signed-in' && (
        <>
          <nav class="nav-tabs" aria-label="Primary Navigation">
            <button
              type="button"
              class={`nav-tab${tab === 'drive' ? ' active' : ''}`}
              onClick={() => setTab('drive')}
            >
              Drive
            </button>
            <button
              type="button"
              class={`nav-tab${tab === 'file' ? ' active' : ''}`}
              onClick={() => setTab('file')}
              disabled={!activeFile}
            >
              {activeFile ? `${activeFile.kind === 'doc' ? 'Doc' : 'Sheet'}: ${activeFile.name.slice(0, 14)}` : 'Doc / Sheet'}
            </button>
            <button
              type="button"
              class={`nav-tab${tab === 'youtube' ? ' active' : ''}`}
              onClick={() => setTab('youtube')}
            >
              YouTube
            </button>
          </nav>

          <main class="main-content">
            <div style={{ display: tab === 'drive' ? 'block' : 'none' }}>
              <DriveView onOpenFile={openFile} />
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
        </>
      )}
    </div>
  );
}
