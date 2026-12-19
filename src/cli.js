#!/usr/bin/env node
import { parseArgs } from 'node:util';
import { createServer } from './server.js';
import { createRouter, json } from './router.js';
import { serveStatic } from './static.js';

const { values } = parseArgs({
  options: { port: { type: 'string', default: '8080' }, root: { type: 'string', default: './public' } },
});
const port = Number(values.port);

let files;
try {
  files = serveStatic(values.root);
} catch (err) {
  console.error(err.message);
  process.exit(1);
}

// API routes first; static files catch everything else (bank API lands in milestone 5).
const router = createRouter()
  .get('/hello/:name', ({ params }) => json(200, { hello: params.name }))
  .get('/*path', files);

createServer(router.handle).listen(port, () =>
  console.log(`Listening on http://localhost:${port} (serving ${values.root})`),
);
