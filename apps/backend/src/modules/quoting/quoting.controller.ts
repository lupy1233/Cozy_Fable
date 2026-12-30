import { Body, Controller, Delete, Get, Headers, Param, ParseIntPipe, ParseUUIDPipe, Patch, Post, Put, Query, UseGuards, UseInterceptors } from '@nestjs/common';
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
import { CatalogImportService } from '../supplier-catalog/catalog-import.service';
import { CsvImportDto } from '../supplier-catalog/dto/csv-import.dto';
import { QuotingAccess, QuotingAccessGuard } from './quoting-access.guard';
import { QuotingCatalogService } from './quoting-catalog.service';
import { QuotingProjectsService } from './quoting-projects.service';
import { QUOTING_PRICING_BUCKET, QuotingMemberThrottle, quotingDraftSaveLimit, quotingPricingLimit, quotingProjectReadLimit } from './quoting-throttle';

const recipeSetOf = (v?: string) => (v === 'v1' ? 'v1' : 'v2');

// OR-3 runde 3–4: calculul este sincron (bucla de evenimente); la limita de piese un calcul obisnuit dureaza ~0,6–0,7 s.
// Calculul in worker thread, cu timp maxim pe cerere, e conditie inainte de productie (docs/19, Probleme cunoscute dupa OR-3).
// Limitele: pe membru (cheie pe id-ul utilizatorului) pe rutele chemate des de spatiul de lucru, cu un plafon pe IP
// (quoting-throttle.ts; OR-4 punctul 1, runda 2). Restul rutelor raman pe limita globala (100 / min pe IP).

// OR-3 — spatiul de lucru al firmei (docs/19 §5.1). Garzi, in ordine: firma aprobata → QuotingAccessGuard
// (D-OR-12: plan cu QUOTING_TOOL; expirat → doar rutele READ) → permisiunea din firma (D-OR-7).
// Implicit QUOTING_USE (toate rolurile); catalogul si regulile cer QUOTING_CATALOG_MANAGE / QUOTING_COSTS_VIEW.
// Raspunsurile pentru cine nu are QUOTING_COSTS_VIEW sunt construite pe liste de campuri permise (fara costuri).
@Controller('quoting')
@Roles(UserRole.COMPANY_USER)
@UseGuards(CompanyApprovedGuard, QuotingAccessGuard, CompanyPermissionGuard)
@RequireCompanyPermission('QUOTING_USE')
// OR-4: niciun raspuns /quoting nu ramane in cache-ul HTTP al browserului (costurile firmei)
@UseInterceptors(NoStoreInterceptor, AuditInterceptor)
export class QuotingController {
  constructor(
    private readonly projects: QuotingProjectsService,
    private readonly catalog: QuotingCatalogService,
    private readonly imports: CatalogImportService,
  ) {}

  /* ------------------------------ catalogul firmei ------------------------------ */
  @Get('catalog')
  @QuotingAccess('READ')
  resolvedCatalog(@CurrentCompany() ctx: CompanyContext, @Query('recipeSet') recipeSet?: string) {
    return this.catalog.resolvedCatalog(ctx, recipeSetOf(recipeSet));
  }

  // OR-4 2c — pagina catalogului: articolele firmei (bifate din catalogul comun si proprii, si cele oprite), rolurile cu
  // numele lor si articolul implicit al fiecaruia, pragul pretului vechi. Pretul de lista si pretul firmei doar pentru cine
  // vede costurile (D-OR-26); ceilalti vad catalogul fara niciun pret, doar citire.
  @Get('catalog/overview')
  @QuotingAccess('READ')
  catalogOverview(@CurrentCompany() ctx: CompanyContext) {
    return this.catalog.catalogOverview(ctx);
  }

  @Get('catalog/supplier')
  @QuotingAccess('READ')
  @RequireCompanyPermission('QUOTING_CATALOG_MANAGE')
  searchSupplier(@CurrentCompany() ctx: CompanyContext, @Query() q: Record<string, string>) {
    return this.catalog.searchSupplier({ search: q.search, group: q.group, page: Number(q.page) || 1, pageSize: Number(q.pageSize) || 50 }, ctx);
  }

  @Put('catalog/selections/:supplierItemId')
  @QuotingAccess('WRITE')
  @RequireCompanyPermission('QUOTING_CATALOG_MANAGE')
  @Audit('QUOTING_CATALOG_SELECTION_UPDATED', 'supplier_catalog_item')
  upsertSelection(@CurrentCompany() ctx: CompanyContext, @Param('supplierItemId', ParseUUIDPipe) supplierItemId: string, @Body() body: Record<string, unknown>) {
    return this.catalog.upsertSelection(ctx, supplierItemId, body);
  }

