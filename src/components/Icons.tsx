import type { DriveKind } from '../../shared/types.js';

export function BrandLogo() {
  return (
    <svg width="28" height="28" viewBox="0 0 32 32" aria-hidden="true">
      <rect width="32" height="32" rx="9" fill="#2563eb" />
      <path
        d="M9.5 19.5a3.5 3.5 0 0 1-.4-6.97A5.5 5.5 0 0 1 19.6 11a4 4 0 0 1 2.9 6.8"
        fill="none"
        stroke="#fff"
        stroke-width="2.2"
        stroke-linecap="round"
      />
      <rect x="11" y="16" width="10" height="8" rx="2" fill="#3fb950" />
      <path d="M13.5 19h5M13.5 21.5h3.5" stroke="#fff" stroke-width="1.5" stroke-linecap="round" />
    </svg>
  );
}

export function KindIcon({ kind, mimeType = '' }: { kind: DriveKind; mimeType?: string }) {
  if (kind === 'folder') {
    return (
      <svg width="20" height="20" viewBox="0 0 24 24" fill="#fbbf24" aria-hidden="true">
        <path d="M10 4H4a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-8l-2-2Z" />
      </svg>
    );
  }
  if (kind === 'doc') {
    return (
      <svg width="20" height="20" viewBox="0 0 24 24" fill="#2563eb" aria-hidden="true">
        <path d="M6 2h9l5 5v15a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2Zm2 9h8v2H8v-2Zm0 4h8v2H8v-2Zm0-8h5v2H8V7Z" />
      </svg>
    );
  }
  if (kind === 'sheet') {
    return (
      <svg width="20" height="20" viewBox="0 0 24 24" fill="#16a34a" aria-hidden="true">
        <path d="M6 2h9l5 5v15a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2Zm2 8v8h8v-8H8Zm2 2h2v2h-2v-2Zm4 0h2v2h-2v-2Zm-4 4h2v2h-2v-2Zm4 0h2v2h-2v-2Z" />
      </svg>
    );
  }
  const color = mimeType === 'application/pdf' ? '#ef4444' : '#7c3aed';
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill={color} aria-hidden="true">
      <path d="M6 2h8l6 6v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2Zm7 1.5V9h5.5L13 3.5Z" />
    </svg>
  );
}
