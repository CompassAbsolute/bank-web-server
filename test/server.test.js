import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import net from 'node:net';
import { createServer, serializeResponse } from '../src/server.js';

let server, port;
before(async () => {
  server = createServer(async (req) => {
    if (req.path === '/boom') throw new Error('handler failure');
    if (req.path === '/empty') return undefined;
    if (req.path === '/sized') return { status: 200, headers: { 'content-length': 42 }, body: req.method === 'HEAD' ? '' : 'short' };
    if (req.path === '/nocontent') return { status: 204, headers: { 'content-length': 5 }, body: 'ignored' };
    return { status: 200, headers: { 'Content-Type': 'text/plain' }, body: `${req.method} ${req.path} ${req.body}` };
  });
  await new Promise((r) => server.listen(0, r));
  port = server.address().port;
});
after(() => server.close());

// Send raw bytes in pieces and collect the full response.
const raw = (...pieces) =>
  new Promise((resolve, reject) => {
    const sock = net.connect(port, async () => {
      for (const p of pieces) {
        sock.write(p);
        await new Promise((r) => setTimeout(r, 10));
      }
    });
    let out = '';
    sock.on('data', (d) => (out += d));
    sock.on('end', () => resolve(out));
    sock.on('error', reject);
  });

test('200 OK over raw socket, request split across TCP chunks', async () => {
  const res = await raw('POST /echo HTTP/1.1\r\nHo', 'st: x\r\nContent-Length: 3\r\n\r\nab', 'c');
  assert.match(res, /^HTTP\/1\.1 200 OK\r\n/);
  assert.match(res, new RegExp(`content-length: ${Buffer.byteLength('POST /echo abc')}\r\n`));
  assert.ok(res.endsWith('\r\n\r\nPOST /echo abc'));
});

test('400 Bad Request on malformed input', async () => {
  assert.match(await raw('NOT HTTP\r\n\r\n'), /^HTTP\/1\.1 400 Bad Request/);
});

test('500 when the handler throws', async (t) => {
  t.mock.method(console, 'error', () => {});
  assert.match(await raw('GET /boom HTTP/1.1\r\nHost: x\r\n\r\n'), /^HTTP\/1\.1 500 /);
});

test('serializeResponse refuses header injection', () => {
  assert.throws(() => serializeResponse({ headers: { 'X-A': 'ok\r\nSet-Cookie: evil' } }));
});

test('HEAD returns GET headers with no body', async () => {
  const res = await raw('HEAD /x HTTP/1.1\r\nHost: x\r\n\r\n');
  assert.match(res, /^HTTP\/1\.1 200 OK\r\n/);
  assert.match(res, new RegExp(`content-length: ${Buffer.byteLength('HEAD /x ')}\r\n`)); // what GET would send
  assert.ok(res.endsWith('\r\n\r\n'));
});

test('204 carries no Content-Length and no body', async () => {
  const res = await raw('GET /nocontent HTTP/1.1\r\nHost: x\r\n\r\n');
  assert.match(res, /^HTTP\/1\.1 204 No Content\r\n/);
  assert.doesNotMatch(res, /content-length/i);
  assert.ok(res.endsWith('\r\n\r\n'));
});

test('500 when the handler returns nothing', async (t) => {
  t.mock.method(console, 'error', () => {});
  assert.match(await raw('GET /empty HTTP/1.1\r\nHost: x\r\n\r\n'), /^HTTP\/1\.1 500 /);
});

test('HEAD keeps a declared Content-Length; GET always uses the real body length', async () => {
  assert.match(await raw('HEAD /sized HTTP/1.1\r\nHost: x\r\n\r\n'), /content-length: 42\r\n/);
  assert.match(await raw('GET /sized HTTP/1.1\r\nHost: x\r\n\r\n'), new RegExp(`content-length: ${Buffer.byteLength('short')}\r\n`));
});