  @Post('catalog/items')
  @QuotingAccess('WRITE')
  @RequireCompanyPermission('QUOTING_CATALOG_MANAGE')
  @Audit('QUOTING_CATALOG_ITEM_CREATED', 'company_catalog_item')
  createItem(@CurrentCompany() ctx: CompanyContext, @Body() body: Record<string, unknown>) {
    return this.catalog.createItem(ctx, body);
  }

  @Patch('catalog/items/:id')
  @QuotingAccess('WRITE')
  @RequireCompanyPermission('QUOTING_CATALOG_MANAGE')
  @Audit('QUOTING_CATALOG_ITEM_UPDATED', 'company_catalog_item')
  updateItem(@CurrentCompany() ctx: CompanyContext, @Param('id', ParseUUIDPipe) id: string, @Body() body: Record<string, unknown>) {
    return this.catalog.updateItem(ctx, id, body);
  }

  @Post('catalog/items/:id/archive')
  @QuotingAccess('WRITE')
  @RequireCompanyPermission('QUOTING_CATALOG_MANAGE')
  archiveItem(@CurrentCompany() ctx: CompanyContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.catalog.archiveItem(ctx, id);
  }

  @Put('catalog/role-defaults/:roleCode')
  @QuotingAccess('WRITE')
  @RequireCompanyPermission('QUOTING_CATALOG_MANAGE')
  setRoleDefault(@CurrentCompany() ctx: CompanyContext, @Param('roleCode') roleCode: string, @Body() body: Record<string, unknown>) {
    return this.catalog.setRoleDefault(ctx, roleCode, body);
  }

  @Delete('catalog/role-defaults/:roleCode')
  @QuotingAccess('WRITE')
  @RequireCompanyPermission('QUOTING_CATALOG_MANAGE')
  clearRoleDefault(@CurrentCompany() ctx: CompanyContext, @Param('roleCode') roleCode: string) {
    return this.catalog.clearRoleDefault(ctx, roleCode);
  }

  @Get('catalog/recipes')
  @QuotingAccess('READ')
  recipes(@CurrentCompany() ctx: CompanyContext, @Query('recipeSet') recipeSet?: string) {
    return this.catalog.recipes(ctx, recipeSetOf(recipeSet));
  }

  @Put('catalog/recipes')
  @QuotingAccess('WRITE')
  @RequireCompanyPermission('QUOTING_CATALOG_MANAGE')
  upsertRecipe(@CurrentCompany() ctx: CompanyContext, @Body() body: Record<string, unknown>) {
    return this.catalog.upsertRecipe(ctx, body);
  }

  @Delete('catalog/recipes/:recipeSet/:code')
  @QuotingAccess('WRITE')
  @RequireCompanyPermission('QUOTING_CATALOG_MANAGE')
  removeRecipe(@CurrentCompany() ctx: CompanyContext, @Param('recipeSet') recipeSet: string, @Param('code') code: string) {
    return this.catalog.removeRecipeOverride(ctx, code, recipeSet);
  }

  @Get('catalog/export')
  @QuotingAccess('READ')
  @RequireCompanyPermission('QUOTING_CATALOG_MANAGE')
  async exportCatalog(@CurrentCompany() ctx: CompanyContext) {
    return { fileName: 'catalog-firma.csv', contentType: 'text/csv', content: await this.imports.exportCsv({ kind: 'COMPANY', companyId: ctx.companyId }) };
  }

  @Get('catalog/imports')
  @QuotingAccess('READ')
  @RequireCompanyPermission('QUOTING_CATALOG_MANAGE')
  listImports(@CurrentCompany() ctx: CompanyContext) {
    return this.imports.listBatches({ kind: 'COMPANY', companyId: ctx.companyId });
  }

  @Get('catalog/imports/:batchId')
  @QuotingAccess('READ')
  @RequireCompanyPermission('QUOTING_CATALOG_MANAGE')
  getImport(@CurrentCompany() ctx: CompanyContext, @Param('batchId', ParseUUIDPipe) batchId: string) {
    return this.imports.getBatch({ kind: 'COMPANY', companyId: ctx.companyId }, batchId);
  }

  @Post('catalog/imports')
  @QuotingAccess('WRITE')
  @RequireCompanyPermission('QUOTING_CATALOG_MANAGE')
  previewImport(@CurrentCompany() ctx: CompanyContext, @CurrentUser() user: AccessTokenPayload, @Body() dto: CsvImportDto) {
    return this.imports.preview({ kind: 'COMPANY', companyId: ctx.companyId }, user.sub, dto.csv, dto.fileName ?? null);
  }

