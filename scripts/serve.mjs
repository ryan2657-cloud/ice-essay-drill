import { spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');
const PUBLIC_DIR = path.resolve(ROOT_DIR, 'public');
const HOST = '127.0.0.1';
const PREFERRED_PORT = 4183;
const MAX_PORT_TRIES = 20;
const RELOAD_ENDPOINT = '/__hot_reload';
const RELOAD_DEBOUNCE_MS = 120;
const HEARTBEAT_MS = 25000;

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
};

const HOT_RELOAD_SNIPPET = `
<script>
(() => {
  if (window.__LOCAL_HOT_RELOAD__) return;
  window.__LOCAL_HOT_RELOAD__ = true;
  let disconnected = false;
  const es = new EventSource('${RELOAD_ENDPOINT}');
  es.addEventListener('reload', () => window.location.reload());
  es.addEventListener('open', () => {
    if (disconnected) {
      disconnected = false;
      window.location.reload();
    }
  });
  es.onerror = () => { disconnected = true; };
})();
</script>
`;

function readAppName() {
  try {
    const pkgPath = path.join(ROOT_DIR, 'package.json');
    const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
    if (typeof pkg.name === 'string' && pkg.name.trim()) {
      return pkg.name.trim();
    }
  } catch {
    // package.json이 없거나 읽을 수 없으면 기본 이름 사용
  }
  return path.basename(ROOT_DIR);
}

function getCliPort() {
  const portArg = process.argv.find((arg) => arg.startsWith('--port='));
  if (!portArg) return PREFERRED_PORT;
  const parsed = Number.parseInt(portArg.slice('--port='.length), 10);
  if (Number.isInteger(parsed) && parsed >= 0 && parsed <= 65535) {
    return parsed;
  }
  return PREFERRED_PORT;
}

function getOpenPath() {
  const pathArg = process.argv.find((arg) => arg.startsWith('--path='));
  if (!pathArg) return '';
  const raw = pathArg.slice('--path='.length).trim();
  if (!raw || raw === '/') return '';
  return raw.startsWith('/') ? raw : `/${raw}`;
}

function injectHotReload(html) {
  if (/<\/body>/i.test(html)) {
    return html.replace(/<\/body>/i, `${HOT_RELOAD_SNIPPET}</body>`);
  }
  if (/<\/html>/i.test(html)) {
    return html.replace(/<\/html>/i, `${HOT_RELOAD_SNIPPET}</html>`);
  }
  return `${html}${HOT_RELOAD_SNIPPET}`;
}

function isIgnoredWatchTarget(filename) {
  if (!filename) return false;
  const normalized = String(filename).replace(/\\/g, '/');
  const segments = normalized.split('/');
  const baseName = segments[segments.length - 1] || '';

  if (segments.some((seg) => seg === '.git' || seg === 'node_modules')) {
    return true;
  }
  if (
    baseName === '.DS_Store' ||
    baseName.startsWith('repomix-output') ||
    baseName.endsWith('.tmp') ||
    baseName.endsWith('.part') ||
    baseName.endsWith('.swp') ||
    baseName.endsWith('~')
  ) {
    return true;
  }
  return false;
}

function createHotReloadManager(enableReload) {
  const sseClients = new Set();
  const watchers = [];
  let debounceTimer = null;
  let heartbeatTimer = null;
  let lastChangedFile = '';

  function broadcastReload() {
    debounceTimer = null;
    const targetFile = lastChangedFile || 'public';
    lastChangedFile = '';
    const payload = `event: reload\ndata: ${targetFile}\n\n`;
    for (const client of sseClients) {
      if (!client.writableEnded) {
        client.write(payload);
      }
    }
    console.log(`[hot-reload] 변경 감지 (${targetFile}) -> 브라우저 새로고침`);
  }

  function scheduleReload(filename) {
    if (isIgnoredWatchTarget(filename)) return;
    if (filename) {
      lastChangedFile = String(filename).replace(/\\/g, '/');
    }
    if (debounceTimer) clearTimeout(debounceTimer);
    debounceTimer = setTimeout(broadcastReload, RELOAD_DEBOUNCE_MS);
  }

  function watchDirectoryFallback(dirPath) {
    if (!fs.existsSync(dirPath)) return;
    const watcher = fs.watch(dirPath, (eventType, filename) => {
      const rel = filename ? path.relative(PUBLIC_DIR, path.join(dirPath, String(filename))) : '';
      scheduleReload(rel);
      if (eventType === 'rename' && filename) {
        const candidate = path.join(dirPath, String(filename));
        if (fs.existsSync(candidate) && fs.statSync(candidate).isDirectory()) {
          watchDirectoryFallback(candidate);
        }
      }
    });
    watchers.push(watcher);

    for (const entry of fs.readdirSync(dirPath, { withFileTypes: true })) {
      if (entry.isDirectory() && !isIgnoredWatchTarget(entry.name)) {
        watchDirectoryFallback(path.join(dirPath, entry.name));
      }
    }
  }

  function start() {
    if (!enableReload || !fs.existsSync(PUBLIC_DIR)) return;

    try {
      const rootWatcher = fs.watch(PUBLIC_DIR, { recursive: true }, (_eventType, filename) => {
        scheduleReload(filename || '');
      });
      watchers.push(rootWatcher);
    } catch {
      watchDirectoryFallback(PUBLIC_DIR);
    }

    heartbeatTimer = setInterval(() => {
      for (const client of sseClients) {
        if (!client.writableEnded) {
          client.write(': ping\n\n');
        }
      }
    }, HEARTBEAT_MS);
    heartbeatTimer.unref();
  }

  function handleSse(req, res) {
    res.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-store, must-revalidate',
      Connection: 'keep-alive',
    });
    res.write('retry: 1000\n: connected\n\n');
    sseClients.add(res);

    const cleanup = () => {
      sseClients.delete(res);
    };
    req.on('close', cleanup);
    res.on('close', cleanup);
  }

  function close() {
    if (debounceTimer) {
      clearTimeout(debounceTimer);
      debounceTimer = null;
    }
    if (heartbeatTimer) {
      clearInterval(heartbeatTimer);
      heartbeatTimer = null;
    }
    for (const watcher of watchers) {
      try {
        watcher.close();
      } catch {
        // 이미 닫힌 watcher 무시
      }
    }
    watchers.length = 0;
    for (const client of sseClients) {
      if (!client.writableEnded) {
        client.end();
      }
    }
    sseClients.clear();
  }

  return { start, handleSse, close };
}

