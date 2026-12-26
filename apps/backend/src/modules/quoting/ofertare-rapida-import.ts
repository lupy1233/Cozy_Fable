import { randomUUID } from 'node:crypto';
import {
  ENGINE_VERSION,
  MAX_NESTED_PIECES,
  catalogRowsFromLegacy,
  nestedPieceCountV2,
  priceSnapshot,
  ratesFromLegacySettings,
  type CompanyItemRow,
  type EngineCatalog,
  type LegacyCatalogRows,
  type PlatformRates,
  type RuleSections,
} from '@marketplace/pricing';
import { quotingDraftSchema, quotingRuleSectionsSchema, type QuotingDraft } from '@marketplace/shared';
import { Prisma, type CompanyCatalogItem, type CompanyCatalogSelection, type PrismaClient } from '@prisma/client';
import type { PrismaService } from '../../infra/prisma/prisma.service';
import { CatalogResolverService, sectionsFromRow, supplierItemRow } from './catalog-resolver.service';
import { engineConfigSchema, enginePoolOptions } from '../../config/engine-config';
import { EnginePool } from './engine/engine-pool';
import { engineData } from './engine/quoting-engine.service';

// OR-3 — migrarea primei firme din aplicatia veche (docs/19 §8.2). Sursa = exportul prin API-ul vechi
// (/api/materiale, /api/setari, /api/sabloane, /api/oferte/:id), salvat de PO intr-un fisier JSON in afara depozitului.
// Idempotent: cheia e id-ul vechi (articole, selectii) si numarul vechi OF-YYYY-NNNN (proiecte).
// Acceptarea: pe fiecare oferta, motorul nou cu datele migrate (citite inapoi din baza, prin CatalogResolver)
// da totaluri egale la ban cu motorul vechi (copia inghetata din @marketplace/pricing), la cursul exportului.
// Dupa review (2026-12-10):
//  - proba (--dry-run) ruleaza EXACT acelasi drum ca scrierea, intr-o tranzactie anulata la final (mig-1, fidelitate);
//  - o oferta noua cu diferente neasteptate fata de motorul vechi opreste scrierea (poarta de paritate, mig-1);
//  - „diferenta asteptata” = refacuta la ban cand articolele inactive se taxeaza ca in aplicatia veche (mig-2);
//  - runda 2: o oferta cu prea multe piese pentru nesting (MAX_NESTED_PIECES) e o eroare pe oferta, verificata inainte
//    de motorul vechi (care ar bloca procesul); un id vechi nu ajunge niciodata pe doua randuri (selectie si articol
//    propriu): schimbarea de tip la a doua rulare e o divergenta, iar cu --overwrite randul vechi se retrage; un articol
//    implicit sters de firma e tot o divergenta; proba nu mai blocheaza randul firmei (doar un lacat consultativ);
//  - a doua rulare nu suprascrie in tacere catalogul firmei: orice rand deja migrat care s-ar schimba (articole,
//    selectii, roluri, reguli, arhivare) se listeaza, iar scrierea cere --overwrite (legacy-reimport-overwrites, mig-6);
//  - ofertele trimise / acceptate / refuzate intra arhivate, cu statusul vechi, data si totalul salvat
//    (PO 2026-12-10, mig-5).
// Sprintul 18b (D-OR-37) — „clean import”: pe platforma nu intra date despre clientii din afara platformei. Din oferta
// veche nu se citesc clientul, contactul, numele proiectului (de regula numele clientului) si notele (text liber);
// titlul e mereu „Oferta veche <numar>”. Raportul numara doar ofertele care aveau astfel de date, fara sa le afiseze.

// D-OR-37: doar campurile citite. Exportul vechi are si client, clientContact, proiect si note: nu se citesc niciodata
// (cheile lor se verifica doar ca existente, in legacyClientDataKeys, pentru raport).
export interface LegacyOffer {
  id?: string;
  numar?: string;
  data?: string;
  status?: string;
  total?: number;
  snapshot?: { final?: number };
  camere?: unknown[];
  corpuri?: unknown[];
  extra?: unknown[];
  ajustari?: Record<string, unknown>;
}

// D-OR-37: cheile ofertei vechi care pot purta date despre client. Nu se citeste valoarea, doar daca e completata.
export const LEGACY_CLIENT_DATA_KEYS = ['client', 'clientContact', 'proiect', 'note'] as const;
// D-OR-37 (revizia 18b): textul liber de pe corpurile / camerele vechi (observatiile de productie, indiciul de material si
// increderea citirii AI, notele) si orice cheie de contact. Motorul nu le citeste (paritatea nu depinde de ele): nu se aduc.
export const LEGACY_FREE_TEXT_KEYS = ['observatii', 'materialHint', 'incredere', 'nota', 'note', 'notite', 'comentariu', 'client', 'contact', 'telefon', 'email', 'adresa'] as const;
const filled = (v: unknown): boolean =>
  typeof v === 'string' ? v.trim() !== '' : !!v && typeof v === 'object' && Object.values(v as Record<string, unknown>).some(filled);
const rows = (v: unknown): Record<string, unknown>[] => (Array.isArray(v) ? v.map((x) => ((x ?? {}) as Record<string, unknown>)) : []);
export function hasLegacyClientData(o: unknown): boolean {
  const r = (o ?? {}) as Record<string, unknown>;
  if (LEGACY_CLIENT_DATA_KEYS.some((k) => filled(r[k]))) return true;
  return [...rows(r.corpuri), ...rows(r.camere)].some((x) => LEGACY_FREE_TEXT_KEYS.some((k) => filled(x[k])));
}
// scoate cheile de text liber dintr-un rand (corp / camera); numele cheilor scoase (completate) merg in raport, fara valori
function withoutFreeText(row: Record<string, unknown>, prefix: string, dropped: Set<string>): Record<string, unknown> {
  const out = { ...row };
  for (const k of LEGACY_FREE_TEXT_KEYS) {
    if (!(k in out)) continue;
    if (filled(out[k])) dropped.add(`${prefix}.${k}`);
    delete out[k];
  }
  return out;
}
export const legacyProjectTitle = (number: string) => `Oferta veche ${number}`;

