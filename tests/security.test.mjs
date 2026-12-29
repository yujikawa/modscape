/**
 * Regression tests for inline script escaping and the local server guard
 *
 * Run: node tests/security.test.mjs
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import vm from 'node:vm';
import express from 'express';
import WebSocket, { WebSocketServer } from 'ws';
import { toInlineScriptJson } from '../src/model-utils.js';
import { localGuard, verifyLocalClient } from '../src/local-guard.js';

test('toInlineScriptJson cannot close the script element and round-trips', () => {
  const value = { name: 'x</script><script>alert(1)</script><!--', cost: "$& $' $$ \\u003c" };
  const json = toInlineScriptJson(value);
  assert.ok(!json.includes('<'));
  assert.equal(JSON.stringify(vm.runInNewContext(`(${json})`)), JSON.stringify(value));
});

const cases = [
  ['localhost', 'localhost:5173', undefined, true],
  ['127.0.0.1', '127.0.0.1:5173', undefined, true],
  ['IPv6 loopback', '[::1]:5173', 'http://[::1]:5173', true],
  ['same origin', 'localhost:5173', 'http://localhost:5173', true],
  ['forwarded port', 'localhost:8080', 'http://localhost:8080', true],
  ['default port', 'localhost', 'http://localhost', true],
  ['rebound host', 'evil.example:5173', undefined, false],
  ['rebound host with same origin', 'evil.example:5173', 'http://evil.example:5173', false],
  ['localhost prefix', 'localhost.evil.example:5173', undefined, false],
  ['foreign origin', 'localhost:5173', 'http://evil.example', false],
  ['other local port', 'localhost:5173', 'http://localhost:3000', false],
  ['opaque origin', 'localhost:5173', 'null', false],
];

test('local guard for HTTP and WebSocket', async (t) => {
  const app = express();
  app.use(localGuard);
  app.get('/', (_req, res) => res.send('ok'));
  const server = http.createServer(app);
  const wss = new WebSocketServer({ server, verifyClient: verifyLocalClient });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  t.after(() => { wss.close(); server.close(); });

  for (const [name, host, origin, allowed] of cases) {
    const headers = { host, ...(origin === undefined ? {} : { origin }) };
    await t.test(name, async () => {
      const httpStatus = await new Promise((resolve, reject) => {
        http.get({ host: '127.0.0.1', port, headers, agent: false }, res => {
          res.resume();
          resolve(res.statusCode);
        }).on('error', reject);
      });
      assert.equal(httpStatus, allowed ? 200 : 403);

      const wsStatus = await new Promise((resolve, reject) => {
        const ws = new WebSocket(`ws://127.0.0.1:${port}`, { headers });
        ws.on('open', () => { ws.terminate(); resolve(101); });
        ws.on('unexpected-response', (_req, res) => { res.resume(); resolve(res.statusCode); });
        ws.on('error', reject);
      });
      assert.equal(wsStatus, allowed ? 101 : 403);
    });
  }
});
