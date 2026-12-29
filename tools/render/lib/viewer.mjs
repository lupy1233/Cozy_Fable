/* Redari: refoloseste codul vizualizatorului 3D din interfata (cadrul placii, desfacerea, placa cu gauri, feroneria), ca
   imaginea si vizualizatorul sa nu se desparta. Fisierele sunt TypeScript, deci trec prin esbuild (vine cu vite). */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { ROOT } from './engine.mjs';

export async function loadViewer() {
  const frontend = path.join(ROOT, 'apps/frontend'), dir = path.join(frontend, 'src/components/production3d');
  const vite = createRequire(path.join(frontend, 'package.json')).resolve('vite/package.json');
  const esbuild = createRequire(vite)('esbuild');
  const out = await esbuild.build({
    stdin: {
      contents: `export * from './pose'; export { createBoardGeometry, ZONE } from './board-geometry'; export { buildViewerModel } from './viewer-model';
        export { hardwareGeometry, hardwareBasis, shapesOf } from './hardware-geometry'; export { Matrix4, Vector3 } from 'three';`,
      resolveDir: dir, loader: 'ts',
    },
    bundle: true, format: 'esm', platform: 'node', write: false, logLevel: 'error',
    alias: { '@marketplace/pricing': path.join(ROOT, 'packages/pricing/dist/index.js') },
  });
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'redari-'));
  try {
    const file = path.join(folder, 'viewer.mjs');
    fs.writeFileSync(file, out.outputFiles[0].text);
    return await import(pathToFileURL(file).href);
  } finally { fs.rmSync(folder, { recursive: true, force: true }); }
}
