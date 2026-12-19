// Static file handler. Mount it last: router.get('/*path', serveStatic(root)).
// The router has already decoded and checked every segment of params.path.
import { stat, readFile, realpath } from 'node:fs/promises';
import { realpathSync, statSync } from 'node:fs';
import path from 'node:path';
import { text } from './router.js';

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.avif': 'image/avif',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.pdf': 'application/pdf',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.wasm': 'application/wasm',
  '.xml': 'application/xml',
  '.webmanifest': 'application/manifest+json',
  '.map': 'application/json',
};

// Windows device names (CON, NUL, COM1…) open devices, not files; reading one can hang.
const WIN_DEVICE = /^(con|prn|aux|nul|com\d|lpt\d)(\..*)?$/i;

const inside = (root, p) => p === root || p.startsWith(root + path.sep);

// shortcut: every dot-name is refused (.env, .git, also .well-known); allow-list one if a site needs it.
const unsafeName = (n) => n.startsWith('.') || (process.platform === 'win32' && WIN_DEVICE.test(n));

// Errors that just mean "no such file here" (ENAMETOOLONG: >255-byte names on Linux).
const NOT_FOUND = new Set(['ENOENT', 'ENOTDIR', 'ENAMETOOLONG', 'EINVAL']);

export function serveStatic(root) {
  const rootDir = path.resolve(root);
  let rootReal;
  try {
    // .native matches fs/promises realpath (canonical case, long names); the JS version keeps the input spelling.
    rootReal = realpathSync.native(rootDir); // fail at startup, not mid-request
  } catch {
    throw new Error(`Static root folder not found: ${rootDir}`);
  }
  // A file as root would be served to everyone at "/" (e.g. a typo like --root .env).
  if (!statSync(rootReal).isDirectory()) throw new Error(`Static root is not a folder: ${rootDir}`);

  return async ({ method, params, path: reqPath, query, headers }) => {
    const rel = params.path ?? '';
    const names = rel ? rel.split('/') : [];
    if (names.some(unsafeName)) return text(403, 'Forbidden');

    let file = path.resolve(rootDir, rel);
    if (!inside(rootDir, file)) return text(403, 'Forbidden'); // e.g. "C:" segments on Windows

    let info, real;
    try {
      info = await stat(file);
      if (info.isDirectory()) {
        // Redirect "/docs" to "/docs/" so relative links resolve; built from rel, so "//evil.com" can't become an open redirect.
        if (!reqPath.endsWith('/')) {
          const qs = query?.toString();
          const location = `/${names.map(encodeURIComponent).join('/')}${rel ? '/' : ''}${qs ? `?${qs}` : ''}`;
          return text(301, 'Moved Permanently', { location });
        }
        file = path.join(file, 'index.html');
        info = await stat(file);
      }
      if (!info.isFile()) return text(404, 'Not Found');
      // Recheck on the real path: symlinks may point anywhere, and Windows short names
      // (GIT~1 for .git, ENV~1 for .env) dodge the dot check above.
      real = await realpath(file);
      if (!inside(rootReal, real) || path.relative(rootReal, real).split(path.sep).some(unsafeName)) {
        return text(403, 'Forbidden');
      }
    } catch (err) {
      if (NOT_FOUND.has(err.code)) return text(404, 'Not Found');
      throw err;
    }

    // Full-precision mtime: two same-size edits in one millisecond still get different ETags.
    const etag = `"${info.size.toString(16)}-${info.mtimeMs.toString(16)}"`;
    const common = { etag, 'cache-control': 'no-cache', 'x-content-type-options': 'nosniff' };
    const match = headers['if-none-match'];
    if (match && (match.trim() === '*' || match.split(',').some((t) => t.trim().replace(/^W\//, '') === etag))) {
      return { status: 304, headers: common, body: '' };
    }

    const type = MIME[path.extname(file).toLowerCase()] ?? 'application/octet-stream';
    // HEAD: size is known from stat, so skip reading the file (server sends headers only).
    if (method === 'HEAD') return { status: 200, headers: { ...common, 'content-type': type, 'content-length': info.size }, body: '' };
    // shortcut: whole file read into memory; switch to streaming once chunked responses land (milestone 4).
    return { status: 200, headers: { ...common, 'content-type': type }, body: await readFile(real) }; // read the path that was checked
  };
}
