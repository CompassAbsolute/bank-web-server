# Web server: plan

An HTTP/1.1 web server built from raw TCP sockets (`node:net`) in Node.js (ESM JavaScript, zero third-party runtime dependencies), without using `node:http`.

## Scope

- **Transport:** Raw TCP via `node:net`.
- **Protocol:** HTTP/1.1 request parsing (method, target, version, headers, `Content-Length` body) and response serialization.
- **Routing:** Method + path matching with path parameters (e.g. `/items/:id`) and `404` / `405` handling.
- **Static files:** Serve a directory with MIME types, `ETag` / `304 Not Modified`, and path-traversal protection.
- **Connections:** Persistent `keep-alive` connections, `Connection: close`, and idle socket timeouts.
- **Streaming:** `Transfer-Encoding: chunked` response support.
- **CLI:** `node src/cli.js --port 8080 --root ./public`.
- **Left out:** HTTP/2, WebSockets, brotli. (TLS and gzip move into the bank and hotel tracks.)

## Milestones

Each milestone ends with `node --test` passing and one commit.

1. **Raw TCP & HTTP/1.1 parser.** Parse request line, headers, and `Content-Length` body from TCP chunks; return `400 Bad Request` on malformed input. Done when unit tests and a raw socket `200 OK` test pass.
2. **Router & response helpers.** Match method + path with `:param` extraction, `404 Not Found`, and `405 Method Not Allowed`. Done when routing and parameter tests pass.
3. **Static file server & path safety.** Serve files from `--root` with MIME mapping, `ETag`/`304`, and strict rejection of `..` / out-of-root escapes (`403`). Done when traversal and static file tests pass.
4. **Keep-alive, timeouts & chunked encoding.** Reuse a single TCP socket across multiple sequential requests, close idle sockets on timeout, and support `Transfer-Encoding: chunked`. Done when multi-request socket and chunked tests pass.
5. **Bank track (primary).** HTTPS via `node:tls`; secure-by-default headers (HSTS, CSP, `X-Frame-Options`, `nosniff`); per-IP rate limiting (`429`); request IDs; hash-chained tamper-evident audit log with a verifier; strict header/body/time limits (slowloris defence); HMAC request signing; `/healthz`, `/readyz` and graceful shutdown. Demo: mock account-balance API with signed requests and an audit-log verification page. Done when security, rate-limit, audit-chain and TLS tests pass.
6. **Hotel track (secondary).** Gzip via `node:zlib`; `Cache-Control` for assets; `Range` requests (`206`) for video; Server-Sent Events for live room availability; idempotency keys so a double-submitted booking creates one reservation. Demo: small fictional hotel site with a live availability board. Done when compression, range, SSE and idempotency tests pass.
7. **Portfolio finish.** `README.md` with architecture diagram and local benchmark script, example static site, and license.

## Layout

```text
web-server/
  src/
    cli.js
    server.js
    parser.js
    router.js
    static.js
  test/
    parser.test.js
    router.test.js
    static.test.js
    server.test.js
  package.json
  README.md
```
