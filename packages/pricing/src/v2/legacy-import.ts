/* Migrarea primei firme (docs/19 §8.2): exportul aplicatiei vechi → randurile catalogului firmei. Pur, fara Prisma.
   Scriptul `apps/backend/prisma/import-ofertare-rapida.ts` scrie randurile; testul de paritate le trece prin
   buildEngineCatalog si compara totalurile cu motorul vechi.
   - Fiecare articol se potriveste cu catalogul comun dupa (furnizor, cod) → selectie cu pretul firmei; altfel articol propriu.
     Potrivirea cere ca tot ce citeste motorul din articol sa fie la fel (dimensiuni, fibra, eticheta unitatii, lungimile
     si codurile variantelor, contrablatul, lungimea placii, lista): selectia pastreaza doar pretul firmei, deci altfel
     s-ar pierde date ale firmei. Un articol comun se potriveste o singura data. Restul devin articole proprii (raportate).
   - `legacyId` = id-ul vechi: cheia de idempotenta a migrarii si id-ul articolului in motor.
   - Rolurile: id-urile scrise in cod (PLATFORM_ROLES) → articolul implicit pe rol; „primul activ” → implicit explicit
     (CARCASS_SHEET, BACK_PANEL, WORKTOP). FRONT_MATERIAL nu se pune: azi fronturile fara material cad pe materialul corpului.
   - pretFrontSticla → un articol GLASS pe m², implicit pe GLASS_FRONT. */
import { PLATFORM_ROLES } from './catalog-v1';
import { listFor, stampAttributeCurrencies } from './catalog-rows';
import type {
  CatalogItemAttributes, CatalogItemGroup, CatalogItemRow, CatalogItemUnit, CatalogVariant, CompanyItemRow, RoleDefaultRow, SelectionRow
} from './catalog-rows';
import { DEAD_LEGACY_SETTING_KEYS, sectionsFromLegacySettings, type RuleSections } from './rules-sections';
import type { LegacyCatalog } from './types';

type AnyRec = Record<string, any>;
export const LEGACY_LISTS = ['pal', 'pfl', 'mdf', 'cant', 'blaturi', 'feronerie', 'consumabile'] as const;
type LegacyList = (typeof LEGACY_LISTS)[number];

/* articolul de sticla creat din pretFrontSticla (nu exista in listele vechi) */
export const LEGACY_GLASS_ID = '__sticla_front';

const finit = (v: unknown): number | null => {
  const n = v === null || v === undefined || v === '' ? NaN : Number(v);
  return Number.isFinite(n) ? n : null;
};
const sir = (v: unknown): string | null => (v === null || v === undefined ? null : String(v));

const UM: Record<string, CatalogItemUnit> = { buc: 'PIECE', bucata: 'PIECE', bucată: 'PIECE', set: 'SET', pereche: 'SET', ml: 'ML', bară: 'BAR', bara: 'BAR', m2: 'M2', 'm²': 'M2' };

function rolPentru(list: LegacyList, id: string): { group: CatalogItemGroup; roleCode: string } {
  const rol = Object.values(PLATFORM_ROLES).find(r => r.legacyId === id && !r.newInV2 && !r.autoDefault);
  switch (list) {
    case 'pal': return { group: 'SHEET', roleCode: 'CARCASS_SHEET' };
    case 'pfl': return { group: 'SHEET', roleCode: 'BACK_PANEL' };
    case 'mdf': return { group: 'MDF_FINISHED', roleCode: 'FRONT_MATERIAL' };
    case 'blaturi': return { group: 'WORKTOP', roleCode: 'WORKTOP' };
    case 'cant': return { group: 'EDGE_BAND', roleCode: rol && rol.list === 'cant' ? rol.role : 'OTHER_EDGE_BAND' };
    case 'feronerie': return { group: 'HARDWARE', roleCode: rol && rol.list === 'feronerie' ? rol.role : 'OTHER_HARDWARE' };
    case 'consumabile': return { group: 'CONSUMABLE', roleCode: rol && rol.list === 'consumabile' ? rol.role : 'OTHER_CONSUMABLE' };
  }
}

