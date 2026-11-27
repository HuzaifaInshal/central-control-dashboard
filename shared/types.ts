export type DriveKind = 'folder' | 'doc' | 'sheet' | 'file';

export interface DriveItem {
  id: string;
  name: string;
  kind: DriveKind;
  mimeType: string;
  modifiedTime: string;
  sizeBytes?: number;
  webViewLink?: string;
  parents?: string[];
}

export interface DriveListResponse {
  folderId: string;
  breadcrumbs: Array<{ id: string; name: string }>;
  items: DriveItem[];
}

export interface DocSpan {
  text: string;
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  code?: boolean;
  link?: string;
}

export type DocBlock =
  | {
      type: 'heading';
      level: 1 | 2 | 3 | 4 | 5 | 6;
      spans: DocSpan[];
    }
  | {
      type: 'paragraph';
      spans: DocSpan[];
    }
  | {
      type: 'list-item';
      ordered: boolean;
      nesting: number;
      spans: DocSpan[];
    }
  | {
      type: 'table';
      rows: DocSpan[][][];
    }
  | {
      type: 'hr';
    };

export interface CompactDoc {
  id: string;
  title: string;
  revisionId?: string;
  bodyEndIndex: number;
  hasComplexElements: boolean;
  canEditFull: boolean;
  blocks: DocBlock[];
}

export interface SheetTabInfo {
  sheetId: number;
  title: string;
  rowCount: number;
  columnCount: number;
}

export interface CompactSheet {
  id: string;
  title: string;
  tabs: SheetTabInfo[];
  activeTab: string;
  startRow: number;
  endRow: number;
  totalRows: number;
  /** Display values (or formula string when cell contains a formula) */
  values: string[][];
  /** Parallel formula matrix only when at least one cell in range has a formula */
  formulas?: (string | null)[][];
}

export interface SheetCellEdit {
  /** 1-based row index in the sheet */
  row: number;
  /** 1-based column index in the sheet */
  col: number;
  /** Raw input value or formula (e.g. "=SUM(A1:A5)") */
  value: string;
}

export interface YouTubeVideoSummary {
  id: string;
  title: string;
  channelTitle: string;
  publishedAt?: string;
  duration?: string;
  viewCount?: string;
}

export interface YouTubePlaylistSummary {
  id: string;
  title: string;
  itemCount: number;
}

export interface TranscriptSegment {
  startSec: number;
  durationSec: number;
  text: string;
}

export interface YouTubeTranscriptResponse {
  videoId: string;
  language: string;
  segments: TranscriptSegment[];
}

export interface YouTubeQueueItem {
  id: string;
  title: string;
  channelTitle: string;
  duration?: string;
  addedAt: string;
  notes?: string;
}
