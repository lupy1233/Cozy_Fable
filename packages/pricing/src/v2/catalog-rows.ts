/* Catalogul din baza de date (docs/19 §3.1–3.6) → catalogul motorului (OR-3). Pur: fara Prisma si fara I/O.
   - Randurile vin din supplier_catalog_items (selectate de firma), company_catalog_selections, company_catalog_items,
     company_role_defaults, quantity_recipes si company_pricing_rules.
   - Pretul firmei bate pretul de lista; articolul implicit pe rol inlocuieste „primul activ”.
   - Id-ul unui articol in motor = id-ul din aplicatia veche (`legacyId`) cand exista (migrare), altfel id-ul randului.
     Asa ciornele migrate isi pastreaza referintele neschimbate.
   - Vederile pentru cine nu are QUOTING_COSTS_VIEW se construiesc pe lista de campuri permise (nu prin stergere). */
import { PLATFORM_ROLES, RECIPE_JOINT_DOWEL, RECIPES_FURNITURE, RECIPES_V1, RECIPES_V2_ADDITIONS } from './catalog-v1';
import { applyConstruction, BACK_SCREW_STEP_MM, constructionOfSections, type ConstructionRules } from './construction';
import { rulesFromSections, type PlatformRates, type RuleSections } from './rules-sections';
import type { CatalogItem, LegacyCatalog, Recipe, RecipeLine, ResolvedCatalog } from './types';

export type CatalogItemGroup = 'SHEET' | 'MDF_FINISHED' | 'GLASS' | 'EDGE_BAND' | 'WORKTOP' | 'HARDWARE' | 'CONSUMABLE' | 'SERVICE' | 'PRODUCT';
export type CatalogItemUnit = 'SHEET' | 'M2' | 'ML' | 'PIECE' | 'SET' | 'BAR';
export type CatalogPriceStatus = 'LIST' | 'ESTIMATED' | 'CONFIRMED';
export type CatalogPriceSource = 'MANUAL' | 'FILE_IMPORT' | 'AGENT';
export type CatalogCurrency = 'RON' | 'EUR';
export type CatalogGrain = 'NONE' | 'LENGTH' | 'WIDTH';
/* NUMERIC vine din Prisma ca Decimal: orice are toString() numeric */
export type Money = number | string | { toString(): string };

/* `currency` = moneda in care a fost scris pretul variantei (lipsa = moneda articolului; vezi stampAttributeCurrencies) */
export interface CatalogVariant { lengthMm: number; code?: string | null; price: number | null; currency?: CatalogCurrency | null }
export interface CatalogItemAttributes {
  brand?: string | null;
  widthMm?: number | null;
  heightMm?: number | null;
  thicknessMm?: number | null;
  sheetLengthMm?: number | null;          // blaturi: 0 = se vinde la ml
  backsplashPricePerMl?: number | null;   // blaturi: contrablatul
  backsplashCurrency?: CatalogCurrency | null; // moneda pretului de contrablat (lipsa = moneda articolului)
  unitLabel?: string | null;              // eticheta unitatii din aplicatia veche („buc”, „set”, „bară”)
  variants?: CatalogVariant[] | null;     // articole pe lungimi (glisiere, sisteme de sertar, picioare)
}
/* pretul firmei pe o varianta; `currency` lipsa = moneda efectiva a selectiei */
export interface VariantPriceOverride { lengthMm: number; price: number; currency?: CatalogCurrency | null }

export interface CatalogItemRow {
  id: string;
  roleCode: string;
  group: CatalogItemGroup;
  supplierName: string | null;
  supplierCode: string | null;
  nameRo: string;
  nameEn?: string | null;
  unit: CatalogItemUnit;
  listPrice: Money | null;       // null = pret lipsa / invalid (motorul avertizeaza)
  currency: CatalogCurrency;
  attributes: CatalogItemAttributes | null;
  colorHex?: string | null;
  gloss?: string | null;
  grain?: CatalogGrain | null;
  priceStatus: CatalogPriceStatus;
  priceUpdatedAt: Date | string | null;
  priceCheckedAt?: Date | string | null;
  priceSource?: CatalogPriceSource | null;
  sourceUrl?: string | null;
  isActive: boolean;
}
export interface CompanyItemRow extends CatalogItemRow {
  legacyId?: string | null;
  position?: number | null;
  archivedAt?: Date | string | null;
}
export interface SelectionRow {
  supplierItemId: string;
  isActive: boolean;
  priceOverride: Money | null;
  currencyOverride: CatalogCurrency | null;
  variantPriceOverrides: VariantPriceOverride[] | null;
  priceStatus: CatalogPriceStatus | null;
  priceUpdatedAt: Date | string | null;
  legacyId?: string | null;
  position?: number | null;
}
export interface RoleDefaultRow { roleCode: string; supplierItemId: string | null; companyItemId: string | null }
export interface RecipeRow {
  companyId: string | null;
  code: string;
  appliesTo: string;
  recipeSet: 'v1' | 'v2';
  lines: RecipeLine[];
  isActive: boolean;
}

/* rolurile materialelor (pe langa rolurile de feronerie / consumabile din PLATFORM_ROLES) */
export const MATERIAL_ROLES = {
  CARCASS_SHEET: 'SHEET',
  FRONT_MATERIAL: 'SHEET',
  BACK_PANEL: 'SHEET',
  WORKTOP: 'WORKTOP',
  GLASS_FRONT: 'GLASS',
  OTHER_HARDWARE: 'HARDWARE',
  OTHER_CONSUMABLE: 'CONSUMABLE',
  OTHER_EDGE_BAND: 'EDGE_BAND'
} as const satisfies Record<string, CatalogItemGroup>;