function pretVechi(list: LegacyList, x: AnyRec): unknown {
  switch (list) {
    case 'pal': case 'pfl': return x.pretPlaca;
    case 'mdf': return x.pretM2;
    case 'cant': case 'blaturi': return x.pretMl;
    default: return x.pret;
  }
}

function dataVeche(v: unknown): Date | null {
  if (typeof v !== 'string' || !v) return null;
  const t = new Date(/^\d{4}-\d{2}-\d{2}$/.test(v) ? `${v}T00:00:00Z` : v);
  return Number.isFinite(t.getTime()) ? t : null;
}

/* un articol vechi → randul lui (fara id; id-ul il da cine scrie in baza) */
export function itemRowFromLegacy(list: LegacyList, x: AnyRec): Omit<CompanyItemRow, 'id'> {
  const { group, roleCode } = rolPentru(list, String(x.id));
  const attributes: CatalogItemAttributes = {};
  if (x.brand != null) attributes.brand = String(x.brand);
  if (list === 'pal' || list === 'pfl') {
    if (finit(x.latime) !== null) attributes.widthMm = finit(x.latime);
    if (finit(x.inaltime) !== null) attributes.heightMm = finit(x.inaltime);
  }
  if ((list === 'pal' || list === 'pfl' || list === 'mdf') && finit(x.grosime) !== null) attributes.thicknessMm = finit(x.grosime);
  if (list === 'blaturi') {
    if (x.lungimePlaca !== undefined) attributes.sheetLengthMm = finit(x.lungimePlaca);
    if (x.pretContrablatMl !== undefined) attributes.backsplashPricePerMl = finit(x.pretContrablatMl);
  }
  if (list === 'feronerie' || list === 'consumabile') {
    if (x.um != null) attributes.unitLabel = String(x.um);
    if (Array.isArray(x.variante)) {
      attributes.variants = x.variante.map((v: AnyRec): CatalogVariant => ({ lengthMm: Number(v.lungime), code: sir(v.cod), price: finit(v.pret) }));
    }
  }
  const unit: CatalogItemUnit =
    list === 'pal' || list === 'pfl' ? 'SHEET'
    : list === 'mdf' ? 'M2'
    : list === 'cant' || list === 'blaturi' ? 'ML'
    : UM[String(x.um ?? '').toLowerCase()] ?? 'PIECE';
  const data = dataVeche(x.actualizat);
  const currency = x.moneda === 'EUR' ? 'EUR' : 'RON';
  return {
    roleCode, group,
    supplierName: sir(x.furnizor),
    supplierCode: sir(x.cod),
    nameRo: String(x.nume ?? x.id),
    nameEn: null,
    unit,
    listPrice: finit(pretVechi(list, x)) as number,   // null = pret invalid (motorul avertizeaza, ca azi)
    currency,
    /* variantele si contrablatul poarta moneda in care sunt scrise (runda 2 a review-ului OR-3) */
    attributes: stampAttributeCurrencies(attributes, currency),
    grain: x.fibra === undefined ? null : (x.fibra ? 'LENGTH' : 'NONE'),
    priceStatus: 'CONFIRMED',
    priceUpdatedAt: data,
    priceCheckedAt: data,
    priceSource: 'FILE_IMPORT',
    sourceUrl: null,
    isActive: x.activ !== false,
    legacyId: String(x.id),
    archivedAt: null
  };
}

