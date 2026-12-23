import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import serverModule from '../server.cjs';

const { createServer } = serverModule;
let server;
let port;

function listen(instance) {
  return new Promise((resolve, reject) => {
    const onError = error => reject(error);
    instance.once('error', onError);
    instance.listen(0, '127.0.0.1', () => {
      instance.off('error', onError);
      resolve(instance.address().port);
    });
  });
}

function close(instance) {
  if (!instance || !instance.listening) return Promise.resolve();
  return new Promise((resolve, reject) => {
    instance.close(error => error ? reject(error) : resolve());
  });
}

function request(requestPath, { method = 'GET', targetPort = port } = {}) {
  // 直接傳遞 path，避免 fetch / URL 預先折疊「..」而削弱測試。
  return new Promise((resolve, reject) => {
    const req = http.request({
      hostname: '127.0.0.1',
      port: targetPort,
      path: requestPath,
      method,
      agent: false
    }, res => {
      const chunks = [];
      res.on('data', chunk => chunks.push(chunk));
      res.on('error', reject);
      res.on('end', () => {
        resolve({
          status: res.statusCode,
          headers: res.headers,
          body: Buffer.concat(chunks).toString('utf8')
        });
      });
    });
    req.setTimeout(5000, () => req.destroy(new Error('HTTP 測試逾時')));
    req.on('error', reject);
    req.end();
  });
}

function assertSafeHeaders(response) {
  assert.equal(response.headers['cache-control'], 'no-store');
  assert.equal(response.headers['x-content-type-options'], 'nosniff');
}

before(async () => {
  server = createServer();
  port = await listen(server);
});

after(async () => {
  await close(server);
});

test('GET /api/health 回傳服務狀態與安全標頭', async () => {
  const response = await request('/api/health');
  assert.equal(response.status, 200);
  assert.equal(response.headers['content-type'], 'application/json; charset=utf-8');
  assert.deepEqual(JSON.parse(response.body), { ok: true, app: 'teleprompter-app' });
  assertSafeHeaders(response);
});

test('GET / 回傳提詞機 HTML 首頁', async () => {
  const response = await request('/');
  assert.equal(response.status, 200);
  assert.equal(response.headers['content-type'], 'text/html; charset=utf-8');
  assert.match(response.body, /提詞機/);
  assertSafeHeaders(response);
});

test('靜態 CSS 與 ES 模組使用正確 MIME，且不快取', async () => {
  const cases = [
    ['/styles.css', 'text/css; charset=utf-8'],
    ['/src/core.mjs', 'text/javascript; charset=utf-8'],
    ['/src/app.mjs', 'text/javascript; charset=utf-8']
  ];
  for (const [file, mime] of cases) {
    const response = await request(file);
    assert.equal(response.status, 200, file);
    assert.equal(response.headers['content-type'], mime, file);
    assert.ok(response.body.length > 0, file);
    assertSafeHeaders(response);
  }
});

test('查詢字串不影響路由與靜態檔案', async () => {
  const health = await request('/api/health?check=1');
  assert.equal(health.status, 200);
  const css = await request('/styles.css?v=1');
  assert.equal(css.status, 200);
  assert.equal(css.headers['content-type'], 'text/css; charset=utf-8');
});

test('不存在的檔案與目錄回傳 404', async () => {
  for (const file of ['/this-file-does-not-exist.txt', '/src/']) {
    const response = await request(file);
    assert.equal(response.status, 404);
    assert.equal(response.body, 'Not Found');
    assertSafeHeaders(response);
  }
});

test('原始、編碼與反斜線路徑穿越不會洩漏外部內容', async () => {
  for (const file of [
    '/../package.json',
    '/%2e%2e/package.json',
    '/..\\package.json',
    '/%2e%2e%5cpackage.json',
    '/src/../../package.json',
    '/%2f..%2fpackage.json'
  ]) {
    const response = await request(file);
    assert.ok([403, 404].includes(response.status), `${file}: ${response.status}`);
    assert.ok(['Forbidden', 'Not Found'].includes(response.body), file);
    assertSafeHeaders(response);
  }
});

