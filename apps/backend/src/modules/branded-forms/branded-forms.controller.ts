import { BadRequestException, Body, Controller, Delete, Get, Param, ParseUUIDPipe, Patch, Post, Put, UseGuards, UseInterceptors } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { UserRole } from '@prisma/client';
import { ERROR_CODES, brandedFormSettingsSchema, adminBrandedFormSchema, BRANDED_FORM_SLUG_MAX } from '@marketplace/shared';
import type { z } from 'zod';
import { AccessTokenPayload } from '../auth/auth.constants';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { Public } from '../auth/decorators/public.decorator';
import { Roles } from '../auth/decorators/roles.decorator';
import { OptionalJwtAuthGuard } from '../auth/guards/optional-jwt-auth.guard';
import { Audit } from '../audit/audit.decorator';
import { AuditInterceptor } from '../audit/audit.interceptor';
import { CompanyApprovedGuard } from '../../common/guards/company-approved.guard';
import { CompanyPermissionGuard, RequireCompanyPermission } from '../../common/guards/company-permission.guard';
import { CurrentCompany } from '../../common/company-context/current-company.decorator';
import type { CompanyContext } from '../../common/company-context/company-context';
import { PlanFeatureGuard, RequirePlanFeature } from '../entitlements/plan-feature.guard';
import { PresignAttachmentDto } from '../requests/dto/request.dto';
import { AdminBrandedFormDto, BrandedFormSettingsDto } from './dto/branded-form.dto';
import { BrandedFormsService } from './branded-forms.service';

// DTO-ul a validat deja formatul; zod normalizeaza (litere mici, spatii, text gol → null)
function normalize<T extends z.ZodTypeAny>(schema: T, dto: unknown): z.infer<T> {
  const parsed = schema.safeParse(dto);
  if (!parsed.success) throw new BadRequestException({ code: ERROR_CODES.VALIDATION_ERROR, message: 'Invalid branded form settings' });
  return parsed.data;
}

// PL-3 (D-OR-36): pagina publica /f/<slug>. Acelasi raspuns pentru slug necunoscut, oprit sau fara plan.
@Controller('branded-forms')
@UseGuards(OptionalJwtAuthGuard)
export class BrandedFormPublicController {
  constructor(private readonly forms: BrandedFormsService) {}

  @Public()
  @Get(':slug')
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  bySlug(@Param('slug') slug: string) {
    if (typeof slug !== 'string' || slug.length > BRANDED_FORM_SLUG_MAX) return { available: false };
    return this.forms.publicBySlug(slug);
  }
}

// Firma: orice membru vede randul; proprietarul / cine editeaza profilul schimba culoarea, textele si logo-ul,
// doar cu planul care include formularul si dupa ce adminul l-a pornit.
@Controller('companies/me/branded-form')
@Roles(UserRole.COMPANY_USER)
@UseGuards(CompanyApprovedGuard, CompanyPermissionGuard, PlanFeatureGuard)
@UseInterceptors(AuditInterceptor)
export class CompanyBrandedFormController {
  constructor(private readonly forms: BrandedFormsService) {}

  @Get()
  async get(@CurrentCompany() ctx: CompanyContext) {
    return { form: await this.forms.getForCompany(ctx.companyId) };
  }

  @Patch()
  @RequireCompanyPermission('COMPANY_PROFILE_EDIT')
  @RequirePlanFeature('BRANDED_REQUEST_FORM')
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  @Audit('BRANDED_FORM_UPDATED', 'company_branded_form')
  update(@CurrentCompany() ctx: CompanyContext, @CurrentUser() user: AccessTokenPayload, @Body() dto: BrandedFormSettingsDto) {
    return this.forms.updateByCompany(ctx.companyId, user.sub, normalize(brandedFormSettingsSchema, dto));
  }

  @Post('logo')
  @RequireCompanyPermission('COMPANY_PROFILE_EDIT')
  @RequirePlanFeature('BRANDED_REQUEST_FORM')
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  presignLogo(@CurrentCompany() ctx: CompanyContext, @Body() dto: PresignAttachmentDto) {
    return this.forms.presignLogo(ctx.companyId, { filename: dto.filename, mimeType: dto.mimeType, sizeBytes: dto.sizeBytes }, 'COMPANY');
  }

  @Post('logo/:attachmentId/confirm')
  @RequireCompanyPermission('COMPANY_PROFILE_EDIT')
  @RequirePlanFeature('BRANDED_REQUEST_FORM')
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @Audit('BRANDED_FORM_LOGO_UPDATED', 'attachment')
  confirmLogo(@CurrentCompany() ctx: CompanyContext, @Param('attachmentId', ParseUUIDPipe) attachmentId: string) {
    return this.forms.confirmLogo(ctx.companyId, attachmentId, 'COMPANY');
  }

  @Delete('logo')
  @RequireCompanyPermission('COMPANY_PROFILE_EDIT')
  @RequirePlanFeature('BRANDED_REQUEST_FORM')
  @Audit('BRANDED_FORM_LOGO_REMOVED', 'attachment')
  removeLogo(@CurrentCompany() ctx: CompanyContext) {
    return this.forms.removeLogo(ctx.companyId, 'COMPANY');
  }
}

// Adminul: comutatorul, slug-ul si aceleasi setari (PO pregateste versiuni dupa site-ul firmei), si inainte de pornire.
@Controller('admin/companies/:companyId/branded-form')
@Roles(UserRole.ADMIN)
@UseInterceptors(AuditInterceptor)
export class AdminBrandedFormController {
  constructor(private readonly forms: BrandedFormsService) {}

  @Get()
  get(@Param('companyId', ParseUUIDPipe) companyId: string) {
    return this.forms.getForAdmin(companyId);
  }

  @Put()
  @Audit('BRANDED_FORM_ADMIN_UPDATED', 'company_branded_form')
  upsert(
    @Param('companyId', ParseUUIDPipe) companyId: string,
    @CurrentUser() user: AccessTokenPayload,
    @Body() dto: AdminBrandedFormDto,
  ) {
    return this.forms.upsertByAdmin(companyId, user.sub, normalize(adminBrandedFormSchema, dto));
  }

  @Post('logo')
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  presignLogo(@Param('companyId', ParseUUIDPipe) companyId: string, @Body() dto: PresignAttachmentDto) {
    return this.forms.presignLogo(companyId, { filename: dto.filename, mimeType: dto.mimeType, sizeBytes: dto.sizeBytes }, 'ADMIN');
  }

  @Post('logo/:attachmentId/confirm')
  @Audit('BRANDED_FORM_LOGO_UPDATED', 'attachment')
  confirmLogo(@Param('companyId', ParseUUIDPipe) companyId: string, @Param('attachmentId', ParseUUIDPipe) attachmentId: string) {
    return this.forms.confirmLogo(companyId, attachmentId, 'ADMIN');
  }

  @Delete('logo')
  @Audit('BRANDED_FORM_LOGO_REMOVED', 'attachment')
  removeLogo(@Param('companyId', ParseUUIDPipe) companyId: string) {
    return this.forms.removeLogo(companyId, 'ADMIN');
  }
}
