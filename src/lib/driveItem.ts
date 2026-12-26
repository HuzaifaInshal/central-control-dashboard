import type { DriveItem } from '../../shared/types.js';

export function friendlyMime(item: DriveItem): string {
  if (item.kind === 'folder') return 'Folder';
  if (item.kind === 'doc') return 'Google Doc';
  if (item.kind === 'sheet') return 'Google Sheet';
  const m = item.mimeType;
  if (m === 'application/vnd.google-apps.presentation') return 'Slides';
  if (m === 'application/vnd.google-apps.form') return 'Form';
  if (m === 'application/pdf' || /\.pdf$/i.test(item.name)) return 'PDF';
  if (m.startsWith('image/') || /\.(png|jpe?g|gif|webp|svg|avif)$/i.test(item.name)) return 'Image';
  if (m.startsWith('video/')) return 'Video';
  if (m.startsWith('audio/')) return 'Audio';
  if (m.startsWith('text/') || m === 'application/json') return 'Text';
  return 'File';
}

export function isMediaOrText(item: DriveItem): boolean {
  if (item.mimeType === 'application/pdf' || item.mimeType.startsWith('image/')) return true;
  if (
    item.mimeType.startsWith('text/') ||
    item.mimeType === 'application/json' ||
    item.mimeType === 'application/xml'
  ) {
    return true;
  }
  return /\.(pdf|png|jpe?g|gif|webp|svg|avif|txt|md|csv|json|xml|yaml|yml|log|ts|tsx|js|py|html|css)$/i.test(
    item.name,
  );
}

export function formatDate(iso: string): string {
  if (!iso) return '—';
  return iso.slice(0, 10);
}
