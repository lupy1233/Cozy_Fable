import { Injectable, Logger, ServiceUnavailableException } from '@nestjs/common';
import { buildEngineCatalog, newFirmSections, salesOfferView, type EngineCatalog, type RecipeRow, type RuleSections, type SelectionRow } from '@marketplace/pricing';
import {
  CLIENT_PRICE_RANGE_SETTING_KEY,
  CLIENT_RANGE_EXTRA_WIDEN,
  CLIENT_RANGE_ROUND_LEI,
  ESTIMATE_WIDEN,
  QUOTING_ONBOARDING_PROPOSED,
  type ClientPriceRangeDto,
  type EstimateVolumeDto,
} from '@marketplace/shared';
import { createHash } from 'crypto';
import { safeErrorSummary } from '../../../common/logging/safe-error';
import { PrismaService } from '../../../infra/prisma/prisma.service';
import { roleGroups } from '../../supplier-catalog/catalog-item-shape';
import { CatalogResolverService, supplierItemRow } from '../catalog-resolver.service';
import { QuotingEngineService } from '../engine/quoting-engine.service';
import { bucharestToday } from '../quoting.helpers';
import { referenceFirmDefaults } from './reference-catalog';
import { confidenceOf, frontCandidates, frontGroupsOf, proposalDraft } from './request-estimate.service';
import { ESTIMATE_MAPPING_VERSION, requestToDraft, volumeOf, type EstimateRoomInput } from './request-to-draft';

/* OR-8b (docs/20 §OR-8, D-OR-21 „Si un interval in lei pentru client”, sursa „Catalogul comun, marcat orientativ”).
   - Preturile: doar preturile de lista ale catalogului comun (supplier_catalog_items active, cu pret > 0), fara preturile
     vreunei firme; regulile: ale unei firme noi (NEW_FIRM_DEFAULTS), cu manopera B (procentele implicite ale platformei,
     DEFAULT_LABOUR_B_PERCENT) si adaosul / TVA-ul propuse de asistentul de pornire (QUOTING_ONBOARDING_PROPOSED).
   - Propunerea de corpuri: aceeasi ca volumul platformei (implicitele unei firme noi); capetele = frontul cel mai ieftin si
     cel mai scump din catalogul comun, in categoria ceruta; apoi largit (increderea + CLIENT_RANGE_EXTRA_WIDEN) si rotunjit la
     CLIENT_RANGE_ROUND_LEI, cu TVA.
   - Nu se arata nimic (range = null) daca: comutatorul din Admin e oprit; catalogul comun nu are preturi pe listele necesare
     (placa, panoul din spate, cantul, feroneria); nicio camera acoperita; motorul respinge propunerea.
   - Doar proprietarul cererii il primeste (RequestsService.priceRangeForClient); nu intra in niciun DTO al firmelor. */

/** listele motorului fara de care intervalul ar iesi sub realitate (placa, panoul din spate, cantul, feroneria) */
export const CLIENT_RANGE_REQUIRED_LISTS = ['pal', 'pfl', 'cant', 'feronerie'] as const;
export const CLIENT_RANGE_POOL_KEY = 'platform:client-range';

export interface PlatformValue {
  low: number;
  high: number;
  mid: number;
  volume: EstimateVolumeDto;
  toComplete: number;
}
const CACHE_MAX = 500;
const CATALOG_TTL_MS = 60_000;

const roundDown = (n: number) => Math.floor(n / CLIENT_RANGE_ROUND_LEI) * CLIENT_RANGE_ROUND_LEI;
const roundUp = (n: number) => Math.ceil(n / CLIENT_RANGE_ROUND_LEI) * CLIENT_RANGE_ROUND_LEI;