export interface LegacyCatalogRows {
  /* articolele proprii (fara potrivire in catalogul comun), cu id-ul dat de `newId` */
  companyItems: CompanyItemRow[];
  /* selectiile din catalogul comun (potrivite dupa furnizor + cod), cu pretul firmei */
  selections: SelectionRow[];
  roleDefaults: RoleDefaultRow[];
  sections: RuleSections;
  report: {
    matched: { legacyId: string; supplierItemId: string }[];
    /* potrivite (selectie), dar cu nume / marca diferite: in platforma se vede numele din catalogul comun */
    matchedWithDifferences: { legacyId: string; supplierItemId: string; fields: string[] }[];
    /* aceeasi cheie (furnizor, cod) ca un articol comun, dar date diferite sau articol comun deja potrivit → articol propriu */
    notMatched: { legacyId: string; supplierItemId: string; reasons: string[] }[];
    created: string[];
    deadSettings: string[];
    unknownSettings: string[];
    /* setarile AI ale aplicatiei vechi: nu tin de pret si nu se migreaza */
    ignoredSettings: string[];
    duplicateIds: string[];
  };
}

/* cheile pe care le citeste rulesFromLegacySettings + cele mutate in `document` (restul se raporteaza) */
const CHEI_CUNOSCUTE = new Set([
  'manoperaOra', 'manoperaMoneda', 'cursEur', 'cursActualizat', 'adaos', 'adaosMateriale', 'adaosFeronerie', 'adaosManopera', 'rotunjire', 'tva',
  'montajProcent', 'compartimentMax', 'traverseSubBlat', 'blatPePlacaIntreaga', 'inaltimePlintaBucatarie', 'inaltimePlinta', 'plintaAlteCamere',
  'imbinare', 'inaltimeSertarCuUsi', 'adaosPanouCapat', 'latimeMaxUmplere', 'pierderiPal', 'pierderiCant', 'pretFrontSticla', 'zileVechime',
  'manoperaMod', 'taxarePlaci', 'raportTintaPal', 'raportTintaMdf', 'oreAtelierPeZi', 'zileLucruMin', 'zileAprovizionare', 'zileLibere',
  'lungimePlacaImplicita', 'margineNesting', 'kerf', 'restMinim', 'zileValabilitate', 'avansProcent'
]);
/* blocul `firma`: numele si CUI-ul se compara cu firma, restul merge in antetul documentului (scriptul de migrare) */
const CHEI_FIRMA = new Set(['nume', 'cui', 'slogan', 'telefon', 'email', 'adresa', 'conditii']);
/* setarile AI din /api/setari (furnizorul si modelele): nu se migreaza */
const CHEI_AI = new Set(['provider', 'anthropicModel', 'googleModel', 'areAnthropic', 'areGoogle']);

const egal = (a: unknown, b: unknown) => (a ?? null) === (b ?? null);
const ETICHETA_IMPLICITA: Record<CatalogItemUnit, string> = { PIECE: 'buc', SET: 'set', ML: 'ml', BAR: 'bară', M2: 'm²', SHEET: 'placa' };

