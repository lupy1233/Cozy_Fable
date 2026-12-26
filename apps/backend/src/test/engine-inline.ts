import { computeDraft, priceDraft as computePrice, type DraftJob } from '@marketplace/pricing/dist/compute/draft-compute';
import type { EngineCatalog } from '@marketplace/pricing';
import type { QuotingDraft } from '@marketplace/shared';
import { QuotingEngineService, engineHttpError } from '../modules/quoting/engine/quoting-engine.service';

/* PR-1 — DOAR pentru teste: calculul unei ciorne in proces (oracolul testelor), cu aceeasi compozitie ca workerul piscinei
   (`@marketplace/pricing/dist/compute/draft-compute`) si aceeasi eroare 400 ca serverul (VALIDATION_ERROR, details.pricing).
   Codul serverului calculeaza numai prin QuotingEngineService (testul de paza engine-guard.spec.ts). */
export function priceDraft(draft: QuotingDraft, eng: Pick<EngineCatalog, 'catalog' | 'resolved' | 'warnings'>, today: string): Record<string, unknown> {
  try {
    return computePrice(draft, eng, today);
  } catch (e) {
    throw engineHttpError(e);
  }
}

/** serviciul de calcul cu configuratia implicita (pentru testele care construiesc serviciile de mana); `close()` la final */
export function testEngineService(): QuotingEngineService {
  return new QuotingEngineService({ get: () => undefined } as never);
}

/** docs/23: serviciul de calcul adevarat (aceleasi lucrari, aceleasi erori HTTP), cu piscina inlocuita de calculul in proces;
    niciun worker nu porneste, deci nu are nevoie de `close()`. `jobs` tine lucrarile cerute, pentru verificarea intrarii */
export function inlineEngineService(): { engine: QuotingEngineService; jobs: DraftJob[] } {
  const engine = testEngineService();
  const jobs: DraftJob[] = [];
  const run = async (job: DraftJob): Promise<unknown> => {
    jobs.push(job);
    return computeDraft(job);
  };
  engine.pool.run = run as typeof engine.pool.run;
  return { engine, jobs };
}