export interface EngineCatalogInput {
  supplierItems: CatalogItemRow[];
  selections: SelectionRow[];
  companyItems: CompanyItemRow[];
  roleDefaults: RoleDefaultRow[];
  /* retetele platformei (company_id NULL) si ale firmei; lipsa → retetele din cod */
  recipes?: RecipeRow[];
  sections: Partial<RuleSections>;
  rates: PlatformRates;
  recipeSet: 'v1' | 'v2';
  /* ciornele vii: corpul se face dupa regulile de constructie ale firmei (docs/23 §11). Lipsa = geometria dinainte; la 'v1' nu se
     aplica niciodata (paritatea cu aplicatia veche) */
  withConstruction?: boolean;
  inactiveNotCharged?: boolean;
  /* grupa fiecarui rol activ (al platformei si al firmei), din catalog_roles: cu ea se sare peste un articol implicit pe
     rol care nu mai e unul pe care motorul il cauta pentru rol (role-default-invalidated-by-item-edit, runda 3) */
  roleGroups?: Readonly<Record<string, CatalogItemGroup>>;
}

/* un articol asa cum il vede motorul, cu legatura inapoi la randul lui */
export interface EngineItem {
  engineId: string;
  source: 'SUPPLIER' | 'COMPANY';
  rowId: string;                 // supplier_catalog_items.id sau company_catalog_items.id
  list: keyof Pick<LegacyCatalog, 'pal' | 'pfl' | 'mdf' | 'cant' | 'feronerie' | 'consumabile' | 'blaturi' | 'produse'> | 'glass' | 'service';
  row: CatalogItemRow;
  price: number;                 // pretul efectiv (al firmei, altfel de lista)
  currency: CatalogCurrency;
  priceStatus: CatalogPriceStatus;
  priceDate: string | null;      // YYYY-MM-DD, pentru avertizarea de pret vechi
  /* in moneda articolului (currency): o selectie cu pretul firmei in alta moneda primeste variantele si
     contrablatul neschimbate de firma convertite la cursul platformei */
  variants: CatalogVariant[] | null;
  backsplashPricePerMl: number | null;
  active: boolean;
  position: number;
}

/* cum se citeste pretul pe grupa (legacyItem): placa / m² / ml; la feronerie si consumabile unitatea e doar eticheta */
export const UNITS_BY_GROUP: Record<CatalogItemGroup, readonly CatalogItemUnit[]> = {
  SHEET: ['SHEET'],
  MDF_FINISHED: ['M2'],
  GLASS: ['M2'],
  EDGE_BAND: ['ML'],
  WORKTOP: ['ML'],
  HARDWARE: ['PIECE', 'SET', 'BAR', 'ML', 'M2'],
  CONSUMABLE: ['PIECE', 'SET', 'BAR', 'ML', 'M2'],
  SERVICE: ['PIECE', 'SET', 'BAR', 'ML', 'M2', 'SHEET'],
  /* OR-P: produsele revandute (canapea, fotoliu, lavoar …), pe bucata */
  PRODUCT: ['PIECE', 'SET']
};
export const unitAllowed = (group: CatalogItemGroup, unit: CatalogItemUnit): boolean => (UNITS_BY_GROUP[group] ?? []).includes(unit);

/* Rolul si grupa (catalog-unit-1): rolul trebuie sa fie din grupa lui; corpul si frontul primesc si MDF_FINISHED (motorul
   le cauta in ambele liste, pal si mdf). Spatele si fundul de sertar nu: spatele se citeste doar din lista pfl. */
export const ROLE_EXTRA_GROUPS: Readonly<Record<string, readonly CatalogItemGroup[]>> = { CARCASS_SHEET: ['MDF_FINISHED'], FRONT_MATERIAL: ['MDF_FINISHED'] };
export const acceptedGroups = (roleCode: string, roleGroup: CatalogItemGroup): readonly CatalogItemGroup[] => [roleGroup, ...(ROLE_EXTRA_GROUPS[roleCode] ?? [])];

export interface RoleDefaultMismatch {
  reason: 'ROLE_GROUP_MISMATCH' | 'ROLE_LIST_MISMATCH';
  message: string;
  allowed: readonly string[];
}
/* Articolul implicit al unui rol trebuie sa fie unul pe care motorul il cauta pentru rol: din grupa rolului (sau MDF la
   corp / front) si in lista in care se cauta rolul (spatele: doar pfl). Se verifica grupa, nu rolul articolului: aceeasi
   placa poate fi implicita pentru corp si pentru front. Aceeasi verificare la scriere (backend) si la citire (motor). */
export function roleDefaultMismatch(roleCode: string, roleGroup: CatalogItemGroup, item: Pick<CatalogItemRow, 'roleCode' | 'group'>): RoleDefaultMismatch | null {
  const accepts = acceptedGroups(roleCode, roleGroup);
  if (!accepts.includes(item.group)) {
    return { reason: 'ROLE_GROUP_MISMATCH', message: `an item of group ${item.group} cannot be the default for ${roleCode} (group ${roleGroup})`, allowed: accepts };
  }
  const lists = [...new Set(accepts.map(g => listFor({ group: g, roleCode })))];
  const itemList = listFor(item);
  if (!lists.includes(itemList)) {
    return { reason: 'ROLE_LIST_MISMATCH', message: `the engine looks for ${roleCode} among ${lists.join(' / ')} items; this item (role ${item.roleCode}) is a ${itemList} item`, allowed: lists };
  }
  return null;
}

/* rolurile de material: un articol implicit inactiv / arhivat nu se foloseste (cade pe „primul activ”, ca in aplicatia veche).
   La feronerie si consumabile articolul implicit inactiv ramane: motorul il exclude cu avertizare (OR-2, „Activ”). */
const MATERIAL_DEFAULT_ROLES = new Set(['CARCASS_SHEET', 'FRONT_MATERIAL', 'BACK_PANEL', 'WORKTOP', 'GLASS_FRONT']);

