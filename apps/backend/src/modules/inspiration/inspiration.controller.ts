import { Body, Controller, Delete, Get, Param, ParseUUIDPipe, Patch, Post, Query, UseGuards, UseInterceptors } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { UserRole } from '@prisma/client';
import { AccessTokenPayload } from '../auth/auth.constants';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { OptionalJwtAuthGuard } from '../auth/guards/optional-jwt-auth.guard';
import { Public } from '../auth/decorators/public.decorator';
import { Roles } from '../auth/decorators/roles.decorator';
import { Audit } from '../audit/audit.decorator';
import { AuditInterceptor } from '../audit/audit.interceptor';
import {
  BoardItemDto,
  BoardItemMetaDto,
  BoardMoveDto,
  BoardNameDto,
  CompanyInspirationSubmitDto,
  CompanyInspirationUpdateDto,
  ConfirmInspirationImageDto,
  CreateInspirationPhotoDto,
  ListInspirationQueryDto,
  PresignInspirationImageDto,
  RejectInspirationPhotoDto,
  ReviewInspirationPhotoDto,
  UpdateInspirationPhotoDto,
} from './dto/inspiration.dto';
import { CompanyApprovedGuard } from '../../common/guards/company-approved.guard';
import { CompanyPermissionGuard, RequireCompanyPermission } from '../../common/guards/company-permission.guard';
import { CurrentCompany } from '../../common/company-context/current-company.decorator';
import type { CompanyContext } from '../../common/company-context/company-context';
import { PlanFeatureGuard, RequirePlanFeature } from '../entitlements/plan-feature.guard';
import { CompanyInspirationService } from './company-inspiration.service';
import { InspirationBoardsService } from './boards.service';
import { InspirationService } from './inspiration.service';

// Galeria publica: oricine (inclusiv anonim) vede pozele publicate.
@Controller('inspiration')
@UseGuards(OptionalJwtAuthGuard)
export class InspirationController {
  constructor(private readonly inspiration: InspirationService) {}

  @Public()
  @Get()
  list(@Query() query: ListInspirationQueryDto) {
    return this.inspiration.listPublic(query);
  }
}

// Colectiile de salvari ale utilizatorului (item 8) — orice cont autentificat
// (guard-ul global JwtAuthGuard se aplica implicit, fara @Public).
@Controller('inspiration/boards')
export class InspirationBoardsController {
  constructor(private readonly boards: InspirationBoardsService) {}

  @Get()
  list(@CurrentUser() user: AccessTokenPayload) {
    return this.boards.list(user.sub);
  }

  // starea "Salvat" a pin-urilor din galerie (toate salvarile utilizatorului)
  @Get('saved')
  saved(@CurrentUser() user: AccessTokenPayload) {
    return this.boards.savedRefs(user.sub);
  }

  @Get(':id')
  detail(@CurrentUser() user: AccessTokenPayload, @Param('id') id: string) {
    return this.boards.detail(user.sub, id);
  }

  @Post()
  create(@CurrentUser() user: AccessTokenPayload, @Body() dto: BoardNameDto) {
    return this.boards.create(user.sub, dto.name);
  }

  @Patch(':id')
  rename(
    @CurrentUser() user: AccessTokenPayload,
    @Param('id') id: string,
    @Body() dto: BoardNameDto,
  ) {
    return this.boards.rename(user.sub, id, dto.name);
  }

  @Delete(':id')
  remove(@CurrentUser() user: AccessTokenPayload, @Param('id') id: string) {
    return this.boards.remove(user.sub, id);
  }

  @Post(':id/items')
  addItem(
    @CurrentUser() user: AccessTokenPayload,
    @Param('id') id: string,
    @Body() dto: BoardItemDto,
  ) {
    return this.boards.addItem(user.sub, id, dto.photoId);
  }

  // E-client-34: notita/camera unei salvari
  @Patch(':id/items/:photoId')
  updateItem(
    @CurrentUser() user: AccessTokenPayload,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('photoId', ParseUUIDPipe) photoId: string,
    @Body() dto: BoardItemMetaDto,
  ) {
    return this.boards.updateItem(user.sub, id, photoId, dto);
  }

  @Delete(':id/items/:photoId')
  removeItem(
    @CurrentUser() user: AccessTokenPayload,
    @Param('id') id: string,
    @Param('photoId') photoId: string,
  ) {
    return this.boards.removeItem(user.sub, id, photoId);
  }

