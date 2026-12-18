import { BullModule } from '@nestjs/bullmq';
import { Module } from '@nestjs/common';
import { activeOnlyProviders } from '../../config/deployment-mode';
import { QUEUE_EXCHANGE_RATE } from '../../infra/queues/queues.module';
import { AuthModule } from '../auth/auth.module';
import { OutboxModule } from '../outbox/outbox.module';
import { ExchangeRateController } from './exchange-rate.controller';
import { ExchangeRateProcessor } from './exchange-rate.processor';
import { ExchangeRateService } from './exchange-rate.service';

// PO 2026-12-10: cursul euro–leu citit zilnic de la BNR (coada proprie, vizibila in /admin/jobs).
@Module({
  imports: [AuthModule, OutboxModule, BullModule.registerQueue({ name: QUEUE_EXCHANGE_RATE })],
  controllers: [ExchangeRateController],
  providers: [ExchangeRateService, ...activeOnlyProviders(ExchangeRateProcessor)],
})
export class ExchangeRateModule {}
