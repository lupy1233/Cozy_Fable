import { Module } from '@nestjs/common';
import { CompanyApprovedGuard } from '../../common/guards/company-approved.guard';
import { CompanyPermissionGuard } from '../../common/guards/company-permission.guard';
import { IdempotencyInterceptor } from '../../common/idempotency/idempotency.interceptor';
import { AuthModule } from '../auth/auth.module';
import { EntitlementsModule } from '../entitlements/entitlements.module';
import { AiMessagesModule } from '../ai-messages/ai-messages.module';
import { OutboxModule } from '../outbox/outbox.module';
import { QuotesModule } from '../quotes/quotes.module';
import { UploadsModule } from '../uploads/uploads.module';
import { SupplierCatalogModule } from '../supplier-catalog/supplier-catalog.module';
import { AnthropicQuotingAiClient, QUOTING_AI_CLIENT } from './ai/quoting-ai.client';
import { QuotingAiController } from './ai/quoting-ai.controller';
import { QuotingAiService } from './ai/quoting-ai.service';
import { QuotingChat3dService } from './ai/quoting-chat3d.service';
import { CatalogResolverService } from './catalog-resolver.service';
import { QuotingDocumentsController } from './documents/quoting-documents.controller';
import { QuotingDocumentsService } from './documents/quoting-documents.service';
import { QuotingOnboardingController } from './onboarding/quoting-onboarding.controller';
import { QuotingOnboardingService } from './onboarding/quoting-onboarding.service';
import { QuotingAccessGuard } from './quoting-access.guard';
import { QuotingCatalogService } from './quoting-catalog.service';
import { QuotingProductionController } from './production/quoting-production.controller';
import { QuotingProductionService } from './production/quoting-production.service';
import { QuotingProjectsService } from './quoting-projects.service';
import { QuotingController } from './quoting.controller';
import { QuotingImportController } from './quoting-import.controller';
import { QuotingImportService } from './quoting-import.service';
import { QuotingWorkspaceController } from './quoting-workspace.controller';
import { QuotingSendController } from './send/quoting-send.controller';
import { QuotingSendService } from './send/quoting-send.service';
import { QuotingEngineService } from './engine/quoting-engine.service';
import { AdminEstimateReportController } from './estimate/admin-estimate-report.controller';
import { QuotingEstimateController } from './estimate/quoting-estimate.controller';
import { RequestEstimateService } from './estimate/request-estimate.service';
import { EstimateSizingService } from './estimate/estimate-sizing.service';
import { RequestSizeEstimateProcessor } from './estimate/request-size-estimate.processor';
import { ClientPriceRangeService } from './estimate/client-price-range.service';
import { activeOnlyProviders } from '../../config/deployment-mode';

// OR-3 — Ofertare Rapida in platforma: catalogul firmei, regulile, proiectele cu versiuni inghetate.
@Module({
  imports: [AuthModule, EntitlementsModule, AiMessagesModule, SupplierCatalogModule, OutboxModule, UploadsModule, QuotesModule],
  controllers: [QuotingController, QuotingWorkspaceController, QuotingDocumentsController, QuotingProductionController, QuotingOnboardingController, QuotingImportController, QuotingAiController, QuotingSendController, QuotingEstimateController, AdminEstimateReportController],
  providers: [
    // PR-1: piscina de calcul (worker_threads) — singura cale prin care serverul calculeaza o ciorna
    QuotingEngineService,
    CatalogResolverService,
    QuotingCatalogService,
    QuotingProjectsService,
    QuotingDocumentsService,
    // docs/23: modelul 3D exact, gaurirea si debitarea (ciorna si versiunile inghetate), fara preturi
    QuotingProductionService,
    QuotingOnboardingService,
    QuotingImportService,
    QuotingAiService,
    QuotingChat3dService,
    QuotingSendService,
    // OR-8a: estimarea marimii proiectului (volumul, intervalul firmei, raportul din Admin)
    RequestEstimateService,
    // OR-8b: comutatorul D-OR-20 (marimea / creditele / zilele din estimare), volumul dupa publicare, intervalul clientului (D-OR-21)
    EstimateSizingService,
    ClientPriceRangeService,
    ...activeOnlyProviders(RequestSizeEstimateProcessor),
    // OR-5: clientul Claude (testele il inlocuiesc cu unul fals, cu raspunsuri inregistrate)
    { provide: QUOTING_AI_CLIENT, useClass: AnthropicQuotingAiClient },
    CompanyApprovedGuard,
    QuotingAccessGuard,
    CompanyPermissionGuard,
    IdempotencyInterceptor,
  ],
  exports: [CatalogResolverService, EstimateSizingService, ClientPriceRangeService],
})
export class QuotingModule {}
