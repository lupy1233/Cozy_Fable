import { priceDraft as computePrice } from '@marketplace/pricing/dist/compute/draft-compute';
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
