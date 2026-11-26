import { drive as createDriveClient } from '@googleapis/drive';
import { auth as ytAuth, youtube as createYouTubeClient } from '@googleapis/youtube';
import type { VercelRequest, VercelResponse } from '@vercel/node';
import type {
  YouTubePlaylistSummary,
  YouTubeQueueItem,
  YouTubeVideoSummary,
} from '../../shared/types.js';
import {
  extractCaptionTracksFromHtml,
  formatIsoDuration,
  parseJson3Transcript,
  pickPreferredCaptionTrack,
} from '../../shared/youtubeTranscript.js';
import { requireGoogleAuth } from '../_lib/googleAuth.js';
import { getQueryParam, readJsonBody, sendError, sendJson } from '../_lib/http.js';

const QUEUE_FILENAME = 'litehub-youtube-queue.json';

function extractYouTubeId(input: string): string | null {
  const trimmed = input.trim();
  if (/^[a-zA-Z0-9_-]{11}$/.test(trimmed)) return trimmed;
  try {
    const u = new URL(trimmed);
    if (u.hostname.includes('youtu.be')) {
      const id = u.pathname.replace(/^\//, '').slice(0, 11);
      return /^[a-zA-Z0-9_-]{11}$/.test(id) ? id : null;
    }
    const v = u.searchParams.get('v');
    if (v && /^[a-zA-Z0-9_-]{11}$/.test(v)) return v;
    const parts = u.pathname.split('/').filter(Boolean);
    const embedIdx = parts.findIndex((p) => p === 'embed' || p === 'shorts' || p === 'live');
    if (embedIdx !== -1 && parts[embedIdx + 1]) {
      const id = parts[embedIdx + 1].slice(0, 11);
      return /^[a-zA-Z0-9_-]{11}$/.test(id) ? id : null;
    }
  } catch {
    return null;
  }
  return null;
}

export default async function handler(req: VercelRequest, res: VercelResponse): Promise<void> {
  const action = getQueryParam(req, 'action');
  const session = await requireGoogleAuth(req, res);

  if (!session) {
    sendError(res, 401, 'Unauthorized');
    return;
  }

  const ytOAuth = new ytAuth.OAuth2();
  ytOAuth.setCredentials({ access_token: session.session.access_token });
  const yt = createYouTubeClient({ version: 'v3', auth: ytOAuth });

  if (action === 'search' && req.method === 'GET') {
    const q = (getQueryParam(req, 'q') || '').trim();
    if (!q) {
      sendError(res, 400, 'Search query q is required');
      return;
    }

    try {
      // If user pasted a direct YouTube URL or ID, fetch just that 1 video (saves quota + data!)
      const directId = extractYouTubeId(q);
      if (directId) {
        const vRes = await yt.videos.list({
          part: ['snippet', 'contentDetails', 'statistics'],
          id: [directId],
          fields:
            'items(id,snippet(title,channelTitle,publishedAt),contentDetails/duration,statistics/viewCount)',
        });
        const items: YouTubeVideoSummary[] = (vRes.data.items ?? []).map((v) => ({
          id: v.id ?? directId,
          title: v.snippet?.title ?? 'Video',
          channelTitle: v.snippet?.channelTitle ?? '',
          publishedAt: v.snippet?.publishedAt ?? undefined,
          duration: formatIsoDuration(v.contentDetails?.duration),
          viewCount: v.statistics?.viewCount ?? undefined,
        }));
        sendJson(res, 200, { items });
        return;
      }

      const searchRes = await yt.search.list({
        part: ['snippet'],
        q,
        type: ['video'],
        maxResults: 15,
        fields: 'items(id/videoId,snippet(title,channelTitle,publishedAt))',
      });

      const rawItems = searchRes.data.items ?? [];
      const ids = rawItems.map((i) => i.id?.videoId).filter((v): v is string => Boolean(v));

      const detailsById = new Map<string, { duration?: string; viewCount?: string }>();
      if (ids.length > 0) {
        const vRes = await yt.videos.list({
          part: ['contentDetails', 'statistics'],
          id: ids,
          fields: 'items(id,contentDetails/duration,statistics/viewCount)',
        });
        for (const v of vRes.data.items ?? []) {
          if (v.id) {
            detailsById.set(v.id, {
              duration: formatIsoDuration(v.contentDetails?.duration),
              viewCount: v.statistics?.viewCount ?? undefined,
            });
          }
        }
      }

      const items: YouTubeVideoSummary[] = rawItems
        .filter((i) => Boolean(i.id?.videoId))
        .map((i) => {
          const id = i.id!.videoId!;
          const extra = detailsById.get(id);
          return {
            id,
            title: i.snippet?.title ?? 'Untitled',
            channelTitle: i.snippet?.channelTitle ?? '',
            publishedAt: i.snippet?.publishedAt ?? undefined,
            duration: extra?.duration,
            viewCount: extra?.viewCount,
          };
        });

      sendJson(res, 200, { items });
    } catch (err) {
      sendError(res, 500, err instanceof Error ? err.message : 'YouTube search failed');
    }
    return;
  }

  if (action === 'playlists' && req.method === 'GET') {
    try {
      const pRes = await yt.playlists.list({
        part: ['snippet', 'contentDetails'],
        mine: true,
        maxResults: 50,
        fields: 'items(id,snippet/title,contentDetails/itemCount)',
      });
      const items: YouTubePlaylistSummary[] = (pRes.data.items ?? []).map((p) => ({
        id: p.id ?? '',
        title: p.snippet?.title ?? 'Playlist',
        itemCount: p.contentDetails?.itemCount ?? 0,
      }));
      sendJson(res, 200, { items });
    } catch (err) {
      sendError(res, 500, err instanceof Error ? err.message : 'Failed to load playlists');
    }
    return;
  }

  if (action === 'playlist-items' && req.method === 'GET') {
    const playlistId = getQueryParam(req, 'playlistId');
    if (!playlistId) {
      sendError(res, 400, 'playlistId is required');
      return;
    }
    try {
      const plRes = await yt.playlistItems.list({
        part: ['snippet'],
        playlistId,
        maxResults: 30,
        fields: 'items(snippet(title,videoOwnerChannelTitle,channelTitle,resourceId/videoId,publishedAt))',
      });
      const items: YouTubeVideoSummary[] = (plRes.data.items ?? [])
        .filter((it) => Boolean(it.snippet?.resourceId?.videoId))
        .map((it) => ({
          id: it.snippet!.resourceId!.videoId!,
          title: it.snippet?.title ?? 'Video',
          channelTitle:
            it.snippet?.videoOwnerChannelTitle ?? it.snippet?.channelTitle ?? '',
          publishedAt: it.snippet?.publishedAt ?? undefined,
        }));
      sendJson(res, 200, { items });
    } catch (err) {
      sendError(res, 500, err instanceof Error ? err.message : 'Failed to load playlist items');
    }
    return;
  }

  if (action === 'transcript' && req.method === 'GET') {
    const videoId = getQueryParam(req, 'videoId');
    if (!videoId || !/^[a-zA-Z0-9_-]{11}$/.test(videoId)) {
      sendError(res, 400, 'Valid 11-character videoId is required');
      return;
    }
    try {
      const pageRes = await fetch(`https://www.youtube.com/watch?v=${videoId}&hl=en`, {
        headers: {
          'User-Agent':
            'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36',
          'Accept-Language': 'en-US,en;q=0.9',
        },
      });
      if (!pageRes.ok) {
        sendError(res, 502, `YouTube returned status ${pageRes.status}`);
        return;
      }
      const html = await pageRes.text();
      const tracks = extractCaptionTracksFromHtml(html);
      const track = pickPreferredCaptionTrack(tracks);
      if (!track) {
        sendJson(res, 200, {
          videoId,
          language: 'none',
          segments: [],
          unavailableReason: 'No captions available (or YouTube withheld captions for this server IP).',
        });
        return;
      }

      const sep = track.baseUrl.includes('?') ? '&' : '?';
      const capRes = await fetch(`${track.baseUrl}${sep}fmt=json3`);
      if (!capRes.ok) {
        sendError(res, 502, 'Failed to fetch caption track');
        return;
      }
      const json3 = (await capRes.json()) as Parameters<typeof parseJson3Transcript>[0];
      const segments = parseJson3Transcript(json3);
      sendJson(res, 200, {
        videoId,
        language: track.languageCode,
        segments,
      });
    } catch (err) {
      sendError(res, 500, err instanceof Error ? err.message : 'Transcript fetch failed');
    }
    return;
  }

  if (action === 'queue') {
    const drive = createDriveClient({ version: 'v3', auth: session.auth });

    try {
      const existing = await drive.files.list({
        spaces: 'appDataFolder',
        q: `name = '${QUEUE_FILENAME}' and trashed = false`,
        fields: 'files(id,name,modifiedTime)',
        pageSize: 1,
      });
      const fileId = existing.data.files?.[0]?.id;

      if (req.method === 'GET') {
        if (!fileId) {
          sendJson(res, 200, { items: [] });
          return;
        }
        const media = await drive.files.get(
          { fileId, alt: 'media' },
          { responseType: 'json' },
        );
        const data = (media.data as { items?: YouTubeQueueItem[] } | null) ?? { items: [] };
        sendJson(res, 200, { items: Array.isArray(data.items) ? data.items : [] });
        return;
      }

      if (req.method === 'POST') {
        const body = await readJsonBody<{ items?: YouTubeQueueItem[] }>(req);
        const items = Array.isArray(body.items) ? body.items : [];
        const payload = JSON.stringify({ items });

        if (!fileId) {
          await drive.files.create({
            requestBody: {
              name: QUEUE_FILENAME,
              parents: ['appDataFolder'],
            },
            media: {
              mimeType: 'application/json',
              body: payload,
            },
            fields: 'id',
          });
        } else {
          await drive.files.update({
            fileId,
            media: {
              mimeType: 'application/json',
              body: payload,
            },
            fields: 'id',
          });
        }

        sendJson(res, 200, { ok: true, count: items.length });
        return;
      }
    } catch (err) {
      sendError(res, 500, err instanceof Error ? err.message : 'Queue storage error');
      return;
    }
  }

  sendError(res, 404, 'Unknown YouTube action');
}
