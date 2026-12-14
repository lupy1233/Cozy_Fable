import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import {
  DEFAULT_NUMBER_PREFIX,
  ENGINE_VERSION,
  PricingInputError,
  cutListV2,
  priceOfferV2,
  priceSnapshot,
  salesOfferView,
  supplyNeedsV2,
  type CutListV2,
  type EngineCatalog,
} from '@marketplace/pricing';
import {
  ERROR_CODES,
  QUOTING_DRAFT_MAX_BYTES,
  quotingDraftSchema,
  quotingProjectCreateSchema,
  quotingProjectUpdateSchema,
  uniqueCabinetIds,
  type QuotingDraft,
} from '@marketplace/shared';
import { Prisma, type QuotingProject, type QuotingProjectVersion } from '@prisma/client';
import { companyCan, type CompanyContext } from '../../common/company-context/company-context';
import { getIdempotentOperation, lockIdempotentOperation, saveIdempotentResult } from '../../common/idempotency/idempotent-operation';
import { PrismaService } from '../../infra/prisma/prisma.service';
import { runTx } from '../../infra/prisma/tx';
import { CatalogResolverService, sectionsFromRow } from './catalog-resolver.service';
import { bucharestToday, parseIfMatch, zodOrBadRequest } from './quoting.helpers';
import { workspaceProjectView } from './quoting-workspace.view';
import { catalogVisuals, withFrozenPlacements } from './scene/quoting-scene.model';
import { SETTING_EUR_RON_RATE } from '../quotes/quotes.constants';

type Db = PrismaService | Prisma.TransactionClient;
type AnyRec = Record<string, unknown>;

export const EMPTY_DRAFT: QuotingDraft = { camere: [], corpuri: [], extra: [], ajustari: {} };
const round2 = (n: unknown) => {
  const x = Number(n);
  return Number.isFinite(x) ? Math.round(x * 100) / 100 : 0;
};

// D-OR-7: cine nu are QUOTING_COSTS_VIEW nu vede pretul unitar al liniilor extra (e cost introdus de firma).
// Liniile extra raman ale celor care vad costurile: la salvarea unui angajat fara drept, se pastreaza cele stocate.
// D-OR-15 (PO 2026-12-10, „Doar montajul pe ore e blocat”): montajul pe ore = oameni × ore × tariful firmei, fara
// adaos, deci din total s-ar afla tariful. Montajul pe ore il seteaza / schimba / sterge doar cine vede costurile;
// angajatul vede doar totalul lui, fara oameni × ore. Montajul ca procent, pe corp sau pe metru (sume scrise de om,
// fara tariful firmei) il poate pune si schimba si angajatul. Celelalte campuri din `ajustari` (discount, transport,
// lei / km) nu inmultesc un tarif al firmei si raman editabile.
export const INSTALL_KEYS = ['montaj', 'montajActiv', 'montajProcent'] as const;
// metodele pe care le poate alege angajatul; motorul calculeaza ORICE alta metoda nevida ca oameni × ore × tarif
// (engine.js, valoareMontaj), deci tot ce nu e una dintre acestea conteaza drept montaj pe ore
const NON_HOURS_INSTALL_METHODS: ReadonlySet<unknown> = new Set(['PERCENT', 'PER_CABINET', 'PER_ML']);
// campurile montajului pe care angajatul nu le vede (draftForViewer) si deci nu le schimba
const HIDDEN_INSTALL_FIELDS = ['people', 'hours'] as const;

export function isHoursInstall(ajustari: unknown): boolean {
  if (!ajustari || typeof ajustari !== 'object') return false;
  const m = (ajustari as AnyRec).montaj;
  if (!m || typeof m !== 'object') return false;
  const method = (m as AnyRec).method;
  return Boolean(method) && !NON_HOURS_INSTALL_METHODS.has(method);
}

// OR-4 2c: implicitele firmei pentru un proiect nou (pagina „Preturi si procente”): montajul si transportul din
// `installationTransport`, discountul din `simple.defaultDiscount`. Se scriu o singura data, la creare, in ajustarile
// ciornei (motorul le citeste de acolo, ca pe orice ajustare); doar cheile pe care ciorna trimisa nu le are. Proiectele
// existente nu se schimba. Montajul pe ore pus de firma ramane al firmei (pinForNonViewer s-a aplicat inainte).
export function seedNewProjectAdjustments(draft: QuotingDraft, sections: ReturnType<typeof sectionsFromRow>): QuotingDraft {
  const aj: AnyRec = { ...((draft.ajustari ?? {}) as AnyRec) };
  const it = sections.installationTransport ?? {};
  const install = it.install;
  if (install && typeof install === 'object' && install.method && !INSTALL_KEYS.some((k) => k in aj)) {
    // in reguli procentul e fractie (0,1 = 10 %, ca toate procentele regulilor); in ajustari motorul il citeste ca procent
    // intreg (dupaDiscount × percent / 100), ca montajProcent
    aj.montaj = install.method === 'PERCENT' && typeof install.percent === 'number' ? { ...install, percent: Math.round(install.percent * 100 * 10_000) / 10_000 } : { ...install };
    aj.montajActiv = false;
  }
  const transport = Number(it.transport);
  if (!('transport' in aj) && Number.isFinite(transport) && transport > 0) aj.transport = transport;
  const d = sections.simple?.defaultDiscount;
  if (d && Number(d.value) > 0 && !('discountVal' in aj) && !('discountTip' in aj)) {
    aj.discountTip = d.tip;
    aj.discountVal = d.value;
  }
  return { ...draft, ajustari: aj as QuotingDraft['ajustari'] };
}

