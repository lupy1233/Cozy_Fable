import { Controller, Get, Param, ParseUUIDPipe, UseGuards, UseInterceptors } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { ENGINE_VERSION } from '@marketplace/pricing';
import { UserRole } from '@prisma/client';
import { CompanyApprovedGuard } from '../../common/guards/company-approved.guard';
import { CompanyPermissionGuard, RequireCompanyPermission } from '../../common/guards/company-permission.guard';
import { NoStoreInterceptor } from '../../common/http/no-store.interceptor';
import { UserThrottlerGuard } from '../../common/throttler/client-ip-throttler.guard';
import { CurrentCompany } from '../../common/company-context/current-company.decorator';
import { companyCan, type CompanyContext } from '../../common/company-context/company-context';
import { Roles } from '../auth/decorators/roles.decorator';
import { EntitlementsService } from '../entitlements/entitlements.service';
import { QuotingAccess, QuotingAccessGuard } from './quoting-access.guard';
import { QuotingProjectsService } from './quoting-projects.service';
import { QUOTING_THROTTLE_TTL_MS, quotingAccessLimit, quotingEngineReadLimit } from './quoting-throttle';
import { bucharestToday } from './quoting.helpers';

// OR-4 — rutele spatiului de lucru (interfata), separate de QuotingController (lista lui de rute ramane cea din OR-3).
// Lista acestui controller e in test/quoting-workspace-routes.ts, cu testele ei de garzi.
@Controller('quoting')
@Roles(UserRole.COMPANY_USER)
@RequireCompanyPermission('QUOTING_USE')
// datele motorului sunt fotografia de pret a firmei: niciodata in cache-ul HTTP al browserului
@UseInterceptors(NoStoreInterceptor)
export class QuotingWorkspaceController {
  constructor(
    private readonly projects: QuotingProjectsService,
    private readonly entitlements: EntitlementsService,
  ) {}

  // Ce poate face membrul in Ofertare: modul abonamentului (FULL / READ_ONLY / NONE, D-OR-12) si permisiunile lui
  // (D-OR-7). Fara QuotingAccessGuard: firma fara QUOTING_TOOL primeste aici NONE (pagina arata ce include planul,
  // docs/19 §5.2), nu un 403. Raspunsul nu contine preturi.
  // Interfata il cere din nou la revenirea in fereastra si o data pe minut: afla asa ca abonamentul a expirat (doar citire)
  // si, prin `catalogStamp`, ca s-a schimbat ceva din ce citeste motorul (atunci reincarca datele motorului).
  // Limita pe membru (dupa garzile rutei) si plafonul pe IP: quoting-throttle.ts.
  @Get('access')
  @UseGuards(CompanyApprovedGuard, CompanyPermissionGuard, UserThrottlerGuard)
  @Throttle({ default: { limit: quotingAccessLimit, ttl: QUOTING_THROTTLE_TTL_MS } })
  async access(@CurrentCompany() ctx: CompanyContext) {
    const a = await this.entitlements.featureAccess(ctx.companyId, 'QUOTING_TOOL');
    // fara unealta (NONE) nu se calculeaza nimic, deci nici amprenta nu foloseste
    const catalogStamp = a.mode === 'NONE' ? null : await this.projects.catalogStamp(ctx.companyId);
    return {
      catalogStamp,
      mode: a.mode,
      readOnlyReason: a.readOnlyReason ?? null,
      lastExpired: a.lastExpired,
      // OR-4 2b (D-OR-26): dupa setarile firmei, din acelasi loc ca garzile (companyCan). Interfata urmeaza acest raspuns:
      // cand viewCosts trece pe false, uita datele motorului si trece pe calculul de pe server.
      permissions: {
        viewCosts: companyCan(ctx, 'QUOTING_COSTS_VIEW'),
        manageCatalog: companyCan(ctx, 'QUOTING_CATALOG_MANAGE'),
      },
      settings: { managedSeeCosts: ctx.permissionSettings?.managedSeeQuotingCosts === true },
      engineVersion: ENGINE_VERSION,
      today: bucharestToday(),
    };
  }

  // Datele motorului pentru calculul pe loc (doar QUOTING_COSTS_VIEW). Nu scrie nimic, dar e unealta de calcul:
  // dupa expirare (doar citire) se refuza, ca si o ciorna nesalvata trimisa la /calculate (D-OR-12).
  @Get('projects/:id/engine')
  @UseGuards(CompanyApprovedGuard, QuotingAccessGuard, CompanyPermissionGuard, UserThrottlerGuard)
  @Throttle({ default: { limit: quotingEngineReadLimit, ttl: QUOTING_THROTTLE_TTL_MS } })
  @QuotingAccess('WRITE')
  @RequireCompanyPermission('QUOTING_COSTS_VIEW')
  engine(@CurrentCompany() ctx: CompanyContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.projects.engine(ctx, id);
  }
}