export interface EngineCatalog {
  catalog: LegacyCatalog;
  resolved: ResolvedCatalog;
  items: EngineItem[];
  /* pretul sticlei pe m² (lei), cand vine din articolul implicit GLASS_FRONT */
  glassItem: EngineItem | null;
  /* avertizari ale catalogului (ex. un articol implicit pe rol ignorat), fara preturi */
  warnings: string[];
}

export const toNumber = (v: Money | null | undefined): number => {
  if (v === null || v === undefined) return NaN;
  const n = typeof v === 'number' ? v : Number(v.toString());
  return Number.isFinite(n) ? n : NaN;
};
/* ziua calendaristica la Bucuresti (item-price-date-utc): „azi” al motorului e tot o zi la Bucuresti, deci un pret
   salvat la 01:30 ora Romaniei nu mai e numarat cu o zi mai vechi. O data fara ora (AAAA-LL-ZZ) ramane cum e. */
const ZI_BUCURESTI = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Bucharest', year: 'numeric', month: '2-digit', day: '2-digit' });
export const bucharestDay = (d: Date | string | null | undefined): string | null => {
  if (!d) return null;
  if (typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d)) return d;
  const t = d instanceof Date ? d : new Date(d);
  return Number.isFinite(t.getTime()) ? ZI_BUCURESTI.format(t) : null;
};
const zi = bucharestDay;

/* Moneda fiecarui pret se pastreaza langa el (runda 2 a review-ului OR-3): variantele si contrablatul articolului si
   preturile firmei pe variante. Cine scrie randul completeaza moneda lipsa cu moneda in care a fost scris pretul;
   o schimbare ulterioara a monedei articolului sau a pretului firmei nu le mai reciteste in alta moneda
   (motorul le converteste la cursul platformei). Functiile nu schimba o moneda deja scrisa. */
export function attributesNeedCurrency(a: CatalogItemAttributes | null | undefined): boolean {
  if (!a) return false;
  return (a.backsplashPricePerMl != null && !a.backsplashCurrency) || (a.variants ?? []).some(v => v.price != null && !v.currency);
}
export function stampAttributeCurrencies<T extends CatalogItemAttributes | null | undefined>(a: T, currency: CatalogCurrency): T {
  if (!a || !attributesNeedCurrency(a)) return a;
  const out: CatalogItemAttributes = { ...a };
  if (out.backsplashPricePerMl != null && !out.backsplashCurrency) out.backsplashCurrency = currency;
  if (out.variants) out.variants = out.variants.map(v => (v.price != null && !v.currency ? { ...v, currency } : v));
  return out as T;
}
export function overridesNeedCurrency(o: VariantPriceOverride[] | null | undefined): boolean {
  return (o ?? []).some(x => !x.currency);
}
export function stampOverrideCurrencies<T extends VariantPriceOverride[] | null | undefined>(o: T, currency: CatalogCurrency): T {
  if (!o || !overridesNeedCurrency(o)) return o;
  return o.map(x => (x.currency ? x : { ...x, currency })) as T;
}
/* moneda efectiva a unei selectii: a pretului firmei, altfel a listei (asa o citeste engineItems) */
export function effectiveSelectionCurrency(
  sel: Pick<SelectionRow, 'priceOverride' | 'currencyOverride'> | null | undefined,
  listCurrency: CatalogCurrency
): CatalogCurrency {
  const hasOverride = sel != null && Number.isFinite(toNumber(sel.priceOverride));
  return (hasOverride ? sel!.currencyOverride : null) ?? listCurrency;
}

/* lista din catalogul vechi pentru un articol */
export function listFor(row: Pick<CatalogItemRow, 'group' | 'roleCode'>): EngineItem['list'] {
  switch (row.group) {
    case 'SHEET': return row.roleCode === 'BACK_PANEL' ? 'pfl' : 'pal';
    case 'MDF_FINISHED': return 'mdf';
    case 'EDGE_BAND': return 'cant';
    case 'WORKTOP': return 'blaturi';
    case 'HARDWARE': return 'feronerie';
    case 'CONSUMABLE': return 'consumabile';
    case 'GLASS': return 'glass';
    case 'PRODUCT': return 'produse';
    default: return 'service';
  }
}

const UNIT_LABEL: Record<CatalogItemUnit, string> = { PIECE: 'buc', SET: 'set', ML: 'ml', BAR: 'bară', M2: 'm²', SHEET: 'placa' };

/* EngineItem → articolul din catalogul vechi (doar campurile pe care motorul le citeste) */
function legacyItem(it: EngineItem): CatalogItem {
  const r = it.row, a = r.attributes ?? {};
  const out: Record<string, unknown> = { id: it.engineId, nume: r.nameRo };
  if (a.brand != null) out.brand = a.brand;
  switch (it.list) {
    case 'pal': case 'pfl':
      out.pretPlaca = it.price;
      if (a.widthMm != null) out.latime = a.widthMm;
      if (a.heightMm != null) out.inaltime = a.heightMm;
      if (a.thicknessMm != null) out.grosime = a.thicknessMm;
      break;
    case 'mdf':
      out.pretM2 = it.price;
      if (a.thicknessMm != null) out.grosime = a.thicknessMm;
      break;
    case 'cant':
      out.pretMl = it.price;
      break;
    case 'blaturi':
      out.pretMl = it.price;
      if (it.backsplashPricePerMl != null) out.pretContrablatMl = it.backsplashPricePerMl;
      break;
    default:
      out.pret = it.price;
      out.um = a.unitLabel ?? UNIT_LABEL[r.unit];
  }
  if (r.supplierName != null) out.furnizor = r.supplierName;
  if (r.supplierCode != null) out.cod = r.supplierCode;
  out.moneda = it.currency;
  if (it.priceDate) out.actualizat = it.priceDate;
  out.activ = it.active;
  /* rolul (FALLBACK_FIRST_ACTIVE cauta „alt articol activ cu acelasi rol”) si statusul pretului (liniile „de verificat”) */
  out.role = r.roleCode;
  out.priceStatus = it.priceStatus;
  if ((it.list === 'pal' || it.list === 'pfl') && r.grain) out.fibra = r.grain !== 'NONE';
  if (it.variants) out.variante = it.variants.map(v => ({ lungime: v.lengthMm, cod: v.code ?? '', pret: v.price }));
  if (it.list === 'blaturi' && a.sheetLengthMm != null) out.lungimePlaca = a.sheetLengthMm;
  return out as CatalogItem;
}

