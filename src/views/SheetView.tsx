import { useEffect, useState } from 'preact/hooks';
import { columnIndexToLetter } from '../../shared/sheetsMapper.js';
import type { CompactSheet, SheetCellEdit } from '../../shared/types.js';
import { api } from '../lib/api.js';
import { readCache, writeCache } from '../lib/cache.js';

interface Props {
  sheetId: string;
  initialName?: string;
  onBack: () => void;
}

const PAGE_SIZE = 100;

export function SheetView({ sheetId, initialName, onBack }: Props) {
  const [sheet, setSheet] = useState<CompactSheet | null>(null);
  const [activeTab, setActiveTab] = useState<string | undefined>(undefined);
  const [startRow, setStartRow] = useState(1);
  const [fromCache, setFromCache] = useState(false);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const [sel, setSel] = useState<{ row: number; col: number }>({ row: 1, col: 1 });
  const [dirty, setDirty] = useState<Record<string, string>>({});
  const [appendText, setAppendText] = useState('');
  const [showAppend, setShowAppend] = useState(false);

  async function load(tab?: string, rowStart = 1, force = false) {
    setError('');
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
    setDirty({});
    setSel({ row: 1, col: 1 });
    setStartRow(1);
    void load(undefined, 1, false);
  }, [sheetId]);

  function getCellDisplay(row1: number, col1: number): string {
    const key = `${row1}:${col1}`;
    if (key in dirty) return dirty[key];
    if (!sheet) return '';
    const rIdx = row1 - sheet.startRow;
    const cIdx = col1 - 1;
    return sheet.values[rIdx]?.[cIdx] ?? '';
  }

  function getCellEditInput(row1: number, col1: number): string {
    const key = `${row1}:${col1}`;
    if (key in dirty) return dirty[key];
    if (!sheet) return '';
    const rIdx = row1 - sheet.startRow;
    const cIdx = col1 - 1;
    const formula = sheet.formulas?.[rIdx]?.[cIdx];
    if (formula) return formula;
    return sheet.values[rIdx]?.[cIdx] ?? '';
  }

  function updateCell(row1: number, col1: number, value: string) {
    const key = `${row1}:${col1}`;
    setDirty((prev) => ({ ...prev, [key]: value }));
  }

  async function handleSave() {
    if (!sheet) return;
    const entries = Object.entries(dirty);
    if (entries.length === 0) return;

    const edits: SheetCellEdit[] = entries.map(([k, value]) => {
      const [r, c] = k.split(':').map(Number);
      return { row: r, col: c, value };
    });

    setSaving(true);
    setError('');
    try {
      await api.updateSheetCells(sheetId, sheet.activeTab, edits);
      setDirty({});
      await load(sheet.activeTab, startRow, true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Save failed');
    } finally {
      setSaving(false);
    }
  }

  async function handleAddTab() {
    const title = window.prompt('New sheet tab name:');
    if (!title || !title.trim()) return;
    setLoading(true);
    setError('');
    try {
      await api.addSheetTab(sheetId, title.trim());
      setDirty({});
      setStartRow(1);
      await load(title.trim(), 1, true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create tab');
      setLoading(false);
    }
  }

  async function handleAppendRow(e: Event) {
    e.preventDefault();
    if (!sheet || !appendText.trim()) return;
    const values = appendText.split(',').map((s) => s.trim());
    setSaving(true);
    setError('');
    try {
      await api.appendSheetRow(sheetId, sheet.activeTab, values);
      setAppendText('');
      setShowAppend(false);
      await load(sheet.activeTab, startRow, true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Append row failed');
    } finally {
      setSaving(false);
    }
  }

  const dirtyCount = Object.keys(dirty).length;
  const colCount = Math.max(sheet?.values[0]?.length ?? 5, 5);
  const displayRows = Math.max(sheet?.values.length ?? 0, 10);
  const baseRow = sheet?.startRow ?? 1;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
      <div class="card row" style={{ justifyContent: 'space-between' }}>
        <div class="row">
          <button type="button" onClick={onBack}>
            ← Drive
          </button>
          <strong style={{ fontSize: '15px' }}>{sheet?.title ?? initialName ?? 'Google Sheet'}</strong>
          {fromCache && <span class="badge green">Cached</span>}
          {dirtyCount > 0 && <span class="badge dirty">{dirtyCount} unsaved</span>}
        </div>
        <div class="row">
          <button
            type="button"
            class="primary"
            disabled={dirtyCount === 0 || saving}
            onClick={() => void handleSave()}
          >
            {saving ? 'Saving...' : `Save (${dirtyCount})`}
          </button>
          <button
            type="button"
            onClick={() => void load(activeTab, startRow, true)}
            disabled={loading}
          >
            ↻ Sync
          </button>
          <a
            href={`https://docs.google.com/spreadsheets/d/${encodeURIComponent(sheetId)}/edit`}
            target="_blank"
            rel="noopener noreferrer"
          >
            <button type="button">Native ↗</button>
          </a>
        </div>
      </div>

      {sheet && (
        <div class="card row" style={{ justifyContent: 'space-between', padding: '8px 12px' }}>
          <div class="row" style={{ gap: '6px' }}>
            {sheet.tabs.map((tab) => (
              <button
                key={tab.sheetId}
                type="button"
                class={tab.title === sheet.activeTab ? 'primary' : ''}
                onClick={() => {
                  if (dirtyCount > 0 && !window.confirm('Discard unsaved edits on this tab?')) return;
                  setDirty({});
                  setStartRow(1);
                  setSel({ row: 1, col: 1 });
                  void load(tab.title, 1, false);
                }}
              >
                {tab.title}
              </button>
            ))}
            <button type="button" class="ghost" onClick={() => void handleAddTab()}>
              + Tab
            </button>
          </div>
          <button type="button" onClick={() => setShowAppend((v) => !v)}>
            + Row
          </button>
        </div>
      )}

      {showAppend && (
        <form class="card row" onSubmit={handleAppendRow}>
          <input
            class="grow"
            type="text"
            placeholder="Comma-separated row values (e.g. Acme Co, Landing Page, 450, Paid)"
            value={appendText}
            onInput={(e) => setAppendText((e.target as HTMLInputElement).value)}
          />
          <button type="submit" class="success" disabled={saving || !appendText.trim()}>
            Append
          </button>
        </form>
      )}

      <div class="card row" style={{ padding: '8px 12px' }}>
        <span
          class="badge"
          style={{
            minWidth: '52px',
            textAlign: 'center',
            fontWeight: 700,
            fontFamily: 'ui-monospace, monospace',
            borderRadius: '6px',
            padding: '5px 8px',
          }}
        >
          {columnIndexToLetter(sel.col)}
          {sel.row}
        </span>
        <input
          class="grow"
          type="text"
          style={{ fontFamily: 'ui-monospace, monospace' }}
          placeholder="Value or =FORMULA(...)"
          value={getCellEditInput(sel.row, sel.col)}
          onInput={(e) => updateCell(sel.row, sel.col, (e.target as HTMLInputElement).value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              setSel((prev) => ({ row: prev.row + 1, col: prev.col }));
            }
          }}
        />
      </div>

      {error && <div class="alert error">{error}</div>}

      <div class="sheet-wrap">
        <table class="sheet-grid">
          <thead>
            <tr>
              <th class="corner">#</th>
              {Array.from({ length: colCount }, (_, cIdx) => (
                <th key={cIdx}>{columnIndexToLetter(cIdx + 1)}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {Array.from({ length: displayRows }, (_, rIdx) => {
              const rowNum = baseRow + rIdx;
              return (
                <tr key={rowNum}>
                  <td class="row-num">{rowNum}</td>
                  {Array.from({ length: colCount }, (_, cIdx) => {
                    const colNum = cIdx + 1;
                    const isSelected = sel.row === rowNum && sel.col === colNum;
                    const isDirty = `${rowNum}:${colNum}` in dirty;
                    const val = getCellDisplay(rowNum, colNum);
                    return (
                      <td key={colNum}>
                        <button
                          type="button"
                          class={`cell-btn${isSelected ? ' selected' : ''}${isDirty ? ' dirty' : ''}`}
                          onClick={() => setSel({ row: rowNum, col: colNum })}
                          title={val}
                        >
                          {val}
                        </button>
                      </td>
                    );
                  })}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {sheet && (
        <div class="card row" style={{ justifyContent: 'space-between', padding: '8px 12px' }}>
          <span class="muted">
            Showing rows {startRow}–{startRow + displayRows - 1} of {sheet.totalRows}
          </span>
          <div class="row">
            <button
              type="button"
              disabled={startRow <= 1 || loading}
              onClick={() => {
                const prev = Math.max(1, startRow - PAGE_SIZE);
                setStartRow(prev);
                void load(activeTab, prev, false);
              }}
            >
              ← Prev {PAGE_SIZE}
            </button>
            <button
              type="button"
              disabled={startRow + PAGE_SIZE > sheet.totalRows || loading}
              onClick={() => {
                const next = startRow + PAGE_SIZE;
                setStartRow(next);
                void load(activeTab, next, false);
              }}
            >
              Next {PAGE_SIZE} →
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
