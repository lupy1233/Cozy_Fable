import { Controller, Get, Param, ParseUUIDPipe, Query, UseGuards } from '@nestjs/common';
import { UserRole } from '@prisma/client';
import { Roles } from '../auth/decorators/roles.decorator';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import type { AccessTokenPayload } from '../auth/auth.constants';
import { CompanyApprovedGuard } from '../../common/guards/company-approved.guard';
import { SubscriptionActiveGuard } from '../../common/guards/subscription-active.guard';
import { CurrentCompany } from '../../common/company-context/current-company.decorator';
import type { CompanyContext } from '../../common/company-context/company-context';
import { MarketplaceService } from './marketplace.service';
import { MarketplaceListQueryDto } from './dto/marketplace-list-query.dto';

// Marketplace pentru firme APPROVED cu abonament activ. Toate planurile vad cererile imediat ce
// sunt publicate (D-E15-4: intarzierea pe plan a fost scoasa de tot).
@Controller('marketplace')
@Roles(UserRole.COMPANY_USER)
@UseGuards(CompanyApprovedGuard, SubscriptionActiveGuard)
export class MarketplaceController {
  constructor(private readonly marketplace: MarketplaceService) {}

  // b11-3: ?minBudgetRon= (glisorul de buget minim), filtrat pe server
  @Get('requests')
  list(@CurrentCompany() ctx: CompanyContext, @Query() query: MarketplaceListQueryDto) {
    return this.marketplace.list(ctx.companyId, { minBudgetRon: query.minBudgetRon });
  }

  // a5: utilizatorul curent → regula "o preluare fara oferta de persoana" in dialogul de preluare
  @Get('requests/:id')
  detail(
    @CurrentCompany() ctx: CompanyContext,
    @CurrentUser() user: AccessTokenPayload,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.marketplace.detail(ctx.companyId, id, user.sub);
  }
}
