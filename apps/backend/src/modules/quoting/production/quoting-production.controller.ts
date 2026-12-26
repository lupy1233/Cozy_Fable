import { Body, Controller, Get, Param, ParseIntPipe, ParseUUIDPipe, Post, UseGuards, UseInterceptors } from '@nestjs/common';
import { UserRole } from '@prisma/client';
import type { CompanyContext } from '../../../common/company-context/company-context';
import { CurrentCompany } from '../../../common/company-context/current-company.decorator';
import { CompanyApprovedGuard } from '../../../common/guards/company-approved.guard';
import { CompanyPermissionGuard, RequireCompanyPermission } from '../../../common/guards/company-permission.guard';
import { NoStoreInterceptor } from '../../../common/http/no-store.interceptor';
import { AuditInterceptor } from '../../audit/audit.interceptor';
import { Roles } from '../../auth/decorators/roles.decorator';
import { QuotingAccess, QuotingAccessGuard } from '../quoting-access.guard';
import { QUOTING_PRICING_BUCKET, QuotingMemberThrottle, quotingPricingLimit } from '../quoting-throttle';
import { QuotingProductionService } from './quoting-production.service';

// docs/23 — productia unui proiect de ofertare (corpurile 3D exacte, gaurirea, debitarea). Aceleasi garzi ca restul uneltei:
// firma aprobata → modul uneltei (D-OR-12 / D-OR-16) → QUOTING_USE. Ambele rute sunt READ: nu scriu nimic, iar in doar citire
// ciorna trimisa se ignora (ca la /calculate). Ruleaza motorul, deci numara in acelasi contor pe membru ca /calculate.
// Raspunsul nu are preturi, deci e acelasi pentru orice membru. PDF-urile sunt documente ale versiunii (documents/).
// Lista rutelor: test/quoting-production-routes.ts.
@Controller('quoting')
@Roles(UserRole.COMPANY_USER)
@UseGuards(CompanyApprovedGuard, QuotingAccessGuard, CompanyPermissionGuard)
@RequireCompanyPermission('QUOTING_USE')
@UseInterceptors(NoStoreInterceptor, AuditInterceptor)
export class QuotingProductionController {
  constructor(private readonly production: QuotingProductionService) {}

  // corpul: { draft? } — ciorna nesalvata din spatiul de lucru; lipsa = ciorna salvata
  @Post('projects/:id/production')
  @QuotingAccess('READ')
  @QuotingMemberThrottle(quotingPricingLimit, QUOTING_PRICING_BUCKET)
  draftProduction(@CurrentCompany() ctx: CompanyContext, @Param('id', ParseUUIDPipe) id: string, @Body() body: Record<string, unknown>) {
    return this.production.draft(ctx, id, body);
  }

  @Get('projects/:id/versions/:versionNo/production')
  @QuotingAccess('READ')
  @QuotingMemberThrottle(quotingPricingLimit, QUOTING_PRICING_BUCKET)
  versionProduction(@CurrentCompany() ctx: CompanyContext, @Param('id', ParseUUIDPipe) id: string, @Param('versionNo', ParseIntPipe) versionNo: number) {
    return this.production.version(ctx, id, versionNo);
  }
}
