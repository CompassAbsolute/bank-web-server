#!/usr/bin/env node
import { parseArgs } from 'node:util';
import { createServer } from './server.js';
import { createRouter, json, text } from './router.js';

const { values } = parseArgs({ options: { port: { type: 'string', default: '8080' } } });
const port = Number(values.port);

// Demo routes until static files (milestone 3) and the bank API (milestone 5) land.
const router = createRouter()
  .get('/', () => text(200, 'bank-web-server: raw TCP HTTP/1.1\n'))
  .get('/hello/:name', ({ params }) => json(200, { hello: params.name }));

createServer(router.handle).listen(port, () => console.log(`Listening on http://localhost:${port}`));