const timp = (d: Date | string | null | undefined): number => (d ? (d instanceof Date ? d.getTime() : Date.parse(d)) : NaN);
const ziMaiNoua = (a: string | null, b: string | null): string | null => (a && b ? (a > b ? a : b) : a ?? b);

/* o suma din moneda `din` in moneda `in` la cursul platformei (curs invalid → NaN: motorul avertizeaza si exclude) */
export function convertCurrency(v: number | null | undefined, din: CatalogCurrency, inMoneda: CatalogCurrency, eurRate: number | undefined): number | null {
  if (v === null || v === undefined) return null;
  if (din === inMoneda) return v;
  const curs = Number(eurRate);
  if (!(Number.isFinite(curs) && curs > 0)) return NaN;
  return din === 'EUR' ? v * curs : v / curs;
}

/* articolele firmei: selectiile din catalogul comun + articolele proprii, in ordinea de pozitie */
export function engineItems(
  input: Pick<EngineCatalogInput, 'supplierItems' | 'selections' | 'companyItems'>,
  opts: { eurRate?: number } = {}
): EngineItem[] {
  const peId = new Map(input.supplierItems.map(s => [s.id, s]));
  const out: EngineItem[] = [];
  for (const sel of input.selections) {
    const row = peId.get(sel.supplierItemId);
    if (!row) continue;
    const override = toNumber(sel.priceOverride);
    const hasOverride = Number.isFinite(override);
    /* moneda efectiva: a pretului firmei, altfel a listei. Ce n-a schimbat firma (variantele, contrablatul) vine in
       moneda listei si se converteste in moneda efectiva, altfel motorul ar citi EUR ca lei (o singura moneda pe articol). */
    const currency: CatalogCurrency = (hasOverride ? sel.currencyOverride : null) ?? row.currency;
    const baseVariants = row.attributes?.variants ?? null;
    /* fiecare pret din moneda lui (scrisa langa el; lipsa = moneda listei / moneda efectiva) in moneda efectiva */
    const variants = baseVariants
      ? baseVariants.map(v => {
          const o = (sel.variantPriceOverrides ?? []).find(x => x.lengthMm === v.lengthMm);
          const price = o
            ? convertCurrency(o.price, o.currency ?? currency, currency, opts.eurRate)
            : convertCurrency(v.price, v.currency ?? row.currency, currency, opts.eurRate);
          return { ...v, price, currency };
        })
      : null;
    /* docs/19 §3.3 + §9.10: fara pret propriu, statusul e al listei („de verificat” daca adminul nu l-a confirmat),
       pana confirma firma; o confirmare mai veche decat ultima schimbare de pret a listei nu mai conteaza */
    const confirmata = !hasOverride && sel.priceStatus === 'CONFIRMED' && Number.isFinite(timp(sel.priceUpdatedAt))
      && !(timp(row.priceUpdatedAt) > timp(sel.priceUpdatedAt));
    const ziLista = zi(row.priceCheckedAt ?? row.priceUpdatedAt);
    out.push({
      engineId: sel.legacyId || row.id,
      source: 'SUPPLIER',
      rowId: row.id,
      list: listFor(row),
      row,
      price: hasOverride ? override : toNumber(row.listPrice),
      currency,
      priceStatus: hasOverride ? (sel.priceStatus ?? row.priceStatus) : confirmata ? 'CONFIRMED' : row.priceStatus,
      priceDate: hasOverride ? (zi(sel.priceUpdatedAt) ?? ziLista) : confirmata ? ziMaiNoua(ziLista, zi(sel.priceUpdatedAt)) : ziLista,
      variants,
      backsplashPricePerMl: convertCurrency(row.attributes?.backsplashPricePerMl, row.attributes?.backsplashCurrency ?? row.currency, currency, opts.eurRate),
      active: sel.isActive && row.isActive,
      position: sel.position ?? Number.MAX_SAFE_INTEGER
    });
  }
  for (const row of input.companyItems) {
    out.push({
      engineId: row.legacyId || row.id,
      source: 'COMPANY',
      rowId: row.id,
      list: listFor(row),
      row,
      price: toNumber(row.listPrice),
      currency: row.currency,
      priceStatus: row.priceStatus,
      priceDate: zi(row.priceCheckedAt ?? row.priceUpdatedAt),
      variants: row.attributes?.variants
        ? row.attributes.variants.map(v => ({ ...v, price: convertCurrency(v.price, v.currency ?? row.currency, row.currency, opts.eurRate), currency: row.currency }))
        : null,
      backsplashPricePerMl: convertCurrency(row.attributes?.backsplashPricePerMl, row.attributes?.backsplashCurrency ?? row.currency, row.currency, opts.eurRate),
      active: row.isActive && !row.archivedAt,
      position: row.position ?? Number.MAX_SAFE_INTEGER
    });
  }
  /* ordinea stabila: pozitia (migrarea pastreaza ordinea veche), apoi numele */
  return out
    .map((it, i) => ({ it, i }))
    .sort((a, b) => a.it.position - b.it.position || a.it.row.nameRo.localeCompare(b.it.row.nameRo, 'ro') || a.i - b.i)
    .map(x => x.it);
}

