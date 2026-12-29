import { FileSpreadsheet, FileText, FolderPlus, Plus, X } from 'lucide-preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import type { DocBlock, DriveItem } from '../../shared/types.js';
import { api } from '../lib/api.js';

export type TemplateId =
  | 'blank-doc'
  | 'meeting-doc'
  | 'proposal-doc'
  | 'blank-sheet'
  | 'tracker-sheet'
  | 'folder';

interface TemplateDef {
  id: TemplateId;
  kind: 'doc' | 'sheet' | 'folder';
  title: string;
  desc: string;
  defaultName: string;
}

const TEMPLATES: TemplateDef[] = [
  {
    id: 'blank-doc',
    kind: 'doc',
    title: 'Blank Document',
    desc: 'Rich WYSIWYG Google Doc',
    defaultName: 'Untitled Document',
  },
  {
    id: 'meeting-doc',
    kind: 'doc',
    title: 'Meeting Notes',
    desc: 'Agenda, notes & action items',
    defaultName: `Meeting Notes ${new Date().toISOString().slice(0, 10)}`,
  },
  {
    id: 'proposal-doc',
    kind: 'doc',
    title: 'Client Proposal',
    desc: 'Overview, scope & pricing table',
    defaultName: 'Client Proposal',
  },
  {
    id: 'blank-sheet',
    kind: 'sheet',
    title: 'Blank Spreadsheet',
    desc: 'Google Sheet with formulas & styles',
    defaultName: 'Untitled Sheet',
  },
  {
    id: 'tracker-sheet',
    kind: 'sheet',
    title: 'Side-Hustle Tracker',
    desc: 'Client, amount, status & SUM',
    defaultName: `Revenue Tracker ${new Date().getFullYear()}`,
  },
  {
    id: 'folder',
    kind: 'folder',
    title: 'New Folder',
    desc: 'Organize Drive workspace files',
    defaultName: 'New Folder',
  },
];

function getStarterDocBlocks(templateId: TemplateId, docName: string): DocBlock[] | null {
  if (templateId === 'meeting-doc') {
    return [
      { type: 'heading', level: 1, spans: [{ text: docName }] },
      {
        type: 'paragraph',
        spans: [{ text: `Date: ${new Date().toISOString().slice(0, 10)}`, italic: true }],
      },
      { type: 'heading', level: 2, spans: [{ text: 'Agenda' }] },
      { type: 'list-item', ordered: false, nesting: 0, spans: [{ text: 'Project status update' }] },
      { type: 'list-item', ordered: false, nesting: 0, spans: [{ text: 'Key blockers & decisions' }] },
      { type: 'heading', level: 2, spans: [{ text: 'Action Items' }] },
      { type: 'list-item', ordered: true, nesting: 0, spans: [{ text: 'Follow up with client' }] },
    ];
  }
  if (templateId === 'proposal-doc') {
    return [
      { type: 'heading', level: 1, spans: [{ text: docName }] },
      { type: 'heading', level: 2, spans: [{ text: 'Executive Summary' }] },
      {
        type: 'paragraph',
        spans: [{ text: 'Outline project goals, timeline, and deliverables here.' }],
      },
      { type: 'heading', level: 2, spans: [{ text: 'Scope & Pricing' }] },
      {
        type: 'table',
        rows: [
          [
            [{ text: 'Deliverable', bold: true }],
            [{ text: 'Timeline', bold: true }],
            [{ text: 'Fee', bold: true }],
          ],
          [[{ text: 'Discovery & Setup' }], [{ text: 'Week 1' }], [{ text: '$250' }]],
          [[{ text: 'Implementation' }], [{ text: 'Week 2-3' }], [{ text: '$650' }]],
        ],
      },
    ];
  }
  return null;
}

interface Props {
  open: boolean;
  folderId: string;
  folderName: string;
  onClose: () => void;
  onCreated: (item: DriveItem) => void;
}