const omit = (o: AnyRec, keys: readonly string[]): AnyRec => Object.fromEntries(Object.entries(o).filter(([k]) => !keys.includes(k)));

export function draftForViewer(draft: QuotingDraft, viewCosts: boolean): AnyRec {
  if (viewCosts) return draft as unknown as AnyRec;
  const aj = (draft.ajustari ?? {}) as AnyRec;
  const montaj = aj.montaj && typeof aj.montaj === 'object' ? omit(aj.montaj as AnyRec, HIDDEN_INSTALL_FIELDS) : aj.montaj;
  return {
    ...draft,
    extra: (draft.extra ?? []).map(({ pret: _pret, ...rest }) => rest),
    ajustari: 'montaj' in aj ? { ...aj, montaj } : aj,
  };
}

// ce poate schimba cine nu vede costurile: totul, mai putin liniile extra (raman cele stocate) si montajul pe ore —
// cand montajul stocat SAU cel trimis e pe ore, cheile montajului raman exact cele stocate (D-OR-15); la un proiect
// nou, `stored` e ciorna goala, deci un montaj pe ore trimis de angajat nu se pastreaza
export function pinForNonViewer(draft: QuotingDraft, stored: Pick<QuotingDraft, 'extra' | 'ajustari'>): QuotingDraft {
  const aj = { ...((draft.ajustari ?? {}) as AnyRec) };
  const st = (stored.ajustari ?? {}) as AnyRec;
  if (isHoursInstall(st) || isHoursInstall(aj)) {
    for (const k of INSTALL_KEYS) {
      if (k in st) aj[k] = st[k];
      else delete aj[k];
    }
  } else if (aj.montaj && typeof aj.montaj === 'object' && !Array.isArray(aj.montaj)) {
    // nonviewer-nonhours-montaj-people-hours-passthrough (runda 3): fara montaj pe ore de nicio parte, montajul trimis
    // se pastreaza, dar oamenii × orele (ascunse angajatului) raman cele stocate; ce trimite el pentru ele se ignora
    const montaj = { ...(aj.montaj as AnyRec) };
    const storedMontaj = st.montaj && typeof st.montaj === 'object' ? (st.montaj as AnyRec) : {};
    for (const k of HIDDEN_INSTALL_FIELDS) {
      if (k in storedMontaj) montaj[k] = storedMontaj[k];
      else delete montaj[k];
    }
    aj.montaj = montaj;
  }
  return { ...draft, extra: stored.extra ?? [], ajustari: aj as QuotingDraft['ajustari'] };
}

// nonviewer-draft-roundtrip-400: ciorna pe care o primeste angajatul (liniile extra fara pret) trebuie sa se poata
// trimite inapoi. Inainte de validare, liniile extra trimise se inlocuiesc cu cele stocate — oricum raman cele stocate
// (pinForNonViewer). Montajul pe ore fara oameni × ore trece de validare (`ajustari` e liber) si pinForNonViewer
// pastreaza montajul stocat.
export function restoreHiddenForNonViewer(rawDraft: unknown, stored: Pick<QuotingDraft, 'extra'>): unknown {
  if (!rawDraft || typeof rawDraft !== 'object' || Array.isArray(rawDraft)) return rawDraft;
  return { ...(rawDraft as AnyRec), extra: stored.extra ?? [] };
}

// OR-4 2b (D-OR-26): setarea firmei se poate porni cat un angajat obisnuit are deschisa ciorna primita fara costuri
// (draftForViewer). Din acel moment el vede costurile, dar ciorna din fila lui e tot cea ascunsa: liniile extra fara
// `pret` si montajul pe ore fara oameni × ore. Doar pentru rolurile care vad costurile DOAR prin setare (angajatul
// obisnuit): o asemenea ciorna se salveaza (si se calculeaza) ca a unui angajat fara costuri, deci campurile ascunse
// raman cele stocate, nu se pierd si nici nu blocheaza salvarea (400 pe `pret` lipsa). Proprietarul / managerul nu
// primesc niciodata ciorna ascunsa: la ei nu se ghiceste nimic (un montaj schimbat din ore in procent e voit).
export function looksHiddenDraft(rawDraft: unknown, stored: Pick<QuotingDraft, 'ajustari'>): boolean {
  if (!rawDraft || typeof rawDraft !== 'object' || Array.isArray(rawDraft)) return false;
  const d = rawDraft as AnyRec;
  if (Array.isArray(d.extra) && d.extra.some((l) => l && typeof l === 'object' && !('pret' in (l as AnyRec)))) return true;
  const sentAj = d.ajustari && typeof d.ajustari === 'object' ? (d.ajustari as AnyRec) : {};
  const st = (stored.ajustari ?? {}) as AnyRec;
  const stMontaj = st.montaj && typeof st.montaj === 'object' ? (st.montaj as AnyRec) : null;
  const sentMontaj = sentAj.montaj && typeof sentAj.montaj === 'object' ? (sentAj.montaj as AnyRec) : null;
  return !!stMontaj && !!sentMontaj && isHoursInstall(sentAj) && HIDDEN_INSTALL_FIELDS.some((k) => k in stMontaj) && HIDDEN_INSTALL_FIELDS.every((k) => !(k in sentMontaj));
}

