import { Logger } from '@nestjs/common';
import type { Queue } from 'bullmq';

/* OR-8b (docs/20 §OR-8, livrabilul 3) — „Volum estimat” stocat: dupa publicare si dupa fiecare editare se pune o lucrare in
   coada; procesorul calculeaza volumul versiunii de atunci prin piscina si scrie randul (o data pe versiune). Publicarea nu
   asteapta si nu pica. Coada indisponibila / lucrare esuata / cerere publicata inainte de OR-8b: „Cereri disponibile” pune in
   coada volumul lipsa la citire (enqueueMissingVolumes, o lucrare pe cerere odata); fisa firmei si raportul il scriu la prima
   citire (ca in OR-8a). */
export const SIZE_ESTIMATE_JOB = 'request.size-estimate';
export interface SizeEstimateJob {
  requestId: string;
}
/** 503 (piscina ocupata) se reia: 6 incercari, de la 5 s, exponential (~5 minute in total) */
export const SIZE_ESTIMATE_JOB_OPTIONS = {
  attempts: 6,
  backoff: { type: 'exponential' as const, delay: 5_000 },
  removeOnComplete: true,
  removeOnFail: 1000,
};

const logger = new Logger('RequestSizeEstimateQueue');

export async function enqueueSizeEstimate(queue: Queue | undefined, requestId: string): Promise<void> {
  if (!queue) return;
  try {
    await queue.add(SIZE_ESTIMATE_JOB, { requestId } satisfies SizeEstimateJob, SIZE_ESTIMATE_JOB_OPTIONS);
  } catch {
    logger.warn(`OR-8b: coada volumului indisponibila pentru cererea ${requestId}; volumul se calculeaza la prima citire`);
  }
}

/** cate cereri fara volum pune in coada o citire a pietei (restul la citirile urmatoare) */
export const BACKFILL_PER_READ = 50;

/** volumul lipsa de pe piata: o lucrare pe cerere (jobId fix: cat timp asteapta sau ruleaza, nu se dubleaza; una esuata se
 *  sterge, ca o citire urmatoare sa o poata pune din nou — altfel id-ul ramas in multimea esuatelor ar bloca cererea);
 *  procesorul calculeaza versiunea curenta si sare peste cererile sterse / nepublicate. Nu arunca niciodata. */
export async function enqueueMissingVolumes(queue: Queue | undefined, requestIds: readonly string[]): Promise<void> {
  if (!queue || !requestIds.length) return;
  try {
    await queue.addBulk(
      requestIds.slice(0, BACKFILL_PER_READ).map((requestId) => ({
        name: SIZE_ESTIMATE_JOB,
        data: { requestId } satisfies SizeEstimateJob,
        opts: { ...SIZE_ESTIMATE_JOB_OPTIONS, removeOnFail: true, jobId: `backfill-${requestId}` },
      })),
    );
  } catch {
    logger.warn(`OR-8b: coada volumului indisponibila (${requestIds.length} cereri fara volum pe piata)`);
  }
}
