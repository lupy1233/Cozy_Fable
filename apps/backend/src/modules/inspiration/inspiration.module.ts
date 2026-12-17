import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { UploadsModule } from '../uploads/uploads.module';
import { EntitlementsModule } from '../entitlements/entitlements.module';
import { CompanyInspirationService } from './company-inspiration.service';
import { InspirationBoardsService } from './boards.service';
import {
  CompanyInspirationController,
  InspirationAdminController,
  InspirationBoardsController,
  InspirationController,
} from './inspiration.controller';
import { InspirationService } from './inspiration.service';

// Galeria de inspiratie (F6, item 3) + colectiile de salvari (item 8):
// CRUD admin, listare publica cu filtre, boards per utilizator.
@Module({
  imports: [AuthModule, UploadsModule, EntitlementsModule],
  controllers: [InspirationController, InspirationBoardsController, InspirationAdminController, CompanyInspirationController],
  providers: [InspirationService, InspirationBoardsService, CompanyInspirationService],
  exports: [InspirationService],
})
export class InspirationModule {}
