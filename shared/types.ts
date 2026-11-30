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
  strike?: boolean;
  code?: boolean;
  color?: string;
  bg?: string;
  link?: string;
}

export type DocAlign = 'left' | 'center' | 'right' | 'justify';

export type DocBlock =
  | {
      type: 'heading';
      level: 1 | 2 | 3 | 4 | 5 | 6;
      align?: DocAlign;
      spans: DocSpan[];
    }
  | {
      type: 'paragraph';
      align?: DocAlign;
      spans: DocSpan[];
    }
  | {
      type: 'list-item';
      ordered: boolean;
      checked?: boolean;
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

export interface SheetCellStyle {
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  strike?: boolean;
  align?: 'left' | 'center' | 'right';
  color?: string;
  bg?: string;
  numberFormat?: string;
}

export interface CompactSheet {
  id: string;
  title: string;
  tabs: SheetTabInfo[];
  activeTab: string;
  startRow: number;
  endRow: number;
  totalRows: number;
  /** Display values */
  values: string[][];
  /** Parallel formula matrix only when at least one cell in range has a formula */
  formulas?: (string | null)[][];
  /** Sparse cell formatting keyed by "row1Based:col1Based" */
  styles?: Record<string, SheetCellStyle>;
  /** Column widths in pixels */
  colWidths?: number[];
}

export interface SheetCellEdit {
  /** 1-based row index in the sheet */
  row: number;
  /** 1-based column index in the sheet */
  col: number;
  /** Raw input value or formula (e.g. "=SUM(A1:A5)") */
  value: string;
}

export interface SheetStyleEdit {
  row: number;
  col: number;
  style: SheetCellStyle;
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
