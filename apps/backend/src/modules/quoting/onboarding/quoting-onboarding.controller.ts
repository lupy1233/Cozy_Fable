import { Body, Controller, Delete, Get, Param, ParseUUIDPipe, Post, UseGuards, UseInterceptors } from '@nestjs/common';
import { UserRole } from '@prisma/client';
import type { CompanyContext } from '../../../common/company-context/company-context';
import { CurrentCompany } from '../../../common/company-context/current-company.decorator';
import { CompanyApprovedGuard } from '../../../common/guards/company-approved.guard';
import { CompanyPermissionGuard, RequireCompanyPermission } from '../../../common/guards/company-permission.guard';
import { NoStoreInterceptor } from '../../../common/http/no-store.interceptor';
import { Audit } from '../../audit/audit.decorator';
import { AuditInterceptor } from '../../audit/audit.interceptor';
import type { AccessTokenPayload } from '../../auth/auth.constants';
import { CurrentUser } from '../../auth/decorators/current-user.decorator';
import { Roles } from '../../auth/decorators/roles.decorator';
import { PresignAttachmentDto } from '../../requests/dto/request.dto';
import { QuotingAccess, QuotingAccessGuard } from '../quoting-access.guard';
import { QuotingMemberThrottle, quotingProjectReadLimit } from '../quoting-throttle';
import { QuotingOnboardingService } from './quoting-onboarding.service';

// OR-4 2d — asistentul de pornire (docs/20 OR-4, livrabilul 6; docs/19 §5.1). Aceleasi garzi ca restul uneltei: firma
// aprobata → modul uneltei (D-OR-12 / D-OR-16) → permisiunea din firma. Asistentul scrie catalogul, regulile si antetul:
// toate rutele cer QUOTING_CATALOG_MANAGE (OWNER, MANAGER), ca paginile catalogului si regulilor. Lista rutelor e in
// test/quoting-onboarding-routes.ts, cu testele ei de garzi. Logo-ul: adrese presemnate, niciodata fisierul (invarianta 3.4).
@Controller('quoting')
@Roles(UserRole.COMPANY_USER)
@UseGuards(CompanyApprovedGuard, QuotingAccessGuard, CompanyPermissionGuard)
@RequireCompanyPermission('QUOTING_CATALOG_MANAGE')
@UseInterceptors(NoStoreInterceptor, AuditInterceptor)
export class QuotingOnboardingController {
  constructor(private readonly onboarding: QuotingOnboardingService) {}

  // starea pasilor, dedusa din date (fara preturi)
  @Get('onboarding')
  @QuotingAccess('READ')
  @QuotingMemberThrottle(quotingProjectReadLimit)
  onboardingStatus(@CurrentCompany() ctx: CompanyContext, @CurrentUser() user: AccessTokenPayload) {
    return this.onboarding.status(ctx, user.sub);
  }

  @Post('onboarding/common-catalog')
  @QuotingAccess('WRITE')
  @QuotingMemberThrottle(quotingProjectReadLimit)
  @Audit('QUOTING_COMMON_CATALOG_ADOPTED', 'company_catalog_selection')
  useCommonCatalog(@CurrentCompany() ctx: CompanyContext) {
    return this.onboarding.useCommonCatalog(ctx);
  }

  @Post('logo')
  @QuotingAccess('WRITE')
  @QuotingMemberThrottle(quotingProjectReadLimit)
  presignLogo(@CurrentCompany() ctx: CompanyContext, @Body() dto: PresignAttachmentDto) {
    return this.onboarding.presignLogo(ctx, { filename: dto.filename, mimeType: dto.mimeType, sizeBytes: dto.sizeBytes });
  }

  @Post('logo/:attachmentId/confirm')
  @QuotingAccess('WRITE')
  @QuotingMemberThrottle(quotingProjectReadLimit)
  @Audit('QUOTING_LOGO_UPDATED', 'attachment')
  confirmLogo(@CurrentCompany() ctx: CompanyContext, @Param('attachmentId', ParseUUIDPipe) attachmentId: string) {
    return this.onboarding.confirmLogo(ctx, attachmentId);
  }

  @Delete('logo')
  @QuotingAccess('WRITE')
  @Audit('QUOTING_LOGO_REMOVED', 'attachment')
  removeLogo(@CurrentCompany() ctx: CompanyContext) {
    return this.onboarding.removeLogo(ctx);
  }
}
