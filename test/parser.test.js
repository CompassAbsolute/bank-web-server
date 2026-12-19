import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseRequest, HttpError } from '../src/parser.js';

const b = (s) => Buffer.from(s, 'latin1');
const status = (s) => {
  try {
    parseRequest(b(s));
  } catch (e) {
    assert.ok(e instanceof HttpError);
    return e.status;
  }
  assert.fail('expected HttpError');
};

test('parses a GET with query and headers', () => {
  const { request, rest } = parseRequest(b('GET /a/b?x=1&y=2 HTTP/1.1\r\nHost: h\r\nX-Foo:  bar \r\n\r\n'));
  assert.equal(request.method, 'GET');
  assert.equal(request.path, '/a/b');
  assert.equal(request.query.get('y'), '2');
  assert.equal(request.headers['x-foo'], 'bar');
  assert.equal(rest.length, 0);
});

test('waits for incomplete head and body, then parses across chunks', () => {
  assert.equal(parseRequest(b('POST / HTTP/1.1\r\nHost: h\r\n')), null);
  assert.equal(parseRequest(b('POST / HTTP/1.1\r\nHost: h\r\nContent-Length: 5\r\n\r\nhel')), null);
  const { request, rest } = parseRequest(b('POST / HTTP/1.1\r\nHost: h\r\nContent-Length: 5\r\n\r\nhelloGET'));
  assert.equal(request.body.toString(), 'hello');
  assert.equal(rest.toString(), 'GET');
});

test('rejects malformed input with the right status', () => {
  assert.equal(status('GARBAGE\r\n\r\n'), 400);
  assert.equal(status('GET / HTTP/1.1\r\n\r\n'), 400); // missing Host
  assert.equal(status('GET nope HTTP/1.1\r\nHost: h\r\n\r\n'), 400);
  assert.equal(status('GET / HTTP/2.0\r\nHost: h\r\n\r\n'), 505);
  assert.equal(status('GET / HTTP/1.1\r\nHost: h\r\nBad Header: x\r\n\r\n'), 400);
  assert.equal(status('GET / HTTP/1.1\r\nHost: h\r\n folded\r\n\r\n'), 400);
});

test('blocks request-smuggling and oversize vectors', () => {
  assert.equal(status('POST / HTTP/1.1\r\nHost: h\r\nContent-Length: 1\r\nContent-Length: 2\r\n\r\nab'), 400);
  assert.equal(status('POST / HTTP/1.1\r\nHost: h\r\nContent-Length: -1\r\n\r\n'), 400);
  assert.equal(status('POST / HTTP/1.1\r\nHost: h\r\nTransfer-Encoding: chunked\r\n\r\n'), 501);
  assert.equal(status('POST / HTTP/1.1\r\nHost: h\r\nContent-Length: 99999999\r\n\r\n'), 413);
  assert.equal(status('GET / HTTP/1.1\r\nHost: h\r\nX: ' + 'a'.repeat(20000)), 431);
});

test('accepts identical duplicate Content-Length', () => {
  const { request } = parseRequest(b('POST / HTTP/1.1\r\nHost: h\r\nContent-Length: 2\r\nContent-Length: 2\r\n\r\nok'));
  assert.equal(request.body.toString(), 'ok');
});
