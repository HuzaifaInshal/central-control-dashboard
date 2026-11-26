import { randomBytes } from 'node:crypto';
import type { VercelRequest, VercelResponse } from '@vercel/node';
import {
  appendSetCookie,
  buildCookieString,
  decryptPayload,
  encryptPayload,
  isHttpsRequest,
  parseCookies,
} from '../_lib/cryptoCookie.js';
import {
  clearSessionCookie,
  createOAuthClient,
  GOOGLE_SCOPES,
  requireGoogleAuth,
  STATE_COOKIE,
  writeSessionCookie,
} from '../_lib/googleAuth.js';
import { getQueryParam, sendError, sendJson } from '../_lib/http.js';

export default async function handler(req: VercelRequest, res: VercelResponse): Promise<void> {
  const action = getQueryParam(req, 'action');

  if (action === 'login') {
    try {
      const client = createOAuthClient(req);
      const state = randomBytes(16).toString('hex');
      const stateToken = encryptPayload({ state, ts: Date.now() });
      appendSetCookie(
        res,
        buildCookieString(STATE_COOKIE, stateToken, {
          maxAgeSec: 600,
          secure: isHttpsRequest(req),
        }),
      );
      const url = client.generateAuthUrl({
        access_type: 'offline',
        prompt: 'consent',
        scope: GOOGLE_SCOPES,
        state,
      });
      res.status(302).setHeader('Location', url).end();
    } catch (err) {
      sendError(res, 500, err instanceof Error ? err.message : 'OAuth login setup error');
    }
    return;
  }

  if (action === 'callback') {
    const code = getQueryParam(req, 'code');
    const state = getQueryParam(req, 'state');
    const errParam = getQueryParam(req, 'error');

    if (errParam) {
      res.status(302).setHeader('Location', `/?auth_error=${encodeURIComponent(errParam)}`).end();
      return;
    }
    if (!code || !state) {
      sendError(res, 400, 'Missing OAuth code or state');
      return;
    }

    const cookies = parseCookies(req);
    const savedState = cookies[STATE_COOKIE]
      ? decryptPayload<{ state: string; ts: number }>(cookies[STATE_COOKIE])
      : null;

    // Clear state cookie
    appendSetCookie(
      res,
      buildCookieString(STATE_COOKIE, '', {
        maxAgeSec: 0,
        secure: isHttpsRequest(req),
      }),
    );

    if (!savedState || savedState.state !== state || Date.now() - savedState.ts > 600_000) {
      sendError(res, 400, 'Invalid or expired OAuth state');
      return;
    }

    try {
      const client = createOAuthClient(req);
      const { tokens } = await client.getToken(code);
      if (!tokens.access_token) {
        sendError(res, 400, 'No access token returned by Google');
        return;
      }

      let email: string | undefined;
      try {
        const info = await client.getTokenInfo(tokens.access_token);
        email = info.email;
      } catch {
        // Optional email lookup; ignore failure
      }

      writeSessionCookie(req, res, {
        access_token: tokens.access_token,
        refresh_token: tokens.refresh_token ?? undefined,
        expiry_date: tokens.expiry_date ?? undefined,
        email,
      });

      res.status(302).setHeader('Location', '/').end();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Token exchange failed';
      res.status(302).setHeader('Location', `/?auth_error=${encodeURIComponent(msg)}`).end();
    }
    return;
  }

  if (action === 'logout') {
    clearSessionCookie(req, res);
    sendJson(res, 200, { ok: true });
    return;
  }

  if (action === 'me') {
    try {
      const result = await requireGoogleAuth(req, res);
      if (!result) {
        sendJson(res, 200, { authenticated: false });
        return;
      }
      sendJson(res, 200, {
        authenticated: true,
        email: result.session.email ?? null,
      });
    } catch (err) {
      sendError(res, 500, err instanceof Error ? err.message : 'Session check failed');
    }
    return;
  }

  sendError(res, 404, 'Unknown auth action');
}
