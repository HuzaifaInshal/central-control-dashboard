import assert from 'node:assert/strict';
import test from 'node:test';
import { decryptPayload, encryptPayload, parseCookies } from '../api/_lib/cryptoCookie.js';
import {
  blocksToMarkdown,
  buildDocBatchRequests,
  mapGoogleDocToCompact,
  markdownToBlocks,
} from '../shared/docsMapper.js';
import {
  a1CellRef,
  buildCompactSheet,
  buildSheetBatchData,
  buildSheetStyleRequests,
  columnIndexToLetter,
  quoteSheetTitle,
} from '../shared/sheetsMapper.js';
import { compactBlocksToTiptap, tiptapToCompactBlocks } from '../src/lib/tiptapDocs.js';
import {
  extractCaptionTracksFromHtml,
  formatIsoDuration,
  parseJson3Transcript,
  pickPreferredCaptionTrack,
} from '../shared/youtubeTranscript.js';

test('docsMapper maps headings, lists, formatting, tables, and complex flags', () => {
  const compact = mapGoogleDocToCompact({
    documentId: 'doc-1',
    title: 'Project Plan',
    revisionId: 'rev-9',
    lists: {
      listA: {
        listProperties: {
          nestingLevels: [{ glyphType: 'DECIMAL' }, { glyphType: 'ALPHA' }],
        },
      },
      listB: {
        listProperties: {
          nestingLevels: [{ glyphType: 'BULLET' }],
        },
      },
    },
    body: {
      content: [
        {
          paragraph: {
            paragraphStyle: { namedStyleType: 'HEADING_1' },
            elements: [{ textRun: { content: 'Overview\n' } }],
          },
        },
        {
          paragraph: {
            elements: [
              { textRun: { content: 'Hello ', textStyle: { bold: true } } },
              { textRun: { content: 'World', textStyle: { bold: true } } },
              {
                textRun: {
                  content: ' site\n',
                  textStyle: { link: { url: 'https://example.com' } },
                },
              },
            ],
          },
        },
        {
          paragraph: {
            bullet: { listId: 'listA', nestingLevel: 0 },
            elements: [{ textRun: { content: 'Step one\n' } }],
          },
        },
        {
          paragraph: {
            bullet: { listId: 'listB', nestingLevel: 0 },
            elements: [{ textRun: { content: 'Bullet point\n' } }],
          },
        },
        {
          paragraph: {
            elements: [{ inlineObjectElement: { inlineObjectId: 'img1' } }],
          },
        },
        {
          table: {
            tableRows: [
              {
                tableCells: [
                  {
                    content: [{ paragraph: { elements: [{ textRun: { content: 'Cell A\n' } }] } }],
                  },
                  {
                    content: [{ paragraph: { elements: [{ textRun: { content: 'Cell B\n' } }] } }],
                  },
                ],
              },
            ],
          },
        },
      ],
    },
  });

  assert.equal(compact.id, 'doc-1');
  assert.equal(compact.hasComplexElements, true);
  assert.equal(compact.canEditFull, false);
  assert.equal(compact.blocks[0]?.type, 'heading');
  assert.deepEqual(compact.blocks[1], {
    type: 'paragraph',
    spans: [
      { text: 'Hello World', bold: true },
      { text: ' site', link: 'https://example.com' },
    ],
  });
  assert.deepEqual(compact.blocks[2], {
    type: 'list-item',
    ordered: true,
    nesting: 0,
    spans: [{ text: 'Step one' }],
  });
  assert.deepEqual(compact.blocks[3], {
    type: 'list-item',
    ordered: false,
    nesting: 0,
    spans: [{ text: 'Bullet point' }],
  });
  assert.equal(compact.blocks[4]?.type, 'table');
});

