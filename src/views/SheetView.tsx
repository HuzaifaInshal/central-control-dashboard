import jspreadsheet from 'jspreadsheet-ce';
import 'jsuites/dist/jsuites.css';
import 'jspreadsheet-ce/dist/jspreadsheet.css';
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  ArrowDownAZ,
  ArrowUpZA,
  Bold,
  Columns3,
  DollarSign,
  ExternalLink,
  Italic,
  Percent,
  Plus,
  Redo2,
  RefreshCw,
  Rows3,
  Save,
  Strikethrough,
  Trash2,
  Underline,
  Undo2,
} from 'lucide-preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { columnIndexToLetter } from '../../shared/sheetsMapper.js';
import type {
  CompactSheet,
  SheetCellEdit,
  SheetCellStyle,
  SheetStyleEdit,
} from '../../shared/types.js';
import { api } from '../lib/api.js';
import { readCache, writeCache } from '../lib/cache.js';

interface Props {
  sheetId: string;
  initialName?: string;
  onBack: () => void;
}

const PAGE_SIZE = 100;

const TEXT_COLORS = [
  ['Text: Default', '#0f172a'],
  ['Text: Blue', '#2563eb'],
  ['Text: Green', '#16a34a'],
  ['Text: Red', '#dc2626'],
  ['Text: Amber', '#d97706'],
  ['Text: Purple', '#7c3aed'],
];

const BG_COLORS = [
  ['Fill: None', ''],
  ['Fill: Yellow', '#fef08a'],
  ['Fill: Green', '#dcfce7'],
  ['Fill: Blue', '#dbeafe'],
  ['Fill: Red', '#fee2e2'],
  ['Fill: Gray', '#f1f5f9'],
];

function styleToCssString(s: SheetCellStyle): string {
  const parts: string[] = [];
  if (s.bold) parts.push('font-weight:bold');
  if (s.italic) parts.push('font-style:italic');
  if (s.underline && s.strike) parts.push('text-decoration:underline line-through');
  else if (s.underline) parts.push('text-decoration:underline');
  else if (s.strike) parts.push('text-decoration:line-through');
  if (s.align) parts.push(`text-align:${s.align}`);
  if (s.color) parts.push(`color:${s.color}`);
  if (s.bg) parts.push(`background-color:${s.bg}`);
  return parts.join(';');
}

