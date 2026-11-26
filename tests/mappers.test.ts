import assert from 'node:assert/strict';
import test from 'node:test';
import { decryptPayload, encryptPayload, parseCookies } from '../api/_lib/cryptoCookie.js';
import { mapGoogleDocToCompact } from '../shared/docsMapper.js';
import {
  a1CellRef,
  buildCompactSheet,
  buildSheetBatchData,
  columnIndexToLetter,
  quoteSheetTitle,
} from '../shared/sheetsMapper.js';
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
  assert.equal(noFormulaSheet.values[0]?.length, 5);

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
