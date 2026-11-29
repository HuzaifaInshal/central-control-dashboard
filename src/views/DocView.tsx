import { useEffect, useRef, useState } from 'preact/hooks';
import { blocksToMarkdown } from '../../shared/docsMapper.js';
import type { CompactDoc, DocSpan } from '../../shared/types.js';
import { api } from '../lib/api.js';
import { deleteCache, readCache, writeCache } from '../lib/cache.js';

interface Props {
  docId: string;
  initialName?: string;
  onBack: () => void;
}

function renderSpans(spans: DocSpan[]) {
  return spans.map((s, idx) => {
    let node: preact.ComponentChildren = s.text;
    if (s.code) node = <code>{node}</code>;
    if (s.bold) node = <strong>{node}</strong>;
    if (s.italic) node = <em>{node}</em>;
    if (s.underline) node = <u>{node}</u>;
    if (s.link) {
      node = (
        <a href={s.link} target="_blank" rel="noopener noreferrer">
          {node}
        </a>
      );
    }
    return <span key={idx}>{node}</span>;
  });
}

export function DocView({ docId, initialName, onBack }: Props) {
  const [doc, setDoc] = useState<CompactDoc | null>(null);
  const [fromCache, setFromCache] = useState(false);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState('');
  const [hasSavedDraft, setHasSavedDraft] = useState(false);
  const editorRef = useRef<HTMLTextAreaElement>(null);

  async function load(force = false) {
    setError('');
    setNotice('');
    const key = `doc:${docId}`;
    if (!force) {
      const cached = await readCache<CompactDoc>(key);
      if (cached) {
        setDoc(cached.data);
        setFromCache(true);
        return;
      }
    }
    setLoading(true);
    try {
      const fresh = await api.readDoc(docId);
      setDoc(fresh);
      setFromCache(false);
      await writeCache(key, fresh);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load document');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    setEditing(false);
    setDraft('');
    setHasSavedDraft(false);
    void load(false);
    void readCache<string>(`doc:draft:${docId}`).then((d) => {
      if (d?.data) setHasSavedDraft(true);
    });
  }, [docId]);

  async function startEditing() {
    if (!doc) return;
    setError('');
    setNotice('');
    const savedDraft = await readCache<string>(`doc:draft:${docId}`);
    if (savedDraft?.data) {
      setDraft(savedDraft.data);
    } else if (doc.canEditFull) {
      setDraft(blocksToMarkdown(doc.blocks));
    } else {
      setDraft('');
    }
    setEditing(true);
  }

  function updateDraft(next: string) {
    setDraft(next);
    setHasSavedDraft(true);
    void writeCache(`doc:draft:${docId}`, next);
  }

  function insertSnippet(before: string, after = '') {
    const el = editorRef.current;
    if (!el) {
      updateDraft(draft + before + after);
      return;
    }
    const start = el.selectionStart ?? draft.length;
    const end = el.selectionEnd ?? draft.length;
    const selected = draft.slice(start, end);
    const next = draft.slice(0, start) + before + selected + after + draft.slice(end);
    updateDraft(next);
    requestAnimationFrame(() => {
      el.focus();
      const pos = start + before.length + selected.length;
      el.setSelectionRange(pos, pos);
    });
  }

  async function handleSave() {
    if (!doc) return;
    const mode = doc.canEditFull ? 'replace' : 'append';
    if (mode === 'append' && !draft.trim()) {
      setError('Type text to append at the end of the document.');
      return;
    }

    setSaving(true);
    setError('');
    setNotice('');
    try {
      const updated = await api.saveDoc(docId, mode, draft, doc.revisionId);
      setDoc(updated);
      setFromCache(false);
      setEditing(false);
      setHasSavedDraft(false);
      await writeCache(`doc:${docId}`, updated);
      await deleteCache(`doc:draft:${docId}`);
      setNotice('Saved to Google Docs.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save Google Doc');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
      <div class="card row" style={{ justifyContent: 'space-between' }}>
        <div class="row">
          <button type="button" onClick={onBack}>
            ← Drive
          </button>
          <strong style={{ fontSize: '15px' }}>{doc?.title ?? initialName ?? 'Google Doc'}</strong>
          {fromCache && <span class="badge blue">Cached</span>}
          {hasSavedDraft && <span class="badge dirty">Local draft</span>}
        </div>
        <div class="row">
          {doc && (
            <div class="segmented">
              <button
                type="button"
                class={!editing ? 'active' : ''}
                onClick={() => setEditing(false)}
              >
                Read
              </button>
              <button
                type="button"
                class={editing ? 'active' : ''}
                onClick={() => void startEditing()}
              >
                {doc.canEditFull ? 'Edit' : '+ Append'}
              </button>
            </div>
          )}
          {editing && (
            <button
              type="button"
              class="success"
              disabled={saving}
              onClick={() => void handleSave()}
            >
              {saving ? 'Saving...' : doc?.canEditFull ? 'Save to Docs' : 'Append'}
            </button>
          )}
          <button type="button" onClick={() => void load(true)} disabled={loading || saving}>
            {loading ? '...' : '↻ Sync'}
          </button>
          <a
            href={`https://docs.google.com/document/d/${encodeURIComponent(docId)}/edit`}
            target="_blank"
            rel="noopener noreferrer"
          >
            <button type="button">Native ↗</button>
          </a>
        </div>
      </div>

      {doc?.hasComplexElements && (
        <div class="alert info">
          This doc contains tables, images, drawings, or equations. Full-body editing is locked to
          prevent data loss—use <strong>+ Append</strong> to add text at the end, or open Native
          Docs.
        </div>
      )}

      {notice && <div class="alert success">{notice}</div>}
      {error && <div class="alert error">{error}</div>}
      {loading && !doc && <div class="card muted">Loading document...</div>}

      {editing && doc && (
        <div class="card" style={{ display: 'flex', flexDirection: 'column', gap: '10px', maxWidth: '780px' }}>
          <div class="row" style={{ gap: '6px' }}>
            <button type="button" onClick={() => insertSnippet('# ')}>H1</button>
            <button type="button" onClick={() => insertSnippet('## ')}>H2</button>
            <button type="button" onClick={() => insertSnippet('**', '**')}><strong>B</strong></button>
            <button type="button" onClick={() => insertSnippet('*', '*')}><em>I</em></button>
            <button type="button" onClick={() => insertSnippet('`', '`')}>Code</button>
            <button type="button" onClick={() => insertSnippet('- ')}>Bullet List</button>
            <button type="button" onClick={() => insertSnippet('1. ')}>1. List</button>
            <button type="button" onClick={() => insertSnippet('[', '](https://)')}>Link</button>
            {hasSavedDraft && (
              <button
                type="button"
                class="danger"
                onClick={() => {
                  setHasSavedDraft(false);
                  void deleteCache(`doc:draft:${docId}`);
                  setDraft(doc.canEditFull ? blocksToMarkdown(doc.blocks) : '');
                }}
              >
                Discard Draft
              </button>
            )}
          </div>
          <div class="muted">
            {doc.canEditFull
              ? 'Markdown editor — syncs headings, lists, bold, italic, code & links directly to Google Docs.'
              : 'Append mode — text below will be added safely to the end of the document.'}
          </div>
          <textarea
            ref={editorRef}
            rows={16}
            style={{ width: '100%', resize: 'vertical', fontFamily: 'ui-monospace, monospace' }}
            placeholder={
              doc.canEditFull
                ? '# Heading\n\nWrite paragraphs, - bullets, 1. numbered lists, **bold**, *italic*...'
                : 'Text to append at the end of the document...'
            }
            value={draft}
            onInput={(e) => updateDraft((e.target as HTMLTextAreaElement).value)}
          />
        </div>
      )}

      {!editing && doc && (
        <article class="doc-body">
          {doc.blocks.length === 0 && <p class="muted">(Empty document)</p>}
          {doc.blocks.map((block, i) => {
            if (block.type === 'hr') return <hr key={i} style={{ borderColor: 'var(--border)' }} />;
            if (block.type === 'heading') {
              const Tag = `h${block.level}` as 'h1' | 'h2' | 'h3' | 'h4' | 'h5' | 'h6';
              return <Tag key={i}>{renderSpans(block.spans)}</Tag>;
            }
            if (block.type === 'paragraph') {
              return <p key={i}>{renderSpans(block.spans)}</p>;
            }
            if (block.type === 'list-item') {
              let ordinal = 1;
              if (block.ordered) {
                for (let j = i - 1; j >= 0; j--) {
                  const prev = doc.blocks[j];
                  if (prev.type === 'list-item' && prev.ordered && prev.nesting === block.nesting) {
                    ordinal++;
                  } else if (prev.type !== 'list-item' || prev.nesting < block.nesting) {
                    break;
                  }
                }
              }
              return (
                <div
                  key={i}
                  style={{
                    paddingLeft: `${16 + block.nesting * 18}px`,
                    margin: '4px 0',
                    display: 'flex',
                    gap: '8px',
                  }}
                >
                  <span class="muted">{block.ordered ? `${ordinal}.` : '•'}</span>
                  <div>{renderSpans(block.spans)}</div>
                </div>
              );
            }
            if (block.type === 'table') {
              return (
                <div key={i} class="doc-table-wrap">
                  <table class="doc-table">
                    <tbody>
                      {block.rows.map((row, rIdx) => (
                        <tr key={rIdx}>
                          {row.map((cellSpans, cIdx) => (
                            <td key={cIdx}>{renderSpans(cellSpans)}</td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              );
            }
            return null;
          })}
        </article>
      )}
    </div>
  );
}
