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
  assert.equal(res.headers.allow, 'GET, DELETE');
});

test('400 on malformed percent-encoding', async () => {
  assert.equal((await router.handle(req('GET', '/accounts/%E0%A4%A'))).status, 400);
});

test('helpers set content types', () => {
  assert.match(json(200, {}).headers['content-type'], /application\/json/);
  assert.match(text(200, '').headers['content-type'], /text\/plain/);
});
