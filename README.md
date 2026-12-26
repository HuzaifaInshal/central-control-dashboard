# GDriveApp

A Google Drive client with an Obsidian-style desktop interface for browsing, editing, and viewing files. It is built with Preact, Vite, and Vercel Functions.

GDriveApp lets you browse **Google Drive** folders, create and edit **Google Docs** and **Google Sheets**, rename and trash items, and view PDFs, images, and plain-text files in a dark or light Obsidian-inspired workspace.

## Features
- **Obsidian-style desktop UI:** title bar, icon ribbon, collapsible file explorer sidebar, tabbed workspace, right details sidebar, and status bar in Obsidian's dark/light color schemes.
- **Google Drive Explorer:** Browse folders with a lazy-loading file tree, search, create folders/Docs/Sheets, rename, and trash.
- **Google Docs Editor:** Rich WYSIWYG editor (headings, lists, links, tables, colors, alignment) with save/reload.
- **Google Sheets Editor:** Paginated rows, multi-tab switching, formula bar, styling, sorting, and tab creation.
- **File Viewer:** PDF viewer with page/zoom/rotate controls, image viewer, and plain-text preview.

---

## 1. Google Cloud Setup

1. Go to [Google Cloud Console](https://console.cloud.google.com/) and create a project.
2. Enable these **3 APIs** under **APIs & Services → Library**:
   - **Google Drive API**
   - **Google Docs API**
   - **Google Sheets API**
3. Configure **OAuth consent screen**:
   - Choose **External** (for personal Gmail).
   - Keep it in **Testing** mode and add your Gmail address under **Test users**.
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
3. Deploy.

---

## Scripts
- `npm run dev` — Local API adapter + Vite dev server
- `npm run typecheck` — Strict TypeScript check (`src`, `api`, `shared`, `tests`)
- `npm test` — Unit tests (`node --test`)
- `npm run build` — Production Vite bundle
