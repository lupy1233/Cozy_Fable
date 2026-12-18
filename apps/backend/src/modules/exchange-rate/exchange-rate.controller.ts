import { Controller, HttpCode, HttpException, Post } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { UserRole } from '@prisma/client';
import { ERROR_CODES } from '@marketplace/shared';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { Roles } from '../auth/decorators/roles.decorator';
import type { AccessTokenPayload } from '../auth/auth.constants';
import { BnrFeedError, ExchangeRateService, type RateRefreshResult } from './exchange-rate.service';

// PO 2026-12-10: „Actualizeaza acum de la BNR” din Admin → Setari. Aceeasi cale ca jobul zilnic;
// scrierea in audit (SETTING_UPDATED) o face serviciul, doar cand cursul chiar s-a schimbat.
@Controller('admin/exchange-rate')
@Roles(UserRole.ADMIN)
export class ExchangeRateController {
  constructor(private readonly rates: ExchangeRateService) {}

  @Post('refresh')
  @HttpCode(200)
  @Throttle({ default: { limit: 6, ttl: 60_000 } })
  async refresh(@CurrentUser() user: AccessTokenPayload): Promise<RateRefreshResult> {
    try {
      return await this.rates.refreshFromBnr({ userId: user.sub });
    } catch (e) {
      if (e instanceof BnrFeedError) {
        throw new HttpException(
          { code: ERROR_CODES.EXCHANGE_RATE_SOURCE_UNAVAILABLE, message: 'BNR rate feed is unavailable right now' },
          503,
        );
      }
      throw e;
    }
  }
}
