import { Editor } from '@tiptap/core';
import { Highlight } from '@tiptap/extension-highlight';
import { Placeholder } from '@tiptap/extension-placeholder';
import { TableKit } from '@tiptap/extension-table';
import { TaskItem } from '@tiptap/extension-task-item';
import { TaskList } from '@tiptap/extension-task-list';
import { TextAlign } from '@tiptap/extension-text-align';
import { Color, TextStyle } from '@tiptap/extension-text-style';
import { StarterKit } from '@tiptap/starter-kit';
import {
  AlignCenter,
  AlignJustify,
  AlignLeft,
  AlignRight,
  Bold,
  CheckSquare,
  Code,
  ExternalLink,
  Highlighter,
  Italic,
  Link2,
  List,
  ListOrdered,
  Minus,
  Redo2,
  RefreshCw,
  RemoveFormatting,
  Save,
  Strikethrough,
  Table as TableIcon,
  Underline,
  Undo2,
} from 'lucide-preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import type { CompactDoc, CompactDocTab } from '../../shared/types.js';
import { api } from '../lib/api.js';
import { compactBlocksToTiptap, tiptapToCompactBlocks } from '../lib/tiptapDocs.js';

interface Props {
  docId: string;
  initialName?: string;
  onBack: () => void;
}

function docTabKey(tab: CompactDocTab, index: number): string {
  return tab.tabId ? `tab:${tab.tabId}` : `index:${index}`;
}

const TEXT_COLORS = [
  ['Default', ''],
  ['Slate', '#334155'],
  ['Royal Blue', '#2563eb'],
  ['Emerald', '#16a34a'],
  ['Crimson', '#dc2626'],
  ['Amber', '#d97706'],
  ['Purple', '#7c3aed'],
];

const HIGHLIGHT_COLORS = [
  ['None', ''],
  ['Yellow', '#fef08a'],
  ['Green', '#bbf7d0'],
  ['Blue', '#bfdbfe'],
  ['Pink', '#fbcfe8'],
];