export function NewFileModal({ open, folderId, folderName, onClose, onCreated }: Props) {
  const [selected, setSelected] = useState<TemplateId>('blank-doc');
  const [name, setName] = useState('Untitled Document');
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    setError('');
    setSelected('blank-doc');
    setName('Untitled Document');
    requestAnimationFrame(() => {
      inputRef.current?.focus();
      inputRef.current?.select();
    });
  }, [open]);

  if (!open) return null;

  const tpl = TEMPLATES.find((t) => t.id === selected) ?? TEMPLATES[0];

  function chooseTemplate(t: TemplateDef) {
    setSelected(t.id);
    setName(t.defaultName);
    requestAnimationFrame(() => inputRef.current?.select());
  }

  async function handleSubmit(e: Event) {
    e.preventDefault();
    const trimmed = name.trim();
    if (!trimmed) return;
    setCreating(true);
    setError('');
    try {
      const { item } = await api.createDriveItem(trimmed, tpl.kind, folderId);

      // Seed starter content if a template was picked
      const docBlocks = getStarterDocBlocks(tpl.id, trimmed);
      if (tpl.kind === 'doc' && docBlocks) {
        await api.saveDoc(item.id, 'replace', docBlocks);
      } else if (tpl.id === 'tracker-sheet') {
        await api.updateSheetCells(item.id, 'Sheet1', [
          { row: 1, col: 1, value: 'Client' },
          { row: 1, col: 2, value: 'Service' },
          { row: 1, col: 3, value: 'Amount' },
          { row: 1, col: 4, value: 'Status' },
          { row: 1, col: 5, value: 'Date' },
          { row: 2, col: 1, value: 'Sample Client' },
          { row: 2, col: 2, value: 'Landing Page' },
          { row: 2, col: 3, value: '450' },
          { row: 2, col: 4, value: 'Paid' },
          { row: 2, col: 5, value: new Date().toISOString().slice(0, 10) },
          { row: 4, col: 2, value: 'Total' },
          { row: 4, col: 3, value: '=SUM(C2:C3)' },
        ]);
      }

      onCreated(item);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create item');
    } finally {
      setCreating(false);
    }
  }

  return (
    <div
      class="modal-backdrop"
      onClick={(e) => {
        if (e.target === e.currentTarget && !creating) onClose();
      }}
      onKeyDown={(e) => {
        if (e.key === 'Escape' && !creating) onClose();
      }}
    >
      <div class="modal-card" role="dialog" aria-modal="true" aria-label="Create New">
        <div class="modal-header">
          <div class="modal-heading">
            <span class="modal-icon">
              <Plus size={16} />
            </span>
            <div>
              <h2 class="modal-title">Create in {folderName}</h2>
              <p class="modal-desc">Pick a template or start from a blank workspace file.</p>
            </div>
          </div>
          <button
            type="button"
            class="icon-btn ghost"
            onClick={onClose}
            disabled={creating}
            aria-label="Close dialog"
            title="Close (Esc)"
          >
            <X size={16} />
          </button>
        </div>

        <form class="modal-body" onSubmit={handleSubmit}>
          <div class="template-grid">
            {TEMPLATES.map((t) => (
              <button
                key={t.id}
                type="button"
                class={`template-card${selected === t.id ? ' selected' : ''}`}
                onClick={() => chooseTemplate(t)}
              >
                <span class={`template-icon template-icon-${t.kind}`}>
                  {t.kind === 'doc' && <FileText size={17} />}
                  {t.kind === 'sheet' && <FileSpreadsheet size={17} />}
                  {t.kind === 'folder' && <FolderPlus size={17} />}
                </span>
                <span class="template-copy">
                  <strong>{t.title}</strong>
                  <span class="template-desc">{t.desc}</span>
                </span>
              </button>
            ))}
          </div>

          <div class="field-group">
            <label class="field-label" for="new-file-name">
              Name
            </label>
            <input
              id="new-file-name"
              ref={inputRef}
              type="text"
              value={name}
              onInput={(e) => setName((e.target as HTMLInputElement).value)}
              placeholder="Enter file or folder name…"
              spellcheck={false}
              autoComplete="off"
            />
          </div>

          {error && <div class="alert error">{error}</div>}

          <div class="modal-actions">
            <button type="button" class="btn" onClick={onClose} disabled={creating}>
              Cancel
            </button>
            <button type="submit" class="btn primary" disabled={creating || !name.trim()}>
              {creating ? 'Creating…' : 'Create & Open'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