const draftConflict = (currentRevision: number) =>
  new ConflictException({ code: ERROR_CODES.QUOTING_DRAFT_CONFLICT, message: 'The project was changed by someone else; reload it', details: { currentRevision } });

export interface PricedDraft {
  totals: AnyRec;
}

// Intrarea motorului pentru o ciorna, aceeasi pentru pret, lista de debitare si necesar (OR-4 2b: documentele refac lista
// si necesarul unei versiuni inghetate cu exact optiunile pretului ei — materialele proiectului, catalogul, ziua).
type EngineInput = Pick<EngineCatalog, 'catalog' | 'resolved'>;
const cloneJson = <T>(x: T): T => JSON.parse(JSON.stringify(x));
function engineCall(draft: QuotingDraft, eng: EngineInput, today: string) {
  const offer = { camere: draft.camere, corpuri: draft.corpuri, extra: draft.extra ?? [], ajustari: draft.ajustari ?? {} };
  return { offer: () => cloneJson(offer) as never, catalog: eng.catalog as never, opts: { today, resolved: eng.resolved, projectMaterials: draft.materiale } };
}
const nestedSheetsOf = (cut: unknown): Record<string, { nrPlaci: number }> => {
  const out: Record<string, { nrPlaci: number }> = {};
  const groups = (cut as { peMaterial?: Record<string, { id: string; nesting?: { nrPlaci: number } }> }).peMaterial ?? {};
  for (const g of Object.values(groups)) if (g.nesting) out[g.id] = { nrPlaci: g.nesting.nrPlaci };
  return out;
};
const pricingBadRequest = (e: unknown): never => {
  if (e instanceof PricingInputError) {
    throw new BadRequestException({ code: ERROR_CODES.VALIDATION_ERROR, message: e.message, details: { pricing: e.code } });
  }
  throw e;
};

// lista de debitare a unei ciorne (cu nesting)
export function cutListForDraft(draft: QuotingDraft, eng: EngineInput, today: string): CutListV2 {
  const c = engineCall(draft, eng, today);
  try {
    return cutListV2(c.offer(), c.catalog, c.opts);
  } catch (e) {
    return pricingBadRequest(e);
  }
}

// necesarul pe furnizor, cu placile din nesting (ca pretul cu taxarea pe placi intregi)
export function supplyNeedsForDraft(draft: QuotingDraft, eng: EngineInput, today: string, cut?: CutListV2) {
  const c = engineCall(draft, eng, today);
  try {
    const list = cut ?? cutListV2(c.offer(), c.catalog, c.opts);
    return supplyNeedsV2(c.offer(), c.catalog, { ...c.opts, nestedSheets: nestedSheetsOf(list) });
  } catch (e) {
    return pricingBadRequest(e);
  }
}

// OR-7c: calculul fara lista de debitare, doar pentru geometria corpurilor (scena / planificatorul chatului AI pe 3D):
// desenul corpurilor nu depinde de placile din nesting, doar totalurile.
export function priceDraftGeometry(draft: QuotingDraft, eng: EngineInput, today: string): AnyRec {
  const c = engineCall(draft, eng, today);
  try {
    return priceOfferV2(c.offer(), c.catalog, c.opts) as unknown as AnyRec;
  } catch (e) {
    return pricingBadRequest(e);
  }
}

// Un calcul complet: lista de debitare (placile din nesting, pentru taxarea pe placi intregi), apoi totalurile.
export function priceDraft(draft: QuotingDraft, eng: EngineCatalog, today: string): AnyRec {
  const c = engineCall(draft, eng, today);
  try {
    const cut = cutListV2(c.offer(), c.catalog, c.opts);
    const out = cloneJson(priceOfferV2(c.offer(), c.catalog, { ...c.opts, nestedSheets: nestedSheetsOf(cut) })) as AnyRec;
    // avertizarile catalogului (ex. un articol implicit pe rol ignorat — runda 3) apar langa ale motorului; lista lor separata
    // (avertizariCatalog) le lasa sa ajunga si la cine nu vede costurile: nu contin preturi (runda 4)
    if (eng.warnings?.length) {
      out.avertizari = [...eng.warnings, ...(Array.isArray(out.avertizari) ? out.avertizari : [])];
      out.avertizariCatalog = [...eng.warnings];
    }
    return out;
  } catch (e) {
    return pricingBadRequest(e);
  }
}