test('不完整百分比編碼回傳 400，空位元組回傳 403', async () => {
  for (const file of ['/%E0%A4%A', '/%', '/%ZZ']) {
    const response = await request(file);
    assert.equal(response.status, 400, file);
    assertSafeHeaders(response);
  }
  const response = await request('/file%00.txt');
  assert.equal(response.status, 403);
  assertSafeHeaders(response);
});

test('HEAD 健康檢查與靜態資源沒有回應主體', async () => {
  for (const file of ['/api/health', '/src/core.mjs']) {
    const response = await request(file, { method: 'HEAD' });
    assert.equal(response.status, 200);
    assert.equal(response.body, '');
    assert.ok(Number(response.headers['content-length']) > 0);
    assertSafeHeaders(response);
  }
  const missing = await request('/missing-head.txt', { method: 'HEAD' });
  assert.equal(missing.status, 404);
  assert.equal(missing.body, '');
});

test('其他 HTTP 方法回傳 405 與 Allow', async () => {
  for (const method of ['POST', 'PUT', 'DELETE', 'OPTIONS']) {
    const response = await request('/api/health', { method });
    assert.equal(response.status, 405);
    assert.equal(response.headers.allow, 'GET, HEAD');
    assertSafeHeaders(response);
  }
});

test('自訂 rootDir 的邊界、MIME 與符號連結檢查', async t => {
  const temporary = fs.mkdtempSync(path.join(os.tmpdir(), 'teleprompter-test-'));
  const root = path.join(temporary, 'public');
  const outside = path.join(temporary, 'public-other');
  let fixtureServer;

  try {
    fs.mkdirSync(root);
    fs.mkdirSync(outside);
    fs.writeFileSync(path.join(root, 'index.html'), '<h1>本地提詞機</h1>');
    fs.writeFileSync(path.join(outside, 'package.json'), '{"privateMarker":"不可洩漏"}');

    const mimeCases = [
      ['sample.js', 'text/javascript; charset=utf-8'],
      ['sample.json', 'application/json; charset=utf-8'],
      ['sample.svg', 'image/svg+xml; charset=utf-8'],
      ['sample.png', 'image/png'],
      ['sample.ico', 'image/x-icon'],
      ['sample.txt', 'text/plain; charset=utf-8'],
      ['sample.md', 'text/markdown; charset=utf-8'],
      ['sample.bin', 'application/octet-stream']
    ];
    for (const [name] of mimeCases) {
      fs.writeFileSync(path.join(root, name), 'fixture');
    }

    fixtureServer = createServer({ rootDir: root });
    const fixturePort = await listen(fixtureServer);
    const options = { targetPort: fixturePort };

    const home = await request('/', options);
    assert.equal(home.status, 200);
    assert.match(home.body, /本地提詞機/);

    for (const [name, mime] of mimeCases) {
      const response = await request(`/${name}`, options);
      assert.equal(response.status, 200);
      assert.equal(response.headers['content-type'], mime);
      assertSafeHeaders(response);
    }

    const escape = await request('/../public-other/package.json', options);
    assert.equal(escape.status, 403);
    assert.equal(escape.body.includes('privateMarker'), false);

    await t.test('指向根目錄外的連結回傳 403', async subtest => {
      try {
        fs.symlinkSync(
          outside,
          path.join(root, 'external'),
          process.platform === 'win32' ? 'junction' : 'dir'
        );
      } catch (error) {
        if (['EPERM', 'EACCES', 'ENOSYS', 'ENOTSUP'].includes(error.code)) {
          subtest.skip('此環境不允許建立符號連結。');
          return;
        }
        throw error;
      }

      const response = await request('/external/package.json', options);
      assert.equal(response.status, 403);
      assert.equal(response.body.includes('privateMarker'), false);
      assertSafeHeaders(response);
    });
  } finally {
    await close(fixtureServer);
    fs.rmSync(temporary, { recursive: true, force: true });
  }
});
