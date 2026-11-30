import { sheets as createSheetsClient } from '@googleapis/sheets';
import type { VercelRequest, VercelResponse } from '@vercel/node';
import {
  buildCompactSheet,
  buildSheetBatchData,
  buildSheetStyleRequests,
  columnIndexToLetter,
  quoteSheetTitle,
  type RawSheetCellFormat,
} from '../../shared/sheetsMapper.js';
import type { SheetCellEdit, SheetStyleEdit, SheetTabInfo } from '../../shared/types.js';
import { requireGoogleAuth } from '../_lib/googleAuth.js';
import { getQueryParam, readJsonBody, sendError, sendJson } from '../_lib/http.js';

export default async function handler(req: VercelRequest, res: VercelResponse): Promise<void> {
  const session = await requireGoogleAuth(req, res);
  if (!session) {
    sendError(res, 401, 'Unauthorized');
    return;
  }

  const id = getQueryParam(req, 'id');
  if (!id) {
    sendError(res, 400, 'Missing spreadsheet id');
    return;
  }

  const sheetsApi = createSheetsClient({ version: 'v4', auth: session.auth });

  if (req.method === 'GET') {
    const requestedTab = getQueryParam(req, 'sheet');
    const startRow = Math.max(1, Number.parseInt(getQueryParam(req, 'startRow') || '1', 10) || 1);
    const pageSize = Math.min(
      250,
      Math.max(10, Number.parseInt(getQueryParam(req, 'pageSize') || '100', 10) || 100),
    );

    try {
      const metaRes = await sheetsApi.spreadsheets.get({
        spreadsheetId: id,
        fields:
          'spreadsheetId,properties.title,sheets(properties(sheetId,title,gridProperties(rowCount,columnCount)))',
      });

      const tabs: SheetTabInfo[] = (metaRes.data.sheets ?? []).map((s) => ({
        sheetId: s.properties?.sheetId ?? 0,
        title: s.properties?.title ?? 'Sheet1',
        rowCount: s.properties?.gridProperties?.rowCount ?? 1000,
        columnCount: s.properties?.gridProperties?.columnCount ?? 26,
      }));

      if (tabs.length === 0) {
        sendError(res, 404, 'Spreadsheet has no sheets');
        return;
      }

      const activeTabObj =
        (requestedTab ? tabs.find((t) => t.title === requestedTab) : undefined) ?? tabs[0];

      const endRow = Math.min(startRow + pageSize - 1, activeTabObj.rowCount);
      const maxColLetter = columnIndexToLetter(Math.min(Math.max(activeTabObj.columnCount, 8), 52));
      const range = `${quoteSheetTitle(activeTabObj.title)}!A${startRow}:${maxColLetter}${endRow}`;

      const [displayRes, formulaRes, formatRes] = await Promise.all([
        sheetsApi.spreadsheets.values.get({
          spreadsheetId: id,
          range,
          valueRenderOption: 'FORMATTED_VALUE',
        }),
        sheetsApi.spreadsheets.values.get({
          spreadsheetId: id,
          range,
          valueRenderOption: 'FORMULA',
        }),
        sheetsApi.spreadsheets.get({
          spreadsheetId: id,
          ranges: [range],
          includeGridData: true,
          fields:
            'sheets(data(rowData(values(userEnteredFormat(textFormat(bold,italic,underline,strikethrough,foregroundColor),backgroundColor,horizontalAlignment,numberFormat/pattern))),columnMetadata(pixelSize)))',
        }),
      ]);

      const gridData = formatRes.data.sheets?.[0]?.data?.[0];
      const gridRows = (gridData?.rowData ?? []) as Array<{
        values?: Array<{ userEnteredFormat?: RawSheetCellFormat | null }> | null;
      }>;
      const colWidths = (gridData?.columnMetadata ?? []).map((c) => c.pixelSize ?? 110);

      const compact = buildCompactSheet({
        id,
        title: metaRes.data.properties?.title ?? 'Untitled Spreadsheet',
        tabs,
        activeTab: activeTabObj.title,
        startRow,
        totalRows: activeTabObj.rowCount,
        displayValues: displayRes.data.values ?? [],
        formulaValues: formulaRes.data.values ?? [],
        gridRows,
        colWidths,
      });

      sendJson(res, 200, compact);
    } catch (err) {
      sendError(res, 500, err instanceof Error ? err.message : 'Failed to read spreadsheet');
    }
    return;
  }

  if (req.method === 'POST') {
    try {
      const body = await readJsonBody<{
        action?: 'updateCells' | 'appendRow' | 'addTab';
        sheetTitle?: string;
        sheetId?: number;
        edits?: SheetCellEdit[];
        styleEdits?: SheetStyleEdit[];
        values?: string[];
        title?: string;
      }>(req);

      if (body.action === 'updateCells') {
        const hasEdits = Array.isArray(body.edits) && body.edits.length > 0;
        const hasStyles = Array.isArray(body.styleEdits) && body.styleEdits.length > 0;
        if (!body.sheetTitle || (!hasEdits && !hasStyles)) {
          sendError(res, 400, 'sheetTitle and cell or style edits are required');
          return;
        }

        let updatedCells = 0;
        if (hasEdits) {
          const data = buildSheetBatchData(body.sheetTitle, body.edits!);
          if (data.length > 0) {
            const updateRes = await sheetsApi.spreadsheets.values.batchUpdate({
              spreadsheetId: id,
              requestBody: {
                valueInputOption: 'USER_ENTERED',
                data,
              },
            });
            updatedCells += updateRes.data.totalUpdatedCells ?? data.length;
          }
        }

        if (hasStyles && typeof body.sheetId === 'number') {
          const requests = buildSheetStyleRequests(body.sheetId, body.styleEdits!);
          if (requests.length > 0) {
            await sheetsApi.spreadsheets.batchUpdate({
              spreadsheetId: id,
              requestBody: { requests },
            });
          }
        }

        sendJson(res, 200, { ok: true, updatedCells });
        return;
      }

      if (body.action === 'appendRow') {
        if (!body.sheetTitle || !Array.isArray(body.values)) {
          sendError(res, 400, 'sheetTitle and values array are required');
          return;
        }
        await sheetsApi.spreadsheets.values.append({
          spreadsheetId: id,
          range: quoteSheetTitle(body.sheetTitle),
          valueInputOption: 'USER_ENTERED',
          insertDataOption: 'INSERT_ROWS',
          requestBody: {
            values: [body.values],
          },
        });
        sendJson(res, 200, { ok: true });
        return;
      }

      if (body.action === 'addTab') {
        const title = (body.title ?? '').trim();
        if (!title) {
          sendError(res, 400, 'Tab title is required');
          return;
        }
        const addRes = await sheetsApi.spreadsheets.batchUpdate({
          spreadsheetId: id,
          requestBody: {
            requests: [{ addSheet: { properties: { title } } }],
          },
        });
        const props = addRes.data.replies?.[0]?.addSheet?.properties;
        sendJson(res, 201, {
          ok: true,
          tab: {
            sheetId: props?.sheetId ?? 0,
            title: props?.title ?? title,
            rowCount: props?.gridProperties?.rowCount ?? 1000,
            columnCount: props?.gridProperties?.columnCount ?? 26,
          },
        });
        return;
      }

      sendError(res, 400, 'Invalid action');
    } catch (err) {
      sendError(res, 500, err instanceof Error ? err.message : 'Failed to update spreadsheet');
    }
    return;
  }

  sendError(res, 405, 'Method not allowed');
}
