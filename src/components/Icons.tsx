import type { DriveKind } from '../../shared/types.js';

export function KindIcon({ kind }: { kind: DriveKind }) {
  if (kind === 'folder') {
    return (
      <svg width="18" height="18" viewBox="0 0 24 24" fill="#8b949e" aria-hidden="true">
        <path d="M10 4H4a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-8l-2-2Z" />
      </svg>
    );
  }
  if (kind === 'doc') {
    return (
      <svg width="18" height="18" viewBox="0 0 24 24" fill="#58a6ff" aria-hidden="true">
        <path d="M6 2h9l5 5v15a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2Zm2 9h8v2H8v-2Zm0 4h8v2H8v-2Zm0-8h5v2H8V7Z" />
      </svg>
    );
  }
  if (kind === 'sheet') {
    return (
      <svg width="18" height="18" viewBox="0 0 24 24" fill="#3fb950" aria-hidden="true">
        <path d="M6 2h9l5 5v15a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2Zm2 8v8h8v-8H8Zm2 2h2v2h-2v-2Zm4 0h2v2h-2v-2Zm-4 4h2v2h-2v-2Zm4 0h2v2h-2v-2Z" />
      </svg>
    );
  }
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="#d2a8ff" aria-hidden="true">
      <path d="M6 2h8l6 6v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2Zm7 1.5V9h5.5L13 3.5Z" />
    </svg>
  );
}
