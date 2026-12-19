# bank-web-server

[![test](https://github.com/CompassAbsolute/bank-web-server/actions/workflows/test.yml/badge.svg)](https://github.com/CompassAbsolute/bank-web-server/actions/workflows/test.yml)

An HTTP/1.1 server written from raw TCP sockets in Node.js — no `node:http`, no third-party dependencies — hardened for banking-style workloads.

> **Status:** work in progress. Milestones 1–3 (parser, raw TCP server, router, static files) are done. Milestone 4 (keep-alive, timeouts, chunked responses) is next, on hold for now. See [PLAN.md](PLAN.md) for the roadmap.

## Why

Frameworks hide the protocol. This project implements it directly so every security decision is visible and tested: how requests are framed, what is rejected, and why.

## What works today

- Incremental HTTP/1.1 request parsing across arbitrary TCP chunk boundaries
- Strict rejection of malformed input: `400`, `413`, `431`, `501`, `505`
- Request-smuggling defences: conflicting `Content-Length`, `Transfer-Encoding` on requests, obsolete header folding
- Header-injection-safe response serialization
- Router with `:param` and `*rest` paths, `404`, and `405` + `Allow`
- Static files with MIME types, `index.html`, folder redirects, `ETag`/`304`, and cheap `HEAD`
- Layered path-traversal defences (`403`): segment checks, dot-names, root containment, and a second check on the real path that defeats symlinks and Windows short names (`GIT~1`)
- Startup refuses a missing or non-folder `--root`
- Tested in CI on Linux and Windows, Node 20 and 24
- Handler errors mapped to `500` without leaking details

## How it works

### 1. Request lifecycle

One TCP connection, one request (keep-alive arrives in milestone 4).

```mermaid
sequenceDiagram
    participant C as Client
    participant S as server.js (node:net)
    participant P as parser.js
    participant R as router.js
    participant H as Route handler
    C->>S: TCP bytes (any chunk sizes)
    loop until a full request is buffered
        S->>P: parseRequest(buffer)
        P-->>S: null (need more bytes)
    end
    P-->>S: request
    S->>R: router.handle(request)
    R->>H: handler({ ...request, params })
    H-->>R: { status, headers, body }
    R-->>S: response
    S->>S: serializeResponse()
    S-->>C: HTTP/1.1 response, then close
```

### 2. Parsing a request (`src/parser.js`)

```mermaid
flowchart TD
    A[Bytes received so far] --> B{Blank line<br/>end of headers?}
    B -- no --> B1{Over 16 KB?}
    B1 -- yes --> E431[431 Header too large]
    B1 -- no --> W[Wait for more bytes]
    B -- yes --> C{Request line valid?<br/>METHOD /target HTTP/1.x}
    C -- bad --> E400[400 Bad Request]
    C -- HTTP/2 etc --> E505[505 Version not supported]
    C -- ok --> D{Headers valid?<br/>no folding, no CR/LF/NUL,<br/>Host present}
    D -- no --> E400
    D -- yes --> F{Transfer-Encoding<br/>present?}
    F -- yes --> E501[501 Not implemented<br/>blocks CL/TE smuggling]
    F -- no --> G{Content-Length<br/>one clean number?}
    G -- conflicting or invalid --> E400
    G -- over 1 MB --> E413[413 Body too large]
    G -- ok --> H{Whole body<br/>arrived?}
    H -- no --> W
    H -- yes --> OK[Request object<br/>method, path, query, headers, body]
```

### 3. Routing (`src/router.js`)

```mermaid
flowchart TD
    A[Request path] --> B[Next registered route]
    B --> C{"Fixed segments match?<br/>same length, or *rest takes the remainder"}
    C -- no --> B
    C -- yes --> D{"Decode params: valid escapes,<br/>no / \ NUL . .."}
    D -- no --> E400[400 Malformed path]
    D -- yes --> E{Method matches?}
    E -- yes --> RUN[Run handler with params]
    E -- "HEAD request, GET route" --> F[Remember GET as HEAD fallback]
    E -- other --> G[Add method to Allow list]
    F --> B
    G --> B
    B -- no routes left --> H{HEAD fallback?}
    H -- yes --> RUN
    H -- no --> I{Allow list empty?}
    I -- no --> E405[405 + Allow header]
    I -- yes --> E404[404 Not Found]
```

### 4. Writing the response (`src/server.js`)

```mermaid
flowchart TD
    A[Handler result] --> B{Returned anything?}
    B -- no --> E500[500, logged]
    B -- yes --> C{Status 1xx / 204 / 304?}
    C -- yes --> D[No body, no Content-Length]
    C -- no --> E["Content-Length from body bytes<br/>(HEAD keeps the handler's declared length)"]
    D --> F{Any header value<br/>contains CR or LF?}
    E --> F
    F -- yes --> E500
    F -- no --> G{Request was HEAD?}
    G -- yes --> H[Send headers only]
    G -- no --> I[Send headers + body]
    H --> J[Close connection]
    I --> J
```

A handler that throws is also answered with `500`; error details go to the log, never to the client.

### 5. Serving a static file (`src/static.js`)

Mounted last as `router.get('/*path', serveStatic(root))`, so API routes win. The router has already rejected `..`, `/`, `\` and NUL in every segment.

At startup the root must exist and be a folder, or the server exits with a clear message. Its real path is taken with the OS-native `realpath`, the same one used per request, so paths compare correctly whatever case or short name `--root` was given in.

```mermaid
flowchart TD
    A[params.path from router] --> B{"Any segment starts with a dot,<br/>or is a Windows device name?"}
    B -- yes --> E403[403 Forbidden]
    B -- no --> C{Resolved path<br/>inside root?}
    C -- no --> E403
    C -- yes --> D{Exists?}
    D -- "no, or name too long" --> E404[404 Not Found]
    D -- directory --> F{URL ends with /?}
    F -- no --> R301["301 to /path/<br/>segments encoded, query kept"]
    F -- yes --> G[Use index.html]
    G --> D2{index.html exists?}
    D2 -- no --> E404
    D2 -- yes --> H
    D -- file --> H{"Real path, after symlinks and<br/>short names, inside root<br/>and free of dot-names?"}
    H -- no --> E403
    H -- yes --> I{If-None-Match<br/>equals ETag?}
    I -- yes --> R304[304 Not Modified]
    I -- no --> J{HEAD?}
    J -- yes --> RH[200 headers with file size, file not read]
    J -- no --> OK[200 + file read from the checked real path<br/>MIME type, ETag, nosniff]
```

The `ETag` is the file size plus its full-precision change time, so two same-size edits within one millisecond still differ.

## Roadmap (bank track)

HTTPS via `node:tls` · secure-by-default headers · per-IP rate limiting · request IDs · hash-chained tamper-evident audit log · HMAC request signing · slowloris defence · health checks and graceful shutdown.

## Set it up and use it

You only need Node.js. There is nothing else to install: the server has no dependencies.

### 1. Install Node.js

Download the **LTS** version (20 or newer) from [nodejs.org](https://nodejs.org) and install it. Then open a terminal (on Windows: PowerShell; on macOS: Terminal) and check it worked:

```sh
node --version
```

You should see `v20` or higher.

### 2. Get the code

With Git:

```sh
git clone https://github.com/CompassAbsolute/bank-web-server.git
cd bank-web-server
```

Without Git: on the GitHub page click **Code → Download ZIP**, unzip it, and open a terminal in the unzipped folder.

### 3. Check everything works

```sh
npm test
```

All tests should pass (`fail 0`). On macOS and Linux a few Windows-only tests show as skipped; that's expected.

### 4. Start the server

```sh
npm start
```

You'll see `Listening on http://localhost:8080`. Open [http://localhost:8080](http://localhost:8080) in your browser to see the sample page. Try [http://localhost:8080/hello/world](http://localhost:8080/hello/world) for a small JSON reply.

Press **Ctrl+C** in the terminal to stop it.

### 5. Serve your own website

Put your site's files (an `index.html`, images, CSS, scripts) in a folder, then point the server at it:

```sh
npm start -- --root path/to/your-site
```

Options:

| Option | Default | What it does |
|---|---|---|
| `--root` | `./public` | Folder of files to serve. Must exist and be a folder. |
| `--port` | `8080` | Port to listen on (0–65535). |

Files and folders whose names start with a dot (like `.env` or `.git`) are never served, so keep secrets there or outside the folder.

### Troubleshooting

| Message | What to do |
|---|---|
| `Port 8080 is already in use` | Another program uses that port. Stop it, or run `npm start -- --port 8081`. |
| `Static root folder not found` | The `--root` path is wrong. Check the spelling, or use the full path. |
| `Static root is not a folder` | `--root` points at a file. Point it at the folder that contains the file. |
| `'npm' is not recognized` / `command not found` | Node.js isn't installed or the terminal was opened before installing. Reinstall Node.js and open a new terminal. |
| `403 Forbidden` in the browser | The file is hidden (name starts with a dot) or outside the root folder. That's the security rules working. |

> **Before using it for real customers:** this is a portfolio project in progress. HTTPS, rate limiting and the other bank protections in the [roadmap](PLAN.md) aren't built yet, so run it locally or behind a proper HTTPS proxy, not directly on the internet.

## Test

```sh
npm test
```

CI runs the same command on Linux and Windows with Node 20 and 24. A few tests are OS-specific (Windows short names, device names, path case) and are skipped on the other OS.

## License

[MIT](LICENSE)