export function DocView({ docId, initialName, onBack }: Props) {
  const [doc, setDoc] = useState<CompactDoc | null>(null);
  const [activeTabId, setActiveTabId] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [wordCount, setWordCount] = useState(0);
  const [charCount, setCharCount] = useState(0);
  const [, setTick] = useState(0);

  const editorHostRef = useRef<HTMLDivElement>(null);
  const editorRef = useRef<Editor | null>(null);
  const suppressUpdateRef = useRef(false);

  const tabs = doc?.tabs ?? [];
  const activeTabIndex = Math.max(
    0,
    tabs.findIndex((tab, idx) => docTabKey(tab, idx) === activeTabId),
  );
  const activeTab = tabs[activeTabIndex] ?? tabs[0];
  const activeTabKey = activeTab ? docTabKey(activeTab, activeTabIndex) : null;

  function updateStats(editor: Editor) {
    const text = editor.getText().trim();
    setCharCount(text.length);
    setWordCount(text ? text.split(/\s+/).length : 0);
  }

  async function load() {
    setError('');
    setNotice('');
    setLoading(true);
    try {
      const fresh = await api.readDoc(docId);
      setDoc(fresh);
      setActiveTabId((prev) => {
        const freshTabs = fresh.tabs ?? [];
        if (prev && freshTabs.some((tab, idx) => docTabKey(tab, idx) === prev)) return prev;
        return freshTabs.length > 0 ? docTabKey(freshTabs[0], 0) : null;
      });
      setDirty(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load document');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [docId]);

  // Mount TipTap editor once host is available
  useEffect(() => {
    if (!editorHostRef.current) return;

    const editor = new Editor({
      element: editorHostRef.current,
      extensions: [
        StarterKit.configure({
          heading: { levels: [1, 2, 3, 4] },
          link: { openOnClick: false },
        }),
        TextStyle,
        Color,
        Highlight.configure({ multicolor: true }),
        TextAlign.configure({ types: ['heading', 'paragraph'] }),
        TableKit.configure({
          table: { resizable: true },
        }),
        TaskList,
        TaskItem.configure({ nested: true }),
        Placeholder.configure({
          placeholder: 'Start writing your document...',
        }),
      ],
      content: { type: 'doc', content: [{ type: 'paragraph' }] },
      onUpdate: ({ editor: ed }) => {
        updateStats(ed);
        if (!suppressUpdateRef.current) {
          setDirty(true);
        }
        setTick((n) => n + 1);
      },
      onSelectionUpdate: () => {
        setTick((n) => n + 1);
      },
    });

    editorRef.current = editor;
    return () => {
      editor.destroy();
      editorRef.current = null;
    };
  }, [docId]);

  // Populate editor content when doc or active tab loads
  useEffect(() => {
    const editor = editorRef.current;
    if (!editor || !doc || !activeTab) return;
    suppressUpdateRef.current = true;
    editor.commands.setContent(compactBlocksToTiptap(activeTab.blocks));
    updateStats(editor);
    suppressUpdateRef.current = false;
    setDirty(false);
  }, [doc, activeTabId]);

  function handleTabSwitch(key: string) {
    if (!activeTab || key === activeTabKey) return;
    if (dirty && !window.confirm('Discard unsaved edits on this tab?')) return;
    setActiveTabId(key);
  }

  async function handleSave() {
    const editor = editorRef.current;
    if (!editor || !doc || !activeTab) return;
    setSaving(true);
    setError('');
    setNotice('');
    try {
      const blocks = tiptapToCompactBlocks(editor.getJSON());
      const mode = activeTab.canEditFull ? 'replace' : 'append';
      const updated = await api.saveDoc(
        docId,
        mode,
        blocks,
        doc.revisionId,
        activeTab.tabId,
      );
      setDoc(updated);
      setActiveTabId((prev) => {
        if (prev && updated.tabs.some((tab, idx) => docTabKey(tab, idx) === prev)) return prev;
        return updated.tabs.length > 0 ? docTabKey(updated.tabs[0], 0) : null;
      });
      setDirty(false);
      setNotice('Saved to Google Docs');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save Google Doc');
    } finally {
      setSaving(false);
    }
  }

  // Ctrl+S / Cmd+S shortcut
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        if (dirty && !saving) void handleSave();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [dirty, saving, doc]);

  const ed = editorRef.current;

  function activeBlockType(): string {
    if (!ed) return 'p';
    if (ed.isActive('heading', { level: 1 })) return 'h1';
    if (ed.isActive('heading', { level: 2 })) return 'h2';
    if (ed.isActive('heading', { level: 3 })) return 'h3';
    if (ed.isActive('heading', { level: 4 })) return 'h4';
    return 'p';
  }

  function handleBlockTypeChange(val: string) {
    if (!ed) return;
    if (val === 'p') ed.chain().focus().setParagraph().run();
    else if (val === 'h1') ed.chain().focus().toggleHeading({ level: 1 }).run();
    else if (val === 'h2') ed.chain().focus().toggleHeading({ level: 2 }).run();
    else if (val === 'h3') ed.chain().focus().toggleHeading({ level: 3 }).run();
    else if (val === 'h4') ed.chain().focus().toggleHeading({ level: 4 }).run();
  }

  function handleLink() {
    if (!ed) return;
    const prev = ed.getAttributes('link').href as string | undefined;
    const url = window.prompt('Link URL (leave empty to remove):', prev ?? 'https://');
    if (url === null) return;
    if (!url.trim()) {
      ed.chain().focus().unsetLink().run();
    } else {
      ed.chain().focus().setLink({ href: url.trim() }).run();
    }
  }

  return (
    <div class="editor-shell">
      {/* Document Title & Save Bar */}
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
          <strong class="editor-title">{doc?.title ?? initialName ?? 'Google Doc'}</strong>
          {dirty ? (
            <span class="badge dirty">Unsaved edits</span>
          ) : (
            <span class="badge green">Saved</span>
          )}
        </div>
        <div class="row">
          <button
            type="button"
            class="primary"
            style={{ minHeight: '30px', padding: '4px 12px' }}
            disabled={!dirty || saving || !doc || !activeTab}
            onClick={() => void handleSave()}
          >
            <Save size={14} />{' '}
            {saving ? 'Saving...' : activeTab?.canEditFull === false ? 'Append' : 'Save'}
          </button>
          <button
            type="button"
            class="tb-btn"
            onClick={() => void load()}
            disabled={loading || saving}
            title="Reload from Google Docs"
          >
            <RefreshCw size={14} />
          </button>
          <a
            href={`https://docs.google.com/document/d/${encodeURIComponent(docId)}/edit`}
            target="_blank"
            rel="noopener noreferrer"
          >
            <button type="button" class="tb-btn" title="Open in native Google Docs">
              <ExternalLink size={14} /> Native
            </button>
          </a>
        </div>
      </div>

      {/* Google Docs tabs */}
      {doc && tabs.length > 0 && (
        <div class="doc-tabs" role="tablist" aria-label="Document tabs">
          <div class="doc-tabs-scroll">
            {tabs.map((tab, idx) => {
              const key = docTabKey(tab, idx);
              const isActive = key === activeTabKey;
              return (
                <button
                  key={key}
                  type="button"
                  role="tab"
                  aria-selected={isActive}
                  class={`doc-tab${isActive ? ' active' : ''}`}
                  style={{
                    marginLeft: `${Math.min(tab.nestingLevel ?? 0, 3) * 8}px`,
                  }}
                  title={tab.title}
                  onClick={() => handleTabSwitch(key)}
                >
                  <span class="doc-tab-title">{tab.title}</span>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* OG Google Docs Formatting Ribbon */}
      <div class="og-toolbar">
        <button
          type="button"
          class="tb-btn"
          disabled={!ed?.can().undo()}
          onClick={() => ed?.chain().focus().undo().run()}
          title="Undo"
        >
          <Undo2 size={14} />
        </button>
        <button
          type="button"
          class="tb-btn"
          disabled={!ed?.can().redo()}
          onClick={() => ed?.chain().focus().redo().run()}
          title="Redo"
        >
          <Redo2 size={14} />
        </button>

        <span class="sep" />

        <select
          aria-label="Heading style"
          value={activeBlockType()}
          onChange={(e) => handleBlockTypeChange((e.target as HTMLSelectElement).value)}
          style={{ minHeight: '28px', height: '28px', padding: '0 6px', fontSize: '12px' }}
        >
          <option value="p">Normal text</option>
          <option value="h1">Heading 1</option>
          <option value="h2">Heading 2</option>
          <option value="h3">Heading 3</option>
          <option value="h4">Heading 4</option>
        </select>

        <span class="sep" />

        <button
          type="button"
          class={`tb-btn${ed?.isActive('bold') ? ' active' : ''}`}
          onClick={() => ed?.chain().focus().toggleBold().run()}
          title="Bold"
        >
          <Bold size={14} />
        </button>
        <button
          type="button"
          class={`tb-btn${ed?.isActive('italic') ? ' active' : ''}`}
          onClick={() => ed?.chain().focus().toggleItalic().run()}
          title="Italic"
        >
          <Italic size={14} />
        </button>
        <button
          type="button"
          class={`tb-btn${ed?.isActive('underline') ? ' active' : ''}`}
          onClick={() => ed?.chain().focus().toggleUnderline().run()}
          title="Underline"
        >
          <Underline size={14} />
        </button>
        <button
          type="button"
          class={`tb-btn${ed?.isActive('strike') ? ' active' : ''}`}
          onClick={() => ed?.chain().focus().toggleStrike().run()}
          title="Strikethrough"
        >
          <Strikethrough size={14} />
        </button>
        <button
          type="button"
          class={`tb-btn${ed?.isActive('code') ? ' active' : ''}`}
          onClick={() => ed?.chain().focus().toggleCode().run()}
          title="Inline Code"
        >
          <Code size={14} />
        </button>

        <span class="sep" />

        <select
          aria-label="Text color"
          title="Text color"
          value={(ed?.getAttributes('textStyle').color as string) || ''}
          onChange={(e) => {
            const c = (e.target as HTMLSelectElement).value;
            if (!c) ed?.chain().focus().unsetColor().run();
            else ed?.chain().focus().setColor(c).run();
          }}
          style={{ minHeight: '28px', height: '28px', padding: '0 6px', fontSize: '12px' }}
        >
          {TEXT_COLORS.map(([label, val]) => (
            <option key={label} value={val}>
              A: {label}
            </option>
          ))}
        </select>

        <select
          aria-label="Highlight color"
          title="Highlight color"
          value={(ed?.getAttributes('highlight').color as string) || ''}
          onChange={(e) => {
            const c = (e.target as HTMLSelectElement).value;
            if (!c) ed?.chain().focus().unsetHighlight().run();
            else ed?.chain().focus().setHighlight({ color: c }).run();
          }}
          style={{ minHeight: '28px', height: '28px', padding: '0 6px', fontSize: '12px' }}
        >
          {HIGHLIGHT_COLORS.map(([label, val]) => (
            <option key={label} value={val}>
              HL: {label}
            </option>
          ))}
        </select>
        <Highlighter size={13} color="var(--muted)" />

        <span class="sep" />

        <button
          type="button"
          class={`tb-btn${ed?.isActive({ textAlign: 'left' }) ? ' active' : ''}`}
          onClick={() => ed?.chain().focus().setTextAlign('left').run()}
          title="Align left"
        >
          <AlignLeft size={14} />
        </button>
        <button
          type="button"
          class={`tb-btn${ed?.isActive({ textAlign: 'center' }) ? ' active' : ''}`}
          onClick={() => ed?.chain().focus().setTextAlign('center').run()}
          title="Align center"
        >
          <AlignCenter size={14} />
        </button>
        <button
          type="button"
          class={`tb-btn${ed?.isActive({ textAlign: 'right' }) ? ' active' : ''}`}
          onClick={() => ed?.chain().focus().setTextAlign('right').run()}
          title="Align right"
        >
          <AlignRight size={14} />
        </button>
        <button
          type="button"
          class={`tb-btn${ed?.isActive({ textAlign: 'justify' }) ? ' active' : ''}`}
          onClick={() => ed?.chain().focus().setTextAlign('justify').run()}
          title="Justify"
        >
          <AlignJustify size={14} />
        </button>

        <span class="sep" />

        <button
          type="button"
          class={`tb-btn${ed?.isActive('bulletList') ? ' active' : ''}`}
          onClick={() => ed?.chain().focus().toggleBulletList().run()}
          title="Bullet list"
        >
          <List size={14} />
        </button>
        <button
          type="button"
          class={`tb-btn${ed?.isActive('orderedList') ? ' active' : ''}`}
          onClick={() => ed?.chain().focus().toggleOrderedList().run()}
          title="Numbered list"
        >
          <ListOrdered size={14} />
        </button>
        <button
          type="button"
          class={`tb-btn${ed?.isActive('taskList') ? ' active' : ''}`}
          onClick={() => ed?.chain().focus().toggleTaskList().run()}
          title="Checklist"
        >
          <CheckSquare size={14} />
        </button>

        <span class="sep" />

        <button
          type="button"
          class={`tb-btn${ed?.isActive('link') ? ' active' : ''}`}
          onClick={handleLink}
          title="Insert / edit link"
        >
          <Link2 size={14} />
        </button>
        <button
          type="button"
          class="tb-btn"
          onClick={() =>
            ed?.chain().focus().insertTable({ rows: 3, cols: 3, withHeaderRow: false }).run()
          }
          title="Insert 3x3 Table"
        >
          <TableIcon size={14} />
        </button>
        {ed?.isActive('table') && (
          <>
            <button
              type="button"
              class="tb-btn"
              onClick={() => ed.chain().focus().addRowAfter().run()}
            >
              +Row
            </button>
            <button
              type="button"
              class="tb-btn"
              onClick={() => ed.chain().focus().addColumnAfter().run()}
            >
              +Col
            </button>
            <button
              type="button"
              class="tb-btn"
              onClick={() => ed.chain().focus().deleteTable().run()}
            >
              Del Table
            </button>
          </>
        )}
        <button
          type="button"
          class="tb-btn"
          onClick={() => ed?.chain().focus().setHorizontalRule().run()}
          title="Divider"
        >
          <Minus size={14} />
        </button>
        <button
          type="button"
          class="tb-btn"
          onClick={() => ed?.chain().focus().unsetAllMarks().clearNodes().run()}
          title="Clear formatting"
        >
          <RemoveFormatting size={14} />
        </button>
      </div>

      {activeTab?.hasComplexElements && (
        <div class="alert info" style={{ borderRadius: 0, borderLeft: 'none', borderRight: 'none' }}>
          This doc contains embedded images or equations. Clicking Save appends new content cleanly
          or open Native Docs to edit embedded media.
        </div>
      )}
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

      {/* Editor Canvas */}
      <div class="doc-canvas">
        {loading && !doc && <div class="loading-note">Loading Google Doc...</div>}
        <div class="doc-page">
          <div ref={editorHostRef} />
        </div>
      </div>

      <div class="editor-statusbar">
        <span>
          {wordCount} words · {charCount} characters
        </span>
        <span>⌘S / Ctrl+S to save</span>
      </div>
    </div>
  );
}
