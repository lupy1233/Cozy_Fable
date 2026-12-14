import { Body, Controller, Delete, Get, Param, ParseUUIDPipe, Post, UseGuards, UseInterceptors } from '@nestjs/common';
import { UserRole } from '@prisma/client';
import { CompanyApprovedGuard } from '../../../common/guards/company-approved.guard';
import { CompanyPermissionGuard, RequireCompanyPermission } from '../../../common/guards/company-permission.guard';
import { NoStoreInterceptor } from '../../../common/http/no-store.interceptor';
import { CurrentCompany } from '../../../common/company-context/current-company.decorator';
import type { CompanyContext } from '../../../common/company-context/company-context';
import { Idempotent } from '../../../common/idempotency/idempotent.decorator';
import { IdempotencyInterceptor } from '../../../common/idempotency/idempotency.interceptor';
import { Audit } from '../../audit/audit.decorator';
import { AuditInterceptor } from '../../audit/audit.interceptor';
import type { AccessTokenPayload } from '../../auth/auth.constants';
import { CurrentUser } from '../../auth/decorators/current-user.decorator';
import { Roles } from '../../auth/decorators/roles.decorator';
import { QuotingAccess, QuotingAccessGuard } from '../quoting-access.guard';
import { QUOTING_AI_BUCKET, QUOTING_AI_CHAT_BUCKET, QuotingMemberThrottle, quotingAiChatLimit, quotingAiReadLimit, quotingDocumentsLimit, quotingDraftSaveLimit, quotingProjectReadLimit } from '../quoting-throttle';
import { QuotingAiService } from './quoting-ai.service';
import { QuotingChat3dService } from './quoting-chat3d.service';

// OR-5 (D-OR-8, D-OR-13) — citirea schitei firmei si propunerea de corpuri din cererea preluata, cu Claude.
// Aceleasi garzi ca restul uneltei: firma aprobata → plan cu QUOTING_TOOL → QUOTING_USE; limita lunara AI_SKETCH_READS in
// serviciu (consum atomic, restituire la esecul furnizorului). Citirile nu pastreaza raspunsul nici in idempotency_keys
// (keepResponse: false): o reluare cu aceeasi cheie primeste 409, interfata trimite o cheie noua la fiecare incercare.
// Lista rutelor: test/quoting-ai-routes.ts.
@Controller('quoting')
@Roles(UserRole.COMPANY_USER)
@UseGuards(CompanyApprovedGuard, QuotingAccessGuard, CompanyPermissionGuard)
@RequireCompanyPermission('QUOTING_USE')
@UseInterceptors(NoStoreInterceptor, AuditInterceptor)
export class QuotingAiController {
  constructor(
    private readonly ai: QuotingAiService,
    private readonly chat: QuotingChat3dService,
  ) {}

  // Contorul lunii (citiri folosite / limita planului), daca cheia e pusa si daca pozele clientului pot pleca la AI.
  @Get('ai/usage')
  @QuotingAccess('READ')
  @QuotingMemberThrottle(quotingProjectReadLimit)
  usage(@CurrentCompany() ctx: CompanyContext) {
    return this.ai.usage(ctx);
  }

  @Get('projects/:id/sketches')
  @QuotingAccess('READ')
  @QuotingMemberThrottle(quotingProjectReadLimit)
  listSketches(@CurrentCompany() ctx: CompanyContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.ai.listSketches(ctx, id);
  }

  // Incarcarea schitei: presign → PUT direct in storage → confirm → scanare (invarianta 3.4); numarata cu documentele (50).
  @Post('projects/:id/sketches/presign')
  @QuotingAccess('WRITE')
  @QuotingMemberThrottle(quotingDocumentsLimit)
  presignSketch(@CurrentCompany() ctx: CompanyContext, @Param('id', ParseUUIDPipe) id: string, @Body() body: Record<string, unknown>) {
    return this.ai.presignSketch(ctx, id, body);
  }

  @Post('projects/:id/sketches/:attachmentId/confirm')
  @QuotingAccess('WRITE')
  @QuotingMemberThrottle(quotingDocumentsLimit)
  confirmSketch(@CurrentCompany() ctx: CompanyContext, @Param('id', ParseUUIDPipe) id: string, @Param('attachmentId', ParseUUIDPipe) attachmentId: string) {
    return this.ai.confirmSketch(ctx, id, attachmentId);
  }

