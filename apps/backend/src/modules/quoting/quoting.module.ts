import { Module } from '@nestjs/common';
import { CompanyApprovedGuard } from '../../common/guards/company-approved.guard';
import { CompanyPermissionGuard } from '../../common/guards/company-permission.guard';
import { IdempotencyInterceptor } from '../../common/idempotency/idempotency.interceptor';
import { AuthModule } from '../auth/auth.module';
import { EntitlementsModule } from '../entitlements/entitlements.module';
import { SupplierCatalogModule } from '../supplier-catalog/supplier-catalog.module';
import { CatalogResolverService } from './catalog-resolver.service';
import { QuotingAccessGuard } from './quoting-access.guard';
import { QuotingCatalogService } from './quoting-catalog.service';
import { QuotingProjectsService } from './quoting-projects.service';
import { QuotingController } from './quoting.controller';
import { QuotingWorkspaceController } from './quoting-workspace.controller';

// OR-3 — Ofertare Rapida in platforma: catalogul firmei, regulile, proiectele cu versiuni inghetate.
@Module({
  imports: [AuthModule, EntitlementsModule, SupplierCatalogModule],
  controllers: [QuotingController, QuotingWorkspaceController],
  providers: [
    CatalogResolverService,
    QuotingCatalogService,
    QuotingProjectsService,
    CompanyApprovedGuard,
    QuotingAccessGuard,
    CompanyPermissionGuard,
    IdempotencyInterceptor,
  ],
  exports: [CatalogResolverService],
})
export class QuotingModule {}
