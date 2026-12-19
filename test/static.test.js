import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, symlink, rm } from 'node:fs/promises';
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
  router = createRouter().get('/*path', serveStatic(root));
});
after(() => rm(base, { recursive: true, force: true }));

const get = (p, headers = {}, method = 'GET') => router.handle({ method, path: p, headers, body: Buffer.alloc(0) });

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