export function SheetView({ sheetId, initialName, onBack }: Props) {
  const [sheet, setSheet] = useState<CompactSheet | null>(null);
  const [activeTab, setActiveTab] = useState<string | undefined>(undefined);
  const [startRow, setStartRow] = useState(1);
  const [fromCache, setFromCache] = useState(false);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const [selRange, setSelRange] = useState({ x1: 0, y1: 0, x2: 0, y2: 0 });
  const [formulaText, setFormulaText] = useState('');
  const [dirtyValues, setDirtyValues] = useState<Record<string, SheetCellEdit>>({});
  const [dirtyStyles, setDirtyStyles] = useState<Record<string, SheetStyleEdit>>({});

  const hostRef = useRef<HTMLDivElement>(null);
  const wsRef = useRef<jspreadsheet.WorksheetInstance | null>(null);
  const sheetRef = useRef<CompactSheet | null>(null);
  const localStylesRef = useRef<Record<string, SheetCellStyle>>({});
  sheetRef.current = sheet;

  async function load(tab?: string, rowStart = 1, force = false) {
    setError('');
    setNotice('');
    const cacheKey = `sheet:${sheetId}:${tab ?? 'default'}:${rowStart}`;
    if (!force) {
      const cached = await readCache<CompactSheet>(cacheKey);
      if (cached) {
        setSheet(cached.data);
        setActiveTab(cached.data.activeTab);
        setFromCache(true);
        return;
      }
    }

    setLoading(true);
    try {
      const fresh = await api.readSheet(sheetId, tab, rowStart, PAGE_SIZE);
      setSheet(fresh);
      setActiveTab(fresh.activeTab);
      setFromCache(false);
      await writeCache(cacheKey, fresh);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load sheet');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    setDirtyValues({});
    setDirtyStyles({});
    setStartRow(1);
    void load(undefined, 1, false);
  }, [sheetId]);

  // Mount / remount Jspreadsheet CE worksheet whenever `sheet` updates
  useEffect(() => {
    const host = hostRef.current;
    if (!host || !sheet) return;

    host.innerHTML = '';
    wsRef.current = null;
    localStylesRef.current = { ...(sheet.styles ?? {}) };

    const rowCount = Math.max(sheet.values.length, 25);
    const colCount = Math.max(sheet.values[0]?.length ?? 8, 8);

    const matrix: string[][] = [];
    for (let r = 0; r < rowCount; r++) {
      const row: string[] = [];
      for (let c = 0; c < colCount; c++) {
        const formula = sheet.formulas?.[r]?.[c];
        row.push(formula ?? sheet.values[r]?.[c] ?? '');
      }
      matrix.push(row);
    }

    const initialStyleMap: Record<string, string> = {};
    for (const [key, st] of Object.entries(sheet.styles ?? {})) {
      const [r1, c1] = key.split(':').map(Number);
      const r0 = r1 - sheet.startRow;
      const c0 = c1 - 1;
      if (r0 >= 0 && r0 < rowCount && c0 >= 0 && c0 < colCount) {
        const cellName = `${columnIndexToLetter(c0 + 1)}${r0 + 1}`;
        const css = styleToCssString(st);
        if (css) initialStyleMap[cellName] = css;
      }
    }

    const columns = Array.from({ length: colCount }, (_, idx) => ({
      width: Math.max(70, Math.min(sheet.colWidths?.[idx] ?? 115, 300)),
      title: columnIndexToLetter(idx + 1),
    }));

    const instances = jspreadsheet(host, {
      worksheets: [
        {
          data: matrix,
          minDimensions: [colCount, rowCount],
          columns,
          style: initialStyleMap,
          columnResize: true,
          rowResize: true,
          columnSorting: true,
          allowInsertRow: true,
          allowDeleteRow: true,
          allowInsertColumn: true,
          allowDeleteColumn: true,
          search: true,
        },
      ],
      parseFormulas: true,
      onchange: (_instance, _cell, colIdx, rowIdx, newValue) => {
        const curSheet = sheetRef.current;
        if (!curSheet) return;
        const c0 = Number(colIdx);
        const r0 = Number(rowIdx);
        const row1 = curSheet.startRow + r0;
        const col1 = c0 + 1;
        const valStr = newValue === null || newValue === undefined ? '' : String(newValue);
        setDirtyValues((prev) => ({
          ...prev,
          [`${row1}:${col1}`]: { row: row1, col: col1, value: valStr },
        }));
        setFormulaText(valStr);
      },
      onselection: (instance, x1, y1, x2, y2) => {
        setSelRange({ x1, y1, x2, y2 });
        const raw = instance.getValueFromCoords(x1, y1, false);
        setFormulaText(raw === null || raw === undefined ? '' : String(raw));
      },
    });

    const ws = instances[0] ?? null;
    wsRef.current = ws;
    if (ws) {
      const initialVal = ws.getValueFromCoords(0, 0, false);
      setFormulaText(initialVal === null || initialVal === undefined ? '' : String(initialVal));
      setSelRange({ x1: 0, y1: 0, x2: 0, y2: 0 });
    }

    return () => {
      try {
        jspreadsheet.destroy(host as never);
      } catch {
        host.innerHTML = '';
      }
      wsRef.current = null;
    };
  }, [sheet]);

  function applyStyleToSelection(updater: (prev: SheetCellStyle) => SheetCellStyle) {
    const ws = wsRef.current;
    const curSheet = sheetRef.current;
    if (!ws || !curSheet) return;

    const minX = Math.min(selRange.x1, selRange.x2);
    const maxX = Math.max(selRange.x1, selRange.x2);
    const minY = Math.min(selRange.y1, selRange.y2);
    const maxY = Math.max(selRange.y1, selRange.y2);

    const newStyleEdits: Record<string, SheetStyleEdit> = {};

    for (let y = minY; y <= maxY; y++) {
      for (let x = minX; x <= maxX; x++) {
        const row1 = curSheet.startRow + y;
        const col1 = x + 1;
        const key = `${row1}:${col1}`;
        const prev = localStylesRef.current[key] ?? {};
        const next = updater(prev);
        localStylesRef.current[key] = next;
        newStyleEdits[key] = { row: row1, col: col1, style: next };

        const cellName = `${columnIndexToLetter(col1)}${y + 1}`;
        ws.setStyle(cellName, 'font-weight', next.bold ? 'bold' : 'normal', true);
        ws.setStyle(cellName, 'font-style', next.italic ? 'italic' : 'normal', true);
        ws.setStyle(
          cellName,
          'text-decoration',
          next.underline && next.strike
            ? 'underline line-through'
            : next.underline
              ? 'underline'
              : next.strike
                ? 'line-through'
                : 'none',
          true,
        );
        if (next.align) ws.setStyle(cellName, 'text-align', next.align, true);
        if (next.color) ws.setStyle(cellName, 'color', next.color, true);
        if (next.bg !== undefined) ws.setStyle(cellName, 'background-color', next.bg || 'transparent', true);
      }
    }

    setDirtyStyles((prev) => ({ ...prev, ...newStyleEdits }));
  }

  async function handleSave() {
    if (!sheet) return;
    const edits = Object.values(dirtyValues);
    const styleEdits = Object.values(dirtyStyles);
    if (edits.length === 0 && styleEdits.length === 0) return;

    const activeTabObj = sheet.tabs.find((t) => t.title === sheet.activeTab);
    setSaving(true);
    setError('');
    setNotice('');
    try {
      await api.updateSheetCells(
        sheetId,
        sheet.activeTab,
        edits,
        activeTabObj?.sheetId,
        styleEdits,
      );
      setDirtyValues({});
      setDirtyStyles({});
      await load(sheet.activeTab, startRow, true);
      setNotice('Saved to Google Sheets');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Save failed');
    } finally {
      setSaving(false);
    }
  }

  // Ctrl+S / Cmd+S shortcut
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        if ((Object.keys(dirtyValues).length > 0 || Object.keys(dirtyStyles).length > 0) && !saving) {
          void handleSave();
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [dirtyValues, dirtyStyles, saving, sheet]);

  async function handleAddTab() {
    const title = window.prompt('New sheet tab name:');
    if (!title || !title.trim()) return;
    setLoading(true);
    setError('');
    try {
      await api.addSheetTab(sheetId, title.trim());
      setDirtyValues({});
      setDirtyStyles({});
      setStartRow(1);
      await load(title.trim(), 1, true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create tab');
      setLoading(false);
    }
  }

  const dirtyCount = Object.keys(dirtyValues).length + Object.keys(dirtyStyles).length;
  const activeCellRef = `${columnIndexToLetter(selRange.x1 + 1)}${(sheet?.startRow ?? 1) + selRange.y1}`;
  const activeStyle =
    localStylesRef.current[`${(sheet?.startRow ?? 1) + selRange.y1}:${selRange.x1 + 1}`] ?? {};

  return (
    <div class="editor-shell privacy-surface">
      {/* Header & Save Bar */}
      <div
        class="og-toolbar"
        style={{
          justifyContent: 'space-between',
          background: 'var(--surface)',
          padding: '8px 12px',
        }}
      >
        <div class="row">
          <button type="button" class="tb-btn" onClick={onBack}>
            ← Drive
          </button>
          <strong class="privacy-mask" style={{ fontSize: '14.5px' }}>
            {sheet?.title ?? initialName ?? 'Google Sheet'}
          </strong>
          {fromCache && <span class="badge blue">Cached</span>}
          {dirtyCount > 0 ? (
            <span class="badge dirty">{dirtyCount} unsaved</span>
          ) : (
            <span class="badge green">Synced</span>
          )}
        </div>
        <div class="row">
          <button
            type="button"
            class="primary"
            style={{ minHeight: '30px', padding: '4px 12px' }}
            disabled={dirtyCount === 0 || saving}
            onClick={() => void handleSave()}
          >
            <Save size={14} /> {saving ? 'Saving...' : `Save (${dirtyCount})`}
          </button>
          <button
            type="button"
            class="tb-btn"
            onClick={() => void load(activeTab, startRow, true)}
            disabled={loading}
            title="Sync from Google Sheets"
          >
            <RefreshCw size={14} />
          </button>
          <a
            href={`https://docs.google.com/spreadsheets/d/${encodeURIComponent(sheetId)}/edit`}
            target="_blank"
            rel="noopener noreferrer"
          >
            <button type="button" class="tb-btn">
              <ExternalLink size={14} /> Native
            </button>
          </a>
        </div>
      </div>

      {/* OG Google Sheets Formatting Toolbar */}
      <div class="og-toolbar">
        <button type="button" class="tb-btn" onClick={() => wsRef.current?.undo()} title="Undo">
          <Undo2 size={14} />
        </button>
        <button type="button" class="tb-btn" onClick={() => wsRef.current?.redo()} title="Redo">
          <Redo2 size={14} />
        </button>

        <span class="sep" />

        <button
          type="button"
          class={`tb-btn${activeStyle.bold ? ' active' : ''}`}
          onClick={() => applyStyleToSelection((s) => ({ ...s, bold: !s.bold }))}
          title="Bold"
        >
          <Bold size={14} />
        </button>
        <button
          type="button"
          class={`tb-btn${activeStyle.italic ? ' active' : ''}`}
          onClick={() => applyStyleToSelection((s) => ({ ...s, italic: !s.italic }))}
          title="Italic"
        >
          <Italic size={14} />
        </button>
        <button
          type="button"
          class={`tb-btn${activeStyle.underline ? ' active' : ''}`}
          onClick={() => applyStyleToSelection((s) => ({ ...s, underline: !s.underline }))}
          title="Underline"
        >
          <Underline size={14} />
        </button>
        <button
          type="button"
          class={`tb-btn${activeStyle.strike ? ' active' : ''}`}
          onClick={() => applyStyleToSelection((s) => ({ ...s, strike: !s.strike }))}
          title="Strikethrough"
        >
          <Strikethrough size={14} />
        </button>

        <span class="sep" />

        <select
          aria-label="Cell text color"
          value={activeStyle.color ?? '#0f172a'}
          onChange={(e) => {
            const c = (e.target as HTMLSelectElement).value;
            applyStyleToSelection((s) => ({ ...s, color: c }));
          }}
          style={{ minHeight: '28px', height: '28px', padding: '0 6px', fontSize: '12px' }}
        >
          {TEXT_COLORS.map(([label, val]) => (
            <option key={label} value={val}>
              {label}
            </option>
          ))}
        </select>

        <select
          aria-label="Cell fill color"
          value={activeStyle.bg ?? ''}
          onChange={(e) => {
            const bg = (e.target as HTMLSelectElement).value;
            applyStyleToSelection((s) => ({ ...s, bg }));
          }}
          style={{ minHeight: '28px', height: '28px', padding: '0 6px', fontSize: '12px' }}
        >
          {BG_COLORS.map(([label, val]) => (
            <option key={label} value={val}>
              {label}
            </option>
          ))}
        </select>

        <span class="sep" />

        <button
          type="button"
          class={`tb-btn${activeStyle.align === 'left' ? ' active' : ''}`}
          onClick={() => applyStyleToSelection((s) => ({ ...s, align: 'left' }))}
          title="Align left"
        >
          <AlignLeft size={14} />
        </button>
        <button
          type="button"
          class={`tb-btn${activeStyle.align === 'center' ? ' active' : ''}`}
          onClick={() => applyStyleToSelection((s) => ({ ...s, align: 'center' }))}
          title="Align center"
        >
          <AlignCenter size={14} />
        </button>
        <button
          type="button"
          class={`tb-btn${activeStyle.align === 'right' ? ' active' : ''}`}
          onClick={() => applyStyleToSelection((s) => ({ ...s, align: 'right' }))}
          title="Align right"
        >
          <AlignRight size={14} />
        </button>

        <span class="sep" />

        <button
          type="button"
          class="tb-btn"
          onClick={() => applyStyleToSelection((s) => ({ ...s, numberFormat: '$#,##0.00' }))}
          title="Format as Currency ($)"
        >
          <DollarSign size={14} />
        </button>
        <button
          type="button"
          class="tb-btn"
          onClick={() => applyStyleToSelection((s) => ({ ...s, numberFormat: '0.0%' }))}
          title="Format as Percent (%)"
        >
          <Percent size={14} />
        </button>

        <span class="sep" />

        <button
          type="button"
          class="tb-btn"
          onClick={() => wsRef.current?.orderBy(selRange.x1, 0)}
          title="Sort column A→Z"
        >
          <ArrowDownAZ size={14} />
        </button>
        <button
          type="button"
          class="tb-btn"
          onClick={() => wsRef.current?.orderBy(selRange.x1, 1)}
          title="Sort column Z→A"
        >
          <ArrowUpZA size={14} />
        </button>

        <span class="sep" />

        <button
          type="button"
          class="tb-btn"
          onClick={() => wsRef.current?.insertRow(1, selRange.y1)}
          title="Insert Row"
        >
          <Rows3 size={14} /> +Row
        </button>
        <button
          type="button"
          class="tb-btn"
          onClick={() => wsRef.current?.deleteRow(selRange.y1, 1)}
          title="Delete Selected Row"
        >
          <Trash2 size={14} />
        </button>
        <button
          type="button"
          class="tb-btn"
          onClick={() => wsRef.current?.insertColumn(1, selRange.x1)}
          title="Insert Column"
        >
          <Columns3 size={14} /> +Col
        </button>
      </div>

      {/* Formula Bar */}
      <div class="jss_formula_bar">
        <span
          class="badge"
          style={{
            minWidth: '52px',
            textAlign: 'center',
            fontWeight: 700,
            fontFamily: 'ui-monospace, monospace',
            borderRadius: '6px',
            padding: '4px 8px',
          }}
        >
          {activeCellRef}
        </span>
        <span class="muted" style={{ fontStyle: 'italic', fontWeight: 700 }}>
          fx
        </span>
        <input
          class="grow privacy-mask"
          type="text"
          style={{ fontFamily: 'ui-monospace, monospace', minHeight: '30px', height: '30px' }}
          placeholder="Enter value or =SUM(A1:A5) and press Enter..."
          value={formulaText}
          onInput={(e) => setFormulaText((e.target as HTMLInputElement).value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && wsRef.current) {
              e.preventDefault();
              wsRef.current.setValueFromCoords(selRange.x1, selRange.y1, formulaText);
            }
          }}
        />
      </div>

      {notice && (
        <div class="alert success" style={{ borderRadius: 0, borderLeft: 'none', borderRight: 'none' }}>
          {notice}
        </div>
      )}
      {error && (
        <div class="alert error" style={{ borderRadius: 0, borderLeft: 'none', borderRight: 'none' }}>
          {error}
        </div>
      )}

      {/* Jspreadsheet CE Interactive Grid */}
      <div class="jss-container privacy-mask">
        {loading && !sheet && (
          <div class="card muted" style={{ maxWidth: '380px', margin: '24px auto', textAlign: 'center' }}>
            Loading Google Sheet...
          </div>
        )}
        <div ref={hostRef} />
      </div>

      {/* Sheet Tabs + Pagination Footer */}
      {sheet && (
        <div class="editor-statusbar" style={{ flexWrap: 'wrap', gap: '8px' }}>
          <div class="row" style={{ gap: '4px' }}>
            {sheet.tabs.map((tab) => (
              <button
                key={tab.sheetId}
                type="button"
                class={tab.title === sheet.activeTab ? 'primary' : 'ghost'}
                style={{ minHeight: '26px', padding: '2px 10px', fontSize: '12px' }}
                onClick={() => {
                  if (dirtyCount > 0 && !window.confirm('Discard unsaved edits on this tab?')) return;
                  setDirtyValues({});
                  setDirtyStyles({});
                  setStartRow(1);
                  void load(tab.title, 1, false);
                }}
              >
                {tab.title}
              </button>
            ))}
            <button
              type="button"
              class="ghost"
              style={{ minHeight: '26px', padding: '2px 8px', fontSize: '12px' }}
              onClick={() => void handleAddTab()}
            >
              <Plus size={12} /> Tab
            </button>
          </div>

          <div class="row" style={{ gap: '6px' }}>
            <span>
              Rows {startRow}–{Math.min(startRow + PAGE_SIZE - 1, sheet.totalRows)} of {sheet.totalRows}
            </span>
            <button
              type="button"
              style={{ minHeight: '26px', padding: '2px 8px', fontSize: '12px' }}
              disabled={startRow <= 1 || loading}
              onClick={() => {
                const prev = Math.max(1, startRow - PAGE_SIZE);
                setStartRow(prev);
                void load(activeTab, prev, false);
              }}
            >
              ← Prev
            </button>
            <button
              type="button"
              style={{ minHeight: '26px', padding: '2px 8px', fontSize: '12px' }}
              disabled={startRow + PAGE_SIZE > sheet.totalRows || loading}
              onClick={() => {
                const next = startRow + PAGE_SIZE;
                setStartRow(next);
                void load(activeTab, next, false);
              }}
            >
              Next →
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
