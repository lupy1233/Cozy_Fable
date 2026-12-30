import { acceptedGroups, UNITS_BY_GROUP } from '@marketplace/pricing';
import type { CatalogItemInput } from '@marketplace/shared';
import type { SupplierCatalogItemDto, SupplierCatalogRoleDto } from '@/hooks/use-admin-supplier-catalog';
import { numberText, parseNumberText } from '@/app/[locale]/quoting/_components/settings-fields';

// Formularul unui articol din catalogul comun: totul e text pana la salvare; `buildItem` intoarce fie datele pentru server,
// fie campurile gresite. Ce nu se vede in formular (variantele pe lungimi, brandul) se pastreaza la modificare.
export type Group = CatalogItemInput['group'];
export type Unit = CatalogItemInput['unit'];

/** masurile pe care motorul le citeste pentru fiecare grupa */
export const SIZE_FIELDS: Partial<Record<Group, readonly SizeField[]>> = {
  SHEET: ['widthMm', 'heightMm', 'thicknessMm'],
  MDF_FINISHED: ['thicknessMm'],
  WORKTOP: ['sheetLengthMm'],
  EDGE_BAND: ['thicknessMm'],
};
export type SizeField = 'widthMm' | 'heightMm' | 'thicknessMm' | 'sheetLengthMm';
export const COLOR_GROUPS: readonly Group[] = ['SHEET', 'MDF_FINISHED', 'WORKTOP', 'EDGE_BAND'];

/** rolurile cu care se incepe un catalog gol: un corp simplu cu front si sertar */
export const STARTER_ROLES = ['CARCASS_SHEET', 'BACK_PANEL', 'EDGE_BAND_THIN', 'EDGE_BAND_THICK', 'HINGE', 'HINGE_PLATE', 'DRAWER_BALL_SLIDE', 'HANDLE', 'LEG'] as const;

export interface ItemForm {
  roleCode: string;
  group: Group | '';
  unit: Unit | '';
  nameRo: string;
  nameEn: string;
  supplierName: string;
  supplierCode: string;
  price: string;
  currency: 'RON' | 'EUR';
  widthMm: string;
  heightMm: string;
  thicknessMm: string;
  sheetLengthMm: string;
  backsplash: string;
  colorHex: string;
  grain: '' | 'NONE' | 'LENGTH' | 'WIDTH';
  sourceUrl: string;
  isActive: boolean;
  /** doar la un articol nou: pretul e deja verificat */
  confirmed: boolean;
}
export type ItemField = keyof ItemForm;
export type ItemProblem = 'required' | 'number' | 'thousands' | 'color' | 'url';

const EMPTY: ItemForm = {
  roleCode: '', group: '', unit: '', nameRo: '', nameEn: '', supplierName: '', supplierCode: '', price: '', currency: 'RON',
  widthMm: '', heightMm: '', thicknessMm: '', sheetLengthMm: '', backsplash: '', colorHex: '', grain: '', sourceUrl: '', isActive: true, confirmed: false,
};

export function withRole(f: ItemForm, role: SupplierCatalogRoleDto | undefined): ItemForm {
  return role ? { ...f, roleCode: role.code, group: role.group, unit: role.defaultUnit } : { ...f, roleCode: '', group: '', unit: '' };
}
export function withGroup(f: ItemForm, group: Group): ItemForm {
  const units = UNITS_BY_GROUP[group];
  return { ...f, group, unit: f.unit && units.includes(f.unit) ? f.unit : units[0] };
}
export const groupsOf = (role: SupplierCatalogRoleDto | undefined): readonly Group[] => (role ? acceptedGroups(role.code, role.group) : []);
export const unitsOf = (group: Group | ''): readonly Unit[] => (group ? UNITS_BY_GROUP[group] : []);

/** articol nou; dupa „adauga altul” raman rolul, furnizorul si moneda */
export function newForm(role?: SupplierCatalogRoleDto, prev?: ItemForm): ItemForm {
  const kept = prev ? { supplierName: prev.supplierName, currency: prev.currency, confirmed: prev.confirmed } : {};
  return withRole({ ...EMPTY, ...kept }, role);
}

