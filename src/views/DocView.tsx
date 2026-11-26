import { useEffect, useState } from 'preact/hooks';
import type { CompactDoc, DocSpan } from '../../shared/types.js';
import { api } from '../lib/api.js';
import { readCache, writeCache } from '../lib/cache.js';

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
  const [error, setError] = useState('');

  async function load(force = false) {
    setError('');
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
    void load(false);
  }, [docId]);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
      <div class="card row" style={{ justifyContent: 'space-between' }}>
        <div class="row">
          <button type="button" onClick={onBack}>
            ← Drive
          </button>
          <strong>{doc?.title ?? initialName ?? 'Google Doc'}</strong>
          <span class="badge">Read-Only</span>
          {fromCache && <span class="badge">Cached</span>}
        </div>
        <div class="row">
          <button type="button" onClick={() => void load(true)} disabled={loading}>
            {loading ? 'Loading...' : '↻ Refresh'}
          </button>
          <a
            href={`https://docs.google.com/document/d/${encodeURIComponent(docId)}/edit`}
            target="_blank"
            rel="noopener noreferrer"
          >
            <button type="button">Open Native ↗</button>
          </a>
        </div>
      </div>

      {doc?.hasComplexElements && (
        <div class="alert">
          Images, drawings, or equations were skipped to save mobile data. Use “Open Native ↗” if
          you need to view them.
        </div>
      )}

      {error && <div class="alert error">{error}</div>}
      {loading && !doc && <div class="card muted">Loading document text...</div>}

      {doc && (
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
                    gap: '6px',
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
