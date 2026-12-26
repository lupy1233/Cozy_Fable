import { Body, Controller, Get, Param, ParseUUIDPipe, Post, UseGuards, UseInterceptors } from '@nestjs/common';
import { UserRole } from '@prisma/client';
import { CompanyApprovedGuard } from '../../common/guards/company-approved.guard';
import { CompanyPermissionGuard, RequireCompanyPermission } from '../../common/guards/company-permission.guard';
import { NoStoreInterceptor } from '../../common/http/no-store.interceptor';
import { CurrentCompany } from '../../common/company-context/current-company.decorator';
import type { CompanyContext } from '../../common/company-context/company-context';
import { Idempotent } from '../../common/idempotency/idempotent.decorator';
import { IdempotencyInterceptor } from '../../common/idempotency/idempotency.interceptor';
import { Audit } from '../audit/audit.decorator';
import { AuditInterceptor } from '../audit/audit.interceptor';
import type { AccessTokenPayload } from '../auth/auth.constants';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { Roles } from '../auth/decorators/roles.decorator';
import { QuotingAccess, QuotingAccessGuard } from './quoting-access.guard';
import { QuotingImportService } from './quoting-import.service';
import { QUOTING_PRICING_BUCKET, QuotingMemberThrottle, quotingDraftSaveLimit, quotingPricingLimit, quotingProjectReadLimit } from './quoting-throttle';

// OR-5a (D-OR-19, in doi pasi) — piesele 3D ale clientului intra in proiectul de ofertare al preluarii.
// Aceleasi garzi ca restul uneltei: firma aprobata → plan cu QUOTING_TOOL (D-OR-12/24; Silver → 403, interfata arata
// „Disponibil cu Gold”) → QUOTING_USE. Locul de preluare se verifica in serviciu (al firmei, activ, cererea vizibila intreg).
// Raspunsurile au doar pretul de vanzare (salesOfferView), niciun cost (D-OR-26). Lista rutelor: test/quoting-import-routes.ts.
@Controller('quoting')
@Roles(UserRole.COMPANY_USER)
@UseGuards(CompanyApprovedGuard, QuotingAccessGuard, CompanyPermissionGuard)
@RequireCompanyPermission('QUOTING_USE')
@UseInterceptors(NoStoreInterceptor, AuditInterceptor)
export class QuotingImportController {
  constructor(private readonly imports: QuotingImportService) {}

  // Pasul 1: lista pieselor cu pretul calculat pe loc si semnele. Nu scrie nimic, dar ruleaza motorul: acelasi contor ca /calculate.
  @Post('claims/:claimSlotId/import-preview')
  @QuotingAccess('WRITE')
  @QuotingMemberThrottle(quotingPricingLimit, QUOTING_PRICING_BUCKET)
  importPreview(@CurrentCompany() ctx: CompanyContext, @CurrentUser() user: AccessTokenPayload, @Param('claimSlotId', ParseUUIDPipe) claimSlotId: string) {
    return this.imports.preview(ctx, user.sub, claimSlotId);
  }

  // Pasul 2: „Adauga” — piesele bifate intra in proiect (creat la primul import). Idempotency-Key (invarianta 3.2);
  // amprentele din pasul 1 trebuie sa fie inca cele ale cererii, altfel 409 QUOTING_IMPORT_SOURCE_CHANGED.
  @Post('claims/:claimSlotId/import')
  @QuotingAccess('WRITE')
  @QuotingMemberThrottle(quotingPricingLimit, QUOTING_PRICING_BUCKET)
  @Audit('QUOTING_REQUEST_IMPORTED', 'quoting_project')
  @Idempotent({ transactional: true })
  @UseInterceptors(IdempotencyInterceptor)
  importPieces(
    @CurrentCompany() ctx: CompanyContext,
    @CurrentUser() user: AccessTokenPayload,
    @Param('claimSlotId', ParseUUIDPipe) claimSlotId: string,
    @Body() body: Record<string, unknown>,
  ) {
    return this.imports.import(ctx, user.sub, claimSlotId, body);
  }

  // „Trimite în Ofertare” din Studio 3D: camerele desenate de firma devin un proiect nou (corpul = datele Studio, aceeasi schema
  // si aceleasi limite ca ciornele din cont). Citeste catalogul firmei si mapeaza piesele: acelasi contor ca /calculate.
  @Post('projects/from-studio')
  @QuotingAccess('WRITE')
  @QuotingMemberThrottle(quotingPricingLimit, QUOTING_PRICING_BUCKET)
  @Audit('QUOTING_PROJECT_CREATED', 'quoting_project')
  @Idempotent({ transactional: true })
  @UseInterceptors(IdempotencyInterceptor)
  createFromStudio(@CurrentCompany() ctx: CompanyContext, @CurrentUser() user: AccessTokenPayload, @Body() body: Record<string, unknown>) {
    return this.imports.createFromStudio(ctx, user.sub, body);
  }

  // Anularea unui import: pleaca doar corpurile care poarta inca lotul.
  @Post('projects/:id/import/:batchId/undo')
  @QuotingAccess('WRITE')
  @QuotingMemberThrottle(quotingDraftSaveLimit)
  @Audit('QUOTING_IMPORT_UNDONE', 'quoting_project')
  undoImport(@CurrentCompany() ctx: CompanyContext, @Param('id', ParseUUIDPipe) id: string, @Param('batchId', ParseUUIDPipe) batchId: string) {
    return this.imports.undo(ctx, id, batchId);
  }

  // Starea pieselor importate fata de cererea de acum (semnul „s-a schimbat in cerere”); si in doar citire.
  @Get('projects/:id/request-sources')
  @QuotingAccess('READ')
  @QuotingMemberThrottle(quotingProjectReadLimit)
  requestSources(@CurrentCompany() ctx: CompanyContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.imports.requestSources(ctx, id);
  }
}
