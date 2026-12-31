import assert from 'node:assert/strict';
import test from 'node:test';
import {
  extractDocOutline,
  fileCategoryIds,
  h1Headings,
  normalizeGraph,
  normalizeIndex,
  referencedFileIds,
  wouldCreateCategoryCycle,
  type CategoryEdge,
} from '../shared/categories.js';
import { buildCategoryFlow } from '../src/lib/categoryGraph.js';
import type { CompactDoc } from '../shared/types.js';

test('normalizeGraph keeps valid nodes and drops invalid or duplicate edges', () => {
  const graph = normalizeGraph({
    revision: 4,
    categories: [
      { id: 'cat-a', name: 'Alpha' },
      { id: 'cat-b', name: 'Beta', color: '#60a5fa', description: 'Second' },
      { id: 'cat-a', name: 'Duplicate Alpha' },
      { id: '', name: 'No id' },
      { id: 'cat-c', name: '   ' },
    ],
    edges: [
      { id: 'e1', source: 'cat-a', target: 'cat-b', targetType: 'category' },
      { id: 'e2', source: 'cat-a', target: 'cat-b', targetType: 'category' },
      { id: 'e3', source: 'cat-a', target: 'file-1', targetType: 'file' },
      { id: 'e4', source: 'cat-a', target: 'file-1', targetType: 'file' },
      { id: 'e5', source: 'cat-b', target: 'cat-b', targetType: 'category' },
      { id: 'e6', source: 'missing', target: 'cat-b', targetType: 'category' },
      { id: 'e7', source: 'cat-b', target: 'missing', targetType: 'category' },
      { id: 'e8', source: 'cat-b', target: 'file-2', targetType: 'file' },
    ],
  });

  assert.equal(graph.revision, 4);
  assert.deepEqual(
    graph.categories.map((c) => c.id),
    ['cat-a', 'cat-b'],
  );
  assert.equal(graph.categories[1]?.color, '#60a5fa');
  assert.equal(graph.categories[1]?.description, 'Second');
  assert.deepEqual(
    graph.edges.map((e) => [e.source, e.target, e.targetType]),
    [
      ['cat-a', 'cat-b', 'category'],
      ['cat-a', 'file-1', 'file'],
      ['cat-b', 'file-2', 'file'],
    ],
  );
  assert.deepEqual(referencedFileIds(graph), ['file-1', 'file-2']);
  assert.deepEqual(fileCategoryIds(graph, 'file-1'), ['cat-a']);
  assert.deepEqual(fileCategoryIds(graph, 'file-2'), ['cat-b']);
});

test('normalizeGraph falls back to an empty graph for invalid input', () => {
  const graph = normalizeGraph('nope');
  assert.deepEqual(graph.categories, []);
  assert.deepEqual(graph.edges, []);
  assert.equal(graph.revision, 0);
});

test('wouldCreateCategoryCycle detects direct, transitive, and self cycles', () => {
  const edges: CategoryEdge[] = [
    { id: 'e1', source: 'a', target: 'b', targetType: 'category' },
    { id: 'e2', source: 'b', target: 'c', targetType: 'category' },
    { id: 'e3', source: 'a', target: 'file-1', targetType: 'file' },
  ];

  assert.equal(wouldCreateCategoryCycle(edges, 'a', 'a'), true);
  assert.equal(wouldCreateCategoryCycle(edges, 'c', 'a'), true);
  assert.equal(wouldCreateCategoryCycle(edges, 'b', 'a'), true);
  assert.equal(wouldCreateCategoryCycle(edges, 'a', 'd'), false);
  // File edges must never participate in category cycle detection.
  assert.equal(wouldCreateCategoryCycle(edges, 'file-1', 'a'), false);
});

test('normalizeIndex sanitizes file entries and outline headings', () => {
  const index = normalizeIndex({
    files: {
      'doc-1': {
        fileId: 'doc-1',
        name: 'Notes',
        kind: 'doc',
        mimeType: 'application/vnd.google-apps.document',
        tabs: [
          {
            tabId: 't1',
            title: 'Main',
            headings: [
              { level: 1, text: ' Overview ', blockIndex: 2 },
              { level: 2, text: 'Details', blockIndex: 4 },
              { level: 9, text: 'Invalid level' },
              { level: 1, text: '   ' },
            ],
          },
          'not-a-tab',
        ],
        outlineSyncedAt: '2026-01-01T00:00:00.000Z',
      },
      'bad-kind': {
        fileId: 'bad-kind',
        name: 'Mystery',
        kind: 'something-else',
        mimeType: 'application/octet-stream',
      },
      'no-entry': null,
    },
  });

  assert.deepEqual(Object.keys(index.files).sort(), ['bad-kind', 'doc-1']);
  const doc = index.files['doc-1']!;
  assert.equal(doc.tabs.length, 1);
  assert.deepEqual(doc.tabs[0]?.headings, [
    { level: 1, text: 'Overview', blockIndex: 2 },
    { level: 2, text: 'Details', blockIndex: 4 },
  ]);
  assert.equal(h1Headings(doc.tabs[0]!).length, 1);
  assert.equal(index.files['bad-kind']?.kind, 'file');
});

