import { Processor, WorkerHost } from '@nestjs/bullmq';
import { Logger } from '@nestjs/common';
import type { Job } from 'bullmq';
import { PrismaService } from '../../../infra/prisma/prisma.service';
import { QUEUE_REQUEST_SIZE_ESTIMATE } from '../../../infra/queues/queues.module';
import { estimateRoomsOf, RequestEstimateService } from './request-estimate.service';
import type { SizeEstimateJob } from './request-size-estimate.queue';

/** cheia piscinei pentru volumul stocat (nu e o firma) */
export const VOLUME_POOL_KEY = 'platform:volume';

/* OR-8b (docs/20 §OR-8, livrabilul 3) — scrie volumul versiunii curente a unei cereri publicate (o data pe versiune).
   Versiunea se citeste inainte si dupa camere: daca o editare a intervenit, nu se scrie nimic (lucrarea editarii o scrie).
   Piscina ocupata (503) → eroare → BullMQ reia; respingerea motorului → randul fara ore (ca in OR-8a). Nimic de aici nu
   atinge creditele, marimea sau zilele cererii (inghetate la publicare). */
@Processor(QUEUE_REQUEST_SIZE_ESTIMATE)
export class RequestSizeEstimateProcessor extends WorkerHost {
  private readonly logger = new Logger(RequestSizeEstimateProcessor.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly estimates: RequestEstimateService,
  ) {
    super();
  }

  async process(job: Job<SizeEstimateJob>): Promise<'written' | 'skipped'> {
    return this.computeFor(job.data.requestId);
  }

  async computeFor(requestId: string): Promise<'written' | 'skipped'> {
    const latest = () =>
      this.prisma.requestVersion.findFirst({ where: { requestId }, orderBy: { version: 'desc' }, select: { version: true } });
    const before = await latest();
    const request = await this.prisma.request.findUnique({
      where: { id: requestId },
      select: {
        publishedAt: true,
        deletedAt: true,
        rooms: { orderBy: [{ createdAt: 'asc' }, { id: 'asc' }], select: { id: true, roomType: true, flowVersion: true, answers: true, needsDesignHelp: true } },
      },
    });
    if (!request || request.publishedAt === null || request.deletedAt !== null) return 'skipped';
    const after = await latest();
    if ((before?.version ?? null) !== (after?.version ?? null)) {
      this.logger.log(`OR-8b: cererea ${requestId} s-a schimbat in timpul calculului; volumul il scrie lucrarea editarii`);
      return 'skipped';
    }
    await this.estimates.volumeFor(requestId, after?.version ?? null, estimateRoomsOf(request.rooms), VOLUME_POOL_KEY);
    return 'written';
  }
}
