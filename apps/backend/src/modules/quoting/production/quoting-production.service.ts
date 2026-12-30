import { Injectable } from '@nestjs/common';
import { type production } from '@marketplace/pricing';
import type { QuotingProject } from '@prisma/client';
import type { CompanyContext } from '../../../common/company-context/company-context';
import { CatalogResolverService } from '../catalog-resolver.service';
import { QuotingEngineService } from '../engine/quoting-engine.service';
import { QuotingProjectsService } from '../quoting-projects.service';
import { bucharestToday } from '../quoting.helpers';
import { companyProductionRules, versionProductionInput } from './production-rules';

type ProductionResult = production.ProductionResult;
type ProductionDto = production.ProductionDto;
/** raspunsul pentru ciorna; `usedSavedDraft` = in doar citire s-a calculat ciorna salvata, nu cea trimisa (ca la /calculate) */
export type DraftProductionDto = ProductionDto & { usedSavedDraft?: true };

// campurile raspunsului, alese din rezultatul motorului (allow-list): un camp nou al motorului nu ajunge aici nescris
const productionDto = (project: QuotingProject, r: ProductionResult, from: Pick<ProductionDto, 'source' | 'versionNo' | 'rulesSource'>): ProductionDto => ({
  model: r.model,
  plan: r.plan,
  rules: r.rules,
  // docs/23 §11: cum se fac placile, fara bani; lipseste la calculele fara regulile de constructie
  ...(r.construction ? { construction: r.construction } : {}),
  fingerprint: r.fingerprint,
  ...from,
  projectNumber: project.number,
  projectTitle: project.title,
});

/* docs/23 — productia unui proiect: modelul 3D exact, gaurile si planul de debitare, calculate in piscina motorului.
   Nu scrie nimic si nu are preturi, deci raspunsul e acelasi pentru orice membru al firmei (D-OR-26). */
@Injectable()
export class QuotingProductionService {
  constructor(
    private readonly projects: QuotingProjectsService,
    private readonly resolver: CatalogResolverService,
    private readonly engine: QuotingEngineService,
  ) {}

  /** ciorna membrului (aceeasi alegere ca la /calculate), cu catalogul si regulile de acum ale firmei */
  async draft(ctx: CompanyContext, projectId: string, raw?: unknown): Promise<DraftProductionDto> {
    const project = await this.projects.requireProject(ctx, projectId);
    const { draft, usedSavedDraft } = this.projects.calculationDraft(ctx, project, raw);
    const { eng, rules: row } = await this.resolver.resolveWithRules(ctx.companyId, project.recipeSet as 'v1' | 'v2');
    const { rules, source } = companyProductionRules(row, eng.resolved.rules.construction);
    const result = await this.engine.production(draft, eng, bucharestToday(), ctx.companyId, rules);
    return { ...productionDto(project, result, { source: 'DRAFT', versionNo: null, rulesSource: source }), ...(usedSavedDraft ? { usedSavedDraft: true as const } : {}) };
  }

  /** o versiune inghetata: datele, catalogul, ziua si regulile ei */
  async version(ctx: CompanyContext, projectId: string, versionNo: number): Promise<ProductionDto> {
    const { project, version } = await this.projects.requireVersion(ctx, projectId, versionNo);
    const input = await versionProductionInput(version, () => this.resolver.rulesRow(ctx.companyId));
    const result = await this.engine.production(input.draft, input.eng, input.day, ctx.companyId, input.rules);
    return productionDto(project, result, { source: 'VERSION', versionNo: version.versionNo, rulesSource: input.source });
  }
}
