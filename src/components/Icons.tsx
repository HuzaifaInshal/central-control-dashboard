import {
  File,
  FileCode2,
  FileSpreadsheet,
  FileText,
  Folder,
  Image,
} from 'lucide-preact';
import type { DriveKind } from '../../shared/types.js';

export function BrandLogo({ size = 22 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden="true">
      <path d="M16 3 25 14 16 29 7 14Z" fill="#7c3aed" />
      <path d="M16 3 25 14H16Z" fill="#a882ff" />
      <path d="M16 29 25 14H16Z" fill="#5b21b6" />
    </svg>
  );
}

export function KindIcon({
  kind,
  mimeType = '',
  name = '',
  size = 16,
}: {
  kind: DriveKind;
  mimeType?: string;
  name?: string;
  size?: number;
}) {
  if (kind === 'folder') {
    return (
      <Folder
        size={size}
        color="var(--text-muted)"
        fill="var(--text-faint)"
        strokeWidth={1.6}
        aria-hidden="true"
      />
    );
  }
  if (kind === 'doc') {
    return <FileText size={size} color="#8b8ff5" strokeWidth={1.7} aria-hidden="true" />;
  }
  if (kind === 'sheet') {
    return <FileSpreadsheet size={size} color="#4ea88a" strokeWidth={1.7} aria-hidden="true" />;
  }
  if (mimeType.startsWith('image/') || /\.(png|jpe?g|gif|webp|svg|avif)$/i.test(name)) {
    return <Image size={size} color="#8ab4f8" strokeWidth={1.7} aria-hidden="true" />;
  }
  if (mimeType === 'application/pdf' || /\.pdf$/i.test(name)) {
    return <FileText size={size} color="#e06c75" strokeWidth={1.7} aria-hidden="true" />;
  }
  if (
    mimeType.startsWith('text/') ||
    mimeType === 'application/json' ||
    /\.(md|json|ts|js|py|csv|txt)$/i.test(name)
  ) {
    return <FileCode2 size={size} color="#c678dd" strokeWidth={1.7} aria-hidden="true" />;
  }
  return <File size={size} color="var(--text-muted)" strokeWidth={1.7} aria-hidden="true" />;
}
