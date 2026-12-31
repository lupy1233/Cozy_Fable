import { Injectable } from '@nestjs/common';
import {
  buildEngineCatalog,
  constructionOfSections,
  newFirmSections,
  type CatalogGrain,
  type CatalogItemAttributes,
  type CatalogItemRow,
  type CompanyItemRow,
  type ConstructionRules,
  type EngineCatalog,
  type PlatformRates,
  type RecipeRow,
  type RuleSections,
  type SelectionRow,
} from '@marketplace/pricing';
import type { CompanyCatalogItem, CompanyPricingRules, Prisma, SupplierCatalogItem } from '@prisma/client';
import { PrismaService } from '../../infra/prisma/prisma.service';
import { DEFAULT_EUR_RON_RATE, SETTING_EUR_RON_RATE } from '../quotes/quotes.constants';
import { roleGroups } from '../supplier-catalog/catalog-item-shape';
import { bucharestToday } from './quoting.helpers';
import { withinLimits } from './rule-answers';

type Db = PrismaService | Prisma.TransactionClient;

export function supplierItemRow(s: SupplierCatalogItem): CatalogItemRow {
  return {
    id: s.id,
    roleCode: s.roleCode,
    group: s.group,
    supplierName: s.supplierName,
    supplierCode: s.supplierCode,
    nameRo: s.nameRo,
    nameEn: s.nameEn,
    unit: s.unit,
    listPrice: s.listPrice,
    currency: s.currency,
    attributes: (s.attributes ?? {}) as CatalogItemAttributes,
    colorHex: s.colorHex,
    gloss: s.gloss,
    grain: (s.grain as CatalogGrain | null) ?? null,
    priceStatus: s.priceStatus,
    priceUpdatedAt: s.priceUpdatedAt,
    priceCheckedAt: s.priceCheckedAt,
    priceSource: s.priceSource,
    sourceUrl: s.sourceUrl,
    isActive: s.isActive,
  };
}

export function companyItemRow(c: CompanyCatalogItem): CompanyItemRow {
  return {
    id: c.id,
    roleCode: c.roleCode,
    group: c.group,
    supplierName: c.supplierName,
    supplierCode: c.supplierCode,
    nameRo: c.nameRo,
    nameEn: c.nameEn,
    unit: c.unit,
    listPrice: c.listPrice,
    currency: c.currency,
    attributes: (c.attributes ?? {}) as CatalogItemAttributes,
    colorHex: c.colorHex,
    gloss: c.gloss,
    grain: (c.grain as CatalogGrain | null) ?? null,
    priceStatus: c.priceStatus,
    priceUpdatedAt: c.priceUpdatedAt,
    priceCheckedAt: c.priceCheckedAt,
    priceSource: c.priceSource,
    sourceUrl: c.sourceUrl,
    isActive: c.isActive,
    legacyId: c.legacyId,
    position: c.position,
    archivedAt: c.archivedAt,
  };
}

export function sectionsFromRow(row: CompanyPricingRules | null): RuleSections {
  if (!row) return newFirmSections();
  return {
    simple: row.simple as RuleSections['simple'],
    advanced: row.advanced as RuleSections['advanced'],
    labour: row.labour as RuleSections['labour'],
    installationTransport: row.installationTransport as RuleSections['installationTransport'],
    document: row.document as RuleSections['document'],
    // docs/23: un rand scris inainte de aceasta coloana are {} = toate regulile de gaurire implicite
    production: withinLimits((row.production ?? {}) as Record<string, unknown>) as RuleSections['production'],
  };
}

// OR-3 (docs/20 OR-3 §3): CatalogResolver → ResolvedCatalog pentru motor. Pretul firmei bate pretul
// de lista; articolul implicit pe rol inlocuieste „primul activ”. Cursul EUR vine din platforma
// (system_settings.eur_ron_rate pana la unirea ramurii BNR) si se ingheata in versiune.
@Injectable()
export class CatalogResolverService {
  constructor(private readonly prisma: PrismaService) {}

  async platformRates(db: Db = this.prisma): Promise<PlatformRates> {
    const row = await db.systemSetting.findUnique({ where: { key: SETTING_EUR_RON_RATE } });
    const n = row ? Number(row.value) : NaN;
    return {
      eurRate: Number.isFinite(n) && n > 0 ? n : DEFAULT_EUR_RON_RATE,
      // ziua calendaristica a Bucurestiului (invarianta 3.3), nu ziua UTC: un curs schimbat la 00:30 e al zilei noi
      eurRateUpdatedAt: row ? bucharestToday(row.updatedAt) : null,
    };
  }