test('extractDocOutline maps every tab and preserves block indexes', () => {
  const doc: CompactDoc = {
    id: 'doc-1',
    title: 'Doc',
    bodyEndIndex: 10,
    hasComplexElements: false,
    canEditFull: true,
    blocks: [],
    tabs: [
      {
        tabId: 'tab-1',
        title: 'First tab',
        nestingLevel: 0,
        bodyEndIndex: 10,
        hasComplexElements: false,
        canEditFull: true,
        blocks: [
          { type: 'heading', level: 1, spans: [{ text: 'Intro' }] },
          { type: 'paragraph', spans: [{ text: 'Body' }] },
          {
            type: 'heading',
            level: 1,
            spans: [{ text: 'Part ' }, { text: 'Two' }],
          },
          { type: 'heading', level: 2, spans: [{ text: 'Sub' }] },
        ],
      },
      {
        tabId: 'tab-2',
        title: '',
        bodyEndIndex: 3,
        hasComplexElements: false,
        canEditFull: true,
        blocks: [{ type: 'heading', level: 1, spans: [{ text: 'Other' }] }],
      },
    ],
  };

  const outline = extractDocOutline(doc);
  assert.equal(outline.length, 2);
  assert.deepEqual(outline[0], {
    tabId: 'tab-1',
    title: 'First tab',
    nestingLevel: 0,
    headings: [
      { level: 1, text: 'Intro', blockIndex: 0 },
      { level: 1, text: 'Part Two', blockIndex: 2 },
      { level: 2, text: 'Sub', blockIndex: 3 },
    ],
  });
  assert.deepEqual(outline[1], {
    tabId: 'tab-2',
    title: 'Tab',
    headings: [{ level: 1, text: 'Other', blockIndex: 0 }],
  });
  assert.deepEqual(
    h1Headings(outline[0]!).map((h) => h.text),
    ['Intro', 'Part Two'],
  );
});

test('buildCategoryFlow lays out a DAG with deduplicated file leaves below parents', () => {
  const now = new Date().toISOString();
  const graph = normalizeGraph({
    revision: 1,
    categories: [
      { id: 'root', name: 'Root', createdAt: now, updatedAt: now },
      { id: 'child', name: 'Child', createdAt: now, updatedAt: now },
      { id: 'other', name: 'Other', createdAt: now, updatedAt: now },
    ],
    edges: [
      { id: 'e1', source: 'root', target: 'child', targetType: 'category' },
      { id: 'e2', source: 'root', target: 'other', targetType: 'category' },
      { id: 'e3', source: 'root', target: 'file-1', targetType: 'file' },
      { id: 'e4', source: 'child', target: 'file-1', targetType: 'file' },
      { id: 'e5', source: 'other', target: 'file-1', targetType: 'file' },
    ],
  });
  const index = normalizeIndex({ files: {} });

  const flow = buildCategoryFlow(graph, index);
  const categoryNodes = flow.nodes.filter((node) => node.type === 'category');
  const fileNodes = flow.nodes.filter((node) => node.type === 'file');

  assert.equal(categoryNodes.length, 3);
  assert.equal(fileNodes.length, 1);
  const fileNode = fileNodes[0]!;
  assert.equal(fileNode.id, 'file:file-1');
  assert.deepEqual((fileNode.data as { categoryIds: string[] }).categoryIds, [
    'root',
    'child',
    'other',
  ]);

  const rootNode = categoryNodes.find((node) => node.id === 'category:root')!;
  const childNode = categoryNodes.find((node) => node.id === 'category:child')!;
  const otherNode = categoryNodes.find((node) => node.id === 'category:other')!;
  assert.ok(childNode.position.y > rootNode.position.y);
  assert.ok(otherNode.position.y > rootNode.position.y);
  assert.ok(fileNode.position.y > childNode.position.y);
  assert.equal(flow.edges.length, 5);
  assert.equal(flow.edges[0]?.sourceHandle, 'out');
  assert.equal(flow.edges[0]?.targetHandle, 'in');
});
