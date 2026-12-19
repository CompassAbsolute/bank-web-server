import net from 'node:net';
import { STATUS_CODES } from 'node:http'; // status-text table only; no HTTP machinery
import { parseRequest, HttpError } from './parser.js';

/** Serialize a response object to raw HTTP/1.1 bytes. */
export function serializeResponse({ status = 200, headers = {}, body = '' }) {
  const payload = Buffer.isBuffer(body) ? body : Buffer.from(String(body));
  const all = { 'content-length': payload.length, date: new Date().toUTCString(), ...lowerKeys(headers) };
  let head = `HTTP/1.1 ${status} ${STATUS_CODES[status] ?? 'Unknown'}\r\n`;
  for (const [k, v] of Object.entries(all)) {
    if (/[\r\n]/.test(String(v))) throw new Error(`Header injection in ${k}`);
    head += `${k}: ${v}\r\n`;
  }
  return Buffer.concat([Buffer.from(head + '\r\n', 'latin1'), payload]);
}

const lowerKeys = (h) => Object.fromEntries(Object.entries(h).map(([k, v]) => [k.toLowerCase(), v]));

/**
 * Create a TCP server that speaks HTTP/1.1.
 * handler(request) returns (or resolves to) { status, headers, body }.
 * shortcut: one request per connection; keep-alive arrives in milestone 4.
 */
export function createServer(handler) {
  return net.createServer((socket) => {
    let buf = Buffer.alloc(0);
    let done = false;
    const reply = (res) => {
      done = true;
      socket.end(serializeResponse({ ...res, headers: { ...res.headers, connection: 'close' } }));
    };

    socket.on('data', async (chunk) => {
      if (done) return;
      buf = Buffer.concat([buf, chunk]);
      let parsed;
      try {
        parsed = parseRequest(buf);
      } catch (err) {
        if (!(err instanceof HttpError)) throw err;
        return reply({ status: err.status, headers: { 'content-type': 'text/plain' }, body: err.message });
      }
      if (!parsed) return;
      done = true;
      try {
        reply(await handler(parsed.request));
      } catch (err) {
        console.error(err);
        reply({ status: 500, headers: { 'content-type': 'text/plain' }, body: 'Internal Server Error' });
      }
    });
    socket.on('error', () => socket.destroy());
  });
}