  async rulesRow(companyId: string, db: Db = this.prisma): Promise<CompanyPricingRules | null> {
    return db.companyPricingRules.findUnique({ where: { companyId } });
  }

  // docs/23 §11: cum isi face firma un corp nou (cotele, usile, cutia sertarului), fara catalog si fara niciun pret; aceleasi reguli cu
  // care `resolve` calculeaza ciorna. null la proiectele 'v1': corpurile lor raman ca in aplicatia veche
  async construction(companyId: string, recipeSet: string, db: Db = this.prisma): Promise<ConstructionRules | null> {
    if (recipeSet !== 'v2') return null;
    return constructionOfSections(sectionsFromRow(await this.rulesRow(companyId, db)));
  }

  // ratesOverride: doar migrarea (verificarea la ban cu cursul exportului vechi si versiunea migrata)
  async resolve(companyId: string, recipeSet: 'v1' | 'v2', db: Db = this.prisma, ratesOverride?: PlatformRates): Promise<EngineCatalog> {
    return (await this.resolveWithRules(companyId, recipeSet, db, ratesOverride)).eng;
  }

  // docs/23 §11: catalogul si randul de reguli din care s-a facut, din ACEEASI citire. Constructia corpului se deduce si din regulile de
  // gaurire, deci cine le foloseste pe amandoua (inghetarea, productia ciornei) nu are voie sa le ia din doua momente diferite
  async resolveWithRules(
    companyId: string,
    recipeSet: 'v1' | 'v2',
    db: Db = this.prisma,
    ratesOverride?: PlatformRates,
  ): Promise<{ eng: EngineCatalog; rules: CompanyPricingRules | null }> {
    const [selections, companyItems, roleDefaults, recipes, rules, rates, roles] = await Promise.all([
      db.companyCatalogSelection.findMany({ where: { companyId }, include: { supplierItem: true } }),
      db.companyCatalogItem.findMany({ where: { companyId } }),
      db.companyRoleDefault.findMany({ where: { companyId } }),
      db.quantityRecipe.findMany({ where: { OR: [{ companyId: null }, { companyId }] } }),
      this.rulesRow(companyId, db),
      ratesOverride ?? this.platformRates(db),
      roleGroups(db, companyId),
    ]);
    const selRows: SelectionRow[] = selections.map((s) => ({
      supplierItemId: s.supplierItemId,
      isActive: s.isActive,
      priceOverride: s.priceOverride,
      currencyOverride: s.currencyOverride,
      variantPriceOverrides: (s.variantPriceOverrides as SelectionRow['variantPriceOverrides']) ?? null,
      priceStatus: s.priceStatus,
      priceUpdatedAt: s.priceUpdatedAt,
      legacyId: s.legacyId,
      position: s.position,
    }));
    const recipeRows: RecipeRow[] = recipes.map((r) => ({
      companyId: r.companyId,
      code: r.code,
      appliesTo: r.appliesTo,
      recipeSet: r.recipeSet as 'v1' | 'v2',
      lines: r.lines as unknown as RecipeRow['lines'],
      isActive: r.isActive,
    }));
    const eng = buildEngineCatalog({
      supplierItems: selections.map((s) => supplierItemRow(s.supplierItem)),
      selections: selRows,
      companyItems: companyItems.map(companyItemRow),
      roleDefaults: roleDefaults.map((d) => ({ roleCode: d.roleCode, supplierItemId: d.supplierItemId, companyItemId: d.companyItemId })),
      recipes: recipeRows,
      sections: sectionsFromRow(rules),
      rates,
      recipeSet,
      // docs/23 §11: ciornele vii se fac dupa regulile de constructie ale firmei; proiectele 'v1' (aplicatia veche) raman la geometria lor.
      // Catalogul de referinta (estimate/reference-catalog.ts) si intervalul clientului (client-price-range.service.ts) nu trec pe aici
      withConstruction: recipeSet === 'v2',
      inactiveNotCharged: true,
      // role-default-invalidated-by-item-edit (runda 3): articolul implicit care nu mai e din grupa / lista rolului se ignora
      roleGroups: Object.fromEntries(roles),
    });
    return { eng, rules };
  }
}
