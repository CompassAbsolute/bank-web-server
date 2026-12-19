// Incremental HTTP/1.1 request parser. Feed it the bytes received so far;
// it returns a request once one is complete, or null to wait for more.

export class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

export const LIMITS = { maxHeaderBytes: 16 * 1024, maxBodyBytes: 1024 * 1024 };

const TOKEN = /^[!#$%&'*+.^_`|~0-9A-Za-z-]+$/;
const TARGET = /^(\/[^\s]*|\*)$/;
const CRLF2 = Buffer.from('\r\n\r\n');

/**
 * @param {Buffer} buf bytes received so far
 * @returns {{ request: object, rest: Buffer } | null}
 * @throws {HttpError} on malformed or oversized input
 */
export function parseRequest(buf, limits = LIMITS) {
  const end = buf.indexOf(CRLF2);
  if (end === -1) {
    if (buf.length > limits.maxHeaderBytes) throw new HttpError(431, 'Request header too large');
    return null;
  }
  if (end > limits.maxHeaderBytes) throw new HttpError(431, 'Request header too large');

  const lines = buf.subarray(0, end).toString('latin1').split('\r\n');
  const parts = lines[0].split(' ');
  if (parts.length !== 3) throw new HttpError(400, 'Malformed request line');
  const [method, target, version] = parts;
  if (!TOKEN.test(method)) throw new HttpError(400, 'Invalid method');
  if (!TARGET.test(target)) throw new HttpError(400, 'Invalid request target');
  if (version !== 'HTTP/1.1' && version !== 'HTTP/1.0') throw new HttpError(505, 'HTTP version not supported');

  const headers = {};
  for (const line of lines.slice(1)) {
    const colon = line.indexOf(':');
    // No leading whitespace (obsolete line folding is a smuggling vector).
    if (colon <= 0 || line[0] === ' ' || line[0] === '\t') throw new HttpError(400, 'Malformed header');
    const name = line.slice(0, colon).toLowerCase();
    if (!TOKEN.test(name)) throw new HttpError(400, 'Invalid header name');
    const value = line.slice(colon + 1).trim();
    if (/[\0\r\n]/.test(value)) throw new HttpError(400, 'Invalid header value');
    headers[name] = name in headers ? `${headers[name]}, ${value}` : value;
  }

  if (version === 'HTTP/1.1' && !headers.host) throw new HttpError(400, 'Missing Host header');
  // Request bodies are Content-Length only; refusing Transfer-Encoding closes off CL/TE smuggling.
  if ('transfer-encoding' in headers) throw new HttpError(501, 'Transfer-Encoding requests not supported');

  let length = 0;
  if ('content-length' in headers) {
    const values = new Set(headers['content-length'].split(',').map((v) => v.trim()));
    const [value] = values;
    if (values.size !== 1 || !/^\d+$/.test(value)) throw new HttpError(400, 'Invalid Content-Length');
    length = Number(value);
    if (length > limits.maxBodyBytes) throw new HttpError(413, 'Request body too large');
  }

  const bodyStart = end + CRLF2.length;
  if (buf.length < bodyStart + length) return null;

  const q = target.indexOf('?');
  return {
    request: {
      method,
      target,
      path: q === -1 ? target : target.slice(0, q),
      query: new URLSearchParams(q === -1 ? '' : target.slice(q + 1)),
      version,
      headers,
      body: buf.subarray(bodyStart, bodyStart + length),
    },
    rest: buf.subarray(bodyStart + length),
  };
}