/* retetele: cele din cod (setul v1, plus v2), peste ele randurile platformei din baza (company_id NULL),
   apoi suprascrierile firmei — fiecare strat pe acelasi cod + set. O suprascriere inactiva scoate reteta. */
export function resolveRecipes(rows: RecipeRow[] | undefined, recipeSet: 'v1' | 'v2'): Recipe[] {
  const sets = recipeSet === 'v2' ? ['v1', 'v2'] : ['v1'];
  const din = (r: RecipeRow): Recipe => ({ code: r.code, appliesTo: r.appliesTo, recipeSet: r.recipeSet, lines: r.lines });
  let out: Recipe[] = recipeSet === 'v2' ? [...RECIPES_V1, ...RECIPES_V2_ADDITIONS, ...RECIPES_FURNITURE] : [...RECIPES_V1, ...RECIPES_FURNITURE];
  /* docs/19 §3.6: o reteta cu acelasi cod o inlocuieste pe cea de dedesubt, oricare din seturile incluse ar fi
     (codurile din cod sunt unice intre seturi). Altfel o suprascriere v2 a unei retete v1 s-ar adauga langa ea
     si ar dubla cantitatile. Pe acelasi cod in ambele seturi, randul v2 bate (doar la proiectele v2). */
  const strat = (randuri: RecipeRow[]) => {
    if (!randuri.length) return;
    const peCod = new Map<string, RecipeRow>();
    for (const r of randuri) {
      const prev = peCod.get(r.code);
      if (!prev || (prev.recipeSet === 'v1' && r.recipeSet === 'v2')) peCod.set(r.code, r);
    }
    out = out.flatMap(r => {
      const o = peCod.get(r.code);
      if (!o) return [r];
      return o.isActive ? [din(o)] : [];
    });
    const existente = new Set(out.map(r => r.code));
    for (const r of peCod.values()) if (r.isActive && !existente.has(r.code)) out.push(din(r));
  };
  strat((rows ?? []).filter(r => r.companyId === null && sets.includes(r.recipeSet)));
  strat((rows ?? []).filter(r => r.companyId !== null && sets.includes(r.recipeSet)));
  return out;
}

/* retetele la firma care construieste dupa regulile ei (docs/23 §11): suruburile spatelui au pasul din raspunsuri, iar diblurile puse din
   oficiu la fiecare corp si la masca de perete ies, fiindca se cumpara cele care se gauresc. O reteta scrisa de firma ramane a ei */
export function ownRecipes(recipes: Recipe[], rows: RecipeRow[] | undefined, k: ConstructionRules): Recipe[] {
  const written = new Set((rows ?? []).filter(r => r.companyId !== null).map(r => r.code));
  const step = k.carcass.backScrewStepMm === undefined ? BACK_SCREW_STEP_MM : k.carcass.backScrewStepMm;
  const own = recipes.map((r): Recipe => {
    if (written.has(r.code)) return r;
    if (r.code === 'BACK.screws' && step) return { ...r, lines: r.lines.map(l => (l.measure === 'BACK_PERIMETER' ? { ...l, step } : l)) };
    if (r.code === 'CABINET.body' || r.code === 'FILLER.default') return { ...r, lines: r.lines.filter(l => l.componentRole !== 'WOOD_DOWEL') };
    return r;
  });
  return written.has(RECIPE_JOINT_DOWEL.code) ? own : [...own, RECIPE_JOINT_DOWEL];
}

/* grosimea unui cant: campul din catalog, altfel singurul numar de cel mult 3 din nume care are latimea langa el („22×0,4”) sau „mm” dupa el;
   null = nu se stie, deci nu se spune nimic */
export function bandThickness(row: Pick<CatalogItemRow, 'nameRo' | 'attributes'>): number | null {
  const given = Number(row.attributes?.thicknessMm);
  if (given > 0) return given;
  const parts = row.nameRo.toLowerCase().replace(/\s+/g, '').replace(/,/g, '.').split(/([^0-9.]+)/), found = new Set<number>();
  for (let i = 0; i < parts.length; i += 2) {
    const n = parseFloat(parts[i]), beside = (sign: string | undefined, width: string | undefined) => /^[x×/]$/.test(sign ?? '') && parseFloat(width ?? '') >= 10;
    if (n > 0 && n <= 3 && (beside(parts[i - 1], parts[i - 2]) || beside(parts[i + 1], parts[i + 2]) || (parts[i + 1] ?? '').startsWith('mm'))) found.add(n);
  }
  return found.size === 1 ? [...found][0] : null;
}

