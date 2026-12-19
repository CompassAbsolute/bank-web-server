# bank-web-server: agent rules

Zero-dependency HTTP/1.1 server on `node:net`. Run `npm test` (same command as CI) before every commit.

| Rule | Enforced by |
|------|-------------|
| Response bytes are built only by `serializeResponse` in `src/server.js`; never `socket.write` a hand-built response. It owns `Content-Length`, bodiless statuses (1xx/204/304), HEAD and header-injection checks. | Architecture (single owner) + `test/server.test.js` |
| Path params are safe to use as file names: the router rejects decoded `/`, `\`, NUL, `.`, `..` with `400`. Don't decode paths yourself. | `src/router.js` `match` + `test/router.test.js` "rejects params…" |
| Access rules match on route params, not raw `req.path` (empty segments collapse: `//a///b` = `/a/b`). | Judgment — comment in `src/router.js` |
| Files are served only through `serveStatic`, mounted last (`router.get('/*path', …)`); never `readFile` a request path yourself. | `src/static.js` + `test/static.test.js` traversal/hidden/symlink tests |
| Handlers must return a response object; nothing returned is a `500`. | `src/server.js` + test "500 when the handler returns nothing" |
| Tests derive expected byte counts with `Buffer.byteLength`, never hand-counted. | Convention in `test/server.test.js` |
| Line endings are LF. | `.gitattributes` (`eol=lf`) |
| Tests must pass on Node 20 and 24, on Linux and Windows (path rules differ by OS; OS-specific guards have OS-gated tests). | `.github/workflows/test.yml` matrix |
| Compare file paths only after both sides go through the OS-native realpath (`fs/promises` `realpath` or `realpathSync.native`); never mix in `realpathSync`. Recheck security rules on the real path, not the requested one. | `src/static.js` + tests "Windows short names…", "symlink to a hidden file…", "root spelled in another case…" (Windows CI) |
| Commits are authored by DiNeoVinci and credit CompassAbsolute with a `Co-authored-by` trailer. | Author: repo-local `git config user.name/user.email`. Trailer: `.githooks/prepare-commit-msg` (run `git config core.hooksPath .githooks` once per clone) |
