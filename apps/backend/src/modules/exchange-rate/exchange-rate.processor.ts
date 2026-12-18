import { InjectQueue, Processor, WorkerHost } from '@nestjs/bullmq';
import { Logger, type OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Job, Queue } from 'bullmq';
import { QUEUE_EXCHANGE_RATE } from '../../infra/queues/queues.module';
import { ExchangeRateService } from './exchange-rate.service';

export const REFRESH_RATE_JOB = 'refresh.eur-ron-rate';
export const STARTUP_REFRESH_JOB_ID = 'startup-eur-ron-rate';

// PO 2026-12-10: cursul euro–leu de la BNR, zilnic. BNR publica putin dupa ora 13:00 (ora
// Romaniei) in zilele bancare: citim la 13:15, inca o data la 16:15 (plasa pentru o publicare
// intarziata sau o cadere de retea) si o data la pornirea serverului. Toate rularile sunt
// idempotente pe data cursului (ExchangeRateService.refreshFromBnr), deci nu se calca.
@Processor(QUEUE_EXCHANGE_RATE)
export class ExchangeRateProcessor extends WorkerHost implements OnModuleInit {
  private readonly logger = new Logger(ExchangeRateProcessor.name);

  constructor(
    private readonly rates: ExchangeRateService,
    private readonly config: ConfigService,
    @InjectQueue(QUEUE_EXCHANGE_RATE) private readonly queue: Queue,
  ) {
    super();
  }

  async onModuleInit(): Promise<void> {
    // testele automate nu ies pe retea
    if (this.config.get<string>('NODE_ENV') === 'test') return;
    const options = { removeOnComplete: true, removeOnFail: 1000, attempts: 3, backoff: { type: 'exponential' as const, delay: 60_000 } };
    try {
      // cheie repeat stabila → idempotent la restart
      await this.queue.add(REFRESH_RATE_JOB, {}, { ...options, repeat: { pattern: '15 13 * * *', tz: 'Europe/Bucharest' } });
      await this.queue.add(REFRESH_RATE_JOB, {}, { ...options, repeat: { pattern: '15 16 * * *', tz: 'Europe/Bucharest' } });
      // la pornire: un job de pornire ramas esuat se reia, altfel se adauga unul nou
      const startup = await this.queue.getJob(STARTUP_REFRESH_JOB_ID);
      if (startup && (await startup.getState()) === 'failed') await startup.retry();
      else await this.queue.add(REFRESH_RATE_JOB, {}, { ...options, jobId: STARTUP_REFRESH_JOB_ID });
    } catch {
      this.logger.warn('Coada exchange-rate indisponibila; programarea se reia la urmatoarea pornire');
    }
  }

  async process(job: Job): Promise<void> {
    if (job.name === REFRESH_RATE_JOB) await this.rates.runDaily(new Date());
  }
}
