import { useEffect, useState } from 'preact/hooks';
import type {
  YouTubePlaylistSummary,
  YouTubeQueueItem,
  YouTubeTranscriptResponse,
  YouTubeVideoSummary,
} from '../../shared/types.js';
import { api } from '../lib/api.js';
import { readCache, writeCache } from '../lib/cache.js';

type SubTab = 'queue' | 'search' | 'playlists';

function formatSec(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export function YouTubeView() {
  const [subTab, setSubTab] = useState<SubTab>('queue');
  const [queue, setQueue] = useState<YouTubeQueueItem[]>([]);
  const [queueLoaded, setQueueLoaded] = useState(false);

  const [query, setQuery] = useState('');
  const [searchResults, setSearchResults] = useState<YouTubeVideoSummary[]>([]);
  const [playlists, setPlaylists] = useState<YouTubePlaylistSummary[]>([]);
  const [activePlaylist, setActivePlaylist] = useState<string | null>(null);
  const [playlistItems, setPlaylistItems] = useState<YouTubeVideoSummary[]>([]);

  const [selectedVideo, setSelectedVideo] = useState<YouTubeVideoSummary | null>(null);
  const [playerMounted, setPlayerMounted] = useState(false);
  const [transcript, setTranscript] = useState<
    (YouTubeTranscriptResponse & { unavailableReason?: string }) | null
  >(null);
  const [transcriptFilter, setTranscriptFilter] = useState('');
  const [noteInput, setNoteInput] = useState('');

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  async function loadQueue(force = false) {
    if (!force) {
      const cached = await readCache<YouTubeQueueItem[]>('yt:queue');
      if (cached) {
        setQueue(cached.data);
        setQueueLoaded(true);
        return;
      }
    }
    setLoading(true);
    try {
      const res = await api.getQueue();
      setQueue(res.items);
      setQueueLoaded(true);
      await writeCache('yt:queue', res.items);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load queue');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadQueue(false);
  }, []);

  async function persistQueue(next: YouTubeQueueItem[]) {
    setQueue(next);
    await writeCache('yt:queue', next);
    try {
      await api.saveQueue(next);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to sync queue to Drive appDataFolder');
    }
  }

  function isQueued(id: string): boolean {
    return queue.some((q) => q.id === id);
  }

  async function toggleQueue(video: YouTubeVideoSummary) {
    if (isQueued(video.id)) {
      await persistQueue(queue.filter((q) => q.id !== video.id));
    } else {
      const item: YouTubeQueueItem = {
        id: video.id,
        title: video.title,
        channelTitle: video.channelTitle,
        duration: video.duration,
        addedAt: new Date().toISOString(),
      };
      await persistQueue([item, ...queue]);
    }
  }

  async function saveVideoNote(videoId: string) {
    const next = queue.map((q) => (q.id === videoId ? { ...q, notes: noteInput } : q));
    await persistQueue(next);
  }

  async function handleSearch(e: Event) {
    e.preventDefault();
    if (!query.trim()) return;
    setLoading(true);
    setError('');
    try {
      const res = await api.searchYouTube(query.trim());
      setSearchResults(res.items);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Search failed');
    } finally {
      setLoading(false);
    }
  }

  async function openPlaylists() {
    setSubTab('playlists');
    if (playlists.length > 0) return;
    setLoading(true);
    setError('');
    try {
      const res = await api.listPlaylists();
      setPlaylists(res.items);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load playlists');
    } finally {
      setLoading(false);
    }
  }

  async function loadPlaylistVideos(playlistId: string) {
    setActivePlaylist(playlistId);
    setLoading(true);
    setError('');
    try {
      const res = await api.listPlaylistItems(playlistId);
      setPlaylistItems(res.items);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load playlist videos');
    } finally {
      setLoading(false);
    }
  }

  function selectVideo(v: YouTubeVideoSummary) {
    setSelectedVideo(v);
    setPlayerMounted(false);
    setTranscript(null);
    setTranscriptFilter('');
    const qItem = queue.find((q) => q.id === v.id);
    setNoteInput(qItem?.notes ?? '');
  }

  async function loadTranscript(videoId: string) {
    setError('');
    const key = `yt:transcript:${videoId}`;
    const cached = await readCache<YouTubeTranscriptResponse & { unavailableReason?: string }>(key);
    if (cached) {
      setTranscript(cached.data);
      return;
    }
    setLoading(true);
    try {
      const res = await api.getTranscript(videoId);
      setTranscript(res);
      await writeCache(key, res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to fetch transcript');
    } finally {
      setLoading(false);
    }
  }

  function renderVideoList(items: YouTubeVideoSummary[]) {
    if (items.length === 0) {
      return <div class="file-row muted">No videos yet.</div>;
    }
    return items.map((v, idx) => (
      <div
        key={v.id}
        class={`file-row${selectedVideo?.id === v.id ? ' selected' : ''}`}
        onClick={() => selectVideo(v)}
      >
        <span class="muted" style={{ width: '20px', fontWeight: 600 }}>
          {idx + 1}
        </span>
        <div class="grow" style={{ minWidth: 0 }}>
          <div class="item-title">{v.title}</div>
          <div class="muted">{v.channelTitle}</div>
        </div>
        {v.duration && <span class="badge">{v.duration}</span>}
        <div class="row" style={{ gap: '6px' }} onClick={(e) => e.stopPropagation()}>
          <button
            type="button"
            class={isQueued(v.id) ? 'badge blue' : ''}
            style={{ minHeight: '30px', padding: '3px 10px' }}
            onClick={() => void toggleQueue(v)}
          >
            {isQueued(v.id) ? 'Saved ✓' : '+ Queue'}
          </button>
          <button
            type="button"
            style={{ minHeight: '30px', padding: '3px 10px' }}
            onClick={() => selectVideo(v)}
          >
            Open
          </button>
        </div>
      </div>
    ));
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
      <div class="card" style={{ paddingBottom: 0 }}>
        <div class="row" style={{ justifyContent: 'space-between', marginBottom: '6px' }}>
          <strong style={{ fontSize: '15px' }}>Data-Saver YouTube Hub</strong>
          <button type="button" onClick={() => void loadQueue(true)} disabled={loading}>
            ↻ Sync Queue
          </button>
        </div>
        <div class="yt-tabs">
          <button
            type="button"
            class={`yt-tab${subTab === 'queue' ? ' active' : ''}`}
            onClick={() => setSubTab('queue')}
          >
            Queue ({queue.length})
          </button>
          <button
            type="button"
            class={`yt-tab${subTab === 'search' ? ' active' : ''}`}
            onClick={() => setSubTab('search')}
          >
            Search / URL
          </button>
          <button
            type="button"
            class={`yt-tab${subTab === 'playlists' ? ' active' : ''}`}
            onClick={() => void openPlaylists()}
          >
            Playlists
          </button>
        </div>
      </div>

      {error && <div class="alert error">{error}</div>}

      {selectedVideo && (
        <div class="card" style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
          <div class="row" style={{ justifyContent: 'space-between' }}>
            <div class="grow">
              <div class="muted" style={{ fontWeight: 600 }}>Focused Video Deck</div>
              <strong style={{ fontSize: '16px' }}>{selectedVideo.title}</strong>
              <div class="muted">
                {selectedVideo.channelTitle}
                {selectedVideo.duration ? ` · ${selectedVideo.duration}` : ''}
              </div>
            </div>
            <button
              type="button"
              onClick={() => {
                setPlayerMounted(false);
                setSelectedVideo(null);
              }}
            >
              Close
            </button>
          </div>

          <div class="row">
            <button
              type="button"
              class={playerMounted ? 'danger' : 'primary'}
              onClick={() => setPlayerMounted((p) => !p)}
            >
              {playerMounted ? 'Unload Video Player' : 'Load Video Player (On Tap)'}
            </button>
            <button
              type="button"
              onClick={() => void loadTranscript(selectedVideo.id)}
              disabled={loading}
            >
              {transcript ? 'Transcript Loaded' : 'Read Transcript (Low Data)'}
            </button>
            <button type="button" onClick={() => void toggleQueue(selectedVideo)}>
              {isQueued(selectedVideo.id) ? 'Remove from Queue' : '+ Save to Queue'}
            </button>
          </div>

          {playerMounted && (
            <>
              <div class="alert info">
                Tip: Tap ⚙ inside the player to set 144p/240p/360p. If video playback is blocked on
                restricted Wi-Fi (e.g. a library firewall blocking <code>youtube-nocookie.com</code>),
                use <strong>Read Transcript</strong> above.
              </div>
              <div class="video-frame-wrap">
                <iframe
                  src={`https://www.youtube-nocookie.com/embed/${encodeURIComponent(selectedVideo.id)}?rel=0&modestbranding=1`}
                  title={selectedVideo.title}
                  allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                  allowFullScreen
                />
              </div>
            </>
          )}

          {transcript && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
              <div class="row">
                <input
                  class="grow"
                  type="search"
                  placeholder="Filter transcript text..."
                  value={transcriptFilter}
                  onInput={(e) => setTranscriptFilter((e.target as HTMLInputElement).value)}
                />
                <span class="badge blue">{transcript.language}</span>
              </div>
              {transcript.unavailableReason && (
                <div class="alert info">{transcript.unavailableReason}</div>
              )}
              <div class="transcript-box">
                {transcript.segments
                  .filter(
                    (s) =>
                      !transcriptFilter.trim() ||
                      s.text.toLowerCase().includes(transcriptFilter.toLowerCase()),
                  )
                  .map((s, idx) => (
                    <div key={idx} style={{ fontSize: '13px' }}>
                      <span class="ts-pill">{formatSec(s.startSec)}</span>
                      <span>{s.text}</span>
                    </div>
                  ))}
              </div>
            </div>
          )}

          {isQueued(selectedVideo.id) && (
            <div class="row">
              <input
                class="grow"
                type="text"
                placeholder="Save note to Queue (stored in Drive appDataFolder)..."
                value={noteInput}
                onInput={(e) => setNoteInput((e.target as HTMLInputElement).value)}
              />
              <button
                type="button"
                class="primary"
                onClick={() => void saveVideoNote(selectedVideo.id)}
              >
                Save Note
              </button>
            </div>
          )}
        </div>
      )}

      {subTab === 'queue' && (
        <div class="file-table-wrap">
          {!queueLoaded && loading && <div class="file-row muted">Loading saved queue...</div>}
          {queueLoaded && renderVideoList(queue)}
        </div>
      )}

      {subTab === 'search' && (
        <>
          <form class="card row" onSubmit={handleSearch}>
            <input
              class="grow"
              type="search"
              placeholder="Search YouTube or paste a video URL / ID..."
              value={query}
              onInput={(e) => setQuery((e.target as HTMLInputElement).value)}
            />
            <button type="submit" class="primary" disabled={loading || !query.trim()}>
              {loading ? '...' : 'Search'}
            </button>
          </form>
          <div class="file-table-wrap">{renderVideoList(searchResults)}</div>
        </>
      )}

      {subTab === 'playlists' && (
        <>
          <div class="file-table-wrap">
            {playlists.length === 0 && !loading && (
              <div class="file-row muted">No playlists found on this account.</div>
            )}
            {playlists.map((pl) => (
              <div
                key={pl.id}
                class={`file-row${activePlaylist === pl.id ? ' selected' : ''}`}
                onClick={() => void loadPlaylistVideos(pl.id)}
              >
                <div class="grow">
                  <div class="item-title">{pl.title}</div>
                  <div class="muted">{pl.itemCount} videos</div>
                </div>
                <button
                  type="button"
                  class={activePlaylist === pl.id ? 'primary' : ''}
                  onClick={() => void loadPlaylistVideos(pl.id)}
                >
                  Open
                </button>
              </div>
            ))}
          </div>
          {activePlaylist && <div class="file-table-wrap">{renderVideoList(playlistItems)}</div>}
        </>
      )}
    </div>
  );
}
