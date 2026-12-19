import net from 'node:net';
import { STATUS_CODES } from 'node:http'; // status-text table only; no HTTP machinery
import { parseRequest, HttpError } from './parser.js';

/**
 * Serialize a response object to raw HTTP/1.1 bytes.
 * headOnly: answer to HEAD — same headers as GET, no body.
 */
export function serializeResponse({ status = 200, headers = {}, body = '' }, { headOnly = false } = {}) {
  // 1xx, 204 and 304 must carry neither a body nor Content-Length (RFC 9110 §8.6).
  const bodiless = status < 200 || status === 204 || status === 304;
  const payload = bodiless ? Buffer.alloc(0) : Buffer.isBuffer(body) ? body : Buffer.from(String(body));
  const all = { date: new Date().toUTCString(), ...lowerKeys(headers) };
  if (bodiless) delete all['content-length'];
  // HEAD may declare the GET length without a body; otherwise the real body length always wins.
  else if (!(headOnly && 'content-length' in all)) all['content-length'] = payload.length;
  let head = `HTTP/1.1 ${status} ${STATUS_CODES[status] ?? 'Unknown'}\r\n`;
  for (const [k, v] of Object.entries(all)) {
    if (/[\r\n]/.test(String(v))) throw new Error(`Header injection in ${k}`);
    head += `${k}: ${v}\r\n`;
  }
  return Buffer.concat([Buffer.from(head + '\r\n', 'latin1'), headOnly ? Buffer.alloc(0) : payload]);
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
    const reply = (res, headOnly = false) => {
      done = true;
      socket.end(serializeResponse({ ...res, headers: { ...res.headers, connection: 'close' } }, { headOnly }));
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
        const res = await handler(parsed.request);
        if (!res) throw new Error(`Handler returned no response for ${parsed.request.method} ${parsed.request.path}`);
        reply(res, parsed.request.method === 'HEAD');
      } catch (err) {
        console.error(err);
        reply({ status: 500, headers: { 'content-type': 'text/plain' }, body: 'Internal Server Error' });
      }
    });
    socket.on('error', () => socket.destroy());
  });
}
