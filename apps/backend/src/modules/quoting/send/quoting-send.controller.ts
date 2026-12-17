import { Body, Controller, Get, Param, ParseIntPipe, ParseUUIDPipe, Post, UseGuards, UseInterceptors } from '@nestjs/common';
import { UserRole } from '@prisma/client';
import type { CompanyContext } from '../../../common/company-context/company-context';
import { CurrentCompany } from '../../../common/company-context/current-company.decorator';
import { CompanyApprovedGuard } from '../../../common/guards/company-approved.guard';
import { CompanyPermissionGuard, RequireCompanyPermission } from '../../../common/guards/company-permission.guard';
import { NoStoreInterceptor } from '../../../common/http/no-store.interceptor';
import { Idempotent } from '../../../common/idempotency/idempotent.decorator';
import { IdempotencyInterceptor } from '../../../common/idempotency/idempotency.interceptor';
import { Audit } from '../../audit/audit.decorator';
import { AuditInterceptor } from '../../audit/audit.interceptor';
import type { AccessTokenPayload } from '../../auth/auth.constants';
import { CurrentUser } from '../../auth/decorators/current-user.decorator';
import { Roles } from '../../auth/decorators/roles.decorator';
import { QuotingAccess, QuotingAccessGuard } from '../quoting-access.guard';
import { QuotingMemberThrottle, quotingDocumentsLimit, quotingProjectReadLimit } from '../quoting-throttle';
import { QuotingSendService } from './quoting-send.service';

// OR-6 — trimiterea unei versiuni inghetate catre client (docs/20 §OR-6). Aceleasi garzi ca restul uneltei.
//  - send-options e READ: in doar citire raspunde cu motivul (READ_ONLY_*), ca ecranul sa-l arate;
//  - send e WRITE (D-OR-16 / D-OR-27: in doar citire nu se trimite), POST critic cu Idempotency-Key (invarianta 3.2):
//    raspunsul (oferta) e pastrat de QuotesService in tranzactia variantei.
@Controller('quoting')
@Roles(UserRole.COMPANY_USER)
@UseGuards(CompanyApprovedGuard, QuotingAccessGuard, CompanyPermissionGuard)
@RequireCompanyPermission('QUOTING_USE')
@UseInterceptors(NoStoreInterceptor, AuditInterceptor)
export class QuotingSendController {
  constructor(private readonly sends: QuotingSendService) {}

  @Get('projects/:id/versions/:versionNo/send-options')
  @QuotingAccess('READ')
  @QuotingMemberThrottle(quotingProjectReadLimit)
  sendOptions(@CurrentCompany() ctx: CompanyContext, @Param('id', ParseUUIDPipe) id: string, @Param('versionNo', ParseIntPipe) versionNo: number) {
    return this.sends.options(ctx, id, versionNo);
  }

  @Post('projects/:id/versions/:versionNo/send')
  @QuotingAccess('WRITE')
  @QuotingMemberThrottle(quotingDocumentsLimit)
  @Audit('QUOTING_PROJECT_SENT', 'quote')
  @Idempotent({ transactional: true })
  @UseInterceptors(IdempotencyInterceptor)
  send(
    @CurrentCompany() ctx: CompanyContext,
    @CurrentUser() user: AccessTokenPayload,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('versionNo', ParseIntPipe) versionNo: number,
    @Body() body: Record<string, unknown>,
  ) {
    return this.sends.send(ctx, user.sub, id, versionNo, body);
  }
}