/* catalogul motorului pentru o firma */
export function buildEngineCatalog(input: EngineCatalogInput): EngineCatalog {
  const items = engineItems(input, { eurRate: input.rates.eurRate });
  const liste: Record<string, CatalogItem[]> = { pal: [], pfl: [], mdf: [], cant: [], feronerie: [], consumabile: [], blaturi: [], produse: [] };
  for (const it of items) if (liste[it.list]) liste[it.list].push(legacyItem(it));

  /* articolul implicit pe rol: dupa randul la care trimite (selectie sau articol propriu) */
  const peRand = new Map<string, EngineItem>();
  for (const it of items) peRand.set(`${it.source}:${it.rowId}`, it);
  const roleDefaults: Record<string, string> = {};
  const roleItem: Record<string, EngineItem> = {};
  const warnings: string[] = [];
  for (const d of input.roleDefaults) {
    const it = d.companyItemId ? peRand.get(`COMPANY:${d.companyItemId}`) : d.supplierItemId ? peRand.get(`SUPPLIER:${d.supplierItemId}`) : undefined;
    if (!it) continue;
    if (!it.active && MATERIAL_DEFAULT_ROLES.has(d.roleCode)) continue;
    /* role-default-invalidated-by-item-edit (runda 3): articolul a fost mutat pe alt rol / alta grupa dupa ce a devenit
       implicit (import CSV, editare, admin) → nu mai e implicit, cu o avertizare; un rol fara grupa cunoscuta ramane cum e */
    const roleGroup = input.roleGroups?.[d.roleCode];
    const nepotrivit = roleGroup ? roleDefaultMismatch(d.roleCode, roleGroup, it.row) : null;
    if (nepotrivit) {
      /* skipped-default-bypasses-firm-fallback-policy (runda 4): materialele si sticla le citeste motorul direct → articolul
         nu se mai foloseste. La celelalte roluri (feronerie, consumabile, cant …) ramane: nu e in lista rolului, deci decide
         politica liniei din reteta (primul activ / pret 0 / exclus), ca inainte de runda 3 */
      /* kept-edge-band-default-priced-as-consumable (runda 5): si la cant articolul nu se mai foloseste. Cantul il citeste
         motorul direct, doar din lista cant (pretul cantului ramane ca fara implicit); pastrat, o linie de reteta pe rolul de
         cant l-ar fi taxat prin lista de consumabile, unde fusese mutat, chiar cu politica „exclus” / „pret 0” */
      const ignorat = MATERIAL_DEFAULT_ROLES.has(d.roleCode) || PLATFORM_ROLES[d.roleCode]?.list === 'cant';
      warnings.push(`Articolul implicit pentru rolul ${d.roleCode} („${it.row.nameRo}”) nu mai e un articol pe care motorul îl caută pentru acest rol (${nepotrivit.reason}) — ${ignorat ? 'ignorat' : 'rețeta aplică regula pentru articol lipsă'}; alegeți alt articol implicit.`);
      if (ignorat) continue;
    }
    roleDefaults[d.roleCode] = it.engineId;
    roleItem[d.roleCode] = it;
  }
  /* „primul activ” din listele de placi = articolul implicit al rolului, daca nu e deja primul activ */
  const inFata = (lista: CatalogItem[], id: string | undefined) => {
    if (!id) return;
    const i = lista.findIndex(x => x.id === id);
    const primul = lista.findIndex(x => x.activ !== false);
    if (i < 0 || i === primul || lista[i].activ === false) return;
    const [x] = lista.splice(i, 1);
    lista.splice(Math.max(0, primul), 0, x);
  };
  inFata(liste.pal, roleDefaults.CARCASS_SHEET);
  inFata(liste.pfl, roleDefaults.BACK_PANEL);
  inFata(liste.blaturi, roleDefaults.WORKTOP);

  const rules = rulesFromSections(input.sections, input.rates);
  if (input.withConstruction && input.recipeSet === 'v2') {
    const { bands } = applyConstruction(rules, constructionOfSections(input.sections)).construction as ConstructionRules, ro = (n: number) => String(n).replace('.', ',');
    /* placa se taie pentru grosimea din regulile firmei; cantul pus in pret poate fi altul */
    for (const [role, wanted] of [['EDGE_BAND_THIN', bands.thinMm], ['EDGE_BAND_THICK', bands.thickMm]] as const) {
      const item = roleItem[role], has = item ? bandThickness(item.row) : null;
      if (has !== null && Math.abs(has - wanted) > 0.05) warnings.push(`Cantul din preț „${item.row.nameRo}” are ${ro(has)} mm, iar piesele se taie pentru cant de ${ro(wanted)} mm: alege articolul potrivit sau schimbă grosimea la „Cum lucrează firma”.`);
    }
  }
  /* sticla: motorul o citeste ca regula (lei / m²); articolul implicit GLASS_FRONT o inlocuieste */
  const glassItem = roleItem.GLASS_FRONT ?? null;
  if (glassItem && Number.isFinite(glassItem.price)) {
    rules.glassPriceSet = glassItem.currency === 'EUR' ? glassItem.price * rules.eurRate : glassItem.price;
  }
  /* fara setarile vechi: motorul citeste doar regulile rezolvate */
  const catalog = liste as unknown as LegacyCatalog;
  const resolved: ResolvedCatalog = {
    catalog,
    roles: PLATFORM_ROLES,
    roleDefaults,
    recipes: rules.construction ? ownRecipes(resolveRecipes(input.recipes, input.recipeSet), input.recipes, rules.construction) : resolveRecipes(input.recipes, input.recipeSet),
    rules,
    recipeSet: input.recipeSet,
    inactiveNotCharged: input.inactiveNotCharged ?? true
  };
  return { catalog, resolved, items, glassItem, warnings };
}

/* ------------------------------ vederi fara preturi de cost (QUOTING_COSTS_VIEW) ------------------------------ */
export interface CatalogItemView {
  id: string;                      // id-ul din motor
  rowId: string;
  source: 'SUPPLIER' | 'COMPANY';
  group: CatalogItemGroup;
  roleCode: string;
  name: string;
  nameEn: string | null;
  supplierName: string | null;
  supplierCode: string | null;
  unit: CatalogItemUnit;
  unitLabel: string | null;
  widthMm: number | null;
  heightMm: number | null;
  thicknessMm: number | null;
  colorHex: string | null;
  gloss: string | null;
  grain: CatalogGrain | null;
  variantLengthsMm: number[] | null;
  priceStatus: CatalogPriceStatus;
  priceDate: string | null;
  stale: boolean;
  active: boolean;
  /* doar cu QUOTING_COSTS_VIEW */
  price?: number;
  currency?: CatalogCurrency;
  variants?: CatalogVariant[] | null;
  backsplashPricePerMl?: number | null;
}

