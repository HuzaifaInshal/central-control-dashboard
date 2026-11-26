import { createServer } from 'node:http';
import { readFileSync, existsSync } from 'node:fs';
import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');

// Load .env / .env.local if present
for (const envFile of ['.env', '.env.local']) {
  const full = path.join(root, envFile);
  if (!existsSync(full)) continue;
  for (const line of readFileSync(full, 'utf8').split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eq = trimmed.indexOf('=');
    if (eq === -1) continue;
    const k = trimmed.slice(0, eq).trim();
    const v = trimmed.slice(eq + 1).trim();
    if (!(k in process.env)) {
      process.env[k] = v;
    }
  }
}

async function loadHandler(relPath) {
  const mod = await import(path.join(root, relPath));
  return mod.default;
}

function enhanceResponse(res) {
  res.status = (code) => {
    res.statusCode = code;
    return res;
  };
  res.send = (body) => {
    if (!res.headersSent && typeof body === 'string') {
      res.end(body);
    } else {
      res.end(body);
    }
    return res;
  };
  res.json = (data) => {
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.end(JSON.stringify(data));
    return res;
  };
  return res;
}

const server = createServer(async (req, res) => {
  const url = new URL(req.url || '/', `http://${req.headers.host || '127.0.0.1:3001'}`);
  const query = {};
  for (const [k, v] of url.searchParams.entries()) {
    query[k] = v;
  }

  let handlerPath = null;
  const pathname = url.pathname;

  if (pathname.startsWith('/api/auth/')) {
    query.action = pathname.slice('/api/auth/'.length);
    handlerPath = 'api/auth/[action].ts';
  } else if (pathname === '/api/drive') {
    handlerPath = 'api/drive/index.ts';
  } else if (pathname.startsWith('/api/drive/')) {
    query.id = decodeURIComponent(pathname.slice('/api/drive/'.length));
    handlerPath = 'api/drive/[id].ts';
  } else if (pathname.startsWith('/api/docs/')) {
    query.id = decodeURIComponent(pathname.slice('/api/docs/'.length));
    handlerPath = 'api/docs/[id].ts';
  } else if (pathname.startsWith('/api/sheets/')) {
    query.id = decodeURIComponent(pathname.slice('/api/sheets/'.length));
    handlerPath = 'api/sheets/[id].ts';
  } else if (pathname.startsWith('/api/youtube/')) {
    query.action = pathname.slice('/api/youtube/'.length);
    handlerPath = 'api/youtube/[action].ts';
  }

  if (!handlerPath) {
    res.statusCode = 404;
    res.end(JSON.stringify({ error: 'Not found' }));
    return;
  }

  req.query = query;
  enhanceResponse(res);

  try {
    const handler = await loadHandler(handlerPath);
    await handler(req, res);
  } catch (err) {
    console.error(err);
    if (!res.headersSent) {
      res.statusCode = 500;
      res.end(JSON.stringify({ error: err instanceof Error ? err.message : 'Internal error' }));
    }
  }
});

server.listen(3001, '127.0.0.1', () => {
  console.log('[litehub] Local API adapter listening on http://127.0.0.1:3001');
  const viteBin = path.join(root, 'node_modules', '.bin', 'vite');
  const vite = spawn(viteBin, [], { cwd: root, stdio: 'inherit' });
  vite.on('exit', (code) => {
    server.close();
    process.exit(code ?? 0);
  });
});
