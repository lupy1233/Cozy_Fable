import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post, Put, Query, UseInterceptors } from '@nestjs/common';
import { UserRole } from '@prisma/client';
import { Audit } from '../audit/audit.decorator';
import { AuditInterceptor } from '../audit/audit.interceptor';
import type { AccessTokenPayload } from '../auth/auth.constants';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { Roles } from '../auth/decorators/roles.decorator';
import { CatalogImportService } from './catalog-import.service';
import { CsvImportDto } from './dto/csv-import.dto';
import { SupplierCatalogService } from './supplier-catalog.service';

// OR-3 — catalogul comun in Admin (docs/19 §2.3, D-OR-10): lista, editare, roluri, retetele platformei,
// import / export CSV cu previzualizare. @Audit pe orice schimbare de pret.
@Controller('admin/supplier-catalog')
@Roles(UserRole.ADMIN)
@UseInterceptors(AuditInterceptor)
export class SupplierCatalogController {
  constructor(
    private readonly catalog: SupplierCatalogService,
    private readonly imports: CatalogImportService,
  ) {}

  @Get('items')
  list(@Query() q: Record<string, string>) {
    return this.catalog.list({ search: q.search, group: q.group, status: q.status, page: Number(q.page) || 1, pageSize: Number(q.pageSize) || 50, staleDays: Number(q.staleDays) || undefined });
  }

  @Post('items')
  @Audit('SUPPLIER_CATALOG_ITEM_CREATED', 'supplier_catalog_item')
  create(@CurrentUser() user: AccessTokenPayload, @Body() body: Record<string, unknown>) {
    return this.catalog.create(user.sub, body);
  }

  @Patch('items/:id')
  @Audit('SUPPLIER_CATALOG_ITEM_UPDATED', 'supplier_catalog_item')
  update(@CurrentUser() user: AccessTokenPayload, @Param('id', ParseUUIDPipe) id: string, @Body() body: Record<string, unknown>) {
    return this.catalog.update(user.sub, id, body);
  }

  @Post('items/:id/checked')
  @Audit('SUPPLIER_CATALOG_PRICE_CHECKED', 'supplier_catalog_item')
  markChecked(@Param('id', ParseUUIDPipe) id: string) {
    return this.catalog.markChecked(id);
  }

  @Get('roles')
  roles() {
    return this.catalog.roles();
  }

  @Patch('roles/:id')
  renameRole(@Param('id') id: string, @Body() body: Record<string, unknown>) {
    return this.catalog.renameRole(id, body);
  }

  @Get('recipes')
  recipes() {
    return this.catalog.recipes();
  }

  @Put('recipes')
  @Audit('SUPPLIER_CATALOG_RECIPE_UPDATED', 'quantity_recipe')
  upsertRecipe(@Body() body: Record<string, unknown>) {
    return this.catalog.upsertRecipe(body);
  }

  @Get('export')
  async exportCsv() {
    return { fileName: 'catalog-comun.csv', contentType: 'text/csv', content: await this.imports.exportCsv({ kind: 'PLATFORM' }) };
  }

  @Get('imports')
  listImports() {
    return this.imports.listBatches({ kind: 'PLATFORM' });
  }

  @Get('imports/:id')
  getImport(@Param('id', ParseUUIDPipe) id: string) {
    return this.imports.getBatch({ kind: 'PLATFORM' }, id);
  }

  @Post('imports')
  previewImport(@CurrentUser() user: AccessTokenPayload, @Body() dto: CsvImportDto) {
    return this.imports.preview({ kind: 'PLATFORM' }, user.sub, dto.csv, dto.fileName ?? null);
  }

  @Post('imports/:id/apply')
  @Audit('SUPPLIER_CATALOG_IMPORT_APPLIED', 'catalog_import_batch')
  applyImport(@CurrentUser() user: AccessTokenPayload, @Param('id', ParseUUIDPipe) id: string) {
    return this.imports.apply({ kind: 'PLATFORM' }, user.sub, id);
  }

  @Post('imports/:id/discard')
  discardImport(@Param('id', ParseUUIDPipe) id: string) {
    return this.imports.discard({ kind: 'PLATFORM' }, id);
  }
}
