#!/usr/bin/env node
import { parseArgs } from 'node:util';
import { createServer } from './server.js';

const { values } = parseArgs({ options: { port: { type: 'string', default: '8080' } } });
const port = Number(values.port);

// Placeholder handler until the router (milestone 2) and static files (milestone 3) land.
createServer((req) => ({
  status: 200,
  headers: { 'content-type': 'text/plain' },
  body: `Hello from raw TCP: ${req.method} ${req.path}\n`,
})).listen(port, () => console.log(`Listening on http://localhost:${port}`));
