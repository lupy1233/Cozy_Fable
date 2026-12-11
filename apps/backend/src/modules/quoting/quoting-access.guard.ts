import { CanActivate, ExecutionContext, ForbiddenException, Injectable, SetMetadata } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { ERROR_CODES } from '@marketplace/shared';
import type { RequestWithCompany } from '../../common/company-context/company-context';
import { EntitlementsService } from '../entitlements/entitlements.service';

export const QUOTING_ACCESS_KEY = 'quotingAccess';
export type QuotingAccessKind = 'READ' | 'WRITE';

// OR-3 (D-OR-12): fiecare ruta /quoting e clasificata explicit (nu dupa metoda HTTP: calculul e un
// POST care nu schimba nimic). Testul pe lista de rute pica pentru o ruta neclasificata; la rulare,
// o ruta neclasificata e tratata ca WRITE (varianta sigura).
export const QuotingAccess = (kind: QuotingAccessKind) => SetMetadata(QUOTING_ACCESS_KEY, kind);

// Inlocuieste RequirePlanFeature('QUOTING_TOOL') pe /quoting (nu se aduna cu ea: firma expirata ar
// primi PLAN_FEATURE_REQUIRED inaintea ramurii „doar citire”).
//  - plan activ cu QUOTING_TOOL → totul;
//  - doar citire (EntitlementsService.featureAccess: firma are proiecte sau ultimul plan expirat avea functia)
//    → READ trece, WRITE → 403 cu details { readOnly: true, reason, lastExpired }:
//      fara abonament activ → SUBSCRIPTION_INACTIVE (reinnoire), plan activ fara functie → PLAN_FEATURE_REQUIRED (alt plan);
//  - altfel → 403 PLAN_FEATURE_REQUIRED.
@Injectable()
export class QuotingAccessGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly entitlements: EntitlementsService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const kind =
      this.reflector.getAllAndOverride<QuotingAccessKind | undefined>(QUOTING_ACCESS_KEY, [context.getHandler(), context.getClass()]) ?? 'WRITE';
    const req = context.switchToHttp().getRequest<RequestWithCompany>();
    const ctx = req.companyContext;
    if (!ctx) throw new ForbiddenException({ code: ERROR_CODES.FORBIDDEN, message: 'Company context missing' });
    const access = await this.entitlements.featureAccess(ctx.companyId, 'QUOTING_TOOL');
    ctx.entitlements = access.entitlements;
    ctx.quotingAccess = access.mode;
    if (access.mode === 'FULL') return true;
    if (access.mode === 'READ_ONLY') {
      if (kind === 'READ') return true;
      const reason = access.readOnlyReason ?? 'NO_ACTIVE_SUBSCRIPTION';
      if (reason === 'PLAN_WITHOUT_FEATURE') {
        throw new ForbiddenException({
          code: ERROR_CODES.PLAN_FEATURE_REQUIRED,
          message: 'Your plan does not include quoting: projects are read-only',
          details: { feature: 'QUOTING_TOOL', readOnly: true, reason, lastExpired: access.lastExpired },
        });
      }
      throw new ForbiddenException({
        code: ERROR_CODES.SUBSCRIPTION_INACTIVE,
        message: 'Subscription expired: quoting projects are read-only until renewal',
        details: { lastExpired: access.lastExpired, readOnly: true, reason },
      });
    }
    throw new ForbiddenException({
      code: ERROR_CODES.PLAN_FEATURE_REQUIRED,
      message: 'Your plan does not include this feature',
      details: { feature: 'QUOTING_TOOL' },
    });
  }
}
