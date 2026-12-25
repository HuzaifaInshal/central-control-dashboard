# LiteHub — Ultra-Low-Data Google Workspace + YouTube PWA

![Preact](https://img.shields.io/badge/-Preact-673AB8?style=flat-square&logo=preact&logoColor=white)
![Vite](https://img.shields.io/badge/-Vite-646CFF?style=flat-square&logo=vite&logoColor=white)
![PWA](https://img.shields.io/badge/-PWA-5A0FC8?style=flat-square&logo=pwa&logoColor=white)
![Vercel](https://img.shields.io/badge/-Vercel-000000?style=flat-square&logo=vercel&logoColor=white)

A single mobile-first web platform deployed on **Vercel** for managing **Google Drive** (folders, Docs, Sheets), reading **Google Docs**, editing **Google Sheets**, and browsing/reading transcripts/watching **YouTube** while minimizing mobile data usage.

## Features
- **Zero-byte repeat UI loads:** Vite + Preact PWA (~35–50 KB gzipped) cached offline via Service Worker.
- **Google Drive Explorer:** Browse folders, search, create folders/Docs/Sheets, rename, and trash—filtering out unrelated heavy file types.
- **Google Docs Reader:** Ultra-compact JSON payload stripping; renders headings, lists, links, tables, and formatting without downloading the heavy Docs editor.
- **Google Sheets Editor:** Paginated rows (100 rows/page), multi-tab switcher, formula bar (`USER_ENTERED`), `+ Row` append, `+ Tab`, and batched cell-diff saves.
- **Data-Saver YouTube Hub:** Zero-thumbnail text UI, saved watch queue stored in Google Drive `appDataFolder`, low-data **Transcript Reader** (~5–20 KB), and click-to-load `youtube-nocookie.com` player.
- **Live Bandwidth Meter:** Real-time session `↓ KB / ↑ KB` counter in the top bar.

---

## 1. Google Cloud Setup

1. Go to [Google Cloud Console](https://console.cloud.google.com/) and create a free project (e.g., `LiteHub`).
2. Enable these **4 APIs** under **APIs & Services → Library**:
   - **Google Drive API**
   - **Google Docs API**
   - **Google Sheets API**
   - **YouTube Data API v3**
3. Configure **OAuth consent screen**:
   - Choose **External** (for personal Gmail).
   - Keep it in **Testing** mode and add your Gmail address under **Test users** (free, no Google verification audit needed; note: in Testing mode, refresh tokens expire every 7 days so you'll tap Sign In once a week).
4. Create **Credentials → OAuth client ID → Web application**:
   - Authorized JavaScript origins:
     - `http://localhost:5173`
     - `https://your-vercel-app.vercel.app`
   - Authorized redirect URIs:
     - `http://localhost:5173/api/auth/callback`
     - `https://your-vercel-app.vercel.app/api/auth/callback`

---

## 2. Local Development

```bash
cp .env.example .env
# Fill in GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, and SESSION_SECRET
# Generate SESSION_SECRET:
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"

npm install
npm run dev
```

Open `http://localhost:5173`.

---

## 3. Deploy to Vercel

1. Push this directory to a GitHub repository (or run `npx vercel` inside this folder).
2. In Vercel **Project Settings → Environment Variables**, set:
   - `GOOGLE_CLIENT_ID`
   - `GOOGLE_CLIENT_SECRET`
   - `GOOGLE_REDIRECT_URI` = `https://your-vercel-app.vercel.app/api/auth/callback`
   - `SESSION_SECRET` = your 64-character hex secret
3. Deploy!

---

## Scripts
- `npm run dev` — Local API adapter + Vite dev server
- `npm run typecheck` — Strict TypeScript check (`src`, `api`, `shared`, `tests`)
- `npm test` — Unit tests (`node --test`)
- `npm run build` — Production Vite + PWA bundle
