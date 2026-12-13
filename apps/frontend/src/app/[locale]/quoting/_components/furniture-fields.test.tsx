import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { useState, type ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { QuotingDraft } from '@marketplace/shared';
import type { QuotingCatalogItem, WorkspaceCabinetView } from '@/lib/quoting/types';
import { addCabinet, frontOf, updateCabinet, zoneOf, type DraftCabinet } from '@/lib/quoting/workspace-model';
import { useQuotingWorkspace } from '@/stores/quoting-workspace-store';
import ro from '../../../../messages/ro.json';
import en from '../../../../messages/en.json';
import { SidePanel, typeGroups } from './side-panel';

vi.mock('@/i18n/routing', () => ({
  Link: ({ children, href }: { children: ReactNode; href: string }) => <a href={href}>{children}</a>,
}));

// OR-P (D-OR-32): piesele fara corp in spatiul de lucru — grupa „Mobilier”, campurile piesei, produsul din catalog,
// eticheta produsului, schimbarea tipului, RO / EN
const empty = { camere: [], corpuri: [], extra: [], ajustari: {} } as unknown as QuotingDraft;
const item = (id: string, roleCode: string, name: string, active = true): QuotingCatalogItem =>
  ({ id, rowId: id, source: 'COMPANY', group: 'PRODUCT', roleCode, name, nameEn: null, supplierName: null, supplierCode: null, unit: 'PIECE', thicknessMm: null, colorHex: null, gloss: null, grain: null, priceStatus: 'CONFIRMED', stale: false, active }) as QuotingCatalogItem;
const PRODUCTS = [item('p_fotoliu', 'PRODUCT_ARMCHAIR', 'Fotoliu de probă'), item('p_canapea', 'PRODUCT_SOFA', 'Canapea de probă'), item('p_vechi', 'PRODUCT_SOFA', 'Canapea veche', false)];

function Harness({ tip, onDraft, view, items = PRODUCTS }: { tip: string; onDraft?: (d: QuotingDraft) => void; view?: WorkspaceCabinetView; items?: QuotingCatalogItem[] }) {
  const [draft, setDraft] = useState(() => addCabinet(empty, tip).draft);
  const cabinet = draft.corpuri[0] as DraftCabinet;
  return (
    <SidePanel
      cabinet={cabinet}
      draft={draft}
      view={view}
      catalog={new Map(items.map((i) => [i.id, i]))}
      catalogItems={items}
      viewCosts={false}
      readOnly={false}
      pricingPending={false}
      onPatch={(p) => {
        const next = updateCabinet(draft, cabinet.id, p);
        setDraft(next);
        onDraft?.(next);
      }}
      onDuplicate={vi.fn()}
      onRemove={vi.fn()}
    />
  );
}
const wrap = (locale: 'ro' | 'en') =>
  function W({ children }: { children: ReactNode }) {
    return (
      <NextIntlClientProvider locale={locale} messages={locale === 'ro' ? ro : en} timeZone="Europe/Bucharest">
        {children}
      </NextIntlClientProvider>
    );
  };
const last = (fn: ReturnType<typeof vi.fn>) => (fn.mock.calls.at(-1)?.[0] as QuotingDraft).corpuri[0] as DraftCabinet;

describe('OR-P: modelul', () => {
  it('piesele fara corp sunt in grupa „Mobilier” a selectului de tipuri si in zona „furniture” a listei', () => {
    const g = typeGroups().find((x) => x.room === 'furniture');
    expect(g?.keys).toEqual(['mob_pat', 'mob_masa', 'mob_banca', 'mob_taburet', 'mob_oglinda', 'prod_canapea', 'prod_fotoliu', 'prod_taburet_tapitat', 'prod_lavoar', 'prod_catalog']);
    expect(typeGroups().filter((x) => x.room !== 'furniture').some((x) => x.keys.some((k) => k.startsWith('mob_') || k.startsWith('prod_')))).toBe(false);
    expect(zoneOf({ tip: 'mob_pat' })).toBe('furniture');
    expect(zoneOf({ tip: 'prod_canapea' })).toBe('furniture');
    expect(zoneOf({ tip: 'buc_baza' })).toBe('base');
  });

  it('eticheta: produsul = numele produsului (PRODUCT); piesa din placi fara fronturi = materialul corpului', () => {
    const d = addCabinet(empty, 'prod_canapea').draft;
    const c = { ...(d.corpuri[0] as DraftCabinet), produsId: 'p_canapea' };
    const cat = new Map(PRODUCTS.map((i) => [i.id, i]));
    expect(frontOf(c, d, undefined, cat)).toEqual({ id: 'p_canapea', name: 'Canapea de probă', kind: 'PRODUCT', colorHex: null });
    const m = addCabinet(empty, 'mob_masa').draft;
    expect(frontOf(m.corpuri[0] as DraftCabinet, m, { front: null } as WorkspaceCabinetView, cat).kind).toBe('PAL');
  });

  it('schimbarea tipului: produsul ales nu trece pe alt tip, optiunile piesei nu trec pe alta forma, montajul doar la produse', () => {
    let d = addCabinet(empty, 'prod_canapea').draft;
    const id = d.corpuri[0].id;
    d = updateCabinet(d, id, { produsId: 'p_canapea', montaj: true, oreMontaj: 2 });
    const fotoliu = updateCabinet(d, id, { tip: 'prod_fotoliu' }).corpuri[0] as DraftCabinet;
    expect(fotoliu.produsId).toBeUndefined();
    expect(fotoliu.montaj).toBe(true);
    const masa = updateCabinet(d, id, { tip: 'mob_masa' }).corpuri[0] as DraftCabinet;
    expect([masa.montaj, masa.oreMontaj]).toEqual([undefined, undefined]);
    let p = addCabinet(empty, 'mob_pat').draft;
    p = updateCabinet(p, p.corpuri[0].id, { piesa: { depozitare: 'DRAWERS' } });
    expect((updateCabinet(p, p.corpuri[0].id, { tip: 'mob_masa' }).corpuri[0] as DraftCabinet).piesa).toBeUndefined();
    /* „Primul produs al rolului” scoate cheia */
    expect((updateCabinet(d, id, { produsId: null }).corpuri[0] as DraftCabinet).produsId).toBeUndefined();
  });
});

describe('OR-P: panoul', () => {
  beforeEach(() => {
    act(() => useQuotingWorkspace.setState({ panelTab: 'main' }));
  });

  it('patul: depozitarea, baza, tablia, tapitat; fara selectul de front doar la produse', () => {
    const onDraft = vi.fn();
    render(<Harness tip="mob_pat" onDraft={onDraft} />, { wrapper: wrap('ro') });
    const main = screen.getByTestId('panel-main');
    fireEvent.change(within(main).getByTestId('piece-depozitare'), { target: { value: 'DRAWERS' } });
    expect(last(onDraft).piesa).toEqual({ depozitare: 'DRAWERS' });
    fireEvent.click(within(main).getByLabelText('Tapițat (tapițeria nu intră în preț)'));
    expect(last(onDraft).piesa).toEqual({ depozitare: 'DRAWERS', tapitat: true });
    expect(within(main).getByTestId('panel-carcass')).toBeTruthy();
    expect(within(main).getByTestId('panel-front')).toBeTruthy();
  });

  it('masa: forma, picioarele (3–8), rama; fara front si fara optiuni de pozitie', () => {
    const onDraft = vi.fn();
    render(<Harness tip="mob_masa" onDraft={onDraft} />, { wrapper: wrap('ro') });
    const main = screen.getByTestId('panel-main');
    expect(within(main).queryByTestId('panel-front')).toBeNull();
    const legs = within(main).getByTestId('piece-picioare') as HTMLInputElement;
    fireEvent.change(legs, { target: { value: '6' } });
    fireEvent.blur(legs);
    expect(last(onDraft).piesa).toEqual({ picioare: 6 });
    fireEvent.click(screen.getByRole('tab', { name: 'Poziție' }));
    expect(screen.getByTestId('panel-position').textContent).toContain(ro.Quoting.panel.noPosition);
  });

  it('produsul: lista PRODUCT activa (rolul tipului primul), fara materiale; montajul cu ore; „preț de completat”', () => {
    const onDraft = vi.fn();
    const view = { cabinetId: 'x', toComplete: true, contents: { pieces: [], hardware: [], consumables: [] }, warnings: [] } as unknown as WorkspaceCabinetView;
    render(<Harness tip="prod_canapea" onDraft={onDraft} view={view} />, { wrapper: wrap('ro') });
    const main = screen.getByTestId('panel-main');
    expect(within(main).queryByTestId('panel-carcass')).toBeNull();
    expect(within(main).queryByTestId('panel-front')).toBeNull();
    const sel = within(main).getByTestId('piece-product') as HTMLSelectElement;
    expect([...sel.options].map((o) => o.textContent)).toEqual(['Primul produs al rolului', 'Canapea de probă', 'Fotoliu de probă']);
    fireEvent.change(sel, { target: { value: 'p_canapea' } });
    expect(last(onDraft).produsId).toBe('p_canapea');
    fireEvent.click(within(main).getByLabelText('Cu montaj'));
    expect(last(onDraft).montaj).toBe(true);
    expect((within(main).getByTestId('piece-install-hours') as HTMLInputElement).value).toBe('0.5');
    expect(screen.getByTestId('piece-to-complete').textContent).toContain('Preț de completat');
  });

  it('fara produse in catalog: mesajul spre Catalog, in engleza', () => {
    render(<Harness tip="prod_lavoar" items={[]} />, { wrapper: wrap('en') });
    expect(screen.getByTestId('piece-no-products').textContent).toBe(en.Quoting.furniture.productNone);
    expect((screen.getByTestId('piece-product') as HTMLSelectElement).options[0].textContent).toBe('First product of the role');
  });
});