export function catalogView(cat: EngineCatalog, opts: { viewCosts: boolean; today?: Date }): CatalogItemView[] {
  /* ziua de la Bucuresti, la miezul noptii UTC — ca in motor (zileDeLa pe bucharestToday), nu clipa de acum
     (catalogview-stale-instant-vs-bucharest-day, runda 3) */
  const azi = opts.today ?? new Date(`${bucharestDay(new Date())}T00:00:00Z`);
  const limita = cat.resolved.rules.stalePriceDays;
  return cat.items.map(it => {
    const a = it.row.attributes ?? {};
    const zile = it.priceDate ? Math.floor((azi.getTime() - Date.parse(it.priceDate)) / 86400000) : null;
    const v: CatalogItemView = {
      id: it.engineId, rowId: it.rowId, source: it.source, group: it.row.group, roleCode: it.row.roleCode,
      name: it.row.nameRo, nameEn: it.row.nameEn ?? null, supplierName: it.row.supplierName, supplierCode: it.row.supplierCode,
      unit: it.row.unit, unitLabel: a.unitLabel ?? null,
      widthMm: a.widthMm ?? null, heightMm: a.heightMm ?? null, thicknessMm: a.thicknessMm ?? (it.row.group === 'EDGE_BAND' ? bandThickness(it.row) : null),
      colorHex: it.row.colorHex ?? null, gloss: it.row.gloss ?? null, grain: it.row.grain ?? null,
      variantLengthsMm: it.variants ? it.variants.map(x => x.lengthMm) : null,
      priceStatus: it.priceStatus, priceDate: it.priceDate, stale: zile !== null && zile > limita, active: it.active
    };
    if (opts.viewCosts) {
      v.price = it.price;
      v.currency = it.currency;
      v.variants = it.variants;
      v.backsplashPricePerMl = it.backsplashPricePerMl;
    }
    return v;
  });
}

/* rezultatul unei oferte pentru cine nu vede costurile: doar preturile de vanzare (lista de campuri permise) */
/* textul contine o suma de bani sau un procent: o cifra, apoi doar cifre / punct / virgula / spatii, apoi lei, ron, eur, %
   (aceeasi regula ca /\d[\d.,\s]*(lei|ron|eur|%)/i, dar dintr-o singura trecere: expresia era patratica pe siruri lungi
   de cifre, CodeQL js/polynomial-redos) */
export function hasMoneyAmount(text: string): boolean {
  let dupaCifra = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c >= '0' && c <= '9') { dupaCifra = true; continue; }
    if (!dupaCifra || c === '.' || c === ',' || /\s/.test(c)) continue;
    if (c === '%' || /^(lei|ron|eur)$/i.test(text.slice(i, i + 3))) return true;
    dupaCifra = false;
  }
  return false;
}
export interface SalesOfferView {
  totals: { products: number; discount: number; afterDiscount: number; installation: number; transport: number; net: number; vat: number; final: number };
  rooms: { roomId: string; sale: number }[];
  cabinets: { cabinetId: string; type: string; quantity: number; sale: number }[];
  extras: { name: string; quantity: number; unitPrice: number; value: number }[];
  delivery: { workDays: number; supplyDays: number; totalDays: number; date: string | null };
  warnings: string[];
  stalePrices: { id: string; name: string; days: number }[];
  /* OR-P: produsele cumparate fara pret („preț de completat”): oferta nu se trimite clientului pana la completare */
  toComplete: { cabinetId: string; name: string }[];
}

type AnyRec = Record<string, any>;
const n2 = (v: unknown) => { const x = Number(v); return Number.isFinite(x) ? Math.round(x * 100) / 100 : 0; };

export function salesOfferView(t: AnyRec): SalesOfferView {
  const rezultate: AnyRec[] = Array.isArray(t.rezultate) ? t.rezultate : [];
  /* vanzarea pe camera = suma vanzarii corpurilor ei (+ elementele camerei, deja in vanzarea camerei) */
  const peCamera = new Map<string, number>();
  for (const x of rezultate) {
    const id = String(x.corp?.cameraId ?? '');
    peCamera.set(id, (peCamera.get(id) ?? 0) + n2(x.r?.costuri?.vanzare) * (Number(x.q) || 1));
  }
  /* elementele camerei (blat, cornisa, LED …): camereCalc = { cameraId: rezultatul camerei } */
  for (const [id, rc] of Object.entries((t.camereCalc ?? {}) as Record<string, AnyRec>)) {
    const v = Number(rc?.cost?.vanzare);
    if (Number.isFinite(v)) peCamera.set(id, (peCamera.get(id) ?? 0) + v);
  }
  const livrare: AnyRec = t.livrare ?? {};
  /* role-default-warning-dropped-for-nonviewer-by-name (runda 4): avertizarile catalogului (avertizariCatalog, puse de
     priceDraft) sunt construite doar din rol, numele articolului si motiv, fara preturi → nu trec prin hasMoneyAmount, care
     ar arunca numele cu cifre urmate de „Euro…” / „Ron…” / „%” */
  const catalogWarnings = new Set((Array.isArray(t.avertizariCatalog) ? t.avertizariCatalog : []).filter((w: unknown) => typeof w === 'string'));
  const data = livrare.data instanceof Date ? livrare.data.toISOString().slice(0, 10) : (typeof livrare.data === 'string' ? livrare.data.slice(0, 10) : null);
  return {
    totals: {
      products: n2(t.produse), discount: n2(t.discount), afterDiscount: n2(t.dupaDiscount), installation: n2(t.montaj),
      transport: n2(t.transport), net: n2(t.net), vat: n2(t.tva), final: n2(t.final)
    },
    rooms: [...peCamera.entries()].map(([roomId, sale]) => ({ roomId, sale: n2(sale) })),
    cabinets: rezultate.map(x => ({ cabinetId: String(x.corp?.id ?? ''), type: String(x.corp?.tip ?? ''), quantity: Number(x.q) || 1, sale: n2(x.r?.costuri?.vanzare) })),
    extras: (Array.isArray(t.extraLinii) ? t.extraLinii : []).map((l: AnyRec) => ({ name: String(l.nume ?? ''), quantity: n2(l.cant), unitPrice: n2(l.pretUnit), value: n2(l.val) })),
    delivery: { workDays: Number(livrare.zileLucru) || 0, supplyDays: Number(livrare.zileAprovizionare) || 0, totalDays: Number(livrare.zileTotal) || 0, date: data },
    warnings: (Array.isArray(t.avertizari) ? t.avertizari : []).filter((w: unknown) => typeof w === 'string' && (catalogWarnings.has(w) || !hasMoneyAmount(w))),
    stalePrices: (Array.isArray(t.preturiVechi) ? t.preturiVechi : []).map((p: AnyRec) => ({ id: String(p.id), name: String(p.nume ?? ''), days: Number(p.zile) || 0 })),
    toComplete: (Array.isArray(t.deCompletat) ? t.deCompletat : []).map((p: AnyRec) => ({ cabinetId: String(p.corpId ?? ''), name: String(p.nume ?? '') }))
  };
}

