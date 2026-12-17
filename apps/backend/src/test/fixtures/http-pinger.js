/* PR-1 — DOAR pentru engine-pool.spec.ts: alt proces care trimite o cerere mica la fiecare 25 ms serverului din test
   (portul in argv) si, la 'stop', raspunde cu latentele (ms). Un client in procesul testului ar fi blocat odata cu el. */
const http = require('node:http');
const port = Number(process.argv[2]);
const agent = new http.Agent({ keepAlive: false });
const lat = [];
let stop = false;
process.on('message', (m) => { if (m === 'stop') stop = true; });
const one = () => new Promise((res) => {
  const t = performance.now();
  http.get({ port, path: '/', agent }, (r) => { r.resume(); r.on('end', () => { lat.push(performance.now() - t); res(); }); }).on('error', () => res());
});
(async () => {
  process.send('ready');
  while (!stop) {
    await one();
    await new Promise((r) => setTimeout(r, 25));
  }
  process.send(lat);
})();