  @Post('catalog/imports/:batchId/apply')
  @QuotingAccess('WRITE')
  @RequireCompanyPermission('QUOTING_CATALOG_MANAGE')
  @Audit('QUOTING_CATALOG_IMPORT_APPLIED', 'catalog_import_batch')
  applyImport(@CurrentCompany() ctx: CompanyContext, @CurrentUser() user: AccessTokenPayload, @Param('batchId', ParseUUIDPipe) batchId: string) {
    return this.imports.apply({ kind: 'COMPANY', companyId: ctx.companyId }, user.sub, batchId);
  }

  @Post('catalog/imports/:batchId/discard')
  @QuotingAccess('WRITE')
  @RequireCompanyPermission('QUOTING_CATALOG_MANAGE')
  discardImport(@CurrentCompany() ctx: CompanyContext, @Param('batchId', ParseUUIDPipe) batchId: string) {
    return this.imports.discard({ kind: 'COMPANY', companyId: ctx.companyId }, batchId);
  }

  /* ------------------------------ regulile firmei ------------------------------ */
  // regulile au adaosurile si tariful de manopera: doar cine vede costurile
  @Get('rules')
  @QuotingAccess('READ')
  @RequireCompanyPermission('QUOTING_COSTS_VIEW')
  rules(@CurrentCompany() ctx: CompanyContext) {
    return this.catalog.rules(ctx);
  }

  // blocare optimista pe amandoua scrierile: If-Match = `updatedAt` din GET, "none" cand era null (parseRulesIfMatch). Facultativa, cu o
  // exceptie: PUT cu sectiunea `production` peste reguli deja salvate, care fara antet primeste 409
  @Put('rules')
  @QuotingAccess('WRITE')
  @RequireCompanyPermission('QUOTING_CATALOG_MANAGE')
  @Audit('QUOTING_RULES_UPDATED', 'company_pricing_rules')
  async updateRules(
    @CurrentCompany() ctx: CompanyContext,
    @CurrentUser() user: AccessTokenPayload,
    @Headers('if-match') ifMatch: string | undefined,
    @Body() body: Record<string, unknown>,
  ) {
    const out = await this.catalog.updateRules(ctx, user.sub, body, ifMatch);
    return { id: ctx.companyId, ...out };
  }

  // docs/23 §11: ecranul intrebarilor — doar raspunsurile schimbate, imbinate peste cele salvate
  @Patch('rules/answers')
  @QuotingAccess('WRITE')
  @RequireCompanyPermission('QUOTING_CATALOG_MANAGE')
  @QuotingMemberThrottle(quotingDraftSaveLimit)
  @Audit('QUOTING_RULES_UPDATED', 'company_pricing_rules')
  async answerRules(
    @CurrentCompany() ctx: CompanyContext,
    @CurrentUser() user: AccessTokenPayload,
    @Headers('if-match') ifMatch: string | undefined,
    @Body() body: Record<string, unknown>,
  ) {
    const out = await this.catalog.answerRules(ctx, user.sub, body, ifMatch);
    return { id: ctx.companyId, ...out };
  }

  /* ------------------------------ sabloanele ------------------------------ */
  @Get('templates')
  @QuotingAccess('READ')
  templates(@CurrentCompany() ctx: CompanyContext) {
    return this.catalog.templates(ctx);
  }

  // OR-4 2c: sabloanele se creeaza, se editeaza si se sterg doar de cine administreaza catalogul (pagina sabloanelor si
  // „Salveaza camera ca sablon”); ceilalti le vad si le aplica
  @Post('templates')
  @QuotingAccess('WRITE')
  @RequireCompanyPermission('QUOTING_CATALOG_MANAGE')
  @Audit('QUOTING_TEMPLATE_CREATED', 'quoting_template')
  createTemplate(@CurrentCompany() ctx: CompanyContext, @CurrentUser() user: AccessTokenPayload, @Body() body: Record<string, unknown>) {
    return this.catalog.createTemplate(ctx, user.sub, body);
  }

  @Patch('templates/:id')
  @QuotingAccess('WRITE')
  @RequireCompanyPermission('QUOTING_CATALOG_MANAGE')
  @Audit('QUOTING_TEMPLATE_UPDATED', 'quoting_template')
  updateTemplate(@CurrentCompany() ctx: CompanyContext, @Param('id', ParseUUIDPipe) id: string, @Body() body: Record<string, unknown>) {
    return this.catalog.updateTemplate(ctx, id, body);
  }

  @Post('templates/:id/archive')
  @QuotingAccess('WRITE')
  @RequireCompanyPermission('QUOTING_CATALOG_MANAGE')
  @Audit('QUOTING_TEMPLATE_ARCHIVED', 'quoting_template')
  archiveTemplate(@CurrentCompany() ctx: CompanyContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.catalog.archiveTemplate(ctx, id);
  }