export interface OfertareRapidaExport {
  materiale: Record<string, unknown>;
  setari?: Record<string, unknown>;
  sabloane?: { id?: string; nume?: string; tipCamera?: string; optiuni?: Record<string, unknown>; corpuri?: unknown[] }[];
  oferte?: LegacyOffer[];
  // contorul vechi nu e in API (sta in fisierul de configurare, care nu se citeste): PO il scrie de mana, optional
  contor?: { an: number; ultimul: number };
}

export interface OfferCheck {
  number: string;
  status: 'NEW' | 'EXISTS' | 'ERROR';
  equalAtBan: boolean | null;
  differences: string[];
  expected: boolean;
  usesInactive: string[];
  finalLegacy: number | null;
  finalNew: number | null;
  finalAtPlatformRate: number | null;
  // PO 2026-12-10: statusul din aplicatia veche (trimisa / acceptata / refuzata) si totalul salvat acolo
  legacyStatus: LegacyStatus | null;
  savedTotal: number | null;
  savedTotalMatches: boolean | null;
  errors: string[];
}

export interface ImportReport {
  dryRun: boolean;
  companyId: string;
  catalog: { create: number; update: number; unchanged: number; retired: number; selections: number; companyItems: number; roleDefaults: number };
  legacy: LegacyCatalogRows['report'];
  rulesChanged: boolean;
  // randurile deja migrate pe care rularea le-ar schimba (catalogul firmei sau exportul s-au schimbat); scrierea cere overwrite
  divergences: string[];
  overwrite: boolean;
  firm: { nameMatches: boolean | null; cuiMatches: boolean | null };
  templates: { created: number; existing: number };
  offers: OfferCheck[];
  counters: { year: number; lastValue: number }[];
  rates: { legacy: PlatformRates; platform: PlatformRates };
  errors: string[];
  batchId: string | null;
  // D-OR-37: ofertele scrise (sau, in proba, care s-ar scrie) care aveau date despre client sau text liber (client,
  // contact, nume de proiect, note, observatiile corpurilor) lasate deoparte
  clientDataSkipped: number;
}

// cheile totalurilor motorului (aceleasi in motorul vechi si in v2); toate trebuie sa existe
const TOTAL_KEYS = ['cost', 'mat', 'fer', 'man', 'produse', 'discount', 'dupaDiscount', 'montaj', 'transport', 'net', 'tva', 'final', 'ajustarePlaci'];
const NUMBER_RE = /^OF-(\d{4})-(\d{4})$/;
export const LEGACY_STATUSES = ['trimisa', 'acceptata', 'refuzata'] as const;
export type LegacyStatus = (typeof LEGACY_STATUSES)[number];
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const EXTRA_KEYS = ['nume', 'cod', 'furnizor', 'um', 'cant', 'pret'] as const;
const clone = <T>(x: T): T => JSON.parse(JSON.stringify(x)) as T;
const ban = (a: unknown, b: unknown) => Math.round(Number(a) * 100) === Math.round(Number(b) * 100);
const numeric4 = (v: unknown) => (v === null || v === undefined || !Number.isFinite(Number(v)) ? null : new Prisma.Decimal(Number(v).toFixed(4)));
const json = (x: unknown) => x as Prisma.InputJsonValue;
// comparatie fara ordinea cheilor si fara campurile undefined (ca dupa drumul prin jsonb)
const stable = (x: unknown): string =>
  JSON.stringify(JSON.parse(JSON.stringify(x ?? null)), (_k, v: unknown) =>
    v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.entries(v as Record<string, unknown>).sort(([a], [b]) => a.localeCompare(b))) : v,
  );
const str = (v: unknown, max: number) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : null);

// ciorna din oferta veche: aceleasi corpuri / camere (motorul le citeste la fel), liniile extra pe campurile cunoscute
export function draftFromLegacyOffer(o: LegacyOffer): { draft: QuotingDraft | null; errors: string[]; dropped: string[] } {
  const dropped = new Set<string>();
  const extra = (o.extra ?? []).map((x) => {
    const r = (x ?? {}) as Record<string, unknown>;
    for (const k of Object.keys(r)) if (!(EXTRA_KEYS as readonly string[]).includes(k)) dropped.add(`extra.${k}`);
    const line: Record<string, unknown> = { cant: Number(r.cant ?? 0), pret: Number(r.pret ?? 0) };
    for (const k of ['nume', 'cod', 'furnizor', 'um'] as const) if (typeof r[k] === 'string' && r[k]) line[k] = r[k];
    return line;
  });
  const corpuri = (o.corpuri ?? []).map((c, i) => {
    const r = withoutFreeText((c ?? {}) as Record<string, unknown>, 'corpuri', dropped);
    if (!r.id) r.id = `c${i + 1}`;
    if (!r.tip) r.tip = 'custom';
    return r;
  });
  const parsed = quotingDraftSchema.safeParse({
    camere: rows(o.camere).map((c) => withoutFreeText(c, 'camere', dropped)),
    corpuri,
    extra,
    ajustari: o.ajustari ?? {},
    // D-OR-37: notele ofertei vechi (text liber) nu se aduc
  });
  if (!parsed.success) return { draft: null, errors: parsed.error.issues.slice(0, 5).map((i) => `${i.path.join('.')}: ${i.message}`), dropped: [...dropped] };
  return { draft: parsed.data, errors: [], dropped: [...dropped] };
}

// doar informativ (lista din raport); daca o diferenta e „asteptata” se decide prin recalcul (mig-2)
function inactiveIdsIn(draft: QuotingDraft, cat: Record<string, unknown>): string[] {
  const text = JSON.stringify(draft);
  const out: string[] = [];
  for (const list of Object.values(cat)) {
    if (!Array.isArray(list)) continue;
    for (const x of list as { id?: string; activ?: boolean }[]) if (x?.id && x.activ === false && text.includes(`"${x.id}"`)) out.push(x.id);
  }
  return out;
}

