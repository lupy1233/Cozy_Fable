import { BullModule } from '@nestjs/bullmq';
import { Module } from '@nestjs/common';
import { activeOnlyProviders } from '../../config/deployment-mode';
import { QUEUE_COMPANY_SITE_PHOTOS } from '../../infra/queues/queues.module';
import { EntitlementsModule } from '../entitlements/entitlements.module';
import { UploadsModule } from '../uploads/uploads.module';
import { AdminCompanySiteController, CompanySitePhotosController } from './company-site-photos.controller';
import { CompanySitePhotosProcessor } from './company-site-photos.processor';
import { CompanySitePhotosService } from './company-site-photos.service';
import { SiteFetcher } from './site-fetch';

// D-E15-3: pozele de pe site-ul firmei (coada proprie, vizibila in /admin/jobs). Oprit implicit din Admin.
@Module({
  imports: [EntitlementsModule, UploadsModule, BullModule.registerQueue({ name: QUEUE_COMPANY_SITE_PHOTOS })],
  controllers: [CompanySitePhotosController, AdminCompanySiteController],
  providers: [
    CompanySitePhotosService,
    { provide: SiteFetcher, useFactory: () => new SiteFetcher() },
    ...activeOnlyProviders(CompanySitePhotosProcessor),
  ],
})
export class CompanySitePhotosModule {}