/* ------------------------------ fotografia de pret a unei versiuni (docs/19 §3.9) ------------------------------ */
export const PRICE_SNAPSHOT_VERSION = 1;
export interface PriceSnapshot {
  snapshotVersion: number;
  /* rezumatul articolelor (pentru afisare si pentru diferente fata de catalogul de azi) */
  items: { id: string; rowId: string; source: 'SUPPLIER' | 'COMPANY'; list: EngineItem['list']; name: string; code: string | null;
           supplier: string | null; price: number; currency: CatalogCurrency; unit: CatalogItemUnit; priceStatus: CatalogPriceStatus;
           priceDate: string | null; active: boolean }[];
  /* exact ce a primit motorul: o versiune se recalculeaza singura (resolvedFromSnapshot), fara catalogul de azi */
  catalog: LegacyCatalog;
  roleDefaults: Record<string, string>;
  rules: ResolvedCatalog['rules'];
  recipeSet: 'v1' | 'v2';
  recipes: Recipe[];
  inactiveNotCharged: boolean;
  eurRate: number;
  eurRateDate: string | null;
  vatRate: number;
  /* JSON nu are NaN (pret lipsa, tarif invalid): caile lor, ca sa fie refacute la recalculare (null ar insemna 0) */
  nanPaths: (string | number)[][];
}

const prinJson = <T>(x: T): T => JSON.parse(JSON.stringify(x));
function caiNaN(x: unknown, cale: (string | number)[] = [], out: (string | number)[][] = []): (string | number)[][] {
  if (typeof x === 'number' && Number.isNaN(x)) out.push(cale);
  else if (Array.isArray(x)) x.forEach((v, i) => caiNaN(v, [...cale, i], out));
  else if (x && typeof x === 'object') for (const [k, v] of Object.entries(x)) caiNaN(v, [...cale, k], out);
  return out;
}

/* inversul lui caiNaN: JSON a scris null in locul lui NaN. Se reface o copie, fara nicio scriere dupa o cale venita din
   jsonb (o cale cu `__proto__` ar fi ajuns la Object.prototype, CodeQL js/prototype-polluting-assignment) */
function cuNaN<T>(x: T, cai: Set<string>, cale: (string | number)[] = []): T {
  if (cai.size === 0) return x;
  if (x === null) return (cai.has(JSON.stringify(cale)) ? NaN : null) as T;
  if (Array.isArray(x)) return x.map((v, i) => cuNaN(v, cai, [...cale, i])) as T;
  if (typeof x === 'object') return Object.fromEntries(Object.entries(x).map(([k, v]) => [k, cuNaN(v, cai, [...cale, k])])) as T;
  return x;
}

export function priceSnapshot(cat: EngineCatalog): PriceSnapshot {
  const brut = {
    snapshotVersion: PRICE_SNAPSHOT_VERSION,
    items: cat.items.map(it => ({
      id: it.engineId, rowId: it.rowId, source: it.source, list: it.list, name: it.row.nameRo, code: it.row.supplierCode,
      supplier: it.row.supplierName, price: it.price, currency: it.currency, unit: it.row.unit, priceStatus: it.priceStatus,
      priceDate: it.priceDate, active: it.active
    })),
    catalog: cat.catalog,
    roleDefaults: cat.resolved.roleDefaults,
    rules: cat.resolved.rules,
    recipeSet: cat.resolved.recipeSet,
    recipes: cat.resolved.recipes,
    inactiveNotCharged: cat.resolved.inactiveNotCharged,
    eurRate: cat.resolved.rules.eurRate,
    eurRateDate: cat.resolved.rules.eurRateUpdatedAt,
    vatRate: cat.resolved.rules.vatRate
  };
  return prinJson({ ...brut, nanPaths: caiNaN(brut) });
}

/* fotografia (citita din jsonb) → intrarea motorului, cu NaN-urile refacute */
export function resolvedFromSnapshot(snap: PriceSnapshot): { catalog: LegacyCatalog; resolved: ResolvedCatalog } {
  const s = cuNaN(prinJson(snap), new Set((snap.nanPaths ?? []).map(cale => JSON.stringify(cale))));
  const rules = s.rules;
  return {
    catalog: s.catalog,
    resolved: {
      catalog: s.catalog, roles: PLATFORM_ROLES, roleDefaults: s.roleDefaults, recipes: s.recipes, rules,
      recipeSet: s.recipeSet, inactiveNotCharged: s.inactiveNotCharged
    }
  };
}