function firmBlock(setari: Record<string, unknown>) {
  const f = (setari.firma ?? {}) as Record<string, unknown>;
  return { name: str(f.nume, 200), cui: str(f.cui, 40), slogan: str(f.slogan, 200), phone: str(f.telefon, 40), email: str(f.email, 254), address: str(f.adresa, 300), terms: str(f.conditii, 5_000) };
}

// proba: acelasi drum, anulat la final
class DryRunRollback extends Error {}

const day = (d: Date | null | undefined) => (d ? d.toISOString() : null);
const dec = (v: Prisma.Decimal | null | undefined) => (v == null ? null : v.toString());
const jsonOrNull = (v: unknown) => (v === null || v === undefined || v === Prisma.JsonNull ? null : v);

// ce scrie migrarea pe un articol propriu (aceleasi campuri si la creare, si la actualizare)
function itemData(r: CompanyItemRow, batchId: string | null) {
  return {
    roleCode: r.roleCode, group: r.group, supplierName: r.supplierName, supplierCode: r.supplierCode, nameRo: r.nameRo, nameEn: r.nameEn ?? null,
    unit: r.unit, listPrice: numeric4(r.listPrice), currency: r.currency, attributes: json(r.attributes ?? {}), colorHex: r.colorHex ?? null,
    gloss: r.gloss ?? null, grain: r.grain ?? null, priceStatus: r.priceStatus, priceUpdatedAt: r.priceUpdatedAt ? new Date(r.priceUpdatedAt) : null,
    priceSource: 'FILE_IMPORT' as const, lastImportBatchId: batchId, position: r.position ?? null, isActive: r.isActive, archivedAt: null,
  };
}

// campurile scrise care difera de randul din baza (comparatie pe valori, ca dupa drumul prin baza)
function itemDiff(cur: CompanyCatalogItem, r: CompanyItemRow): string[] {
  const want = itemData(r, null);
  const out: string[] = [];
  const eq = (k: string, a: unknown, b: unknown) => {
    if (stable(a) !== stable(b)) out.push(k);
  };
  eq('roleCode', cur.roleCode, want.roleCode);
  eq('group', cur.group, want.group);
  eq('supplierName', cur.supplierName, want.supplierName);
  eq('supplierCode', cur.supplierCode, want.supplierCode);
  eq('nameRo', cur.nameRo, want.nameRo);
  eq('nameEn', cur.nameEn, want.nameEn);
  eq('unit', cur.unit, want.unit);
  eq('listPrice', dec(cur.listPrice), dec(want.listPrice));
  eq('currency', cur.currency, want.currency);
  eq('attributes', cur.attributes, r.attributes ?? {});
  eq('colorHex', cur.colorHex, want.colorHex);
  eq('gloss', cur.gloss, want.gloss);
  eq('grain', cur.grain, want.grain);
  eq('priceStatus', cur.priceStatus, want.priceStatus);
  eq('priceUpdatedAt', day(cur.priceUpdatedAt), day(want.priceUpdatedAt));
  eq('priceSource', cur.priceSource, want.priceSource);
  eq('position', cur.position, want.position);
  eq('isActive', cur.isActive, want.isActive);
  if (cur.archivedAt) out.push('archivedAt');
  return out;
}

function selectionData(s: LegacyCatalogRows['selections'][number], batchId: string | null) {
  return {
    isActive: s.isActive, priceOverride: numeric4(s.priceOverride), currencyOverride: s.currencyOverride,
    variantPriceOverrides: s.variantPriceOverrides ? json(s.variantPriceOverrides) : Prisma.JsonNull, priceStatus: s.priceStatus,
    priceUpdatedAt: s.priceUpdatedAt ? new Date(s.priceUpdatedAt) : null, priceSource: 'FILE_IMPORT' as const, lastImportBatchId: batchId,
    legacyId: s.legacyId ?? null, position: s.position ?? null,
  };
}

function selectionDiff(cur: CompanyCatalogSelection, s: LegacyCatalogRows['selections'][number]): string[] {
  const want = selectionData(s, null);
  const out: string[] = [];
  const eq = (k: string, a: unknown, b: unknown) => {
    if (stable(a) !== stable(b)) out.push(k);
  };
  eq('isActive', cur.isActive, want.isActive);
  eq('priceOverride', dec(cur.priceOverride), dec(want.priceOverride));
  eq('currencyOverride', cur.currencyOverride, want.currencyOverride);
  eq('variantPriceOverrides', jsonOrNull(cur.variantPriceOverrides), jsonOrNull(s.variantPriceOverrides ?? null));
  eq('priceStatus', cur.priceStatus, want.priceStatus);
  eq('priceUpdatedAt', day(cur.priceUpdatedAt), day(want.priceUpdatedAt));
  eq('priceSource', cur.priceSource, want.priceSource);
  eq('legacyId', cur.legacyId, want.legacyId);
  eq('position', cur.position, want.position);
  return out;
}

/** ce foloseste importul din piscina de calcul (testele o pot inveli) */
export type EngineRunner = Pick<EnginePool, 'run'>;

export async function importOfertareRapida(
  prisma: PrismaClient,
  opts: { companyId: string; data: OfertareRapidaExport; dryRun: boolean; today: string; userId?: string; overwrite?: boolean; engine?: EngineRunner },
): Promise<ImportReport> {
  // PR-1: motorul vechi (oracolul) si cel nou ruleaza in piscina de workeri, cu aceleasi limite ca serverul (configuratia
  // QUOTING_ENGINE_*): o oferta care depaseste timpul apare in raport ca eroare, restul continua
  const own = opts.engine ? null : new EnginePool(enginePoolOptions(engineConfigSchema.parse(process.env)));
  try {
    return await runImport(prisma, opts, opts.engine ?? own!);
  } finally {
    await own?.close();
  }
}

