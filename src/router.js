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

  // Returns params if the path fits the pattern, else null. Throws URIError on bad escapes.
  const match = (segments, parts) => {
    if (segments.length !== parts.length) return null;
    const params = {};
    for (let i = 0; i < segments.length; i++) {
      if (segments[i].startsWith(':')) params[segments[i].slice(1)] = decodeURIComponent(parts[i]);
      else if (segments[i] !== parts[i]) return null;
    }
    return params;
  };

  /** Use as the server handler: createServer(router.handle). */
  const handle = async (req) => {
    const parts = split(req.path);
    const allowed = new Set();
    for (const route of routes) {
      let params;
      try {
        params = match(route.segments, parts);
      } catch {
        return text(400, 'Malformed path encoding');
      }
      if (!params) continue;
      if (route.method === req.method) return route.handler({ ...req, params });
      allowed.add(route.method);
    }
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