export function formOf(it: SupplierCatalogItemDto, locale: string): ItemForm {
  const a = it.attributes ?? {};
  const n = (v: number | null | undefined) => numberText(v, locale);
  return {
    roleCode: it.roleCode, group: it.group, unit: it.unit, nameRo: it.nameRo, nameEn: it.nameEn ?? '', supplierName: it.supplierName, supplierCode: it.supplierCode ?? '',
    price: n(it.price), currency: it.currency,
    widthMm: n(a.widthMm), heightMm: n(a.heightMm), thicknessMm: n(a.thicknessMm), sheetLengthMm: n(a.sheetLengthMm), backsplash: n(a.backsplashPricePerMl),
    colorHex: it.colorHex ?? '', grain: it.grain ?? '', sourceUrl: it.sourceUrl ?? '', isActive: it.isActive, confirmed: false,
  };
}

// „1.234” poate insemna si 1234, si 1,234: se cere scris fara separator de mii, ca un pret sa nu iasa de 1000 de ori mai mic
const AMBIGUOUS = /^[1-9]\d{0,2}([.,]\d{3})+$/;

export function buildItem(f: ItemForm, original: SupplierCatalogItemDto | null, locale: string): { input: CatalogItemInput } | { problems: Partial<Record<ItemField, ItemProblem>> } {
  const problems: Partial<Record<ItemField, ItemProblem>> = {};
  const before = original ? formOf(original, locale) : null;
  const num = (key: 'price' | 'backsplash' | SizeField, max: number, required = false): number | null => {
    const text = f[key].trim();
    if (!text) {
      if (required) problems[key] = 'required';
      return null;
    }
    const v = parseNumberText(text);
    if (v !== null && v >= 0 && v <= max && (!AMBIGUOUS.test(text) || text === before?.[key])) return v;
    problems[key] = AMBIGUOUS.test(text) ? 'thousands' : 'number';
    return null;
  };
  for (const key of ['roleCode', 'nameRo', 'supplierName'] as const) if (!f[key].trim()) problems[key] = 'required';
  const price = num('price', 10_000_000, true);
  // pretul 0 nu e un pret: motorul ar socoti materialul gratuit
  if (price === 0) problems.price = 'number';

  const attributes = { ...(original?.attributes ?? {}) } as CatalogItemInput['attributes'];
  const sizes = f.group ? (SIZE_FIELDS[f.group] ?? []) : [];
  for (const key of ['widthMm', 'heightMm', 'thicknessMm', 'sheetLengthMm'] as const) {
    if (!sizes.includes(key)) continue;
    const v = num(key, 20_000);
    if (v === null) delete attributes[key];
    else attributes[key] = v;
  }
  if (f.group === 'WORKTOP') {
    const v = num('backsplash', 10_000_000);
    if (v === null) {
      delete attributes.backsplashPricePerMl;
      delete attributes.backsplashCurrency;
    } else if (f.backsplash !== before?.backsplash) {
      attributes.backsplashPricePerMl = v;
      attributes.backsplashCurrency = f.currency;
    }
  }
  const hasColor = f.group !== '' && COLOR_GROUPS.includes(f.group);
  const color = f.colorHex.trim();
  if (hasColor && color && !/^#[0-9a-f]{6}$/i.test(color)) problems.colorHex = 'color';
  const url = f.sourceUrl.trim();
  if (url && !(/^https?:\/\//i.test(url) && URL.canParse(url))) problems.sourceUrl = 'url';
  if (Object.keys(problems).length || !f.group || !f.unit || price === null) return { problems };

  return {
    input: {
      roleCode: f.roleCode, group: f.group, unit: f.unit, nameRo: f.nameRo.trim(), nameEn: f.nameEn.trim() || null,
      supplierName: f.supplierName.trim(), supplierCode: f.supplierCode.trim() || null, listPrice: price, currency: f.currency, attributes,
      colorHex: hasColor ? color || null : (original?.colorHex ?? null), grain: f.group === 'SHEET' ? f.grain || null : (original?.grain ?? null),
      sourceUrl: url || null, isActive: f.isActive,
      ...(!original && f.confirmed ? { priceStatus: 'CONFIRMED' as const } : {}),
    },
  };
}
