import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { EntitlementsModule } from '../entitlements/entitlements.module';
import { UploadsModule } from '../uploads/uploads.module';
import { AdminBrandedFormController, BrandedFormPublicController, CompanyBrandedFormController } from './branded-forms.controller';
import { BrandedFormsService } from './branded-forms.service';

// PL-3 (D-OR-36): formularul de cerere cu brandul firmei (pagina /f/<slug>, setarile firmei si ale adminului)
@Module({
  imports: [AuthModule, UploadsModule, EntitlementsModule],
  controllers: [BrandedFormPublicController, CompanyBrandedFormController, AdminBrandedFormController],
  providers: [BrandedFormsService],
  exports: [BrandedFormsService],
})
export class BrandedFormsModule {}