/* ce ar pierde firma daca articolul ei ar deveni o selectie a articolului comun `s` (lista goala = compatibil) */
function motiveIncompatibil(rand: Omit<CompanyItemRow, 'id'>, s: CatalogItemRow): string[] {
  const m: string[] = [];
  const a = rand.attributes ?? {}, b = s.attributes ?? {};
  /* un articol comun oprit de admin nu se mai taxeaza: articolul activ al firmei ar disparea din pret (mig-match-inactive) */
  if (s.isActive === false) m.push('articolul comun e inactiv');
  /* fara pret de baza, aplicatia veche avertiza si excludea; o selectie ar lua pretul de lista (mig-null-base-price) */
  if (rand.listPrice === null) m.push('pretul de baza lipseste');
  if (s.group !== rand.group) m.push('grupa');
  const lista = listFor(rand);
  if (listFor(s) !== lista) m.push('lista (rolul)');
  if (lista === 'pal' || lista === 'pfl') {
    if (!egal(a.widthMm, b.widthMm)) m.push('latimea');
    if (!egal(a.heightMm, b.heightMm)) m.push('inaltimea');
    if (!egal(a.thicknessMm, b.thicknessMm)) m.push('grosimea');
    if (!egal(rand.grain, s.grain)) m.push('fibra');
  }
  if (lista === 'mdf' && !egal(a.thicknessMm, b.thicknessMm)) m.push('grosimea');
  if (lista === 'blaturi') {
    if (!egal(a.sheetLengthMm, b.sheetLengthMm)) m.push('lungimea placii');
    /* contrablatul nu are pret al firmei in selectie: trebuie sa fie acelasi, in aceeasi moneda — moneda lui proprie
       (runda 2: backsplashCurrency), nu a articolului (mig-backsplash-currency-check-ignores-stamp, runda 3) */
    const monedaA = a.backsplashCurrency ?? rand.currency, monedaB = b.backsplashCurrency ?? s.currency;
    if (!egal(a.backsplashPricePerMl, b.backsplashPricePerMl) || (a.backsplashPricePerMl != null && monedaA !== monedaB)) m.push('pretul contrablatului');
  }
  if (lista === 'feronerie' || lista === 'consumabile') {
    if ((a.unitLabel ?? ETICHETA_IMPLICITA[rand.unit]) !== (b.unitLabel ?? ETICHETA_IMPLICITA[s.unit])) m.push('unitatea');
    const va = a.variants ?? [], vb = b.variants ?? [];
    const cheieV = (v: CatalogVariant) => `${v.lengthMm}|${v.code ?? ''}`;
    if (va.map(cheieV).sort().join(',') !== vb.map(cheieV).sort().join(',')) m.push('variantele (lungimi / coduri)');
    else if (va.some(v => v.price === null)) m.push('variante fara pret');
  }
  return m;
}

