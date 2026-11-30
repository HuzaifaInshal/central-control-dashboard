import {
  File,
  FileCode2,
  FileSpreadsheet,
  FileText,
  Folder,
  Image,
} from 'lucide-preact';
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
      <rect x="11" y="16" width="10" height="8" rx="2" fill="#22c55e" />
      <path d="M13.5 19h5M13.5 21.5h3.5" stroke="#fff" stroke-width="1.5" stroke-linecap="round" />
    </svg>
  );
}

export function KindIcon({
  kind,
  mimeType = '',
  name = '',
  size = 18,
}: {
  kind: DriveKind;
  mimeType?: string;
  name?: string;
  size?: number;
}) {
  if (kind === 'folder') {
    return <Folder size={size} color="#f59e0b" fill="#fbbf24" aria-hidden="true" />;
  }
  if (kind === 'doc') {
    return <FileText size={size} color="#2563eb" aria-hidden="true" />;
  }
  if (kind === 'sheet') {
    return <FileSpreadsheet size={size} color="#16a34a" aria-hidden="true" />;
  }
  if (mimeType.startsWith('image/') || /\.(png|jpe?g|gif|webp|svg|avif)$/i.test(name)) {
    return <Image size={size} color="#0ea5e9" aria-hidden="true" />;
  }
  if (mimeType === 'application/pdf' || /\.pdf$/i.test(name)) {
    return <FileText size={size} color="#ef4444" aria-hidden="true" />;
  }
  if (
    mimeType.startsWith('text/') ||
    mimeType === 'application/json' ||
    /\.(md|json|ts|js|py|csv|txt)$/i.test(name)
  ) {
    return <FileCode2 size={size} color="#8b5cf6" aria-hidden="true" />;
  }
  return <File size={size} color="#64748b" aria-hidden="true" />;
}
