import { BadRequestException, Injectable, Logger, ServiceUnavailableException } from '@nestjs/common';
import { ENGINE_VERSION, salesOfferView, type EngineCatalog } from '@marketplace/pricing';
import {
  CLAIM_COST_SETTING_KEYS,
  ESTIMATE_ROUND_LEI,
  collectScoreEntries,
  resolveClaimCostRules,
  type AnswerMap,
  type BudgetRange,
  type EstimateReportDto,
  type EstimateReportRowDto,
  type EstimateReportSizeSummaryDto,
  ESTIMATE_WIDEN,
  cutAtCharBoundary,
  materialChoiceOf,
  type ClaimEstimateDto,
  type ClaimQuoteContextDto,
  type EstimateConfidence,
  type EstimateFlag,
  type EstimateRoomCoverageDto,
  type EstimateVolumeDto,
  type QuotingDraft,
} from '@marketplace/shared';
import { Prisma, type RequestSizeEstimate } from '@prisma/client';
import type { CompanyContext } from '../../../common/company-context/company-context';
import { PrismaService } from '../../../infra/prisma/prisma.service';
import { CatalogResolverService } from '../catalog-resolver.service';
import { QuotingEngineService } from '../engine/quoting-engine.service';
import { QuotingImportService, materializeCabinet } from '../quoting-import.service';
import { QuotingProjectsService } from '../quoting-projects.service';
import { bucharestToday } from '../quoting.helpers';
import { computeSizing } from '../../sizing/sizing.service';
import { REFERENCE_TODAY, REFERENCE_VERSION, referenceEngine, referenceFirmDefaults } from './reference-catalog';
import { ESTIMATE_MAPPING_VERSION, requestToDraft, volumeOf, type EstimateRoomInput, type RequestProposal } from './request-to-draft';

/* OR-8a (docs/20 §OR-8) — estimarea marimii proiectului, langa scorul de azi (nu in locul lui).
   - Volumul (fara lei, fara firma): propunerea pe implicitele unei firme noi + orele pe catalogul de referinta, scris o data
     in request_size_estimates pe (cerere, versiunea cererii, versiunea maparii).
   - „Estimare cu preturile tale”: propunerea pe catalogul firmei care a preluat cererea, cu aceeasi materializare ca importul
     OR-5a, calculata prin piscina (QuotingEngineService) cu trei variante de front (implicitul firmei, cel mai ieftin, cel mai
     scump din categoria ceruta). Doar preturi de vanzare; costurile doar pentru QUOTING_COSTS_VIEW.
   Nimic de aici nu scrie in scor, credite sau marimea S/M/L (D-OR-20: comutatorul vine in 8b). */

type AnyRec = Record<string, unknown>;
type DraftRoom = QuotingDraft['camere'][number];
type DraftCabinet = QuotingDraft['corpuri'][number];

/** cheia piscinei pentru raportul din Admin (nu e o firma; limita pe cheie il tine departe de calculele firmelor) */
export const REPORT_POOL_KEY = 'platform:estimate-report';
const ESTIMATE_BATCH = 'estimate';
const CACHE_MAX = 200;
/** raportul: ultimele cereri publicate (ca previzualizarea punctelor din Admin) */
export const REPORT_SAMPLE = 200;
/** cate volume lipsa calculeaza o citire a raportului (restul apar „in asteptare”; o noua citire continua) */
export const REPORT_COMPUTE_MAX = 40;
/** cate calcule odata in piscina pentru raport (limita pe cheie a piscinei e 8, coada 16) */
export const REPORT_CONCURRENCY = 2;
const SIZES = ['SMALL', 'MEDIUM', 'LARGE'] as const;
const median = (xs: number[]): number | null => {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : round2((s[m - 1] + s[m]) / 2);
};
const round1 = (n: number) => Math.round(n * 10) / 10;
const round2 = (n: number) => Math.round(n * 100) / 100;
const roundDown = (n: number) => Math.floor(n / ESTIMATE_ROUND_LEI) * ESTIMATE_ROUND_LEI;
const roundUp = (n: number) => Math.ceil(n / ESTIMATE_ROUND_LEI) * ESTIMATE_ROUND_LEI;

