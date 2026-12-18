import { applyDecorators, Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Post, Put, UseGuards } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { UserRole } from '@prisma/client';
import { CurrentCompany } from '../../common/company-context/current-company.decorator';
import type { CompanyContext } from '../../common/company-context/company-context';
import { CompanyApprovedGuard } from '../../common/guards/company-approved.guard';
import { CompanyPermissionGuard, RequireCompanyPermission } from '../../common/guards/company-permission.guard';
import { AccessTokenPayload } from '../auth/auth.constants';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { Roles } from '../auth/decorators/roles.decorator';
import { PlanFeatureGuard, RequirePlanFeature } from '../entitlements/plan-feature.guard';
import { CompanySitePhotosService } from './company-site-photos.service';
import { CompanySitePhotoAddDto, CompanySiteSourceDto } from './dto/company-site-photos.dto';

// firma aprobata + dreptul de a edita profilul + functia de plan
const ManagerWithPlan = () =>
  applyDecorators(
    UseGuards(CompanyApprovedGuard, CompanyPermissionGuard, PlanFeatureGuard),
    RequireCompanyPermission('COMPANY_PROFILE_EDIT'),
    RequirePlanFeature('PORTFOLIO_INSPIRATION'),
  );

// D-E15-3: pozele de pe site-ul firmei. Citirea si retragerea acordului isi verifica rolul in firma in serviciu
// (merg si fara plan sau cu firma suspendata).
@Controller('companies/me/site-photos')
@Roles(UserRole.COMPANY_USER)
export class CompanySitePhotosController {
  constructor(private readonly service: CompanySitePhotosService) {}

  @Get()
  get(@CurrentUser() user: AccessTokenPayload) {
    return this.service.getForUser(user.sub);
  }

  @Delete('consent')
  withdraw(@CurrentUser() user: AccessTokenPayload) {
    return this.service.withdrawConsent(user.sub);
  }

  // fiecare adresa noua porneste o citire in afara: putine pe ora
  @Put('source')
  @Throttle({ default: { limit: 5, ttl: 60 * 60_000 } })
  @ManagerWithPlan()
  save(@CurrentCompany() ctx: CompanyContext, @CurrentUser() user: AccessTokenPayload, @Body() dto: CompanySiteSourceDto) {
    return this.service.saveSource(ctx.companyId, user.sub, dto);
  }

  @Post('search')
  @HttpCode(200)
  @ManagerWithPlan()
  search(@CurrentCompany() ctx: CompanyContext) {
    return this.service.requestSearch(ctx.companyId);
  }

  @Post(':photoId/portfolio')
  @HttpCode(200)
  @ManagerWithPlan()
  add(@CurrentCompany() ctx: CompanyContext, @Param('photoId', ParseUUIDPipe) photoId: string, @Body() dto: CompanySitePhotoAddDto) {
    return this.service.addToPortfolio(ctx.companyId, photoId, dto.title);
  }

  @Delete(':photoId')
  @ManagerWithPlan()
  dismiss(@CurrentCompany() ctx: CompanyContext, @Param('photoId', ParseUUIDPipe) photoId: string) {
    return this.service.dismiss(ctx.companyId, photoId);
  }
}

@Controller('admin/companies/:companyId/site')
@Roles(UserRole.ADMIN)
export class AdminCompanySiteController {
  constructor(private readonly service: CompanySitePhotosService) {}

  @Get()
  get(@Param('companyId', ParseUUIDPipe) companyId: string) {
    return this.service.adminGet(companyId);
  }
}
