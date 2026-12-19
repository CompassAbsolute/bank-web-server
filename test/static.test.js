import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, symlink, rm, utimes } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createRouter } from '../src/router.js';
import { serveStatic } from '../src/static.js';

let base, router;
before(async () => {
  base = await mkdtemp(path.join(tmpdir(), 'static-'));
  const root = path.join(base, 'public');
  await mkdir(path.join(root, 'css'), { recursive: true });
  await mkdir(path.join(root, 'docs'));
  await mkdir(path.join(root, 'empty'));
  await mkdir(path.join(root, '.git'));
  await writeFile(path.join(root, 'index.html'), '<h1>home</h1>');
  await writeFile(path.join(root, 'css', 'site.css'), 'body{}');
  await writeFile(path.join(root, 'docs', 'index.html'), 'docs');
  await writeFile(path.join(root, 'data.bin'), 'x');
  await writeFile(path.join(root, '.env'), 'SECRET=1');
  await writeFile(path.join(root, '.git', 'config'), 'secret');
  await writeFile(path.join(base, 'outside.txt'), 'outside');
  await mkdir(path.join(root, '日本'));
  await writeFile(path.join(root, 'app.wasm'), 'w');
  router = createRouter().get('/*path', serveStatic(root));
});
after(() => rm(base, { recursive: true, force: true }));

const get = (p, headers = {}, method = 'GET', query = new URLSearchParams()) =>
  router.handle({ method, path: p, query, headers, body: Buffer.alloc(0) });

test('serves index.html at / with the right type', async () => {
  const res = await get('/');
  assert.equal(res.status, 200);
  assert.equal(res.body.toString(), '<h1>home</h1>');
  assert.match(res.headers['content-type'], /^text\/html/);
  assert.equal(res.headers['x-content-type-options'], 'nosniff');
});

test('maps MIME types, falls back to octet-stream', async () => {
  assert.match((await get('/css/site.css')).headers['content-type'], /^text\/css/);
  assert.equal((await get('/data.bin')).headers['content-type'], 'application/octet-stream');
});

test('directory without slash redirects; with slash serves its index', async () => {
  const r = await get('/docs');
  assert.equal(r.status, 301);
  assert.equal(r.headers.location, '/docs/');
  assert.equal((await get('/docs/')).body.toString(), 'docs');
});

test('redirect cannot be turned into an open redirect', async () => {
  const r = await get('//docs');
  assert.equal(r.headers.location, '/docs/');
});

test('404 for missing files and folders without index', async () => {
  assert.equal((await get('/nope.html')).status, 404);
  assert.equal((await get('/empty/')).status, 404);
  assert.equal((await get('/index.html/x')).status, 404); // ENOTDIR
});

test('traversal attempts never reach outside the root', async () => {
  const attacks = ['/../outside.txt', '/%2e%2e/outside.txt', '/..%2Foutside.txt', '/..%5Coutside.txt', '/css/..%2F..%2Foutside.txt', '/%00'];
  for (const a of attacks) {
    const res = await get(a);
    assert.ok([400, 403].includes(res.status), `${a} -> ${res.status}`);
  }
});

test('hidden files and folders are forbidden', async () => {
  assert.equal((await get('/.env')).status, 403);
  assert.equal((await get('/.git/config')).status, 403);
  assert.equal((await get('/%2eenv')).status, 403);
});

test('symlink pointing outside the root is forbidden', async (t) => {
  try {
    await symlink(path.join(base, 'outside.txt'), path.join(base, 'public', 'link.txt'));
  } catch (e) {
    if (e.code === 'EPERM') return t.skip('symlinks need extra rights on this OS');
    throw e;
  }
  assert.equal((await get('/link.txt')).status, 403);
});

test('Windows device names are forbidden', { skip: process.platform !== 'win32' }, async () => {
  assert.equal((await get('/nul')).status, 403);
  assert.equal((await get('/css/CON.txt')).status, 403);
});

test('ETag round-trip gives 304', async () => {
  const first = await get('/css/site.css');
  assert.ok(first.headers.etag);
  assert.equal((await get('/css/site.css', { 'if-none-match': first.headers.etag })).status, 304);
  assert.equal((await get('/css/site.css', { 'if-none-match': `W/${first.headers.etag}` })).status, 304);
  assert.equal((await get('/css/site.css', { 'if-none-match': '"other"' })).status, 200);
});

test('HEAD works; other methods get 405', async () => {
  assert.equal((await get('/', {}, 'HEAD')).status, 200);
  const res = await get('/', {}, 'POST');
  assert.equal(res.status, 405);
  assert.equal(res.headers.allow, 'GET, HEAD');
});

test('Windows short names cannot reach hidden files', async (t) => {
  if (process.platform !== 'win32') return t.skip('Windows only');
  const r = await get('/GIT~1/config');
  if (r.status === 404) return t.skip('8.3 short names disabled on this volume');
  assert.equal(r.status, 403);
  assert.equal((await get('/ENV~1')).status, 403);
});

test('symlink to a hidden file inside the root is forbidden', async (t) => {
  try {
    await symlink(path.join(base, 'public', '.env'), path.join(base, 'public', 'innocent.txt'));
  } catch (e) {
    if (e.code === 'EPERM') return t.skip('symlinks need extra rights on this OS');
    throw e;
  }
  assert.equal((await get('/innocent.txt')).status, 403);
});

test('missing root folder fails at construction with a clear message', () => {
  assert.throws(() => serveStatic(path.join(base, 'nope')), /Static root folder not found/);
});

test('overlong file names are 404, not 500', async () => {
  assert.equal((await get('/' + 'a'.repeat(300))).status, 404);
});

test('redirect encodes non-ASCII names and keeps the query', async () => {
  const r = await get('/%E6%97%A5%E6%9C%AC', {}, 'GET', new URLSearchParams('ref=email&x=1'));
  assert.equal(r.status, 301);
  assert.equal(r.headers.location, '/%E6%97%A5%E6%9C%AC/?ref=email&x=1');
});

test('HEAD skips reading the file but reports its size', async () => {
  const r = await get('/css/site.css', {}, 'HEAD');
  assert.equal(r.body, '');
  assert.equal(r.headers['content-length'], Buffer.byteLength('body{}'));
});

test('serves wasm with its own type', async () => {
  assert.equal((await get('/app.wasm')).headers['content-type'], 'application/wasm');
});

test('root spelled in another case still serves files', { skip: process.platform !== 'win32' }, async () => {
  const r = createRouter().get('/*path', serveStatic(path.join(base, 'public').toLowerCase()));
  const res = await r.handle({ method: 'GET', path: '/', query: new URLSearchParams(), headers: {}, body: Buffer.alloc(0) });
  assert.equal(res.status, 200);
});

test('a file as root is refused at construction', () => {
  assert.throws(() => serveStatic(path.join(base, 'outside.txt')), /Static root is not a folder/);
});

test('ETag changes for same-size edits less than a millisecond apart', async () => {
  const f = path.join(base, 'public', 'tick.txt');
  await writeFile(f, 'a');
  await utimes(f, 1700000000, 1700000000.0001);
  const one = (await get('/tick.txt')).headers.etag;
  await writeFile(f, 'b');
  await utimes(f, 1700000000, 1700000000.0002);
  const two = (await get('/tick.txt')).headers.etag;
  assert.notEqual(one, two);
});
