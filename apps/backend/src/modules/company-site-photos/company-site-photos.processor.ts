import { InjectQueue, Processor, WorkerHost } from '@nestjs/bullmq';
import { Logger, type OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Job, Queue } from 'bullmq';
import { QUEUE_COMPANY_SITE_PHOTOS } from '../../infra/queues/queues.module';
import { CompanySitePhotosService, IMPORT_SITE_PHOTOS_JOB, SWEEP_SITE_PHOTOS_JOB } from './company-site-photos.service';

// D-E15-3: cate o firma odata (concurrency 1): citirea unui site strain nu trebuie sa tina serverul ocupat.
@Processor(QUEUE_COMPANY_SITE_PHOTOS, { concurrency: 1 })
export class CompanySitePhotosProcessor extends WorkerHost implements OnModuleInit {
  private readonly logger = new Logger(CompanySitePhotosProcessor.name);

  constructor(
    private readonly service: CompanySitePhotosService,
    private readonly config: ConfigService,
    @InjectQueue(QUEUE_COMPANY_SITE_PHOTOS) private readonly queue: Queue,
  ) {
    super();
  }

  async onModuleInit(): Promise<void> {
    // testele automate nu ies pe retea
    if (this.config.get<string>('NODE_ENV') === 'test') return;
    try {
      await this.queue.add(SWEEP_SITE_PHOTOS_JOB, {}, { repeat: { pattern: '40 * * * *' }, removeOnComplete: true, removeOnFail: 100 });
    } catch {
      this.logger.warn('Coada company-site-photos indisponibila; programarea se reia la urmatoarea pornire');
    }
  }

  async process(job: Job<{ companyId?: string }>): Promise<void> {
    if (job.name === SWEEP_SITE_PHOTOS_JOB) await this.service.sweep();
    else if (job.name === IMPORT_SITE_PHOTOS_JOB && job.data.companyId) await this.service.runImport(job.data.companyId);
  }
}