/** randul stocat → DTO */
export function volumeFromRow(row: RequestSizeEstimate): EstimateVolumeDto {
  return {
    mappingVersion: row.mappingVersion,
    requestVersion: row.requestVersion || null,
    status: row.status,
    cabinets: row.cabinets,
    linearM: { lower: Number(row.linearLowerM), upper: Number(row.linearUpperM), tall: Number(row.linearTallM) },
    fronts: row.fronts,
    referenceHours: row.referenceHours == null ? null : Number(row.referenceHours),
    rooms: (Array.isArray(row.coverage) ? row.coverage : []) as unknown as EstimateRoomCoverageDto[],
    flags: row.flags as EstimateFlag[],
  };
}

/** camerele cererii din vederea fisei de lucru (doar tipul, raspunsurile, versiunea, ajutorul) */
export const estimateRoomsOf = (rooms: readonly { id: string; roomType: string; answers: unknown; flowVersion: number | null; needsDesignHelp: boolean }[]): EstimateRoomInput[] =>
  rooms.map((r) => ({ id: r.id, roomType: r.roomType, answers: (r.answers ?? null) as AnyRec | null, flowVersion: r.flowVersion, needsDesignHelp: r.needsDesignHelp }));

/** ciorna propunerii: o camera de ofertare pe camera cererii, corpurile materializate ca la import */
export function proposalDraft(p: RequestProposal): QuotingDraft {
  const camere: DraftRoom[] = [];
  const corpuri: DraftCabinet[] = [];
  for (const rp of p.plans) {
    const cameraId = cutAtCharBoundary(`cerere-${rp.roomId}`.replace(/[^A-Za-z0-9_:-]/g, '_'), 64);
    camere.push({ id: cameraId, tip: rp.roomKind, nume: rp.roomType } as DraftRoom);
    for (const c of rp.plan.cabinets) corpuri.push(materializeCabinet(c, rp.plan, cameraId, ESTIMATE_BATCH));
  }
  return { camere, corpuri, extra: [], ajustari: {} };
}

/** increderea: mare = totul din planuri 3D; medie = acoperit, dar si din raspunsuri; mica = camere excluse sau semne */
export function confidenceOf(volume: EstimateVolumeDto): EstimateConfidence {
  const covered = volume.rooms.filter((r) => r.covered);
  if (!covered.length || covered.length < volume.rooms.length) return 'LOW';
  if (volume.flags.some((f) => f === 'NEAR_TYPE' || f === 'APPLIANCE_SKIPPED' || f === 'PRODUCT_TO_COMPLETE')) return 'LOW';
  return covered.every((r) => r.method === 'piece3d' || r.method === 'kitchen3d') ? 'HIGH' : 'MEDIUM';
}

/** intervalul largit dupa incredere si rotunjit la 500 lei (jos in jos, sus in sus) */
export function widenRange(low: number, high: number, confidence: EstimateConfidence): { low: number; high: number } {
  const w = ESTIMATE_WIDEN[confidence];
  return { low: Math.max(0, roundDown(low * (1 - w))), high: roundUp(high * (1 + w)) };
}

type FrontGroup = 'SHEET' | 'MDF_FINISHED';
/** categoriile de front cerute: aceeasi categorie pe toate camerele → ea; altfel (decide firma, ALTUL, amestec) → toate */
export function frontGroupsOf(rooms: readonly EstimateRoomInput[], covered: ReadonlySet<string>): FrontGroup[] {
  const groups = new Set<string>();
  let open = false;
  for (const r of rooms) {
    if (!covered.has(r.id)) continue;
    const a = r.answers ?? {};
    const choice = materialChoiceOf(a.frontMaterialBase ?? a.material);
    if (choice.kind === 'group') groups.add(choice.group);
    else if (choice.kind !== 'none') open = true;
  }
  if (open || groups.size !== 1) return ['SHEET', 'MDF_FINISHED'];
  return [...groups] as FrontGroup[];
}