export function catalogRowsFromLegacy(
  cat: LegacyCatalog,
  opts: { newId: (legacyId: string) => string; supplierItems?: CatalogItemRow[] }
): LegacyCatalogRows {
  const comun = new Map<string, CatalogItemRow>();
  for (const s of opts.supplierItems ?? []) if (s.supplierName && s.supplierCode) comun.set(`${s.supplierName}\u0000${s.supplierCode}`, s);
  const companyItems: CompanyItemRow[] = [];
  const selections: SelectionRow[] = [];
  const report: LegacyCatalogRows['report'] = {
    matched: [], matchedWithDifferences: [], notMatched: [], created: [], deadSettings: [], unknownSettings: [], ignoredSettings: [], duplicateIds: []
  };
  const dejaPotrivite = new Set<string>();
  /* id vechi → randul (pentru rolurile implicite) */
  const peLegacy = new Map<string, { supplierItemId: string | null; companyItemId: string | null; active: boolean; list: LegacyList }>();
  let pozitie = 0;
  for (const list of LEGACY_LISTS) {
    for (const x of ((cat as AnyRec)[list] ?? []) as AnyRec[]) {
      const legacyId = String(x.id);
      if (peLegacy.has(legacyId)) { report.duplicateIds.push(legacyId); continue; }
      const rand = itemRowFromLegacy(list, x);
      const candidat = rand.supplierName && rand.supplierCode ? comun.get(`${rand.supplierName}\u0000${rand.supplierCode}`) : undefined;
      pozitie++;
      const motive = candidat ? motiveIncompatibil(rand, candidat) : [];
      if (candidat && dejaPotrivite.has(candidat.id)) motive.push('articolul comun e deja potrivit cu alt articol vechi');
      if (candidat && motive.length) report.notMatched.push({ legacyId, supplierItemId: candidat.id, reasons: motive });
      const potrivire = candidat && !motive.length ? candidat : undefined;
      if (potrivire) {
        dejaPotrivite.add(potrivire.id);
        const diferente = [...(rand.nameRo !== potrivire.nameRo ? ['numele'] : []), ...(!egal(rand.attributes?.brand, potrivire.attributes?.brand) ? ['marca'] : [])];
        if (diferente.length) report.matchedWithDifferences.push({ legacyId, supplierItemId: potrivire.id, fields: diferente });
        selections.push({
          supplierItemId: potrivire.id,
          isActive: rand.isActive,
          priceOverride: rand.listPrice,
          currencyOverride: rand.currency,
          variantPriceOverrides: rand.attributes?.variants
            ? rand.attributes.variants.filter(v => v.price !== null).map(v => ({ lengthMm: v.lengthMm, price: v.price as number, currency: rand.currency }))
            : null,
          priceStatus: 'CONFIRMED',
          priceUpdatedAt: rand.priceUpdatedAt,
          legacyId,
          position: pozitie
        });
        report.matched.push({ legacyId, supplierItemId: potrivire.id });
        peLegacy.set(legacyId, { supplierItemId: potrivire.id, companyItemId: null, active: rand.isActive, list });
      } else {
        const id = opts.newId(legacyId);
        companyItems.push({ ...rand, id, position: pozitie });
        report.created.push(legacyId);
        peLegacy.set(legacyId, { supplierItemId: null, companyItemId: id, active: rand.isActive, list });
      }
    }
  }

  /* sticla: pretFrontSticla → articol GLASS pe m² (acelasi pret ca regula) */
  const sections = sectionsFromLegacySettings(cat.setari ?? {});
  const glassId = opts.newId(LEGACY_GLASS_ID);
  companyItems.push({
    id: glassId, legacyId: LEGACY_GLASS_ID, roleCode: 'GLASS_FRONT', group: 'GLASS', supplierName: null, supplierCode: null,
    nameRo: 'Front sticlă (preț pe m²)', nameEn: 'Glass front (price per m²)', unit: 'M2',
    listPrice: sections.advanced.glassPriceSet ?? null as unknown as number, currency: 'RON', attributes: {},
    priceStatus: 'CONFIRMED', priceUpdatedAt: null, priceCheckedAt: null, priceSource: 'FILE_IMPORT', sourceUrl: null,
    isActive: true, position: ++pozitie, archivedAt: null
  });

  /* rolurile implicite */
  const roleDefaults: RoleDefaultRow[] = [];
  const pune = (roleCode: string, legacyId: string | undefined) => {
    const r = legacyId ? peLegacy.get(legacyId) : undefined;
    if (!r) return;
    roleDefaults.push({ roleCode, supplierItemId: r.supplierItemId, companyItemId: r.companyItemId });
  };
  for (const r of Object.values(PLATFORM_ROLES)) if (!r.newInV2 && !r.autoDefault) pune(r.role, r.legacyId);
  const primulActiv = (list: LegacyList) => (((cat as AnyRec)[list] ?? []) as AnyRec[]).find(x => x && x.activ !== false)?.id as string | undefined;
  pune('CARCASS_SHEET', primulActiv('pal'));
  pune('BACK_PANEL', primulActiv('pfl'));
  pune('WORKTOP', primulActiv('blaturi'));
  roleDefaults.push({ roleCode: 'GLASS_FRONT', supplierItemId: null, companyItemId: glassId });

  const setari = (cat.setari ?? {}) as AnyRec;
  for (const k of Object.keys(setari)) {
    if (k === 'firma' && setari.firma && typeof setari.firma === 'object') {
      for (const f of Object.keys(setari.firma)) {
        const cale = `firma.${f}`;
        if ((DEAD_LEGACY_SETTING_KEYS as readonly string[]).includes(cale)) report.deadSettings.push(cale);
        else if (!CHEI_FIRMA.has(f)) report.unknownSettings.push(cale);
      }
    } else if ((DEAD_LEGACY_SETTING_KEYS as readonly string[]).includes(k)) report.deadSettings.push(k);
    else if (CHEI_AI.has(k)) report.ignoredSettings.push(k);
    else if (!CHEI_CUNOSCUTE.has(k) && !/^op[A-Z]/.test(k)) report.unknownSettings.push(k);
  }
  return { companyItems, selections, roleDefaults, sections, report };
}