  // muta pin-ul in alta colectie (idee 4 PO r2)
  @Post(':id/items/:photoId/move')
  moveItem(
    @CurrentUser() user: AccessTokenPayload,
    @Param('id') id: string,
    @Param('photoId') photoId: string,
    @Body() dto: BoardMoveDto,
  ) {
    return this.boards.moveItem(user.sub, id, photoId, dto.targetBoardId);
  }
}

// Administrarea galeriei: doar ADMIN; scrierile sunt auditate.
@Controller('admin/inspiration')
@Roles(UserRole.ADMIN)
@UseInterceptors(AuditInterceptor)
export class InspirationAdminController {
  constructor(private readonly inspiration: InspirationService) {}

  @Get()
  list() {
    return this.inspiration.listAdmin();
  }

  @Audit('INSPIRATION_PHOTO_CREATED', 'inspiration_photo')
  @Post()
  create(@Body() dto: CreateInspirationPhotoDto) {
    return this.inspiration.create(dto);
  }

  @Audit('INSPIRATION_PHOTO_UPDATED', 'inspiration_photo')
  @Patch(':id')
  update(@Param('id') id: string, @Body() dto: UpdateInspirationPhotoDto) {
    return this.inspiration.update(id, dto);
  }

  // PL-3: verificarea pozelor trimise de firme
  @Audit('INSPIRATION_PHOTO_APPROVED', 'inspiration_photo')
  @Post(':id/approve')
  approve(@Param('id', ParseUUIDPipe) id: string, @Body() dto: ReviewInspirationPhotoDto) {
    return this.inspiration.approve(id, dto.submittedAt);
  }

  @Audit('INSPIRATION_PHOTO_REJECTED', 'inspiration_photo')
  @Post(':id/reject')
  reject(@Param('id', ParseUUIDPipe) id: string, @Body() dto: RejectInspirationPhotoDto) {
    return this.inspiration.reject(id, dto.reason, dto.submittedAt);
  }

  @Audit('INSPIRATION_PHOTO_DELETED', 'inspiration_photo')
  @Delete(':id')
  remove(@Param('id') id: string) {
    return this.inspiration.remove(id);
  }

  @Post(':id/image/presign')
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  presignImage(@Param('id') id: string, @Body() dto: PresignInspirationImageDto) {
    return this.inspiration.presignImage(id, dto);
  }

  @Audit('INSPIRATION_PHOTO_IMAGE_SET', 'inspiration_photo')
  @Post(':id/image/confirm')
  confirmImage(@Param('id') id: string, @Body() dto: ConfirmInspirationImageDto) {
    return this.inspiration.confirmImage(id, dto.attachmentId);
  }

  @Post(':id/image/:attachmentId/complete')
  @Audit('INSPIRATION_PHOTO_UPLOAD_COMPLETED', 'attachment')
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  completeImage(@Param('id', ParseUUIDPipe) id: string, @Param('attachmentId', ParseUUIDPipe) attachmentId: string) {
    return this.inspiration.completeImage(id, attachmentId);
  }
}

// PL-3 (D-OR-36): lucrarile firmei in Caietul de idei. Lista o vede orice membru (starea verificarii); trimiterea si
// modificarea cer planul cu PORTFOLIO_INSPIRATION si dreptul de a edita profilul (ca portofoliul); retragerea merge
// si fara plan (firma isi poate scoate oricand lucrarile).
@Controller('inspiration/company/submissions')
@Roles(UserRole.COMPANY_USER)
@UseGuards(CompanyApprovedGuard, CompanyPermissionGuard, PlanFeatureGuard)
export class CompanyInspirationController {
  constructor(private readonly submissions: CompanyInspirationService) {}

  @Get()
  list(@CurrentCompany() ctx: CompanyContext) {
    return this.submissions.list(ctx.companyId);
  }

  @Post()
  @RequireCompanyPermission('COMPANY_PROFILE_EDIT')
  @RequirePlanFeature('PORTFOLIO_INSPIRATION')
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  submit(@CurrentCompany() ctx: CompanyContext, @Body() dto: CompanyInspirationSubmitDto) {
    return this.submissions.submit(ctx.companyId, dto);
  }

  @Patch(':id')
  @RequireCompanyPermission('COMPANY_PROFILE_EDIT')
  @RequirePlanFeature('PORTFOLIO_INSPIRATION')
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  update(@CurrentCompany() ctx: CompanyContext, @Param('id', ParseUUIDPipe) id: string, @Body() dto: CompanyInspirationUpdateDto) {
    return this.submissions.update(ctx.companyId, id, dto);
  }

  @Delete(':id')
  @RequireCompanyPermission('COMPANY_PROFILE_EDIT')
  withdraw(@CurrentCompany() ctx: CompanyContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.submissions.withdraw(ctx.companyId, id);
  }
}