/** articolele de front ale firmei din categoriile date, cu pretul in lei pe m² (placile: pe suprafata placii) */
export function frontCandidates(eng: EngineCatalog, groups: readonly FrontGroup[]): { id: string; perM2: number }[] {
  const rules = eng.resolved.rules as unknown as { eurRate?: number };
  const eur = Number(rules.eurRate) || 0;
  const out: { id: string; perM2: number }[] = [];
  for (const it of eng.items) {
    if (!it.active || (it.list !== 'pal' && it.list !== 'mdf')) continue;
    if (!groups.includes(it.row.group as FrontGroup) || it.row.roleCode === 'BACK_PANEL') continue;
    const price = it.currency === 'EUR' ? it.price * eur : it.price;
    if (!Number.isFinite(price) || price <= 0) continue;
    const a = (it.row.attributes ?? {}) as AnyRec;
    const area = it.list === 'pal' ? ((Number(a.widthMm) || 2800) * (Number(a.heightMm) || 2070)) / 1e6 : 1;
    out.push({ id: it.engineId, perM2: price / area });
  }
  // ordinea stabila: pretul, apoi id-ul
  return out.sort((x, y) => x.perM2 - y.perM2 || (x.id < y.id ? -1 : 1));
}

interface CachedEstimate {
  dto: Omit<ClaimEstimateDto, 'costs'>;
  costs: NonNullable<ClaimEstimateDto['costs']> | null;
  /** motorul a respins propunerea: doar volumul, nememorat */
  degraded?: boolean;
}

/** eroarea de intrare a motorului (PricingInputError → 400 cu details.pricing, prin engineHttpError) */
function pricingCode(e: unknown): string | null {
  if (!(e instanceof BadRequestException)) return null;
  const pricing = (e.getResponse() as { details?: { pricing?: unknown } } | undefined)?.details?.pricing;
  return typeof pricing === 'string' ? pricing : null;
}
const isEngineInputError = (e: unknown): boolean => pricingCode(e) !== null;