test('docsMapper round-trips markdown and builds replace/append batchUpdate requests', () => {
  const md = '# Title\n\nHello **bold** and [link](https://example.com)\n\n- First\n- Second';
  const blocks = markdownToBlocks(md);
  assert.equal(blocks.length, 4);
  assert.equal(blocksToMarkdown(blocks), md);

  const replaceReqs = buildDocBatchRequests(blocks, 20, 'replace');
  assert.deepEqual(replaceReqs[0], {
    deleteContentRange: { range: { startIndex: 1, endIndex: 19 } },
  });
  assert.deepEqual(replaceReqs[1], {
    insertText: {
      location: { index: 1 },
      text: 'Title\nHello bold and link\nFirst\nSecond',
    },
  });
  const bulletReq = replaceReqs.find((r) => 'createParagraphBullets' in r);
  assert.ok(bulletReq);

  const appendReqs = buildDocBatchRequests(markdownToBlocks('Appended note'), 12, 'append');
  assert.deepEqual(appendReqs[0], {
    insertText: {
      location: { index: 11 },
      text: '\nAppended note',
    },
  });
  assert.ok(appendReqs.some((r) => 'deleteParagraphBullets' in r));
});

test('sheetsMapper converts columns, omits empty formula matrix, and deduplicates edits', () => {
  assert.equal(columnIndexToLetter(1), 'A');
  assert.equal(columnIndexToLetter(26), 'Z');
  assert.equal(columnIndexToLetter(27), 'AA');
  assert.equal(quoteSheetTitle("Client's Q1"), "'Client''s Q1'");
  assert.equal(a1CellRef('Budget', 4, 28), "'Budget'!AB4");

  const noFormulaSheet = buildCompactSheet({
    id: 's1',
    title: 'Tracker',
    tabs: [{ sheetId: 0, title: 'Main', rowCount: 100, columnCount: 10 }],
    activeTab: 'Main',
    startRow: 1,
    totalRows: 100,
    displayValues: [['Item', 'Cost'], ['Hosting', '0']],
    formulaValues: [['Item', 'Cost'], ['Hosting', 0]],
  });
  assert.equal('formulas' in noFormulaSheet, false);
  assert.equal(noFormulaSheet.values[0]?.length, 8);

  const withFormulaSheet = buildCompactSheet({
    id: 's1',
    title: 'Tracker',
    tabs: [{ sheetId: 0, title: 'Main', rowCount: 100, columnCount: 10 }],
    activeTab: 'Main',
    startRow: 1,
    totalRows: 100,
    displayValues: [['Total', '150']],
    formulaValues: [['Total', '=SUM(B1:B2)']],
  });
  assert.equal(withFormulaSheet.formulas?.[0]?.[1], '=SUM(B1:B2)');

  const batch = buildSheetBatchData('Main', [
    { row: 2, col: 1, value: 'old' },
    { row: 2, col: 1, value: 'new' },
    { row: 3, col: 2, value: '=A1+1' },
  ]);
  assert.deepEqual(batch, [
    { range: "'Main'!A2", values: [['new']] },
    { range: "'Main'!B3", values: [['=A1+1']] },
  ]);
});

test('youtubeTranscript parses caption tracks, json3, and ISO durations', () => {
  const html = `
    <script>var ytInitialPlayerResponse = {"captions":{"playerCaptionsTracklistRenderer":{"captionTracks":[{"baseUrl":"https://yt.test/cap?v=1","languageCode":"es"},{"baseUrl":"https://yt.test/cap?v=2","languageCode":"en","kind":"asr"},{"baseUrl":"https://yt.test/cap?v=3","languageCode":"en"}]}}};</script>
  `;
  const tracks = extractCaptionTracksFromHtml(html);
  assert.equal(tracks.length, 3);
  const picked = pickPreferredCaptionTrack(tracks);
  assert.equal(picked?.baseUrl, 'https://yt.test/cap?v=3');

  const segs = parseJson3Transcript({
    events: [
      { tStartMs: 15400, dDurationMs: 3200, segs: [{ utf8: 'Hello ' }, { utf8: 'world\n' }] },
      { tStartMs: 20000, segs: [{ utf8: '   ' }] },
    ],
  });
  assert.deepEqual(segs, [{ startSec: 15, durationSec: 3, text: 'Hello world' }]);
  assert.equal(formatIsoDuration('PT1H05M09S'), '1:05:09');
  assert.equal(formatIsoDuration('PT4M7S'), '4:07');
});