@Injectable()
export class QuotingProjectsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly resolver: CatalogResolverService,
  ) {}

  viewCosts(ctx: CompanyContext): boolean {
    return companyCan(ctx, 'QUOTING_COSTS_VIEW');
  }

  // vede costurile doar pentru ca setarea D-OR-26 e pornita (fara setare nu le-ar vedea)
  private costsOnlyBySetting(ctx: CompanyContext): boolean {
    return this.viewCosts(ctx) && !companyCan({ memberRole: ctx.memberRole, permissionSettings: undefined }, 'QUOTING_COSTS_VIEW');
  }

  // OR-5a: si ciorna scrisa de import trece prin aceeasi validare (marimea, schema)
  validateDraft(raw: unknown): QuotingDraft {
    return this.parseDraft(raw);
  }

  private parseDraft(raw: unknown): QuotingDraft {
    if (Buffer.byteLength(JSON.stringify(raw ?? null), 'utf8') > QUOTING_DRAFT_MAX_BYTES) {
      throw new BadRequestException({ code: ERROR_CODES.VALIDATION_ERROR, message: 'Draft exceeds the size limit' });
    }
    return zodOrBadRequest(quotingDraftSchema, raw ?? EMPTY_DRAFT, 'draft');
  }

  // OR-4 runda 2 (G5): id-urile de corp duplicate (proiecte vechi, clienti API) se fac unice la fiecare citire, determinist
  // (uniqueCabinetIds): toti membrii vad aceleasi id-uri, pretul ciornei salvate (doar citire) are cheile listei, iar
  // deschiderea unui proiect nu mai scrie nimic (nici in doar citire, nici doi membri deodata → 409)
  storedDraft(p: QuotingProject): QuotingDraft {
    const parsed = quotingDraftSchema.safeParse(p.draft);
    return uniqueCabinetIds(parsed.success ? parsed.data : (p.draft as unknown as QuotingDraft));
  }

  projectDto(p: QuotingProject, viewCosts: boolean, withDraft = true) {
    return {
      id: p.id,
      number: p.number,
      legacyNumber: p.legacyNumber,
      title: p.title,
      status: p.status,
      requestId: p.requestId,
      claimSlotId: p.claimSlotId,
      sourceRequestVersion: p.sourceRequestVersion,
      client: { name: p.clientName, email: p.clientEmail, phone: p.clientPhone, addressText: p.clientAddressText },
      // proiect migrat din aplicatia veche: statusul si totalul salvate acolo (PO 2026-12-10)
      legacyStatus: p.legacyStatus ?? null,
      legacyTotal: p.legacyTotal == null ? null : Number(p.legacyTotal),
      recipeSet: p.recipeSet,
      draftRevision: p.draftRevision,
      ...(withDraft ? { draft: draftForViewer(this.storedDraft(p), viewCosts) } : {}),
      createdAt: p.createdAt.toISOString(),
      updatedAt: p.updatedAt.toISOString(),
    };
  }

  versionDto(v: QuotingProjectVersion, viewCosts: boolean, detail: boolean) {
    const base = {
      id: v.id,
      projectId: v.projectId,
      versionNo: v.versionNo,
      engineVersion: v.engineVersion,
      currency: v.currency,
      eurRonRate: Number(v.eurRonRate),
      eurRonRateDate: v.eurRonRateDate ? v.eurRonRateDate.toISOString().slice(0, 10) : null,
      createdByUserId: v.createdByUserId,
      createdAt: v.createdAt.toISOString(),
      totals: {
        products: Number(v.productsTotal),
        net: Number(v.netTotal),
        vat: Number(v.vatTotal),
        final: Number(v.finalTotal),
        ...(viewCosts ? { cost: Number(v.costTotal) } : {}),
      },
      ...(viewCosts ? { labourModePriced: v.labourModePriced } : {}),
    };
    if (!detail) return base;
    const data = v.data as unknown as QuotingDraft;
    return {
      ...base,
      data: draftForViewer(data, viewCosts),
      result: viewCosts ? v.result : salesOfferView(v.result as AnyRec),
      ...(viewCosts ? { priceSnapshot: v.priceSnapshot } : {}),
    };
  }

  async requireProject(ctx: CompanyContext, id: string, db: Db = this.prisma): Promise<QuotingProject> {
    const p = await db.quotingProject.findFirst({ where: { id, companyId: ctx.companyId, deletedAt: null } });
    if (!p) throw new NotFoundException({ code: ERROR_CODES.QUOTING_PROJECT_NOT_FOUND, message: 'Quoting project not found' });
    return p;
  }

  async list(ctx: CompanyContext, q: { status?: string; page?: number; pageSize?: number }) {
    const pageSize = Math.min(Math.max(Number(q.pageSize) || 25, 1), 100);
    const page = Math.max(Number(q.page) || 1, 1);
    const status = q.status === 'DRAFT' || q.status === 'SENT' || q.status === 'ARCHIVED' ? q.status : undefined;
    const where: Prisma.QuotingProjectWhereInput = { companyId: ctx.companyId, deletedAt: null, ...(status ? { status } : {}) };
    const [rows, total] = await Promise.all([
      this.prisma.quotingProject.findMany({ where, orderBy: { updatedAt: 'desc' }, skip: (page - 1) * pageSize, take: pageSize }),
      this.prisma.quotingProject.count({ where }),
    ]);
    const viewCosts = this.viewCosts(ctx);
    return { items: rows.map((p) => this.projectDto(p, viewCosts, false)), total, page, pageSize };
  }

  async get(ctx: CompanyContext, id: string) {
    return this.projectDto(await this.requireProject(ctx, id), this.viewCosts(ctx));
  }

  // numarul pe firma si an: incrementul atomic in tranzactie (docs/19 §3.11)
  async nextNumber(tx: Prisma.TransactionClient, companyId: string, prefix: string, year: number): Promise<string> {
    const rows = await tx.$queryRaw<{ last_value: number }[]>`
      INSERT INTO "quoting_number_counters" ("company_id", "year", "last_value") VALUES (${companyId}, ${year}, 1)
      ON CONFLICT ("company_id", "year") DO UPDATE SET "last_value" = "quoting_number_counters"."last_value" + 1
      RETURNING "last_value"`;
    return `${prefix}${year}-${String(Number(rows[0].last_value)).padStart(4, '0')}`;
  }

  async create(ctx: CompanyContext, userId: string, raw: unknown) {
    // nonviewer-draft-roundtrip-400 (runda 3, create): ciorna primita de angajat (linii extra fara pret) se poate trimite
    // ca proiect nou; liniile extra trimise nu conteaza oricum (proiectul nou nu are linii extra de la angajat)
    const nonViewerDraft = !this.viewCosts(ctx) && raw && typeof raw === 'object' && (raw as AnyRec).draft !== undefined;
    const body = nonViewerDraft ? { ...(raw as AnyRec), draft: restoreHiddenForNonViewer((raw as AnyRec).draft, EMPTY_DRAFT) } : raw;
    const input = zodOrBadRequest(quotingProjectCreateSchema, body, 'project');
    const parsed = this.parseDraft(input.draft ?? EMPTY_DRAFT);
    // angajatul fara QUOTING_COSTS_VIEW nu pune linii extra (au pret de cost) si nu seteaza montajul pe ore (D-OR-15)
    const draft = this.viewCosts(ctx) ? parsed : pinForNonViewer(parsed, EMPTY_DRAFT);
    return runTx(this.prisma, 'write', async (tx) => {
      const sections = sectionsFromRow(await this.resolver.rulesRow(ctx.companyId, tx));
      const prefix = sections.document.numberPrefix || DEFAULT_NUMBER_PREFIX;
      const seeded = seedNewProjectAdjustments(draft, sections);
      const number = await this.nextNumber(tx, ctx.companyId, prefix, Number(bucharestToday().slice(0, 4)));
      const p = await tx.quotingProject.create({
        data: {
          companyId: ctx.companyId,
          number,
          title: input.title,
          recipeSet: input.recipeSet ?? 'v2',
          clientName: input.clientName ?? null,
          clientEmail: input.clientEmail ?? null,
          clientPhone: input.clientPhone ?? null,
          clientAddressText: input.clientAddressText ?? null,
          draft: seeded as unknown as Prisma.InputJsonValue,
          createdByUserId: userId,
        },
      });
      return this.projectDto(p, this.viewCosts(ctx));
    });
  }

  // blocare optimista: If-Match = draftRevision; alt numar → 409 QUOTING_DRAFT_CONFLICT cu revizia curenta
  async update(ctx: CompanyContext, id: string, ifMatch: string | undefined, raw: unknown) {
    const expected = parseIfMatch(ifMatch);
    let viewCosts = this.viewCosts(ctx);
    let body = raw;
    let found: QuotingProject | undefined;
    if (viewCosts && this.costsOnlyBySetting(ctx) && raw && typeof raw === 'object' && (raw as AnyRec).draft !== undefined) {
      found = await this.requireProject(ctx, id);
      if (looksHiddenDraft((raw as AnyRec).draft, this.storedDraft(found))) viewCosts = false;
    }
    if (!viewCosts && raw && typeof raw === 'object' && (raw as AnyRec).draft !== undefined) {
      found ??= await this.requireProject(ctx, id);
      // nonviewer-pin-stale-stored-ifmatch-ahead (runda 3): ciorna angajatului se fixeaza pe cea citita acum; cu alta
      // revizie decat cea citita (si una „din viitor”, care ar deveni curenta prin salvarea altcuiva intre citire si
      // scriere) s-ar fixa pe o ciorna veche → 409 inainte de orice
      // (revizia din raspuns e cea de acum, recitita: in cursa, alta salvare a avansat-o intre timp)
      if (found.draftRevision !== expected) throw draftConflict((await this.requireProject(ctx, id)).draftRevision);
      body = { ...(raw as AnyRec), draft: restoreHiddenForNonViewer((raw as AnyRec).draft, this.storedDraft(found)) };
    }
    const input = zodOrBadRequest(quotingProjectUpdateSchema, body, 'project');
    const current = found ?? (await this.requireProject(ctx, id));
    const data: Prisma.QuotingProjectUpdateManyMutationInput = { draftRevision: { increment: 1 } };
    if (input.title !== undefined) data.title = input.title;
    if (input.status !== undefined) data.status = input.status;
    for (const k of ['clientName', 'clientEmail', 'clientPhone', 'clientAddressText'] as const) {
      if (input[k] !== undefined) data[k] = input[k];
    }
    if (input.draft) {
      const parsed = this.parseDraft(input.draft);
      // angajatul fara QUOTING_COSTS_VIEW nu vede si nu schimba liniile extra si montajul (raman cele stocate)
      const draft = viewCosts ? parsed : pinForNonViewer(parsed, this.storedDraft(current));
      data.draft = draft as unknown as Prisma.InputJsonValue;
    }
    const res = await this.prisma.quotingProject.updateMany({
      where: { id, companyId: ctx.companyId, deletedAt: null, draftRevision: expected },
      data,
    });
    if (res.count === 0) throw draftConflict((await this.requireProject(ctx, id)).draftRevision);
    return this.get(ctx, id);
  }

  async remove(ctx: CompanyContext, id: string) {
    await this.requireProject(ctx, id);
    await this.prisma.quotingProject.updateMany({ where: { id, companyId: ctx.companyId, deletedAt: null }, data: { deletedAt: new Date() } });
    return { id, deleted: true };
  }

  // OR-7c (chatul AI pe 3D): ciorna trimisa de interfata asa cum o vede serverul — aceeasi regula ca la /calculate: cine nu
  // vede costurile (sau a trimis ciorna ascunsa dupa pornirea setarii D-OR-26) primeste liniile extra si montajul stocate
  // (restoreHiddenForNonViewer + pinForNonViewer). `viewCosts` spune ce forma a ciornei se intoarce (draftForViewer).
  workingDraft(ctx: CompanyContext, p: QuotingProject, bodyDraft: unknown): { draft: QuotingDraft; viewCosts: boolean } {
    const viewCosts = this.viewCosts(ctx);
    const stored = this.storedDraft(p);
    const pin = !viewCosts || (this.costsOnlyBySetting(ctx) && looksHiddenDraft(bodyDraft, stored));
    let draft = this.parseDraft(pin ? restoreHiddenForNonViewer(bodyDraft, stored) : bodyDraft);
    if (pin) draft = pinForNonViewer(draft, stored);
    return { draft, viewCosts };
  }

  // calculul ciornei stocate (sau a celei trimise, nesalvata) cu catalogul de azi; nu scrie nimic.
  // D-OR-12: dupa expirare (doar citire) se calculeaza numai ciorna salvata — o ciorna trimisa in cerere ar fi
  // unealta de ofertare folosita fara abonament (editare fara salvare).
  async calculate(ctx: CompanyContext, id: string, raw?: unknown) {
    const p = await this.requireProject(ctx, id);
    const bodyDraft = raw && typeof raw === 'object' ? (raw as AnyRec).draft : undefined;
    const readOnly = ctx.quotingAccess === 'READ_ONLY';
    // OR-4: ciorna trimisa s-a ignorat (doar citire) → raspunsul o spune, ca interfata sa nu arate pretul ciornei salvate
    // langa editarile locale (trece in modul doar citire si reincarca ciorna salvata)
    const usedSavedDraft = Boolean(bodyDraft) && readOnly;
    const viewCosts = this.viewCosts(ctx);
    // D-OR-26: ciorna ascunsa trimisa dupa pornirea setarii se calculeaza cu campurile stocate (looksHiddenDraft)
    const pin = !viewCosts || (this.costsOnlyBySetting(ctx) && !!bodyDraft && !readOnly && looksHiddenDraft(bodyDraft, this.storedDraft(p)));
    let draft = bodyDraft && !readOnly ? this.parseDraft(pin ? restoreHiddenForNonViewer(bodyDraft, this.storedDraft(p)) : bodyDraft) : this.storedDraft(p);
    if (pin) draft = pinForNonViewer(draft, this.storedDraft(p));
    const eng = await this.resolver.resolve(ctx.companyId, p.recipeSet as 'v1' | 'v2');
    const totals = priceDraft(draft, eng, bucharestToday());
    // OR-4: angajatul primeste si detaliile pe corp pentru spatiul de lucru (desen, avertizari, „ce intra”), fara costuri
    const flag = usedSavedDraft ? { usedSavedDraft: true as const } : {};
    return viewCosts
      ? { engineVersion: ENGINE_VERSION, totals, ...flag }
      : { engineVersion: ENGINE_VERSION, sales: salesOfferView(totals), ...workspaceProjectView(totals), ...flag };
  }

  // OR-4 etapa 2a, runda 1 — estimarea pe metru (docs/19 §10.4). Se calculeaza ciorna trimisa (camera si corpurile
  // estimarii, materialele proiectului) cu `extra: []` si `ajustari: {}` puse de server, pentru toti membrii:
  //  - liniile extra si montajul proiectului nu intra (nu se restaureaza si nu se fixeaza ca la /calculate: estimarea nu are
  //    ce pastra din proiect), deci angajatul vede acelasi pret de vanzare ca proprietarul in browser (estimatePerMeterV2);
  //  - un montaj trimis nu se calculeaza: din oameni × ore nu se poate afla tariful firmei (D-OR-15);
  //  - materialele n-au campuri ascunse celor fara costuri (draftForViewer ascunde doar pretul liniilor extra si oamenii ×
  //    orele montajului), deci se iau din cerere, ca la /calculate; aceleasi limite (marimea ciornei, schema, motorul).
  // Raspunsul e cel de la /calculate pentru acelasi membru: totalurile pentru cine vede costurile, altfel vederea de vanzare.
  async estimate(ctx: CompanyContext, id: string, raw?: unknown) {
    const p = await this.requireProject(ctx, id);
    const body = raw && typeof raw === 'object' ? (raw as AnyRec).draft : undefined;
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      throw new BadRequestException({ code: ERROR_CODES.VALIDATION_ERROR, message: 'The estimate draft is required' });
    }
    const draft = this.parseDraft({ ...(body as AnyRec), extra: [], ajustari: {} });
    const viewCosts = this.viewCosts(ctx);
    const eng = await this.resolver.resolve(ctx.companyId, p.recipeSet as 'v1' | 'v2');
    const totals = priceDraft(draft, eng, bucharestToday());
    return viewCosts
      ? { engineVersion: ENGINE_VERSION, totals }
      : { engineVersion: ENGINE_VERSION, sales: salesOfferView(totals), ...workspaceProjectView(totals) };
  }

  // OR-4 (engine-snapshot-never-refreshed) — amprenta a tot ce citeste CatalogResolverService.resolve pentru firma:
  // selectiile si articolele furnizorilor din ele, articolele proprii, implicitele pe rol, retetele (platforma + firma),
  // regulile, cursul EUR. Numarul de randuri intra si el, ca o stergere sa schimbe amprenta. O singura interogare, ieftina
  // (indecsii pe company_id); /quoting/access o intoarce, interfata reincarca datele motorului cand se schimba.
  async catalogStamp(companyId: string): Promise<string> {
    const rows = await this.prisma.$queryRaw<{ stamp: string }[]>`
      SELECT md5(concat_ws('|',
        (SELECT count(*) || ':' || coalesce(max(updated_at)::text, '') FROM company_catalog_selections WHERE company_id = ${companyId}),
        (SELECT coalesce(max(s.updated_at)::text, '') FROM supplier_catalog_items s JOIN company_catalog_selections c ON c.supplier_item_id = s.id WHERE c.company_id = ${companyId}),
        (SELECT count(*) || ':' || coalesce(max(updated_at)::text, '') FROM company_catalog_items WHERE company_id = ${companyId}),
        (SELECT count(*) || ':' || coalesce(max(updated_at)::text, '') FROM company_role_defaults WHERE company_id = ${companyId}),
        (SELECT count(*) || ':' || coalesce(max(updated_at)::text, '') FROM quantity_recipes WHERE company_id = ${companyId} OR company_id IS NULL),
        (SELECT count(*) || ':' || coalesce(max(updated_at)::text, '') FROM company_pricing_rules WHERE company_id = ${companyId}),
        (SELECT coalesce(max(updated_at)::text, '') FROM system_settings WHERE key = ${SETTING_EUR_RON_RATE})
      )) AS stamp`;
    return rows[0]?.stamp ?? '';
  }

  // OR-4 — datele motorului pentru calculul pe loc din browser (doar QUOTING_COSTS_VIEW, docs/19 §4.2): aceeasi
  // fotografie de pret ca la inghetare (priceSnapshot, JSON fara NaN pierdut) plus ziua de azi a serverului, ca
  // browserul sa calculeze cu exact aceleasi date ca /calculate. Garda de permisiune e pe ruta; aici e a doua plasa.
  async engine(ctx: CompanyContext, id: string) {
    if (!this.viewCosts(ctx)) {
      throw new ForbiddenException({ code: ERROR_CODES.FORBIDDEN, message: 'Your role in the company does not allow this action', details: { permission: 'QUOTING_COSTS_VIEW' } });
    }
    const p = await this.requireProject(ctx, id);
    // amprenta INAINTEA datelor: o schimbare intre cele doua citiri lasa amprenta mai veche decat datele, deci /access
    // (amprenta noua) cere inca o reincarcare — niciodata invers (date vechi sub o amprenta noua)
    const catalogStamp = await this.catalogStamp(ctx.companyId);
    const eng = await this.resolver.resolve(ctx.companyId, p.recipeSet as 'v1' | 'v2');
    return { engineVersion: ENGINE_VERSION, today: bucharestToday(), recipeSet: p.recipeSet, catalogStamp, snapshot: priceSnapshot(eng), catalogWarnings: [...(eng.warnings ?? [])] };
  }

  // inghetarea: versiunea poarta datele, fotografia de pret, rezultatul si totalurile; nu se mai modifica
  async freeze(ctx: CompanyContext, userId: string, id: string) {
    const viewCosts = this.viewCosts(ctx);
    return runTx(this.prisma, 'write', async (tx) => {
      await lockIdempotentOperation(tx);
      const locked = await tx.$queryRaw<{ id: string }[]>`
        SELECT "id" FROM "quoting_projects" WHERE "id" = ${id} AND "company_id" = ${ctx.companyId} AND "deleted_at" IS NULL FOR UPDATE`;
      if (!locked.length) throw new NotFoundException({ code: ERROR_CODES.QUOTING_PROJECT_NOT_FOUND, message: 'Quoting project not found' });
      const p = await this.requireProject(ctx, id, tx);
      if (p.status === 'ARCHIVED') {
        throw new ConflictException({ code: ERROR_CODES.QUOTING_VERSION_IMMUTABLE, message: 'Archived projects cannot get new versions' });
      }
      const draft = this.storedDraft(p);
      const eng = await this.resolver.resolve(ctx.companyId, p.recipeSet as 'v1' | 'v2', tx);
      const totals = priceDraft(draft, eng, bucharestToday());
      // OR-7a: fotografia tine si aspectul materialelor (culoare, luciu, fibra), iar datele tin locurile rezolvate din camera,
      // ca 3D-ul versiunii (firma, client, cadrele trimise) sa nu se schimbe cand se schimba catalogul sau asezarea automata
      const snap = { ...priceSnapshot(eng), visuals: catalogVisuals(eng) };
      const frozenData = withFrozenPlacements(draft, totals);
      const last = await tx.quotingProjectVersion.aggregate({ where: { projectId: id }, _max: { versionNo: true } });
      const v = await tx.quotingProjectVersion.create({
        data: {
          projectId: id,
          versionNo: (last._max.versionNo ?? 0) + 1,
          data: frozenData as unknown as Prisma.InputJsonValue,
          priceSnapshot: snap as unknown as Prisma.InputJsonValue,
          result: totals as Prisma.InputJsonValue,
          engineVersion: ENGINE_VERSION,
          costTotal: round2(totals.cost),
          productsTotal: round2(totals.produse),
          netTotal: round2(totals.net),
          vatTotal: round2(totals.tva),
          finalTotal: round2(totals.final),
          currency: 'RON',
          eurRonRate: new Prisma.Decimal(eng.resolved.rules.eurRate.toFixed(4)),
          eurRonRateDate: eng.resolved.rules.eurRateUpdatedAt ? new Date(`${eng.resolved.rules.eurRateUpdatedAt}T00:00:00Z`) : null,
          labourModePriced: eng.resolved.rules.labourPricedBy === 'B' ? 'B' : 'A',
          createdByUserId: userId,
        },
      });
      const out = this.versionDto(v, viewCosts, true);
      if (getIdempotentOperation()?.transactional) await saveIdempotentResult(tx, out);
      return out;
    });
  }

  async listVersions(ctx: CompanyContext, id: string) {
    await this.requireProject(ctx, id);
    const rows = await this.prisma.quotingProjectVersion.findMany({ where: { projectId: id }, orderBy: { versionNo: 'desc' } });
    const viewCosts = this.viewCosts(ctx);
    return rows.map((v) => this.versionDto(v, viewCosts, false));
  }

  async getVersion(ctx: CompanyContext, id: string, versionNo: number) {
    await this.requireProject(ctx, id);
    const v = await this.prisma.quotingProjectVersion.findUnique({ where: { projectId_versionNo: { projectId: id, versionNo } } });
    if (!v) throw new NotFoundException({ code: ERROR_CODES.QUOTING_PROJECT_NOT_FOUND, message: 'Version not found' });
    return this.versionDto(v, this.viewCosts(ctx), true);
  }

  // D-OR-12: proiectul ramane exportabil si dupa expirarea abonamentului (cu aceleasi reguli de vizibilitate)
  async exportProject(ctx: CompanyContext, id: string) {
    const p = await this.requireProject(ctx, id);
    const viewCosts = this.viewCosts(ctx);
    const versions = await this.prisma.quotingProjectVersion.findMany({ where: { projectId: id }, orderBy: { versionNo: 'asc' } });
    return {
      exportedAt: new Date().toISOString(),
      engineVersion: ENGINE_VERSION,
      project: this.projectDto(p, viewCosts),
      versions: versions.map((v) => this.versionDto(v, viewCosts, true)),
    };
  }
}
