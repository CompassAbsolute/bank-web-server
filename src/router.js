// Method + path router. Patterns use ":name" segments, e.g. "/accounts/:id".

export const text = (status, body, headers = {}) => ({
  status,
  headers: { 'content-type': 'text/plain; charset=utf-8', ...headers },
  body,
});

export const json = (status, data, headers = {}) => ({
  status,
  headers: { 'content-type': 'application/json; charset=utf-8', ...headers },
  body: JSON.stringify(data),
});

const split = (path) => path.split('/').filter(Boolean);

export function createRouter() {
  const routes = [];

  const add = (method, pattern, handler) => {
    routes.push({ method: method.toUpperCase(), segments: split(pattern), handler });
    return router;
  };

  // Decode one path segment; refuse anything that could escape a directory.
  const decodeSegment = (part) => {
    const value = decodeURIComponent(part);
    if (/[/\\\0]/.test(value) || value === '.' || value === '..') throw new URIError('Unsafe path parameter');
    return value;
  };

  // Returns params if the path fits the pattern, else null. Throws URIError on bad escapes
  // or unsafe segments. A final "*name" segment matches the rest of the path (zero or more
  // segments), each checked like a ":param", joined with "/".
  // Note: empty segments are dropped, so "//a///b" matches "/a/b"; access rules must match on params, not raw paths.
  const match = (segments, parts) => {
    const wild = segments.at(-1)?.startsWith('*');
    const fixed = wild ? segments.length - 1 : segments.length;
    if (wild ? parts.length < fixed : parts.length !== fixed) return null;
    // Fixed segments first, so an unrelated bad escape yields 404, not 400.
    for (let i = 0; i < fixed; i++) {
      if (!segments[i].startsWith(':') && segments[i] !== parts[i]) return null;
    }
    const params = {};
    for (let i = 0; i < fixed; i++) {
      if (segments[i].startsWith(':')) params[segments[i].slice(1)] = decodeSegment(parts[i]);
    }
    if (wild) params[segments.at(-1).slice(1)] = parts.slice(fixed).map(decodeSegment).join('/');
    return params;
  };

  /** Use as the server handler: createServer(router.handle). */
  const handle = async (req) => {
    const parts = split(req.path);
    const allowed = new Set();
    let getForHead = null;
    for (const route of routes) {
      let params;
      try {
        params = match(route.segments, parts);
      } catch {
        return text(400, 'Malformed path');
      }
      if (!params) continue;
      if (route.method === req.method) return route.handler({ ...req, params });
      // HEAD falls back to the GET route (server drops the body) unless a HEAD route matches later.
      if (req.method === 'HEAD' && route.method === 'GET') getForHead ??= () => route.handler({ ...req, params });
      allowed.add(route.method);
      if (route.method === 'GET') allowed.add('HEAD');
    }
    if (getForHead) return getForHead();
    if (allowed.size) return text(405, 'Method Not Allowed', { allow: [...allowed].join(', ') });
    return text(404, 'Not Found');
  };

  const router = {
    add,
    handle,
    get: (p, h) => add('GET', p, h),
    post: (p, h) => add('POST', p, h),
    put: (p, h) => add('PUT', p, h),
    patch: (p, h) => add('PATCH', p, h),
    delete: (p, h) => add('DELETE', p, h),
  };
  return router;
}
