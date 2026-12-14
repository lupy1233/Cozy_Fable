import { Controller, Get, Param, ParseUUIDPipe, UseGuards, UseInterceptors } from '@nestjs/common';
import { UserRole } from '@prisma/client';
import { CompanyApprovedGuard } from '../../../common/guards/company-approved.guard';
import { CompanyPermissionGuard, RequireCompanyPermission } from '../../../common/guards/company-permission.guard';
import { NoStoreInterceptor } from '../../../common/http/no-store.interceptor';
import { CurrentCompany } from '../../../common/company-context/current-company.decorator';
import type { CompanyContext } from '../../../common/company-context/company-context';
import type { AccessTokenPayload } from '../../auth/auth.constants';
import { CurrentUser } from '../../auth/decorators/current-user.decorator';
import { Roles } from '../../auth/decorators/roles.decorator';
import { QuotingAccess, QuotingAccessGuard } from '../quoting-access.guard';
import { QUOTING_PRICING_BUCKET, QuotingMemberThrottle, quotingPricingLimit } from '../quoting-throttle';
import { RequestEstimateService } from './request-estimate.service';

// OR-8a (docs/20 §OR-8, livrabilul 2) — „Estimare cu prețurile tale”, dupa preluare.
// Garzile uneltei (firma aprobata → plan cu QUOTING_TOOL, D-OR-12/24 → QUOTING_USE); locul de preluare (al firmei,
// ACTIVE / OFFER_SENT, cererea vazuta intreg) se verifica in serviciu, ca la importul OR-5a. Ruleaza motorul: acelasi
// contor ca /calculate si WRITE (dupa expirare unealta nu se mai foloseste). Raspunsul: preturi de vanzare si orele;
// costurile doar pentru QUOTING_COSTS_VIEW (D-OR-18, D-OR-26).
@Controller('quoting')
@Roles(UserRole.COMPANY_USER)
@UseGuards(CompanyApprovedGuard, QuotingAccessGuard, CompanyPermissionGuard)
@RequireCompanyPermission('QUOTING_USE')
@UseInterceptors(NoStoreInterceptor)
export class QuotingEstimateController {
  constructor(private readonly estimates: RequestEstimateService) {}

  @Get('claims/:claimSlotId/estimate')
  @QuotingAccess('WRITE')
  @QuotingMemberThrottle(quotingPricingLimit, QUOTING_PRICING_BUCKET)
  estimate(@CurrentCompany() ctx: CompanyContext, @CurrentUser() user: AccessTokenPayload, @Param('claimSlotId', ParseUUIDPipe) claimSlotId: string) {
    return this.estimates.claimEstimate(ctx, user.sub, claimSlotId);
  }
}
