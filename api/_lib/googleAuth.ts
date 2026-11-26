import { auth as googleAuth } from '@googleapis/drive';
import type { VercelRequest, VercelResponse } from '@vercel/node';

export type OAuth2Client = InstanceType<typeof googleAuth.OAuth2>;
import {
  appendSetCookie,
  buildCookieString,
  decryptPayload,
  encryptPayload,
  isHttpsRequest,
  parseCookies,
} from './cryptoCookie.js';

export const SESSION_COOKIE = 'litehub_session';
export const STATE_COOKIE = 'litehub_oauth_state';
const THIRTY_DAYS_SEC = 60 * 60 * 24 * 30;

export const GOOGLE_SCOPES = [
  'https://www.googleapis.com/auth/drive',
  'https://www.googleapis.com/auth/drive.appdata',
  'https://www.googleapis.com/auth/documents.readonly',
  'https://www.googleapis.com/auth/spreadsheets',
  'https://www.googleapis.com/auth/youtube.readonly',
  'https://www.googleapis.com/auth/userinfo.email',
];

export interface SessionData {
  access_token: string;
  refresh_token?: string;
  expiry_date?: number;
  email?: string;
}

export function createOAuthClient(req?: VercelRequest): OAuth2Client {
  const clientId = process.env.GOOGLE_CLIENT_ID;
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET;
  if (!clientId || !clientSecret) {
    throw new Error('GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET must be configured');
  }
  let redirectUri = process.env.GOOGLE_REDIRECT_URI;
  if (!redirectUri && req) {
    const proto = isHttpsRequest(req) ? 'https' : 'http';
    redirectUri = `${proto}://${req.headers.host}/api/auth/callback`;
  }
  return new googleAuth.OAuth2(clientId, clientSecret, redirectUri);
}

export function writeSessionCookie(
  req: VercelRequest,
  res: VercelResponse,
  session: SessionData,
): void {
  const token = encryptPayload(session);
  appendSetCookie(
    res,
    buildCookieString(SESSION_COOKIE, token, {
      maxAgeSec: THIRTY_DAYS_SEC,
      secure: isHttpsRequest(req),
    }),
  );
}

export function clearSessionCookie(req: VercelRequest, res: VercelResponse): void {
  appendSetCookie(
    res,
    buildCookieString(SESSION_COOKIE, '', {
      maxAgeSec: 0,
      secure: isHttpsRequest(req),
    }),
  );
}

export async function requireGoogleAuth(
  req: VercelRequest,
  res: VercelResponse,
): Promise<{ auth: OAuth2Client; session: SessionData } | null> {
  const cookies = parseCookies(req);
  const raw = cookies[SESSION_COOKIE];
  if (!raw) return null;

  const session = decryptPayload<SessionData>(raw);
  if (!session || !session.access_token) return null;

  const auth = createOAuthClient(req);
  auth.setCredentials({
    access_token: session.access_token,
    refresh_token: session.refresh_token,
    expiry_date: session.expiry_date,
  });

  const needsRefresh =
    typeof session.expiry_date === 'number' && session.expiry_date - Date.now() < 60_000;

  if (needsRefresh) {
    if (!session.refresh_token) {
      return null;
    }
    try {
      const { credentials } = await auth.refreshAccessToken();
      if (!credentials.access_token) return null;
      const updated: SessionData = {
        access_token: credentials.access_token,
        refresh_token: credentials.refresh_token ?? session.refresh_token,
        expiry_date: credentials.expiry_date ?? undefined,
        email: session.email,
      };
      auth.setCredentials(updated);
      writeSessionCookie(req, res, updated);
      return { auth, session: updated };
    } catch {
      return null;
    }
  }

  return { auth, session };
}
