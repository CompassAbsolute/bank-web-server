# bank-web-server

An HTTP/1.1 server written from raw TCP sockets in Node.js — no `node:http`, no third-party dependencies — hardened for banking-style workloads.

> **Status:** work in progress. Milestones 1–2 (parser, raw TCP server, router) are done. See [PLAN.md](PLAN.md) for the roadmap.

## Why

Frameworks hide the protocol. This project implements it directly so every security decision is visible and tested: how requests are framed, what is rejected, and why.

## What works today

- Incremental HTTP/1.1 request parsing across arbitrary TCP chunk boundaries
- Strict rejection of malformed input: `400`, `413`, `431`, `501`, `505`
- Request-smuggling defences: conflicting `Content-Length`, `Transfer-Encoding` on requests, obsolete header folding
- Header-injection-safe response serialization
- Router with `:param` paths, `404`, and `405` + `Allow`
- Handler errors mapped to `500` without leaking details

## Roadmap (bank track)

HTTPS via `node:tls` · secure-by-default headers · per-IP rate limiting · request IDs · hash-chained tamper-evident audit log · HMAC request signing · slowloris defence · health checks and graceful shutdown.

## Run

Requires Node.js 20+.

```sh
npm start -- --port 8080
curl -i http://localhost:8080/hello
```

## Test

```sh
npm test
```

## License

[MIT](LICENSE)