@Injectable()
export class RequestEstimateService {
  private readonly logger = new Logger(RequestEstimateService.name);
  // OR-8a: intervalul se memoreaza in proces pe (preluare, versiunea cererii, amprenta catalogului, versiunea maparii)
  private readonly cache = new Map<string, CachedEstimate>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly resolver: CatalogResolverService,
    private readonly projects: QuotingProjectsService,
    private readonly imports: QuotingImportService,
    private readonly engine: QuotingEngineService,
  ) {}

  /* ------------------------------------------------------------------ volumul ------------------------------------------------------------------ */

  /** Volumul calculat (nescris): propunerea pe implicitele unei firme noi + orele pe catalogul de referinta, prin piscina.
   *  Respingerea motorului → volumul fara ore; 503 / timp depasit / erori de program ies mai departe. OR-8b: si la publicare. */
  async computeVolume(rooms: readonly EstimateRoomInput[], requestVersion: number | null, poolKey: string, label = 'publicare', opts: { timeoutMs?: number } = {}): Promise<{ volume: EstimateVolumeDto; hours: number | null }> {
    const proposal = requestToDraft(rooms, referenceFirmDefaults());
    let hours: number | null = null;
    if (proposal.plans.length) {
      try {
        const t = await this.engine.price(proposalDraft(proposal), referenceEngine(), REFERENCE_TODAY, poolKey, opts);
        hours = round2(Number(t.ore) || 0);
      } catch (e) {
        // doar respingerea propunerii de catre motor (eroare de intrare, determinista): volumul ramane, fara ore;
        // piscina ocupata / timp depasit (503) si orice alta eroare ies mai departe, fara sa se scrie nimic
        if (!isEngineInputError(e)) throw e;
        this.logger.warn(`OR-8a: motorul a respins propunerea de referinta (${label}, v${requestVersion ?? 0}): ${pricingCode(e)}`);
        hours = null;
      }
    }
    return { volume: volumeOf(proposal, requestVersion, hours), hours };
  }

  /** Volumul unei versiuni a cererii: din tabel sau calculat si scris (o data). 503 cand piscina e ocupata (nu se scrie).
   *  persist = false: camerele s-ar putea sa nu fie ale versiunii date (editare in timpul citirii) → calculat, nescris. */
  async volumeFor(requestId: string, requestVersion: number | null, rooms: readonly EstimateRoomInput[], poolKey: string, persist = true): Promise<EstimateVolumeDto> {
    const version = requestVersion ?? 0;
    const where = { requestId_requestVersion_mappingVersion: { requestId, requestVersion: version, mappingVersion: ESTIMATE_MAPPING_VERSION } };
    const row = await this.prisma.requestSizeEstimate.findUnique({ where });
    if (row) return volumeFromRow(row);
    const { volume: v, hours } = await this.computeVolume(rooms, requestVersion, poolKey, requestId);
    if (!persist) return v;
    const data = {
      requestId,
      requestVersion: version,
      mappingVersion: ESTIMATE_MAPPING_VERSION,
      engineVersion: ENGINE_VERSION,
      referenceVersion: REFERENCE_VERSION,
      cabinets: v.cabinets,
      linearLowerM: new Prisma.Decimal(v.linearM.lower),
      linearUpperM: new Prisma.Decimal(v.linearM.upper),
      linearTallM: new Prisma.Decimal(v.linearM.tall),
      fronts: v.fronts,
      referenceHours: hours == null ? null : new Prisma.Decimal(hours),
      coverage: v.rooms as unknown as Prisma.InputJsonValue,
      flags: v.flags,
      status: v.status,
    };
    // doua citiri simultane: primul scrie, al doilea citeste randul scris (aceeasi versiune → aceleasi cifre)
    const saved = await this.prisma.requestSizeEstimate.upsert({ where, create: data, update: {} });
    return volumeFromRow(saved);
  }

  /* ------------------------------------------------------------------ estimarea firmei ------------------------------------------------------------------ */

  async claimEstimate(ctx: CompanyContext, userId: string, claimSlotId: string): Promise<ClaimEstimateDto> {
    const { slot, claim, requestVersion, stable } = await this.imports.loadClaim(ctx, userId, claimSlotId);
    const viewCosts = this.projects.viewCosts(ctx);
    const stamp = await this.projects.catalogStamp(ctx.companyId);
    const key = [claimSlotId, requestVersion ?? 0, stamp, ESTIMATE_MAPPING_VERSION].join('|');
    let hit = this.cache.get(key);
    if (!hit) {
      hit = await this.compute(ctx, slot.requestId, claimSlotId, claim, requestVersion, stable);
      // nememorat: cererea s-a schimbat in timpul citirii sau motorul a respins propunerea (se reincearca la urmatoarea citire)
      if (stable && !hit.degraded) {
        if (this.cache.size >= CACHE_MAX) this.cache.delete(this.cache.keys().next().value as string);
        this.cache.set(key, hit);
      }
    }
    return viewCosts && hit.costs ? { ...hit.dto, costs: hit.costs } : { ...hit.dto };
  }

  private async compute(ctx: CompanyContext, requestId: string, claimSlotId: string, claim: ClaimQuoteContextDto, requestVersion: number | null, stable: boolean): Promise<CachedEstimate> {
    const rooms = estimateRoomsOf(claim.detail.rooms ?? []);
    const volume = await this.volumeFor(requestId, requestVersion, rooms, ctx.companyId, stable);
    const confidence = confidenceOf(volume);
    const eng = await this.resolver.resolve(ctx.companyId, 'v2');
    const firm = this.imports.firmDefaults(eng);
    const own = eng.resolved.rules.construction;

    const covered = new Set(volume.rooms.filter((r) => r.covered).map((r) => r.roomId));
    const groups = frontGroupsOf(rooms, covered);
    const dto: Omit<ClaimEstimateDto, 'costs'> = {
      claimSlotId,
      requestVersion,
      mappingVersion: ESTIMATE_MAPPING_VERSION,
      engineVersion: ENGINE_VERSION,
      volume,
      confidence,
      sale: null,
      rangeUnavailable: false,
      toComplete: 0,
      frontGroups: groups,
    };
    // o propunere respinsa de motor (tip de corp, catalog fara placa…) nu ascunde volumul: intervalul lipseste, nimic memorat;
    // piscina ocupata / timpul depasit raman 503
    try {
      // aceeasi ciorna ca pasul 1 al importului (piesele 3D, bucataria 3D sau propusa), plus camerele din latimi
      const items = this.imports.plansOf(claim, firm).filter((it) => !it.plan.problem);
      const proposal = requestToDraft(rooms, firm, own);
      const widths = proposal.plans.filter((p) => p.method === 'widths');
      const base: QuotingDraft = {
        camere: [
          ...this.imports.roomsFor(items, []),
          ...widths.map((p) => ({ id: cutAtCharBoundary(`cerere-${p.roomId}`.replace(/[^A-Za-z0-9_:-]/g, '_'), 64), tip: p.roomKind, nume: p.roomType }) as DraftRoom),
        ],
        corpuri: [
          ...items.flatMap((it) => it.plan.cabinets.map((c) => materializeCabinet(c, it.plan, it.cameraId, ESTIMATE_BATCH, undefined, own))),
          ...widths.flatMap((p) => p.plan.cabinets.map((c) => materializeCabinet(c, p.plan, cutAtCharBoundary(`cerere-${p.roomId}`.replace(/[^A-Za-z0-9_:-]/g, '_'), 64), ESTIMATE_BATCH, undefined, own))),
        ],
        extra: [],
        ajustari: {},
      };
      if (!base.corpuri.length) return { dto, costs: null };

      // trei variante de front: implicitul firmei (= importul), cel mai ieftin si cel mai scump din categoria ceruta
      const cands = frontCandidates(eng, groups);
      const variants: QuotingDraft[] = [base];
      if (cands.length) {
        variants.push({ ...base, materiale: { palFrontId: cands[0].id } });
        variants.push({ ...base, materiale: { palFrontId: cands[cands.length - 1].id } });
      }
      const today = bucharestToday();
      const totals = await Promise.all(variants.map((d) => this.engine.price(d, eng, today, ctx.companyId)));
      const views = totals.map((t) => ({ t, s: salesOfferView(t) }));
      const byProducts = [...views].sort((a, b) => a.s.totals.products - b.s.totals.products);
      const lo = byProducts[0];
      const hi = byProducts[byProducts.length - 1];
      const vatRate = (x: { s: ReturnType<typeof salesOfferView> }) => (x.s.totals.net > 0 ? x.s.totals.final / x.s.totals.net : 1);
      const net = widenRange(lo.s.totals.net, hi.s.totals.net, confidence);
      dto.sale = { net, final: { low: roundDown(net.low * vatRate(lo)), high: roundUp(net.high * vatRate(hi)) } };
      dto.toComplete = views[0].s.toComplete.length;
      const costOf = (t: AnyRec) => ({ cost: round2(Number(t.cost) || 0), labour: round2(Number(t.man) || 0) });
      return { dto, costs: { low: costOf(lo.t), high: costOf(hi.t), hours: round1(Number(views[0].t.ore) || 0) } };
    } catch (e) {
      // doar respingerea de catre motor pe catalogul firmei (de ex. NO_SHEET_MATERIAL); 503 si erorile de program ies mai departe
      if (!isEngineInputError(e)) throw e;
      this.logger.warn(`OR-8a: motorul a respins estimarea pe catalogul firmei (preluarea ${claimSlotId}): ${pricingCode(e)}`);
      return { dto: { ...dto, rangeUnavailable: true }, costs: null, degraded: true };
    }
  }

  /* ------------------------------------------------------------------ raportul din Admin ------------------------------------------------------------------ */

  /** Ultimele REPORT_SAMPLE cereri publicate: scorul de azi (marimea, creditele, punctele) langa volum si orele de referinta.
   *  Volumele lipsa se calculeaza prin piscina, cu cheia platformei, cate REPORT_CONCURRENCY odata si cel mult
   *  REPORT_COMPUTE_MAX pe citire; cele ramase (sau cu piscina ocupata) apar cu volume = null si se numara la „pending”. */
  async report(): Promise<EstimateReportDto> {
    const [configRows, thresholds, costRows, requests] = await Promise.all([
      this.prisma.projectSizingConfig.findMany({ select: { id: true, key: true, option: true, weight: true } }),
      this.prisma.projectSizeThreshold.findMany({ orderBy: { minScore: 'asc' } }),
      this.prisma.systemSetting.findMany({ where: { key: { in: Object.values(CLAIM_COST_SETTING_KEYS) } }, select: { key: true, value: true } }),
      this.prisma.request.findMany({
        where: { publishedAt: { not: null } },
        orderBy: [{ publishedAt: 'desc' }, { id: 'asc' }],
        take: REPORT_SAMPLE,
        select: {
          id: true,
          publishedAt: true,
          budgetRange: true,
          includesPaidDesign: true,
          rooms: { orderBy: [{ createdAt: 'asc' }, { id: 'asc' }], select: { id: true, roomType: true, flowVersion: true, answers: true, needsDesignHelp: true, approxLengthM: true } },
          versions: { orderBy: { version: 'desc' }, take: 1, select: { version: true } },
        },
      }),
    ]);
    const rules = resolveClaimCostRules(Object.fromEntries(costRows.map((r) => [r.key, r.value])));
    const stored = await this.prisma.requestSizeEstimate.findMany({
      where: { mappingVersion: ESTIMATE_MAPPING_VERSION, requestId: { in: requests.map((r) => r.id) } },
    });
    const storedBy = new Map(stored.map((r) => [`${r.requestId}:${r.requestVersion}`, r]));

    const rows: EstimateReportRowDto[] = requests.map((req) => {
      // scorul de azi, exact ca previzualizarea punctelor (cererile vechi fara raspunsuri nu se pot re-scora)
      let score: EstimateReportRowDto['score'] = null;
      if (req.rooms.length && req.rooms.every((r) => r.answers !== null)) {
        try {
          const entries = req.rooms.flatMap((r) =>
            collectScoreEntries(r.roomType, r.answers as AnswerMap, r.flowVersion ?? undefined, {
              needsDesignHelp: r.needsDesignHelp,
              approxLengthM: r.approxLengthM == null ? null : Number(r.approxLengthM),
            }),
          );
          const s = computeSizing(configRows, thresholds, { scoreEntries: entries, budgetRange: (req.budgetRange ?? 'UNDISCLOSED') as BudgetRange, includesPaidDesign: req.includesPaidDesign }, rules);
          score = { size: s.size as 'SMALL' | 'MEDIUM' | 'LARGE', creditCost: s.creditCost, baseScore: s.baseScore };
        } catch {
          score = null;
        }
      }
      const version = req.versions[0]?.version ?? 0;
      const row = storedBy.get(`${req.id}:${version}`);
      return { requestId: req.id, publishedAt: req.publishedAt!.toISOString(), roomTypes: req.rooms.map((r) => r.roomType), score, volume: row ? volumeFromRow(row) : null };
    });

    // volumele lipsa: cate REPORT_CONCURRENCY odata, cel mult REPORT_COMPUTE_MAX
    const missing = rows.map((r, i) => ({ r, req: requests[i] })).filter((x) => !x.r.volume).slice(0, REPORT_COMPUTE_MAX);
    let next = 0;
    const work = async () => {
      while (next < missing.length) {
        const { r, req } = missing[next++];
        try {
          r.volume = await this.volumeFor(req.id, req.versions[0]?.version ?? null, estimateRoomsOf(req.rooms), REPORT_POOL_KEY);
        } catch (e) {
          if (!(e instanceof ServiceUnavailableException)) throw e;
        }
      }
    };
    await Promise.all(Array.from({ length: REPORT_CONCURRENCY }, work));

    const bySize: EstimateReportSizeSummaryDto[] = SIZES.map((size) => {
      const xs = rows.filter((r) => r.score?.size === size && r.volume && r.volume.status !== 'FAILED').map((r) => r.volume!);
      return {
        size,
        count: rows.filter((r) => r.score?.size === size).length,
        medianCabinets: median(xs.map((v) => v.cabinets)),
        medianLinearM: median(xs.map((v) => round2(v.linearM.lower + v.linearM.upper + v.linearM.tall))),
        medianHours: median(xs.filter((v) => v.referenceHours != null).map((v) => v.referenceHours!)),
      };
    });
    return { mappingVersion: ESTIMATE_MAPPING_VERSION, sampleSize: rows.length, pending: rows.filter((r) => !r.volume).length, rows, bySize };
  }
}
