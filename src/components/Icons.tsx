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

export function GoogleMark({ size = 18 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="#4285F4"
        d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92a5.07 5.07 0 0 1-2.2 3.31v2.77h3.56c2.09-1.92 3.28-4.74 3.28-8.09Z"
      />
      <path
        fill="#34A853"
        d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.56-2.77c-.98.66-2.23 1.06-3.72 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84A11 11 0 0 0 12 23Z"
      />
      <path
        fill="#FBBC05"
        d="M5.84 14.1A6.6 6.6 0 0 1 5.49 12c0-.73.13-1.43.35-2.1V7.07H2.18A11 11 0 0 0 1 12c0 1.78.43 3.45 1.18 4.93l3.66-2.84Z"
      />
      <path
        fill="#EA4335"
        d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15A10.6 10.6 0 0 0 12 1 11 11 0 0 0 2.18 7.07l3.66 2.84C6.71 7.31 9.14 5.38 12 5.38Z"
      />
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
        color="var(--icon-folder)"
        fill="var(--icon-folder-soft)"
        strokeWidth={1.6}
        aria-hidden="true"
      />
    );
  }
  if (kind === 'doc') {
    return <FileText size={size} color="var(--icon-doc)" strokeWidth={1.7} aria-hidden="true" />;
  }
  if (kind === 'sheet') {
    return (
      <FileSpreadsheet size={size} color="var(--icon-sheet)" strokeWidth={1.7} aria-hidden="true" />
    );
  }
  if (mimeType.startsWith('image/') || /\.(png|jpe?g|gif|webp|svg|avif)$/i.test(name)) {
    return <Image size={size} color="var(--icon-image)" strokeWidth={1.7} aria-hidden="true" />;
  }
  if (mimeType === 'application/pdf' || /\.pdf$/i.test(name)) {
    return <FileText size={size} color="var(--icon-pdf)" strokeWidth={1.7} aria-hidden="true" />;
  }
  if (
    mimeType.startsWith('text/') ||
    mimeType === 'application/json' ||
    /\.(md|json|ts|js|py|csv|txt)$/i.test(name)
  ) {
    return <FileCode2 size={size} color="var(--icon-code)" strokeWidth={1.7} aria-hidden="true" />;
  }
  return <File size={size} color="var(--icon-file)" strokeWidth={1.7} aria-hidden="true" />;
}