async function runImport(
  prisma: PrismaClient,
  opts: { companyId: string; data: OfertareRapidaExport; dryRun: boolean; today: string; userId?: string; overwrite?: boolean },
  engine: EngineRunner,
): Promise<ImportReport> {
  const { companyId, data, dryRun, today } = opts;
  const priceDraft = (draft: QuotingDraft, eng: EngineCatalog) =>
    engine.run<Record<string, number>>({ kind: 'price', draft, eng: engineData(eng), today });
  const legacyTotals = (draft: QuotingDraft, cat: Record<string, unknown>) => engine.run<Record<string, number>>({ kind: 'legacyTotals', draft, catalog: cat, today });
  const overwrite = opts.overwrite === true;
  const resolver = new CatalogResolverService(prisma as unknown as PrismaService);
  const errors: string[] = [];
  const company = await prisma.company.findUnique({ where: { id: companyId } });
  if (!company) throw new Error(`Firma ${companyId} nu exista`);
  const owner = opts.userId
    ? { userId: opts.userId }
    : await prisma.companyMember.findFirst({ where: { companyId, role: 'OWNER' }, select: { userId: true } });
  if (!owner) throw new Error('Firma nu are proprietar: dati --user');
  const userId = owner.userId;

  const setari = { ...((data.materiale?.setari as Record<string, unknown>) ?? {}), ...(data.setari ?? {}) };
  const cat: Record<string, unknown> = { ...data.materiale, setari };
  const legacyRates = ratesFromLegacySettings(setari);
  const platformRates = await resolver.platformRates();

  // regulile; blocul `firma`: numele si CUI-ul se compara, antetul si conditiile merg in `document`
  const firm = firmBlock(setari);
  const norm = (s: string | null) => (s ?? '').toLowerCase().replace(/[^a-z0-9]/g, '');
  const firmCheck = {
    nameMatches: firm.name ? norm(firm.name) === norm(company.name) : null,
    cuiMatches: firm.cui ? norm(firm.cui).replace(/^ro/, '') === norm(company.cui).replace(/^ro/, '') : null,
  };

  // ofertele: validarea ciornelor si motorul vechi (oracolul), inainte de orice scriere
  const offers: OfferCheck[] = [];
  const drafts = new Map<string, { offer: LegacyOffer; draft: QuotingDraft; legacy: Record<string, number> }>();
  const existingProjects = new Map(
    (await prisma.quotingProject.findMany({ where: { companyId }, select: { number: true, legacyNumber: true } })).map((p) => [p.number, p.legacyNumber]),
  );
  const seen = new Set<string>();
  for (const o of data.oferte ?? []) {
    const number = typeof o.numar === 'string' ? o.numar : '';
    const check: OfferCheck = {
      number, status: 'NEW', equalAtBan: null, differences: [], expected: false, usesInactive: [], finalLegacy: null, finalNew: null,
      finalAtPlatformRate: null, legacyStatus: null, savedTotal: null, savedTotalMatches: null, errors: [],
    };
    offers.push(check);
    if (!NUMBER_RE.test(number)) check.errors.push('numar lipsa sau in alt format decat OF-YYYY-NNNN');
    if (seen.has(number)) check.errors.push('numar dublat in export');
    seen.add(number);
    if (existingProjects.has(number)) {
      if (existingProjects.get(number) === number) check.status = 'EXISTS';
      else check.errors.push('numarul exista deja in platforma pentru un proiect nou (nu migrat)');
    }
    // PO 2026-12-10: ciorna ramane ciorna; trimisa / acceptata / refuzata → arhivata, cu statusul vechi pastrat
    if (o.status !== undefined && o.status !== 'ciorna') {
      if ((LEGACY_STATUSES as readonly string[]).includes(String(o.status))) check.legacyStatus = o.status as LegacyStatus;
      else check.errors.push(`status necunoscut in aplicatia veche: ${String(o.status).slice(0, 40)}`);
    }
    if (o.data !== undefined && o.data !== '' && (typeof o.data !== 'string' || !DATE_RE.test(o.data) || Number.isNaN(Date.parse(`${o.data}T00:00:00Z`)))) {
      check.errors.push('data ofertei nu e AAAA-LL-ZZ');
    }
    const saved = Number(o.snapshot?.final ?? o.total);
    check.savedTotal = (o.snapshot?.final ?? o.total) !== undefined && Number.isFinite(saved) ? saved : null;
    const { draft, errors: e, dropped } = draftFromLegacyOffer(o);
    check.errors.push(...e);
    if (!draft) continue;
    check.usesInactive = inactiveIdsIn(draft, cat);
    if (dropped.length) check.differences.push(`campuri ignorate: ${dropped.join(', ')}`);
    // calculate-nesting-dos: motorul vechi face nesting fara limita; peste limita oferta e o eroare (nu blocheaza rularea)
    let piese = 0;
    try {
      piese = nestedPieceCountV2(clone({ camere: draft.camere, corpuri: draft.corpuri, extra: draft.extra ?? [], ajustari: draft.ajustari ?? {} }) as never, clone(cat) as never, { today });
    } catch (err) {
      check.errors.push(`numararea pieselor: ${(err as Error).message}`);
      continue;
    }
    if (piese > MAX_NESTED_PIECES) {
      check.errors.push(`prea multe piese de debitat pentru un calcul (${piese}, limita ${MAX_NESTED_PIECES}; TOO_MANY_PIECES)`);
      continue;
    }
    try {
      const vechi = await legacyTotals(draft, cat);
      check.finalLegacy = Number(vechi.final);
      if (check.savedTotal !== null) check.savedTotalMatches = ban(check.savedTotal, check.finalLegacy);
      drafts.set(number, { offer: o, draft, legacy: vechi });
    } catch (err) {
      check.errors.push(`motorul vechi: ${(err as Error).message}`);
    }
  }
  for (const c of offers) if (c.errors.length) c.status = 'ERROR';
  errors.push(...offers.filter((c) => c.errors.length).map((c) => `oferta ${c.number || '(fara numar)'}: ${c.errors.join('; ')}`));

  // runda 2 (mig2-supplier-inactive-labelled-expected): „asteptat” acopera doar bifa „Activ” din export. Un articol
  // din export activ acolo, dar inactiv in catalogul firmei din platforma (alt motiv), face diferenta neasteptata.
  const exportIds = new Set<string>();
  const exportInactive = new Set<string>();
  for (const list of Object.values(cat)) {
    if (!Array.isArray(list)) continue;
    for (const x of list as { id?: unknown; activ?: boolean }[]) {
      if (typeof x?.id !== 'string') continue;
      exportIds.add(x.id);
      if (x.activ === false) exportInactive.add(x.id);
    }
  }
  const strayInactive = (eng: EngineCatalog) => eng.items.filter((it) => !it.active && exportIds.has(it.engineId) && !exportInactive.has(it.engineId)).map((it) => it.engineId);

  // motorul nou pe catalogul citit din baza; fiecare oferta separat (mig-8: o eroare nu opreste raportul)
  const compare = async (check: OfferCheck, eng: EngineCatalog, platformEng: EngineCatalog) => {
    const item = drafts.get(check.number);
    if (!item) return null;
    const vechi = item.legacy;
    let nou: Record<string, number>;
    try {
      nou = await priceDraft(item.draft, eng);
    } catch (err) {
      check.errors.push(`motorul nou: ${(err as Error).message}`);
      check.status = 'ERROR';
      return null;
    }
    check.finalNew = Number(nou.final);
    const diffs = TOTAL_KEYS.filter((k) => !(k in vechi) || !ban(vechi[k], nou[k]));
    check.differences.push(...diffs.map((k) => `${k}: ${nou[k]} ≠ ${vechi[k]}`));
    check.equalAtBan = diffs.length === 0;
    if (!check.equalAtBan) {
      // mig-2: diferenta e „asteptata” doar daca dispare cand articolele inactive se taxeaza ca in aplicatia veche
      try {
        const charged = await priceDraft(item.draft, { ...eng, resolved: { ...eng.resolved, inactiveNotCharged: false } });
        const stray = strayInactive(eng);
        check.expected = stray.length === 0 && TOTAL_KEYS.every((k) => k in vechi && ban(vechi[k], charged[k]));
        if (check.expected) check.differences.push('asteptat: articole inactive netaxate (bifa „Activ”); taxate, totalurile sunt egale la ban');
        else if (stray.length) check.differences.push(`neasteptat: articole active in export, inactive in platforma: ${stray.slice(0, 10).join(', ')}`);
      } catch {
        check.expected = false;
      }
    }
    try {
      check.finalAtPlatformRate = Number((await priceDraft(item.draft, platformEng)).final);
    } catch {
      check.finalAtPlatformRate = null;
    }
    return nou;
  };

  const counters = new Map<number, number>();
  for (const c of offers) {
    const m = NUMBER_RE.exec(c.number);
    if (m && c.status !== 'ERROR') counters.set(Number(m[1]), Math.max(counters.get(Number(m[1])) ?? 0, Number(m[2])));
  }
  if (data.contor && Number.isInteger(data.contor.an) && Number.isInteger(data.contor.ultimul)) {
    counters.set(data.contor.an, Math.max(counters.get(data.contor.an) ?? 0, data.contor.ultimul));
  }
  const report: ImportReport = {
    dryRun,
    companyId,
    catalog: { create: 0, update: 0, unchanged: 0, retired: 0, selections: 0, companyItems: 0, roleDefaults: 0 },
    legacy: { matched: [], matchedWithDifferences: [], notMatched: [], created: [], duplicateIds: [], deadSettings: [], unknownSettings: [], ignoredSettings: [] } as unknown as LegacyCatalogRows['report'],
    rulesChanged: false,
    divergences: [],
    overwrite,
    firm: firmCheck,
    templates: { created: 0, existing: 0 },
    offers,
    counters: [...counters].map(([year, lastValue]) => ({ year, lastValue })).sort((a, b) => a.year - b.year),
    rates: { legacy: legacyRates, platform: platformRates },
    errors,
    batchId: null,
    clientDataSkipped: 0,
  };

  try {
    // script de operator, rulat o data pe firma: o singura tranzactie lunga (profilele runTx au 20 s)
    // eslint-disable-next-line no-restricted-syntax
    await prisma.$transaction(
      async (tx) => {
        // doua rulari pe aceeasi firma nu se intrepatrund (lacat consultativ, si in proba). Doar scrierea reala blocheaza
        // randul firmei; proba nu (dry-run-holds-company-lock): firma poate lucra cat ruleaza proba.
        const lockKey = `ofertare_rapida_import:${companyId}`;
        await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended(${lockKey}, 0))::text`;
        if (!dryRun) await tx.$queryRaw`SELECT "id" FROM "companies" WHERE "id" = ${companyId} FOR UPDATE`;
        // 1–2. catalogul + rolurile: id-urile deja migrate se refolosesc (idempotent)
        const [supplier, existingItems, existingSelections, existingRules, existingDefaults] = await Promise.all([
          tx.supplierCatalogItem.findMany(),
          tx.companyCatalogItem.findMany({ where: { companyId, legacyId: { not: null } } }),
          tx.companyCatalogSelection.findMany({ where: { companyId } }),
          tx.companyPricingRules.findUnique({ where: { companyId } }),
          tx.companyRoleDefault.findMany({ where: { companyId } }),
        ]);
        const itemByLegacy = new Map(existingItems.map((i) => [i.legacyId as string, i]));
        const selBySupplier = new Map(existingSelections.map((x) => [x.supplierItemId, x]));
        const selByLegacy = new Map(existingSelections.filter((x) => x.legacyId).map((x) => [x.legacyId as string, x]));
        const defaultByRole = new Map(existingDefaults.map((d) => [d.roleCode, d]));
        const migratedBefore = existingItems.length > 0 || selByLegacy.size > 0;
        const rows = catalogRowsFromLegacy(cat as never, { newId: (legacyId) => itemByLegacy.get(legacyId)?.id ?? randomUUID(), supplierItems: supplier.map(supplierItemRow) });
        report.legacy = rows.report;
        report.catalog.selections = rows.selections.length;
        report.catalog.companyItems = rows.companyItems.length;
        report.catalog.roleDefaults = rows.roleDefaults.length;

        const sections: RuleSections = clone(rows.sections);
        // docs/23: aplicatia veche nu are reguli de gaurire; cele puse de firma in platforma raman si nu sunt o divergenta
        if (existingRules) sections.production = sectionsFromRow(existingRules).production;
        const header = { slogan: firm.slogan, phone: firm.phone, email: firm.email, address: firm.address };
        if (Object.values(header).some(Boolean)) sections.document = { ...sections.document, header };
        if (firm.terms) sections.document = { ...sections.document, terms: firm.terms };
        const validSections = quotingRuleSectionsSchema.safeParse(sections);
        if (!validSections.success) errors.push(`reguli: ${validSections.error.issues.slice(0, 3).map((i) => `${i.path.join('.')}: ${i.message}`).join('; ')}`);

        // ce s-ar scrie: rand nou, rand schimbat (divergenta: era deja migrat) sau la fel (nu se atinge)
        // Un id vechi sta pe un singur rand (migration-rerun-duplicate-legacy-engine-id): daca rularea l-ar pune pe alt rand
        // decat data trecuta (selectie ↔ articol propriu, sau alt articol comun), e o divergenta, iar randul vechi se retrage
        // (fara id vechi, oprit; articolul propriu si arhivat) inainte de scriere — deci doar cu --overwrite (si in proba).
        const retireSelections = new Map<string, CompanyCatalogSelection>();
        const retireItems = new Map<string, CompanyCatalogItem>();
        const itemWrites: CompanyItemRow[] = [];
        for (const r of rows.companyItems) {
          const cur = itemByLegacy.get(r.legacyId as string);
          if (!cur) {
            const oldSel = selByLegacy.get(r.legacyId as string);
            if (oldSel) {
              report.divergences.push(`articol ${r.legacyId}: era selectia unui articol comun (${oldSel.supplierItemId}), acum ar fi articol propriu`);
              retireSelections.set(oldSel.id, oldSel);
            }
            report.catalog.create++;
            itemWrites.push(r);
            continue;
          }
          const d = itemDiff(cur, r);
          if (!d.length) report.catalog.unchanged++;
          else {
            report.catalog.update++;
            itemWrites.push(r);
            report.divergences.push(`articol ${r.legacyId}: ${d.join(', ')}`);
          }
        }
        const selWrites: LegacyCatalogRows['selections'] = [];
        for (const x of rows.selections) {
          const oldItem = x.legacyId ? itemByLegacy.get(x.legacyId) : undefined;
          if (oldItem) {
            report.divergences.push(`selectie ${x.legacyId}: era articol propriu, acum s-ar potrivi cu articolul comun ${x.supplierItemId}`);
            retireItems.set(oldItem.id, oldItem);
          }
          const oldSel = x.legacyId ? selByLegacy.get(x.legacyId) : undefined;
          if (oldSel && oldSel.supplierItemId !== x.supplierItemId) {
            report.divergences.push(`selectie ${x.legacyId}: alt articol comun (${oldSel.supplierItemId} → ${x.supplierItemId})`);
            retireSelections.set(oldSel.id, oldSel);
          }
          const cur = selBySupplier.get(x.supplierItemId);
          if (!cur) {
            report.catalog.create++;
            selWrites.push(x);
            continue;
          }
          const d = selectionDiff(cur, x);
          if (!d.length) report.catalog.unchanged++;
          else {
            report.catalog.update++;
            selWrites.push(x);
            report.divergences.push(`selectie ${x.legacyId ?? x.supplierItemId}: ${d.join(', ')}`);
          }
        }
        const defaultWrites = rows.roleDefaults.filter((d) => {
          const cur = defaultByRole.get(d.roleCode);
          if (!cur) {
            // legacy-reimport-overwrites: la o firma deja migrata, un articol implicit lipsa = sters de firma (sau nou in export)
            if (migratedBefore) report.divergences.push(`articol implicit pe ${d.roleCode} (lipseste in platforma: sters de firma sau nou in export)`);
            return true;
          }
          if ((cur.supplierItemId ?? null) === (d.supplierItemId ?? null) && (cur.companyItemId ?? null) === (d.companyItemId ?? null)) return false;
          report.divergences.push(`articol implicit pe ${d.roleCode}`);
          return true;
        });
        // retire-orphans-unemitted-role-default (runda 3): un articol implicit pus de firma pe un rol pe care exportul nu-l
        // scrie (ex. FRONT_MATERIAL, rolurile noi din v2) si care trimite la un rand retras ar ramane pe randul oprit, deci
        // pretul s-ar schimba in tacere. Se muta pe randul nou cu acelasi id vechi si apare in divergences (proba si scrierea
        // reala dau acelasi raport). Un rand retras are mereu un inlocuitor (se retrage tocmai pentru ca id-ul lui vechi trece
        // pe alt rand); daca totusi lipseste, scrierea se refuza.
        const replacementByLegacy = new Map<string, { supplierItemId: string | null; companyItemId: string | null }>();
        for (const x of rows.selections) if (x.legacyId) replacementByLegacy.set(x.legacyId, { supplierItemId: x.supplierItemId, companyItemId: null });
        for (const r of rows.companyItems) if (r.legacyId) replacementByLegacy.set(r.legacyId, { supplierItemId: null, companyItemId: r.id });
        const keptSupplierItems = new Set(rows.selections.map((x) => x.supplierItemId));
        const retiredItemLegacy = new Map([...retireItems.values()].map((i) => [i.id, i.legacyId]));
        const retiredSupplierLegacy = new Map([...retireSelections.values()].filter((x) => !keptSupplierItems.has(x.supplierItemId)).map((x) => [x.supplierItemId, x.legacyId]));
        const emittedRoles = new Set(rows.roleDefaults.map((d) => d.roleCode));
        const repointWrites: { roleCode: string; supplierItemId: string | null; companyItemId: string | null }[] = [];
        for (const d of existingDefaults) {
          if (emittedRoles.has(d.roleCode)) continue;
          const retired = d.companyItemId ? retiredItemLegacy.has(d.companyItemId) : d.supplierItemId ? retiredSupplierLegacy.has(d.supplierItemId) : false;
          if (!retired) continue;
          const legacyId = d.companyItemId ? retiredItemLegacy.get(d.companyItemId) : retiredSupplierLegacy.get(d.supplierItemId as string);
          const to = legacyId ? replacementByLegacy.get(legacyId) : undefined;
          if (!to) {
            errors.push(`articol implicit pe ${d.roleCode}: trimite la un rand retras fara inlocuitor — alegeti alt articol implicit in platforma, apoi rulati din nou`);
            continue;
          }
          report.divergences.push(`articol implicit pe ${d.roleCode}: randul ${legacyId} se retrage, implicitul se muta pe randul nou`);
          repointWrites.push({ roleCode: d.roleCode, ...to });
        }
        report.rulesChanged = !existingRules || stable(sectionsFromRow(existingRules)) !== stable(sections);
        if (existingRules && report.rulesChanged) report.divergences.push('regulile firmei');
        if (report.divergences.length && !overwrite) {
          errors.push(
            `catalogul firmei e deja migrat si rularea ar schimba ${report.divergences.length} randuri (firma sau exportul s-au schimbat de atunci) — ` +
              'verificati lista „divergences” si rulati cu --overwrite ca sa le suprascrieti',
          );
        }
        // scrierea reala se refuza inainte de orice scriere; proba merge mai departe (anulata la final) ca raportul sa fie complet
        if (!dryRun && errors.length) throw new DryRunRollback();

        // rename-currency-edit-vs-migration-rerun-deadlock (OR-3 runda 5): intai articolele comune la care trimit randurile
        // pe care rularea le scrie (selectii scrise, retrase sau care isi elibereaza id-ul vechi, articole implicite), FOR KEY
        // SHARE, in ordinea id-urilor; abia apoi selectiile. E ordinea editarii din Admin, a salvarii selectiei si a importului
        // CSV (articol → selectii). Inainte, cheia straina a unui implicit lua articolul abia dupa ce selectia lui era scrisa,
        // iar o redenumire din Admin (FOR UPDATE pe articol, apoi selectiile) se putea bloca reciproc cu rularea (40P01).
        // Acum o redenumire (sau o schimbare de moneda dintr-un CSV al platformei) a unui articol atins asteapta rularea.
        const newLegacyBySupplier = new Map(rows.selections.map((x) => [x.supplierItemId, x.legacyId ?? null]));
        const releaseLegacy = existingSelections.filter(
          (cur) => cur.legacyId && !retireSelections.has(cur.id) && newLegacyBySupplier.has(cur.supplierItemId) && newLegacyBySupplier.get(cur.supplierItemId) !== cur.legacyId,
        );
        const touchedSupplierItems = [
          ...new Set(
            [
              ...selWrites.map((x) => x.supplierItemId),
              ...[...retireSelections.values()].map((x) => x.supplierItemId),
              ...releaseLegacy.map((x) => x.supplierItemId),
              ...defaultWrites.map((d) => d.supplierItemId),
              ...repointWrites.map((d) => d.supplierItemId),
            ].filter((id): id is string => !!id),
          ),
        ].sort();
        if (touchedSupplierItems.length) {
          await tx.$queryRaw`SELECT "id" FROM "supplier_catalog_items" WHERE "id" = ANY(${touchedSupplierItems}) ORDER BY "id" FOR KEY SHARE`;
        }

        const now = new Date();
        const batch = await tx.catalogImportBatch.create({
          data: {
            companyId, source: 'FILE_IMPORT', status: 'APPLIED', fileName: 'ofertare-rapida-export.json', rows: json([]), diff: json([]),
            summary: json({ ...report.catalog, legacy: { matched: rows.report.matched.length, created: rows.report.created.length }, divergences: report.divergences.length }),
            baseFingerprint: 'migration', createdByUserId: userId, appliedByUserId: userId, appliedAt: now,
          },
        });
        report.batchId = batch.id;
        // intai randurile retrase si id-urile vechi care se muta (indexul unic pe id vechi e pe fiecare tabel)
        const selTargets = new Set(rows.selections.map((x) => x.supplierItemId));
        for (const old of retireSelections.values()) {
          // o selectie care primeste alt id vechi in rularea asta nu se opreste: doar isi elibereaza id-ul
          const keep = selTargets.has(old.supplierItemId);
          await tx.companyCatalogSelection.update({ where: { id: old.id }, data: keep ? { legacyId: null } : { legacyId: null, isActive: false, lastImportBatchId: batch.id } });
          if (!keep) report.catalog.retired++;
        }
        for (const old of retireItems.values()) {
          await tx.companyCatalogItem.update({ where: { id: old.id }, data: { legacyId: null, isActive: false, archivedAt: now, lastImportBatchId: batch.id } });
          report.catalog.retired++;
        }
        for (const cur of releaseLegacy) await tx.companyCatalogSelection.update({ where: { id: cur.id }, data: { legacyId: null } });
        for (const r of itemWrites) {
          const d = itemData(r, batch.id);
          await tx.companyCatalogItem.upsert({
            where: { companyId_legacyId: { companyId, legacyId: r.legacyId as string } },
            create: { id: r.id, companyId, legacyId: r.legacyId as string, ...d },
            update: d,
          });
        }
        for (const x of selWrites) {
          const d = selectionData(x, batch.id);
          await tx.companyCatalogSelection.upsert({
            where: { companyId_supplierItemId: { companyId, supplierItemId: x.supplierItemId } },
            create: { companyId, supplierItemId: x.supplierItemId, ...d },
            update: d,
          });
        }
        for (const d of defaultWrites) {
          const v = { supplierItemId: d.supplierItemId, companyItemId: d.companyItemId };
          await tx.companyRoleDefault.upsert({ where: { companyId_roleCode: { companyId, roleCode: d.roleCode } }, create: { companyId, roleCode: d.roleCode, ...v }, update: v });
        }
        // dupa scrierea randurilor noi (implicitul trimite la ele)
        for (const d of repointWrites) {
          await tx.companyRoleDefault.update({ where: { companyId_roleCode: { companyId, roleCode: d.roleCode } }, data: { supplierItemId: d.supplierItemId, companyItemId: d.companyItemId } });
        }
        if (report.rulesChanged) {
          const rulesData = {
            simple: json(sections.simple), advanced: json(sections.advanced), labour: json(sections.labour),
            installationTransport: json(sections.installationTransport), document: json(sections.document), production: json(sections.production), updatedByUserId: userId,
          };
          await tx.companyPricingRules.upsert({ where: { companyId }, create: { companyId, ...rulesData }, update: rulesData });
        }

        // 4. sabloanele (azi goale): dupa nume, fara materiale
        for (const t of data.sabloane ?? []) {
          const name = str(t.nume, 120) ?? 'Sablon';
          if (await tx.quotingTemplate.findFirst({ where: { companyId, name, archivedAt: null } })) {
            report.templates.existing++;
            continue;
          }
          // D-OR-37: si corpurile sabloanelor fara textul liber (ca la oferte); numele cheilor scoase nu se raporteaza
          const cabinets = (t.corpuri ?? []).map((c) => {
            const { palId: _a, palFrontId: _b, blatId: _c, ...rest } = (c ?? {}) as Record<string, unknown>;
            return withoutFreeText(rest, 'sabloane', new Set<string>());
          });
          await tx.quotingTemplate.create({ data: { companyId, name, roomType: str(t.tipCamera, 40) ?? 'custom', roomOptions: json(t.optiuni ?? {}), cabinets: json(cabinets), createdByUserId: userId } });
          report.templates.created++;
        }

        // 5. ofertele, citind catalogul inapoi din baza (drumul real al motorului) — si in proba
        const eng = await resolver.resolve(companyId, 'v1', tx as never, legacyRates);
        const platformEng = await resolver.resolve(companyId, 'v1', tx as never, platformRates);
        for (const c of offers) {
          if (c.status !== 'NEW') {
            if (c.status === 'EXISTS') await compare(c, eng, platformEng);
            continue;
          }
          const item = drafts.get(c.number);
          if (!item) continue;
          const totals = await compare(c, eng, platformEng);
          if (!totals) continue;
          const o = item.offer;
          // D-OR-37: numarate doar ofertele scrise (si in proba, pe acelasi drum), nu cele oprite de motor
          if (hasLegacyClientData(o)) report.clientDataSkipped++;
          const p = await tx.quotingProject.create({
            data: {
              // D-OR-37: titlu neutru, fara numele vechi al proiectului si fara datele clientului
              companyId, number: c.number, legacyNumber: c.number, title: legacyProjectTitle(c.number),
              status: c.legacyStatus ? 'ARCHIVED' : 'DRAFT', legacyStatus: c.legacyStatus, legacyTotal: c.savedTotal !== null ? new Prisma.Decimal(c.savedTotal.toFixed(2)) : null,
              recipeSet: 'v1', draft: json(item.draft), createdByUserId: userId,
              ...(typeof o.data === 'string' && DATE_RE.test(o.data) ? { createdAt: new Date(`${o.data}T00:00:00Z`) } : {}),
            },
          });
          // versiunea migrata: datele, catalogul exportat (prin baza) si cursul exportului — copia ofertei de azi
          await tx.quotingProjectVersion.create({
            data: {
              projectId: p.id, versionNo: 1, data: json(item.draft), priceSnapshot: json(priceSnapshot(eng)), result: json(totals), engineVersion: ENGINE_VERSION,
              costTotal: new Prisma.Decimal(Number(totals.cost ?? 0).toFixed(2)), productsTotal: new Prisma.Decimal(Number(totals.produse ?? 0).toFixed(2)),
              netTotal: new Prisma.Decimal(Number(totals.net ?? 0).toFixed(2)), vatTotal: new Prisma.Decimal(Number(totals.tva ?? 0).toFixed(2)),
              finalTotal: new Prisma.Decimal(Number(totals.final ?? 0).toFixed(2)), currency: 'RON', eurRonRate: new Prisma.Decimal(legacyRates.eurRate.toFixed(4)),
              eurRonRateDate: legacyRates.eurRateUpdatedAt ? new Date(`${legacyRates.eurRateUpdatedAt}T00:00:00Z`) : null,
              labourModePriced: eng.resolved.rules.labourPricedBy === 'B' ? 'B' : 'A', createdByUserId: userId,
            },
          });
        }
        // poarta de paritate (mig-1): o oferta noua cu diferente neasteptate sau cu o eroare a motorului nou opreste scrierea
        for (const c of offers) {
          if (c.status === 'ERROR' && c.errors.some((e) => e.startsWith('motorul nou'))) errors.push(`oferta ${c.number}: ${c.errors.join('; ')}`);
          else if (c.status === 'NEW' && c.equalAtBan === false && !c.expected) {
            errors.push(`oferta ${c.number}: diferente neasteptate fata de motorul vechi (${c.differences.filter((d) => !d.startsWith('campuri ignorate')).slice(0, 5).join('; ')})`);
          }
        }
        // 7. contorul: numerotarea continua dupa cel mai mare numar migrat (sau contorul scris de PO)
        for (const { year, lastValue } of report.counters) {
          await tx.$executeRaw`
            INSERT INTO "quoting_number_counters" ("company_id", "year", "last_value") VALUES (${companyId}, ${year}, ${lastValue})
            ON CONFLICT ("company_id", "year") DO UPDATE SET "last_value" = GREATEST("quoting_number_counters"."last_value", EXCLUDED."last_value")`;
        }
        if (dryRun || errors.length) throw new DryRunRollback();
      },
      { timeout: 600_000, maxWait: 10_000 },
    );
  } catch (e) {
    if (!(e instanceof DryRunRollback)) throw e;
    report.batchId = null;
  }
  if (!dryRun && errors.length) {
    throw Object.assign(new Error(`Importul are ${errors.length} erori: rulati intai --dry-run si reparati exportul (nimic scris)`), { report });
  }
  return report;
}