/** regulile platformei pentru interval: o firma noua, manopera B, adaosul si TVA-ul propuse de asistent */
export function platformRangeSections(): RuleSections {
  const s = newFirmSections();
  const m = QUOTING_ONBOARDING_PROPOSED.markup;
  return {
    ...s,
    simple: { ...s.simple, markup: { base: m, materials: m, hardware: m, labour: m }, vatRate: QUOTING_ONBOARDING_PROPOSED.vatRate },
    labour: { ...s.labour, labourPricedBy: 'B' },
  };
}

/** catalogul comun are cel putin un articol activ cu pret pe fiecare lista necesara */
export function hasRequiredPrices(eng: EngineCatalog): boolean {
  return CLIENT_RANGE_REQUIRED_LISTS.every((list) => eng.items.some((it) => it.active && it.list === list && Number.isFinite(it.price) && it.price > 0));
}

/** capetele (fara largire) → intervalul aratat clientului */
export function clientRange(low: number, high: number, widen: number): { low: number; high: number } {
  const w = widen + CLIENT_RANGE_EXTRA_WIDEN;
  return { low: Math.max(0, roundDown(low * (1 - w))), high: roundUp(high * (1 + w)) };
}

@Injectable()
export class ClientPriceRangeService {
  private readonly logger = new Logger(ClientPriceRangeService.name);
  private readonly cache = new Map<string, ClientPriceRangeDto>();
  private catalog: { at: number; eng: EngineCatalog | null; stamp: string } | null = null;

  constructor(
    private readonly prisma: PrismaService,
    private readonly resolver: CatalogResolverService,
    private readonly engine: QuotingEngineService,
  ) {}

  async enabled(): Promise<boolean> {
    const row = await this.prisma.systemSetting.findUnique({ where: { key: CLIENT_PRICE_RANGE_SETTING_KEY }, select: { value: true } });
    return row?.value?.trim() === 'true';
  }

  /** catalogul motorului din catalogul comun (toate articolele active cu pret; ordinea: pretul, apoi id-ul), memorat un minut */
  async platformCatalog(): Promise<{ eng: EngineCatalog | null; stamp: string }> {
    if (this.catalog && Date.now() - this.catalog.at < CATALOG_TTL_MS) return this.catalog;
    const [items, recipes, rates, roles] = await Promise.all([
      this.prisma.supplierCatalogItem.findMany({ where: { isActive: true, listPrice: { gt: 0 } }, orderBy: [{ listPrice: 'asc' }, { id: 'asc' }] }),
      this.prisma.quantityRecipe.findMany({ where: { companyId: null } }),
      this.resolver.platformRates(),
      roleGroups(this.prisma, null),
    ]);
    const stamp = createHash('sha256')
      .update(JSON.stringify([items.map((i) => [i.id, String(i.listPrice), i.currency, i.updatedAt?.toISOString?.() ?? '']), rates.eurRate, recipes.map((r) => [r.code, r.updatedAt?.toISOString?.() ?? ''])]))
      .digest('hex')
      .slice(0, 16);
    let eng: EngineCatalog | null = null;
    if (items.length) {
      const selections: SelectionRow[] = items.map((s, i) => ({
        supplierItemId: s.id,
        isActive: true,
        priceOverride: null,
        currencyOverride: null,
        variantPriceOverrides: null,
        priceStatus: null,
        priceUpdatedAt: null,
        legacyId: null,
        position: i,
      }));
      const built = buildEngineCatalog({
        supplierItems: items.map(supplierItemRow),
        selections,
        companyItems: [],
        roleDefaults: [],
        recipes: recipes.map((r) => ({ companyId: r.companyId, code: r.code, appliesTo: r.appliesTo, recipeSet: r.recipeSet as 'v1' | 'v2', lines: r.lines as unknown as RecipeRow['lines'], isActive: r.isActive })),
        sections: platformRangeSections(),
        rates,
        recipeSet: 'v2',
        inactiveNotCharged: true,
        roleGroups: Object.fromEntries(roles),
      } as never);
      eng = hasRequiredPrices(built) ? built : null;
    }
    this.catalog = { at: Date.now(), eng, stamp };
    return this.catalog;
  }

