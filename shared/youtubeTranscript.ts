import type { TranscriptSegment } from './types.js';

export interface CaptionTrackInfo {
  baseUrl: string;
  languageCode: string;
  kind?: string;
}

export function extractCaptionTracksFromHtml(html: string): CaptionTrackInfo[] {
  const marker = '"captionTracks":';
  const idx = html.indexOf(marker);
  if (idx === -1) return [];

  const start = html.indexOf('[', idx + marker.length);
  if (start === -1) return [];

  // Walk brackets carefully while respecting JSON strings
  let depth = 0;
  let inString = false;
  let escaped = false;
  let end = -1;

  for (let i = start; i < html.length; i++) {
    const ch = html[i];
    if (escaped) {
      escaped = false;
      continue;
    }
    if (ch === '\\' && inString) {
      escaped = true;
      continue;
    }
    if (ch === '"') {
      inString = !inString;
      continue;
    }
    if (inString) continue;
    if (ch === '[') depth++;
    else if (ch === ']') {
      depth--;
      if (depth === 0) {
        end = i;
        break;
      }
    }
  }

  if (end === -1) return [];

  try {
    const raw = JSON.parse(html.slice(start, end + 1)) as Array<{
      baseUrl?: string;
      languageCode?: string;
      kind?: string;
    }>;
    return raw
      .filter((t): t is { baseUrl: string; languageCode?: string; kind?: string } => Boolean(t.baseUrl))
      .map((t) => ({
        baseUrl: t.baseUrl,
        languageCode: t.languageCode ?? 'en',
        kind: t.kind,
      }));
  } catch {
    return [];
  }
}

export function pickPreferredCaptionTrack(tracks: CaptionTrackInfo[]): CaptionTrackInfo | null {
  if (tracks.length === 0) return null;
  const manualEn = tracks.find((t) => t.languageCode.startsWith('en') && t.kind !== 'asr');
  if (manualEn) return manualEn;
  const anyEn = tracks.find((t) => t.languageCode.startsWith('en'));
  if (anyEn) return anyEn;
  const anyManual = tracks.find((t) => t.kind !== 'asr');
  return anyManual ?? tracks[0];
}

export function parseJson3Transcript(json3: {
  events?: Array<{
    tStartMs?: number;
    dDurationMs?: number;
    segs?: Array<{ utf8?: string }>;
  }>;
}): TranscriptSegment[] {
  const segments: TranscriptSegment[] = [];
  for (const ev of json3.events ?? []) {
    if (!ev.segs || ev.tStartMs === undefined) continue;
    const text = ev.segs
      .map((s) => s.utf8 ?? '')
      .join('')
      .replace(/\s+/g, ' ')
      .trim();
    if (!text) continue;
    segments.push({
      startSec: Math.floor(ev.tStartMs / 1000),
      durationSec: Math.max(1, Math.round((ev.dDurationMs ?? 2000) / 1000)),
      text,
    });
  }
  return segments;
}

export function formatIsoDuration(iso: string | null | undefined): string | undefined {
  if (!iso) return undefined;
  const m = iso.match(/^PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/);
  if (!m) return undefined;
  const h = Number(m[1] ?? 0);
  const min = Number(m[2] ?? 0);
  const s = Number(m[3] ?? 0);
  const pad = (n: number) => String(n).padStart(2, '0');
  return h > 0 ? `${h}:${pad(min)}:${pad(s)}` : `${min}:${pad(s)}`;
}