  /* ------------------------------ proiectele ------------------------------ */
  @Get('projects')
  @QuotingAccess('READ')
  listProjects(@CurrentCompany() ctx: CompanyContext, @Query() q: Record<string, string>) {
    return this.projects.list(ctx, { status: q.status, page: Number(q.page) || 1, pageSize: Number(q.pageSize) || 25 });
  }

  @Post('projects')
  @QuotingAccess('WRITE')
  @Audit('QUOTING_PROJECT_CREATED', 'quoting_project')
  createProject(@CurrentCompany() ctx: CompanyContext, @CurrentUser() user: AccessTokenPayload, @Body() body: Record<string, unknown>) {
    return this.projects.create(ctx, user.sub, body);
  }

  @Get('projects/:id')
  @QuotingAccess('READ')
  @QuotingMemberThrottle(quotingProjectReadLimit)
  getProject(@CurrentCompany() ctx: CompanyContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.projects.get(ctx, id);
  }

  // ciorna: blocare optimista cu If-Match = draftRevision (salvare automata din OR-4)
  @Put('projects/:id')
  @QuotingAccess('WRITE')
  @QuotingMemberThrottle(quotingDraftSaveLimit)
  updateProject(
    @CurrentCompany() ctx: CompanyContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Headers('if-match') ifMatch: string | undefined,
    @Body() body: Record<string, unknown>,
  ) {
    return this.projects.update(ctx, id, ifMatch, body);
  }

  @Delete('projects/:id')
  @QuotingAccess('WRITE')
  @Audit('QUOTING_PROJECT_DELETED', 'quoting_project')
  removeProject(@CurrentCompany() ctx: CompanyContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.projects.remove(ctx, id);
  }

  // POST care nu schimba nimic (corpul poate aduce o ciorna nesalvata): READ
  @Post('projects/:id/calculate')
  @QuotingAccess('READ')
  @QuotingMemberThrottle(quotingPricingLimit, QUOTING_PRICING_BUCKET)
  calculate(@CurrentCompany() ctx: CompanyContext, @Param('id', ParseUUIDPipe) id: string, @Body() body: Record<string, unknown>) {
    return this.projects.calculate(ctx, id, body);
  }

  // OR-4 etapa 2a, runda 1 — estimarea pe metru (docs/19 §10.4): ciorna estimarii calculata fara liniile extra si fara
  // ajustarile proiectului. WRITE: e un calcul nou, nu al ciornei salvate (D-OR-12: dupa expirare se calculeaza doar ciorna
  // salvata). Acelasi contor pe membru ca /calculate (QUOTING_PRICING_BUCKET); OR-8 o poate relua.
  @Post('projects/:id/estimate')
  @QuotingAccess('WRITE')
  @QuotingMemberThrottle(quotingPricingLimit, QUOTING_PRICING_BUCKET)
  estimate(@CurrentCompany() ctx: CompanyContext, @Param('id', ParseUUIDPipe) id: string, @Body() body: Record<string, unknown>) {
    return this.projects.estimate(ctx, id, body);
  }

  @Get('projects/:id/versions')
  @QuotingAccess('READ')
  listVersions(@CurrentCompany() ctx: CompanyContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.projects.listVersions(ctx, id);
  }

  // inghetarea unei versiuni: Idempotency-Key (invarianta 3.2), numerotare si scriere in aceeasi tranzactie
  @Post('projects/:id/versions')
  @QuotingAccess('WRITE')
  @QuotingMemberThrottle(quotingPricingLimit)
  @Audit('QUOTING_VERSION_CREATED', 'quoting_project_version')
  @Idempotent({ transactional: true })
  @UseInterceptors(IdempotencyInterceptor)
  freeze(@CurrentCompany() ctx: CompanyContext, @CurrentUser() user: AccessTokenPayload, @Param('id', ParseUUIDPipe) id: string) {
    return this.projects.freeze(ctx, user.sub, id);
  }

  @Get('projects/:id/versions/:versionNo')
  @QuotingAccess('READ')
  getVersion(@CurrentCompany() ctx: CompanyContext, @Param('id', ParseUUIDPipe) id: string, @Param('versionNo', ParseIntPipe) versionNo: number) {
    return this.projects.getVersion(ctx, id, versionNo);
  }

  // D-OR-12: exportul ramane disponibil si dupa expirarea abonamentului
  @Get('projects/:id/export')
  @QuotingAccess('READ')
  exportProject(@CurrentCompany() ctx: CompanyContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.projects.exportProject(ctx, id);
  }

  /* ------------------------------ consumul ------------------------------ */
  @Get('usage')
  @QuotingAccess('READ')
  usage(@CurrentCompany() ctx: CompanyContext) {
    return this.catalog.usage(ctx);
  }
}
