import { Module } from '@nestjs/common';
import { CatalogImportService } from './catalog-import.service';
import { SupplierCatalogController } from './supplier-catalog.controller';
import { SupplierCatalogService } from './supplier-catalog.service';

// OR-3: catalogul comun (Admin) + drumul unic de import al preturilor (folosit si de catalogul firmei).
@Module({
  controllers: [SupplierCatalogController],
  providers: [SupplierCatalogService, CatalogImportService],
  exports: [CatalogImportService],
})
export class SupplierCatalogModule {}
