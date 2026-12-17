import { Body, Controller, Delete, Get, Param, ParseIntPipe, ParseUUIDPipe, Post, UseGuards, UseInterceptors } from '@nestjs/common';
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
import { QuotingAccess, QuotingAccessGuard } from '../quoting-access.guard';
import { QuotingMemberThrottle, quotingDocumentsLimit, quotingProjectReadLimit } from '../quoting-throttle';
import { QuotingDocumentsService } from './quoting-documents.service';

// OR-4 2b — documentele uneltei (docs/19 §5.1). Aceleasi garzi ca QuotingController: firma aprobata → modul uneltei
// (D-OR-12 / D-OR-16) → permisiunea din firma. Generarea e READ (D-OR-27): merge si in doar citire, pentru ca pleaca dintr-o
// versiune deja inghetata; stergerea e WRITE, ca stergerea proiectului. Necesarul cu preturi cere QUOTING_COSTS_VIEW in
// serviciu (felul e in corpul cererii, nu in ruta). Raspunsurile au adrese presemnate, niciodata fisierul.
@Controller('quoting')
@Roles(UserRole.COMPANY_USER)
@UseGuards(CompanyApprovedGuard, QuotingAccessGuard, CompanyPermissionGuard)
@RequireCompanyPermission('QUOTING_USE')
@UseInterceptors(NoStoreInterceptor, AuditInterceptor)
export class QuotingDocumentsController {
  constructor(private readonly documents: QuotingDocumentsService) {}

  // antetul firmei pentru documente si pentru modul de prezentare (fara costuri)
  @Get('document-header')
  @QuotingAccess('READ')
  documentHeader(@CurrentCompany() ctx: CompanyContext) {
    return this.documents.header(ctx);
  }

  @Get('projects/:id/documents')
  @QuotingAccess('READ')
  listDocuments(@CurrentCompany() ctx: CompanyContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.documents.list(ctx, id);
  }

  @Post('projects/:id/versions/:versionNo/documents')
  @QuotingAccess('READ')
  @QuotingMemberThrottle(quotingDocumentsLimit)
  @Audit('QUOTING_DOCUMENT_GENERATED', 'quoting_document')
  generateDocument(
    @CurrentCompany() ctx: CompanyContext,
    @CurrentUser() user: AccessTokenPayload,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('versionNo', ParseIntPipe) versionNo: number,
    @Body() body: Record<string, unknown>,
  ) {
    return this.documents.generate(ctx, user.sub, id, versionNo, body);
  }

  // adresa presemnata (5 min) pentru un document existent
  @Get('projects/:id/documents/:documentId/download')
  @QuotingAccess('READ')
  @QuotingMemberThrottle(quotingProjectReadLimit)
  downloadDocument(@CurrentCompany() ctx: CompanyContext, @Param('id', ParseUUIDPipe) id: string, @Param('documentId', ParseUUIDPipe) documentId: string) {
    return this.documents.download(ctx, id, documentId);
  }

  @Delete('projects/:id/documents/:documentId')
  @QuotingAccess('WRITE')
  @Audit('QUOTING_DOCUMENT_DELETED', 'quoting_document')
  removeDocument(@CurrentCompany() ctx: CompanyContext, @Param('id', ParseUUIDPipe) id: string, @Param('documentId', ParseUUIDPipe) documentId: string) {
    return this.documents.remove(ctx, id, documentId);
  }
}
