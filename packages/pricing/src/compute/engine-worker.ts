/* PR-1 — workerul piscinei de calcul (backend `modules/quoting/engine/engine-pool.ts`). Doar Node (worker_threads):
   NU se exporta din index.ts. Primeste { id, job }, raspunde { id, ok: true, value } sau { id, ok: false, error }.
   PricingInputError se trimite explicit (nume, cod, mesaj): campurile proprii ale unei erori nu trec prin postMessage,
   iar backendul o transforma in acelasi 400 ca inainte (details.pricing). */
import { PricingInputError } from '../errors';
import { computeDraft, type DraftJob } from './draft-compute';

interface Port {
  on(event: 'message', listener: (msg: { id: number; job: DraftJob }) => void): void;
  postMessage(msg: unknown): void;
}
// fara @types/node in pachet: doar ce foloseste workerul
declare function require(id: 'node:worker_threads'): { parentPort: Port | null };

export interface EngineWorkerError {
  name: string;
  message: string;
  code?: string;
}

const { parentPort } = require('node:worker_threads');
if (parentPort) {
  const port = parentPort;
  port.on('message', ({ id, job }) => {
    try {
      port.postMessage({ id, ok: true, value: computeDraft(job) });
    } catch (e) {
      const error: EngineWorkerError = e instanceof PricingInputError
        ? { name: 'PricingInputError', message: e.message, code: e.code }
        : { name: e instanceof Error ? e.name : 'Error', message: e instanceof Error ? e.message : String(e) };
      port.postMessage({ id, ok: false, error });
    }
  });
}
