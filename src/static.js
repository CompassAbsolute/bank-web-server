// Static file handler. Mount it last: router.get('/*path', serveStatic(root)).
// The router has already decoded and checked every segment of params.path.
import { stat, readFile, realpath } from 'node:fs/promises';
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
};

// Windows device names (CON, NUL, COM1…) open devices, not files; reading one can hang.
const WIN_DEVICE = /^(con|prn|aux|nul|com\d|lpt\d)(\..*)?$/i;

const inside = (root, p) => p === root || p.startsWith(root + path.sep);

export function serveStatic(root) {
  const rootDir = path.resolve(root);
  const rootReal = realpath(rootDir); // resolved once; a missing root fails loudly on first request

  return async ({ params, path: reqPath, headers }) => {
    const rel = params.path ?? '';
    const names = rel ? rel.split('/') : [];
    // shortcut: every dot-name is refused (.env, .git, also .well-known); allow-list one if a site needs it.
    if (names.some((n) => n.startsWith('.') || (process.platform === 'win32' && WIN_DEVICE.test(n)))) {
      return text(403, 'Forbidden');
    }

    let file = path.resolve(rootDir, rel);
    if (!inside(rootDir, file)) return text(403, 'Forbidden'); // e.g. "C:" segments on Windows

    let info;
    try {
      info = await stat(file);
      if (info.isDirectory()) {
        // Redirect "/docs" to "/docs/" so relative links resolve; built from rel, so "//evil.com" can't become an open redirect.
        if (!reqPath.endsWith('/')) return text(301, 'Moved Permanently', { location: `/${rel}/` });
        file = path.join(file, 'index.html');
        info = await stat(file);
      }
      if (!info.isFile()) return text(404, 'Not Found');
      // Symlinks may point anywhere; the real target must still be under the real root.
      if (!inside(await rootReal, await realpath(file))) return text(403, 'Forbidden');
    } catch (err) {
      if (err.code === 'ENOENT' || err.code === 'ENOTDIR') return text(404, 'Not Found');
      throw err;
    }

    const etag = `"${info.size.toString(16)}-${Math.floor(info.mtimeMs).toString(16)}"`;
    const common = { etag, 'cache-control': 'no-cache', 'x-content-type-options': 'nosniff' };
    const match = headers['if-none-match'];
    if (match && (match.trim() === '*' || match.split(',').some((t) => t.trim().replace(/^W\//, '') === etag))) {
      return { status: 304, headers: common, body: '' };
    }

    return {
      status: 200,
      // shortcut: whole file read into memory; switch to streaming once chunked responses land (milestone 4).
      body: await readFile(file),
      headers: { ...common, 'content-type': MIME[path.extname(file).toLowerCase()] ?? 'application/octet-stream' },
    };
  };
}