test('cryptoCookie encrypts, decrypts, and rejects tampering', () => {
  process.env.SESSION_SECRET = '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
  const payload = { access_token: 'abc', refresh_token: 'def', email: 'me@example.com' };
  const token = encryptPayload(payload);
  assert.deepEqual(decryptPayload(token), payload);

  const tampered = token.slice(0, -2) + (token.endsWith('AA') ? 'BB' : 'AA');
  assert.equal(decryptPayload(tampered), null);

  const parsed = parseCookies({
    headers: { cookie: `litehub_session=${encodeURIComponent(token)}; foo=bar` },
  } as never);
  assert.equal(parsed.litehub_session, token);
  assert.equal(parsed.foo, 'bar');
});

test('docsMapper converts markdown to blocks and generates replace/append batchUpdate requests', () => {
  const md = [
    '# Weekly Plan',
    '',
    'Focus on **clients** and *scripts* with `cli` and [docs](https://example.com).',
    '',
    '- Item A',
    '- Item B',
    '',
    '1. First',
    '2. Second',
  ].join('\n');

  const blocks = markdownToBlocks(md);
  assert.equal(blocks[0]?.type, 'heading');
  assert.equal(blocks[1]?.type, 'paragraph');
  assert.equal(blocks[2]?.type, 'list-item');
  assert.equal(blocks[4]?.type, 'list-item');

  const roundTrip = blocksToMarkdown(blocks);
  assert.match(roundTrip, /# Weekly Plan/);
  assert.match(roundTrip, /\*\*clients\*\*/);
  assert.match(roundTrip, /\[docs\]\(https:\/\/example\.com\)/);

  const replaceReqs = buildDocBatchRequests(blocks, 25, 'replace');
  assert.deepEqual(replaceReqs[0], {
    deleteContentRange: { range: { startIndex: 1, endIndex: 24 } },
  });
  assert.equal(
    (replaceReqs[1] as { insertText: { location: { index: number } } }).insertText.location.index,
    1,
  );
  const bulletReqs = replaceReqs.filter((r) => 'createParagraphBullets' in r);
  assert.equal(bulletReqs.length, 2);

  const appendReqs = buildDocBatchRequests(markdownToBlocks('## Appendix\nNew note'), 30, 'append');
  assert.equal(
    (appendReqs[0] as { insertText: { location: { index: number }; text: string } }).insertText
      .location.index,
    29,
  );
  assert.equal(appendReqs.some((r) => 'deleteParagraphBullets' in r), true);
  assert.equal(appendReqs.some((r) => 'deleteContentRange' in r), false);

  const plainDoc = mapGoogleDocToCompact({
    documentId: 'd2',
    body: {
      content: [
        { startIndex: 1, endIndex: 10, paragraph: { elements: [{ textRun: { content: 'Hi\n' } }] } },
      ],
    },
  });
  assert.equal(plainDoc.canEditFull, true);
  assert.equal(plainDoc.bodyEndIndex, 10);
});

test('tiptapDocs and sheet style mappers round-trip rich structures', () => {
  const inputBlocks = [
    { type: 'heading' as const, level: 2 as const, align: 'center' as const, spans: [{ text: 'Q4 Summary', bold: true }] },
    { type: 'paragraph' as const, spans: [{ text: 'Total: ', italic: true }, { text: '$900', color: '#16a34a', bg: '#dcfce7' }] },
    { type: 'list-item' as const, ordered: false, nesting: 0, spans: [{ text: 'Bullet A' }] },
    {
      type: 'table' as const,
      rows: [
        [[{ text: 'Col 1', bold: true }], [{ text: 'Col 2', bold: true }]],
        [[{ text: 'A' }], [{ text: 'B' }]],
      ],
    },
  ];
  const tiptapJson = compactBlocksToTiptap(inputBlocks);
  const outBlocks = tiptapToCompactBlocks(tiptapJson);
  assert.equal(outBlocks.length, 4);
  assert.equal(outBlocks[0]?.type, 'heading');
  assert.equal(outBlocks[3]?.type, 'table');

  const styleReqs = buildSheetStyleRequests(0, [
    { row: 1, col: 2, style: { bold: true, align: 'center', color: '#2563eb', bg: '#dbeafe' } },
  ]);
  assert.equal(styleReqs.length, 1);
  assert.ok('repeatCell' in styleReqs[0]);
});
