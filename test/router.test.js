import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRouter, json, text } from '../src/router.js';

const req = (method, path) => ({ method, path, headers: {}, body: Buffer.alloc(0) });

const router = createRouter()
  .get('/', () => text(200, 'root'))
  .get('/accounts/:id', ({ params }) => json(200, { id: params.id }))
  .post('/accounts/:id/transfers/:tid', ({ params }) => json(201, params))
  .delete('/accounts/:id', () => text(204, ''));

test('matches static and root routes', async () => {
  assert.equal((await router.handle(req('GET', '/'))).body, 'root');
});

test('extracts and decodes path params', async () => {
  const res = await router.handle(req('GET', '/accounts/a%20b'));
  assert.equal(res.status, 200);
  assert.deepEqual(JSON.parse(res.body), { id: 'a b' });
  const multi = await router.handle(req('POST', '/accounts/7/transfers/99'));
  assert.deepEqual(JSON.parse(multi.body), { id: '7', tid: '99' });
});

test('trailing slash matches the same route', async () => {
  assert.equal((await router.handle(req('GET', '/accounts/1/'))).status, 200);
});

test('404 for unknown paths, including extra segments', async () => {
  assert.equal((await router.handle(req('GET', '/nope'))).status, 404);
  assert.equal((await router.handle(req('GET', '/accounts/1/extra'))).status, 404);
});

test('405 with Allow header when the path exists for other methods', async () => {
  const res = await router.handle(req('PUT', '/accounts/1'));
  assert.equal(res.status, 405);
  assert.equal(res.headers.allow, 'GET, HEAD, DELETE');
});

test('400 on malformed percent-encoding', async () => {
  assert.equal((await router.handle(req('GET', '/accounts/%E0%A4%A'))).status, 400);
});

test('helpers set content types', () => {
  assert.match(json(200, {}).headers['content-type'], /application\/json/);
  assert.match(text(200, '').headers['content-type'], /text\/plain/);
});

test('rejects params that decode to path separators or NUL', async () => {
  for (const bad of ['..%2F..%2Fsecret', 'a%5Cb', 'a%00b', '..', '%2e%2e', '.']) {
    assert.equal((await router.handle(req('GET', `/accounts/${bad}`))).status, 400, bad);
  }
});

test('HEAD runs the GET route', async () => {
  const res = await router.handle(req('HEAD', '/accounts/5'));
  assert.equal(res.status, 200);
  assert.deepEqual(JSON.parse(res.body), { id: '5' });
});

test('bad escape on a non-matching path is 404, not 400', async () => {
  const r = createRouter().get('/:lang/about', () => text(200, 'ok'));
  assert.equal((await r.handle(req('GET', '/%ZZ/contact'))).status, 404);
});

test('*wildcard matches the rest of the path, checking each segment', async () => {
  const r = createRouter().get('/files/*rest', ({ params }) => text(200, params.rest));
  assert.equal((await r.handle(req('GET', '/files'))).body, '');
  assert.equal((await r.handle(req('GET', '/files/a/b%20c'))).body, 'a/b c');
  assert.equal((await r.handle(req('GET', '/files/a/%2e%2e/b'))).status, 400);
  assert.equal((await r.handle(req('GET', '/other/a'))).status, 404);
});

test('an explicit HEAD route wins over the GET fallback', async () => {
  const r = createRouter()
    .get('/x', () => text(200, 'get'))
    .add('HEAD', '/x', () => text(200, 'head'));
  assert.equal((await r.handle(req('HEAD', '/x'))).body, 'head');
});