  /** Calculul brut pe catalogul comun (fara comutator, fara largire, fara rotunjire): finalurile cu TVA la frontul cel mai
   *  ieftin / cel mai scump din categoria ceruta. null = catalogul comun fara preturile necesare sau nicio camera acoperita.
   *  Erorile (piscina ocupata = 503, respingerea motorului) ies mai departe. Folosit de interval si de creditele din valoare. */
  async platformValue(rooms: readonly EstimateRoomInput[], requestVersion: number | null, poolKey: string, opts: { timeoutMs?: number } = {}): Promise<PlatformValue | null> {
    const { eng } = await this.platformCatalog();
    if (!eng) return null;
    const proposal = requestToDraft(rooms, referenceFirmDefaults());
    if (!proposal.plans.length) return null;
    const volume = volumeOf(proposal, requestVersion, null);
    const covered = new Set(volume.rooms.filter((r) => r.covered).map((r) => r.roomId));
    const base = proposalDraft(proposal);
    const cands = frontCandidates(eng, frontGroupsOf(rooms, covered));
    const variants = [base];
    if (cands.length) {
      variants.push({ ...base, materiale: { palFrontId: cands[0].id } });
      variants.push({ ...base, materiale: { palFrontId: cands[cands.length - 1].id } });
    }
    const today = bucharestToday();
    const views = (await Promise.all(variants.map((d) => this.engine.price(d, eng, today, poolKey, opts)))).map((t) => salesOfferView(t));
    const finals = views.map((v) => v.totals.final).filter((x) => Number.isFinite(x) && x > 0);
    if (!finals.length) return null;
    const low = Math.min(...finals);
    const high = Math.max(...finals);
    return { low, high, mid: (low + high) / 2, volume, toComplete: views[0].toComplete.length };
  }

  /** OR-8b (raspunsul PO din 2026-12-14): valoarea pentru credite — media capetelor, cu TVA; null daca nu e completa
   *  (camere lasate deoparte, produse fara pret) sau nu se poate calcula. Nu depinde de comutatorul intervalului. */
  async valueForCredits(rooms: readonly EstimateRoomInput[], poolKey: string, opts: { timeoutMs?: number } = {}): Promise<number | null> {
    const v = await this.platformValue(rooms, null, poolKey, opts);
    if (!v || v.volume.status !== 'OK' || v.toComplete > 0) return null;
    return v.mid;
  }

  async forRequest(requestId: string, requestVersion: number | null, rooms: readonly EstimateRoomInput[]): Promise<ClientPriceRangeDto> {
    const none: ClientPriceRangeDto = { range: null, partial: false };
    if (!(await this.enabled())) return none;
    const { eng, stamp } = await this.platformCatalog();
    if (!eng) return none;
    const key = [requestId, requestVersion ?? 0, stamp, ESTIMATE_MAPPING_VERSION].join('|');
    const hit = this.cache.get(key);
    if (hit) return hit;

    let out: ClientPriceRangeDto;
    try {
      const v = await this.platformValue(rooms, requestVersion, CLIENT_RANGE_POOL_KEY);
      if (!v) return none;
      const range = clientRange(v.low, v.high, ESTIMATE_WIDEN[confidenceOf(v.volume)]);
      // produsele cumparate fara pret (canapea…) si camerele lasate deoparte nu intra in interval
      out = { range, partial: v.volume.status !== 'OK' || v.toComplete > 0 };
    } catch (e) {
      // piscina ocupata: nimic acum, nememorat (se reincearca la urmatoarea citire); orice alta eroare: nimic, cu log
      if (!(e instanceof ServiceUnavailableException)) this.logger.warn(`OR-8b: intervalul clientului nu s-a putut calcula (${requestId}): ${safeErrorSummary(e)}`);
      return none;
    }
    if (this.cache.size >= CACHE_MAX) this.cache.delete(this.cache.keys().next().value as string);
    this.cache.set(key, out);
    return out;
  }
}