function createStaticServer(hotReload, enableReload) {
  return http.createServer((req, res) => {
    const urlObj = new URL(req.url || '/', `http://${HOST}`);
    let pathname = '/';
    try {
      pathname = decodeURIComponent(urlObj.pathname);
    } catch {
      res.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Bad Request');
      return;
    }

    if (enableReload && pathname === RELOAD_ENDPOINT) {
      hotReload.handleSse(req, res);
      return;
    }

    if (pathname === '/') pathname = '/index.html';

    const filePath = path.resolve(PUBLIC_DIR, `.${pathname}`);
    const isInsidePublic = filePath === PUBLIC_DIR || filePath.startsWith(`${PUBLIC_DIR}${path.sep}`);
    if (!isInsidePublic || !fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Not Found');
      return;
    }

    const ext = path.extname(filePath).toLowerCase();
    if (enableReload && ext === '.html') {
      const html = fs.readFileSync(filePath, 'utf8');
      const injected = injectHotReload(html);
      res.writeHead(200, {
        'Content-Type': MIME_TYPES['.html'],
        'Cache-Control': 'no-store',
        'Content-Length': Buffer.byteLength(injected, 'utf8'),
      });
      res.end(injected);
      return;
    }

    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Accept-Ranges', 'bytes');

    const stat = fs.statSync(filePath);
    const totalSize = stat.size;
    const contentType = MIME_TYPES[ext] || 'application/octet-stream';
    const rangeHeader = req.headers.range;

    if (rangeHeader && /^bytes=\d*-\d*$/i.test(rangeHeader.trim())) {
      const match = /^bytes=(\d*)-(\d*)$/i.exec(rangeHeader.trim());
      let start = match[1] ? Number.parseInt(match[1], 10) : 0;
      let end = match[2] ? Number.parseInt(match[2], 10) : totalSize - 1;
      if (!match[1] && match[2]) {
        start = Math.max(0, totalSize - Number.parseInt(match[2], 10));
        end = totalSize - 1;
      }
      if (start >= totalSize || end >= totalSize || start > end) {
        res.writeHead(416, { 'Content-Range': `bytes */${totalSize}` });
        res.end();
        return;
      }
      res.writeHead(206, {
        'Content-Type': contentType,
        'Content-Range': `bytes ${start}-${end}/${totalSize}`,
        'Content-Length': end - start + 1,
        'Accept-Ranges': 'bytes',
        'Cache-Control': 'no-store',
      });
      if (req.method === 'HEAD') {
        res.end();
        return;
      }
      fs.createReadStream(filePath, { start, end }).pipe(res);
      return;
    }

    res.writeHead(200, {
      'Content-Type': contentType,
      'Content-Length': totalSize,
      'Accept-Ranges': 'bytes',
      'Cache-Control': 'no-store',
    });
    if (req.method === 'HEAD') {
      res.end();
      return;
    }
    fs.createReadStream(filePath).pipe(res);
  });
}

function openBrowser(url) {
  if (process.platform === 'win32') {
    spawn('cmd', ['/c', 'start', '', url], { detached: true, stdio: 'ignore' }).unref();
  } else if (process.platform === 'darwin') {
    spawn('open', [url], { detached: true, stdio: 'ignore' }).unref();
  } else {
    spawn('xdg-open', [url], { detached: true, stdio: 'ignore' }).unref();
  }
}

function startServer(port, attempt = 0) {
  const enableReload = !process.argv.includes('--no-reload');
  const shouldOpen = !process.argv.includes('--no-open');
  const openPath = getOpenPath();
  const appName = readAppName();
  const hotReload = createHotReloadManager(enableReload);
  const server = createStaticServer(hotReload, enableReload);

  server.once('error', (err) => {
    if (err.code === 'EADDRINUSE' && port !== 0 && attempt < MAX_PORT_TRIES) {
      const nextPort = attempt + 1 < MAX_PORT_TRIES ? port + 1 : 0;
      startServer(nextPort, attempt + 1);
      return;
    }
    console.error(`[serve] 서버 시작 실패: ${err.message}`);
    process.exit(1);
  });

  server.listen(port, HOST, () => {
    hotReload.start();

    const shutdown = () => {
      hotReload.close();
      server.close(() => process.exit(0));
    };
    process.once('SIGINT', shutdown);
    process.once('SIGTERM', shutdown);

    const addr = server.address();
    const activePort = typeof addr === 'object' && addr ? addr.port : port;
    const url = `http://${HOST}:${activePort}${openPath}`;
    console.log('====================================================');
    console.log(`  로컬 개발 서버가 실행 중입니다. (${appName})`);
    console.log(`  주소: ${url}`);
    console.log(`  핫리로드: ${enableReload ? 'ON (파일 저장 시 자동 새로고침)' : 'OFF'}`);
    console.log('  종료하려면 이 창을 닫거나 Ctrl+C를 누르세요.');
    console.log('====================================================');
    if (shouldOpen) {
      openBrowser(url);
    }
  });
}

startServer(getCliPort());
