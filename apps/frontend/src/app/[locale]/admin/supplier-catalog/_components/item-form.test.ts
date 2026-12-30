import { catalogItemInputSchema } from '@marketplace/shared';
import { describe, expect, it } from 'vitest';
import type { SupplierCatalogItemDto, SupplierCatalogRoleDto } from '@/hooks/use-admin-supplier-catalog';
import { buildItem, formOf, groupsOf, newForm, withGroup, type ItemForm } from './item-form';

const role = (code: string, group: SupplierCatalogRoleDto['group'], defaultUnit: SupplierCatalogRoleDto['defaultUnit']): SupplierCatalogRoleDto => ({ id: code, code, group, nameRo: code, nameEn: code, defaultUnit, isActive: true, activeItems: 0 });
const SHEET = role('CARCASS_SHEET', 'SHEET', 'SHEET');
const HINGE = role('HINGE', 'HARDWARE', 'PIECE');
const WORKTOP = role('WORKTOP', 'WORKTOP', 'ML');
const item = (over: Partial<SupplierCatalogItemDto>): SupplierCatalogItemDto => ({
  id: 'x', roleCode: 'HINGE', group: 'HARDWARE', supplierName: 'Furnizor test', supplierCode: 'T-1', nameRo: 'Articol test', nameEn: null, unit: 'PIECE', price: 10, currency: 'RON',
  attributes: {}, colorHex: null, grain: null, status: 'ESTIMATED', sourceUrl: null, priceUpdatedAt: '2026-12-01T00:00:00.000Z', priceCheckedAt: null, isActive: true, ...over,
});
const fill = (f: ItemForm, over: Partial<ItemForm> = {}): ItemForm => ({ ...f, nameRo: 'Articol test', supplierName: 'Furnizor test', price: '12,50', ...over });
const ok = (r: ReturnType<typeof buildItem>) => {
  if ('problems' in r) throw new Error(JSON.stringify(r.problems));
  // ce trimite formularul trece de schema serverului
  expect(catalogItemInputSchema.safeParse(r.input).success).toBe(true);
  return r.input;
};
const problems = (r: ReturnType<typeof buildItem>) => ('problems' in r ? r.problems : {});

describe('formularul catalogului comun', () => {
  it('rolul hotaraste grupa si unitatea; placa isi trimite dimensiunile', () => {
    const f = newForm(SHEET);
    expect([f.group, f.unit]).toEqual(['SHEET', 'SHEET']);
    const input = ok(buildItem(fill(f, { widthMm: '2800', heightMm: '2070', thicknessMm: '18', grain: 'LENGTH', colorHex: '#d8c3a5' }), null, 'ro'));
    expect(input).toMatchObject({ roleCode: 'CARCASS_SHEET', listPrice: 12.5, attributes: { widthMm: 2800, heightMm: 2070, thicknessMm: 18 }, grain: 'LENGTH', colorHex: '#d8c3a5' });
    // articol nou fara bifa: starea o hotaraste serverul („de verificat”)
    expect(input).not.toHaveProperty('priceStatus');
    expect(ok(buildItem(fill(f, { confirmed: true }), null, 'ro')).priceStatus).toBe('CONFIRMED');
  });

  it('la cant se scrie doar grosimea: pretul se compara cu cantul pentru care se taie', () => {
    const band = newForm(role('EDGE_BAND_THIN', 'EDGE_BAND', 'ML'));
    expect(ok(buildItem(fill(band, { thicknessMm: '0,4', widthMm: '22' }), null, 'ro')).attributes).toEqual({ thicknessMm: 0.4 });
    expect(ok(buildItem(fill(band), null, 'ro')).attributes).toEqual({});
  });

  it('corpul si frontul primesc si MDF finisat, la m²; balamaua nu', () => {
    expect(groupsOf(SHEET)).toEqual(['SHEET', 'MDF_FINISHED']);
    expect(groupsOf(HINGE)).toEqual(['HARDWARE']);
    expect(withGroup(newForm(SHEET), 'MDF_FINISHED').unit).toBe('M2');
  });

  it('campurile lipsa, pretul zero si separatorul de mii se opresc aici', () => {
    expect(problems(buildItem(newForm(), null, 'ro'))).toEqual({ roleCode: 'required', nameRo: 'required', supplierName: 'required', price: 'required' });
    const p = (price: string) => problems(buildItem(fill(newForm(HINGE), { price }), null, 'ro')).price;
    expect([p('0'), p('abc'), p('-3')]).toEqual(['number', 'number', 'number']);
    expect([p('1.234'), p('1,234'), p('1.234,50')]).toEqual(['thousands', 'thousands', 'number']);
    expect([p('0,125'), p('1234,5'), p('12.50')]).toEqual([undefined, undefined, undefined]);
    expect(problems(buildItem(fill(newForm(SHEET), { colorHex: 'bej', sourceUrl: 'www.x.ro' }), null, 'ro'))).toEqual({ colorHex: 'color', sourceUrl: 'url' });
  });

  it('la modificare, variantele, brandul si un pret cu 3 zecimale nemodificat se pastreaza', () => {
    const variants = [{ lengthMm: 450, code: 'V', price: 20, currency: 'RON' as const }];
    const it1 = item({ price: 1.234, attributes: { brand: 'Marca test', variants } });
    const input = ok(buildItem({ ...formOf(it1, 'ro'), nameRo: 'Alt nume' }, it1, 'ro'));
    expect(input).toMatchObject({ nameRo: 'Alt nume', listPrice: 1.234, attributes: { brand: 'Marca test', variants } });
  });

  it('contrablatul isi tine moneda cat timp pretul lui nu se schimba', () => {
    const it1 = item({ roleCode: WORKTOP.code, group: 'WORKTOP', unit: 'ML', attributes: { backsplashPricePerMl: 30, backsplashCurrency: 'RON' } });
    const f = { ...formOf(it1, 'ro'), currency: 'EUR' as const };
    expect(ok(buildItem(f, it1, 'ro')).attributes).toMatchObject({ backsplashPricePerMl: 30, backsplashCurrency: 'RON' });
    expect(ok(buildItem({ ...f, backsplash: '7' }, it1, 'ro')).attributes).toMatchObject({ backsplashPricePerMl: 7, backsplashCurrency: 'EUR' });
    expect(ok(buildItem({ ...f, backsplash: '' }, it1, 'ro')).attributes).toEqual({});
  });
});
