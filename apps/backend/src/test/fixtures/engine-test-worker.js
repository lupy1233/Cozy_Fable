/* PR-1 — DOAR pentru testele piscinei (engine-pool.spec.ts): un worker cu acelasi protocol ca
   @marketplace/pricing/dist/compute/engine-worker.js, cu lucrari care tin procesorul ocupat, cad sau umplu memoria. */
const { parentPort } = require('node:worker_threads');
parentPort.on('message', ({ id, job }) => {
  if (job.kind === 'spin' || job.kind === 'production') {
    const end = Date.now() + (job.ms ?? 1e9);
    while (Date.now() < end) { /* procesor ocupat */ }
    parentPort.postMessage({ id, ok: true, value: 'spun' });
  } else if (job.kind === 'crash') {
    process.exit(3);
  } else if (job.kind === 'oom') {
    const keep = [];
    for (;;) keep.push(new Array(1e6).fill(Math.random()));
  } else {
    parentPort.postMessage({ id, ok: true, value: { echo: job.value, threadId: require('node:worker_threads').threadId } });
  }
});
