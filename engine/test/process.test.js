'use strict';
// Interrupt forwarding to the child, with a stand-in child that stops gracefully on its first SIGINT
const test = require('node:test');
const assert = require('node:assert/strict');
const { run } = require('../lib/process');

const CHILD = `
let n = 0;
process.on('SIGINT', () => { n++; console.log(JSON.stringify({ type: 'sigint', n })); setTimeout(() => process.exit(n === 1 ? 3 : 9), 300); });
console.log(JSON.stringify({ type: 'ready' }));
setInterval(() => {}, 1000);
`;

function start(options = {}) {
  const seen = [];
  let ready;
  const isReady = new Promise((r) => { ready = r; });
  const result = run(process.execPath, ['-e', CHILD], {
    cwd: process.cwd(), env: process.env, ...options,
    onJson: (m) => { seen.push(m); if (m.type === 'ready') { ready(); } },
  });
  return { seen, isReady, result };
}

test('a SIGINT of the CLI process is forwarded once; the child stops gracefully', async () => {
  const { seen, isReady, result } = start();
  await isReady;
  process.emit('SIGINT');
  process.emit('SIGINT'); // the same interrupt reported twice within a second
  const r = await result;
  assert.equal(r.code, 3);
  assert.equal(r.interrupted, true);
  assert.deepEqual(seen.filter(m => m.type === 'sigint'), [{ type: 'sigint', n: 1 }]);
  assert.equal(process.listenerCount('SIGINT'), 0);
});

test('an abort signal is forwarded as SIGINT', async () => {
  const ac = new AbortController();
  const { isReady, result } = start({ signal: ac.signal });
  await isReady;
  ac.abort();
  const r = await result;
  assert.equal(r.code, 3);
  assert.equal(r.interrupted, true);
});

test('a missing binary is a clear error', async () => {
  await assert.rejects(run('/nonexistent/terraform', ['version'], { cwd: process.cwd(), env: process.env }), /not found/);
});