  @Delete('projects/:id/sketches/:attachmentId')
  @QuotingAccess('WRITE')
  @QuotingMemberThrottle(quotingDraftSaveLimit)
  @Audit('QUOTING_SKETCH_DELETED', 'attachment')
  deleteSketch(@CurrentCompany() ctx: CompanyContext, @Param('id', ParseUUIDPipe) id: string, @Param('attachmentId', ParseUUIDPipe) attachmentId: string) {
    return this.ai.deleteSketch(ctx, id, attachmentId);
  }

  // Citirea schitei: o citire din limita lunara; raspunsul = propunerea semnata (nu se scrie nimic in proiect).
  @Post('ai/sketch-reads')
  @QuotingAccess('WRITE')
  @QuotingMemberThrottle(quotingAiReadLimit, QUOTING_AI_BUCKET)
  @Audit('QUOTING_AI_SKETCH_READ', 'ai_usage_event')
  @Idempotent({ keepResponse: false })
  @UseInterceptors(IdempotencyInterceptor)
  readSketch(@CurrentCompany() ctx: CompanyContext, @CurrentUser() user: AccessTokenPayload, @Body() body: Record<string, unknown>) {
    return this.ai.readSketch(ctx, user.sub, body).then((p) => ({ id: p.readId, ...p }));
  }

  // Propunerea din cererea preluata (bucatariile si camerele fara piese 3D): o citire din limita lunara.
  @Post('ai/request-proposals')
  @QuotingAccess('WRITE')
  @QuotingMemberThrottle(quotingAiReadLimit, QUOTING_AI_BUCKET)
  @Audit('QUOTING_AI_REQUEST_PROPOSAL', 'ai_usage_event')
  @Idempotent({ keepResponse: false })
  @UseInterceptors(IdempotencyInterceptor)
  proposeFromRequest(@CurrentCompany() ctx: CompanyContext, @CurrentUser() user: AccessTokenPayload, @Body() body: Record<string, unknown>) {
    return this.ai.proposeFromRequest(ctx, user.sub, body).then((p) => ({ id: p.readId, ...p }));
  }

  // „Adauga”: corpurile bifate din propunere intra in proiect (lot anulabil, ca importul OR-5a). Nu consuma din limita.
  @Post('ai/imports')
  @QuotingAccess('WRITE')
  @QuotingMemberThrottle(quotingDraftSaveLimit)
  @Audit('QUOTING_AI_PROPOSAL_IMPORTED', 'quoting_project')
  @Idempotent({ transactional: true })
  @UseInterceptors(IdempotencyInterceptor)
  importProposal(@CurrentCompany() ctx: CompanyContext, @CurrentUser() user: AccessTokenPayload, @Body() body: Record<string, unknown>) {
    return this.ai.importProposal(ctx, user.sub, body);
  }

  // OR-7c: contorul lunii pentru chatul AI pe 3D (AI_3D_CHAT, separat de citirile de schite) si daca cheia e pusa.
  @Get('ai/chat3d/usage')
  @QuotingAccess('READ')
  @QuotingMemberThrottle(quotingProjectReadLimit)
  chat3dUsage(@CurrentCompany() ctx: CompanyContext) {
    return this.chat.usage(ctx);
  }

  // OR-7c: un mesaj al chatului AI pe 3D = un raspuns AI din limita lunara AI_3D_CHAT. Raspunsul = ciorna cu operatiile
  // aplicate de server (nesalvata: interfata o pune printr-o editare, deci se poate anula) sau refuzul, cu motivul.
  // Ca la citiri: raspunsul nu se pastreaza in idempotency_keys (o reluare cu aceeasi cheie primeste 409).
  @Post('projects/:id/ai/chat3d')
  @QuotingAccess('WRITE')
  @QuotingMemberThrottle(quotingAiChatLimit, QUOTING_AI_CHAT_BUCKET)
  @Audit('QUOTING_AI_CHAT3D_MESSAGE', 'ai_usage_event')
  @Idempotent({ keepResponse: false })
  @UseInterceptors(IdempotencyInterceptor)
  chat3d(@CurrentCompany() ctx: CompanyContext, @CurrentUser() user: AccessTokenPayload, @Param('id', ParseUUIDPipe) id: string, @Body() body: Record<string, unknown>) {
    return this.chat.send(ctx, user.sub, id, body);
  }
}
