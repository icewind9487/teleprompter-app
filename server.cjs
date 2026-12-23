'use strict';

const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');

const MIME_TYPES = Object.freeze({
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml; charset=utf-8',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.txt': 'text/plain; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8'
});

function isWithin(root, target) {
  const relative = path.relative(root, target);
  return relative === '' || (
    relative !== '..' &&
    !relative.startsWith(`..${path.sep}`) &&
    !path.isAbsolute(relative)
  );
}

function createServer({ rootDir = __dirname } = {}) {
  const root = path.resolve(rootDir);

  return http.createServer((req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');

    function send(status, body, contentType = 'text/plain; charset=utf-8') {
      res.statusCode = status;
      res.setHeader('Content-Type', contentType);
      res.setHeader('Content-Length', Buffer.byteLength(body));
      res.end(req.method === 'HEAD' ? undefined : body);
    }

    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.setHeader('Allow', 'GET, HEAD');
      send(405, 'Method Not Allowed');
      return;
    }

    const rawUrl = req.url || '/';
    if (rawUrl.includes('\0')) {
      send(403, 'Forbidden');
      return;
    }

    // 不使用會預先折疊「..」的 URL pathname，保留原始路徑供邊界檢查。
    const rawPath = rawUrl.split(/[?#]/, 1)[0];
    let pathname;
    try {
      pathname = decodeURIComponent(rawPath);
    } catch {
      send(400, 'Bad Request');
      return;
    }

    if (pathname.includes('\0')) {
      send(403, 'Forbidden');
      return;
    }
    if (!pathname.startsWith('/')) {
      send(400, 'Bad Request');
      return;
    }

    pathname = pathname.replace(/\\/g, '/');

    if (pathname === '/api/health') {
      send(200, '{"ok":true,"app":"teleprompter-app"}', 'application/json; charset=utf-8');
      return;
    }

    const relativePath = pathname === '/'
      ? 'index.html'
      : pathname.replace(/^\/+/, '');
    const target = path.resolve(root, `.${path.sep}${relativePath}`);

    if (!isWithin(root, target)) {
      send(403, 'Forbidden');
      return;
    }

    let realTarget;
    let stat;
    try {
      const realRoot = fs.realpathSync(root);
      realTarget = fs.realpathSync(target);
      if (!isWithin(realRoot, realTarget)) {
        send(403, 'Forbidden');
        return;
      }
      stat = fs.statSync(realTarget);
      if (!stat.isFile()) {
        send(404, 'Not Found');
        return;
      }
    } catch (error) {
      const status = error.code === 'EACCES' || error.code === 'EPERM' ? 403 : 404;
      send(status, status === 403 ? 'Forbidden' : 'Not Found');
      return;
    }

    const contentType = MIME_TYPES[path.extname(target).toLowerCase()] ||
      'application/octet-stream';

    if (req.method === 'HEAD') {
      res.statusCode = 200;
      res.setHeader('Content-Type', contentType);
      res.setHeader('Content-Length', stat.size);
      res.end();
      return;
    }

    fs.readFile(realTarget, (error, data) => {
      if (error) {
        const status = error.code === 'EACCES' || error.code === 'EPERM' ? 403 : 404;
        send(status, status === 403 ? 'Forbidden' : 'Not Found');
        return;
      }
      send(200, data, contentType);
    });
  });
}

module.exports = { createServer };

if (require.main === module) {
  const port = Number(process.env.PORT) || 4173;
  const server = createServer();

  server.on('error', error => {
    console.error(`無法啟動提詞機伺服器：${error.message}`);
    process.exitCode = 1;
  });

  server.listen(port, '127.0.0.1', () => {
    console.log(`Teleprompter App running at http://127.0.0.1:${server.address().port}`);
  });
}
