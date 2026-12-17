import { availableParallelism } from 'node:os';
import { z } from 'zod';

/* PR-1 (docs/20 §PR-1) — setarile piscinei de calcul (modules/quoting/engine). Valori implicite sigure; o linie goala in
   .env = valoarea implicita. In schema de configuratie a serverului (config.schema.ts) si in scriptul de migrare. */
const blank = (v: unknown) => (typeof v === 'string' && v.trim() === '' ? undefined : v);
const int = (min: number, max: number, def: number) => z.preprocess(blank, z.coerce.number().int().min(min).max(max).default(def));

/** 2 workeri cand masina are cel putin 3 nuclee (unul ramane serverului), altfel 1 */
export const defaultEngineWorkers = (cpus: number = availableParallelism()): number => Math.max(1, Math.min(2, cpus - 1));
/** timpul maxim pe cerere (coada + calcul): sub tranzactia de scriere de 20 s nu mai e nevoie (inghetarea calculeaza in
    afara ei); peste cel mai greu proiect valid masurat (docs/19: ~19 s pret + debitare + necesar pe un fir) */
export const DEFAULT_ENGINE_TIMEOUT_MS = 30_000;
// PR-1: un birou de 8 membri care calculeaza in acelasi timp nu trebuie sa primeasca 503; doua firme in plin tot incap (8 + 8 <= coada + workeri)
export const DEFAULT_ENGINE_QUEUE_MAX = 16;
export const DEFAULT_ENGINE_COMPANY_MAX = 8;
export const DEFAULT_ENGINE_MAX_HEAP_MB = 512;

export const engineConfigShape = {
  QUOTING_ENGINE_WORKERS: int(1, 4, defaultEngineWorkers()),
  QUOTING_ENGINE_TIMEOUT_MS: int(1_000, 120_000, DEFAULT_ENGINE_TIMEOUT_MS),
  QUOTING_ENGINE_QUEUE_MAX: int(0, 64, DEFAULT_ENGINE_QUEUE_MAX),
  QUOTING_ENGINE_COMPANY_MAX: int(1, 16, DEFAULT_ENGINE_COMPANY_MAX),
  QUOTING_ENGINE_MAX_HEAP_MB: int(128, 4_096, DEFAULT_ENGINE_MAX_HEAP_MB),
};
export const engineConfigSchema = z.object(engineConfigShape);
export type EngineConfig = z.infer<typeof engineConfigSchema>;

/** optiunile piscinei din configuratia validata */
export function enginePoolOptions(cfg: EngineConfig) {
  return {
    workers: cfg.QUOTING_ENGINE_WORKERS,
    timeoutMs: cfg.QUOTING_ENGINE_TIMEOUT_MS,
    queueMax: cfg.QUOTING_ENGINE_QUEUE_MAX,
    perKeyMax: cfg.QUOTING_ENGINE_COMPANY_MAX,
    maxHeapMb: cfg.QUOTING_ENGINE_MAX_HEAP_MB,
  };
}
