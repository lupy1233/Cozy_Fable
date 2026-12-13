import { act, fireEvent, render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { useState, type ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { QuotingDraft } from '@marketplace/shared';
import { addCabinet, updateCabinet, type DraftCabinet } from '@/lib/quoting/workspace-model';
import { ZONE_PRESETS } from '@/lib/quoting/zones';
import { useQuotingWorkspace } from '@/stores/quoting-workspace-store';
import ro from '../../../../messages/ro.json';
import en from '../../../../messages/en.json';
import { CabinetList } from './cabinet-list';
import { SidePanel } from './side-panel';

vi.mock('@/i18n/routing', () => ({
  Link: ({ children, href }: { children: ReactNode; href: string }) => <a href={href}>{children}</a>,
}));

// OR-Z — editorul de zone din panoul corpului: fila „Zone”, pornirea, presetarile, tastatura, separatoarele, RO / EN

const empty = { camere: [], corpuri: [], extra: [], ajustari: {} } as unknown as QuotingDraft;

function Harness({ tip, zones, readOnly = false, onDraft }: { tip: string; zones?: DraftCabinet['zones']; readOnly?: boolean; onDraft?: (d: QuotingDraft) => void }) {
  const [draft, setDraft] = useState(() => {
    const a = addCabinet(empty, tip);
    const c = a.draft.corpuri[0] as DraftCabinet;
    const sized = updateCabinet(a.draft, c.id, { latime: 1800, inaltime: 2400, adancime: 600, ...(zones ? { zones } : {}) });
    return sized;
  });
  const cabinet = draft.corpuri[0] as DraftCabinet;
  return (
    <SidePanel
      cabinet={cabinet}
      draft={draft}
      view={undefined}
      catalog={new Map()}
      catalogItems={[]}
      viewCosts={false}
      readOnly={readOnly}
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
const wardrobe3 = ZONE_PRESETS.find((p) => p.key === 'wardrobe3')!.zones;

describe('OR-Z: editorul de zone', () => {
  beforeEach(() => {
    act(() => useQuotingWorkspace.setState({ panelTab: 'main' }));
  });

  it('fila „Zone” doar pe carcasa standard; pe un colt lipseste, iar fila ramasa deschisa cade pe „Corp”', () => {
    act(() => useQuotingWorkspace.setState({ panelTab: 'zones' }));
    const { unmount } = render(<Harness tip="buc_colt" />, { wrapper: wrap('ro') });
    expect(screen.queryByRole('tab', { name: 'Zone' })).toBeNull();
    expect(screen.getByTestId('panel-main')).toBeTruthy();
    unmount();
    render(<Harness tip="dulap" />, { wrapper: wrap('ro') });
    expect(screen.getByRole('tab', { name: 'Zone' })).toBeTruthy();
    expect(screen.getByTestId('panel-zones')).toBeTruthy();
  });

  it('pornirea zonelor: zonele din ce are corpul, campurile usi / sertare / polite dispar din „Corp”', () => {
    const onDraft = vi.fn();
    render(<Harness tip="dulap" onDraft={onDraft} />, { wrapper: wrap('ro') });
    fireEvent.click(screen.getByRole('tab', { name: 'Zone' }));
    fireEvent.click(screen.getByTestId('zones-enable'));
    const c = last(onDraft);
    expect(c.zones?.columns.length).toBe(2);
    expect(c.usi).toBe(0);
    expect(screen.getByTestId('zone-canvas')).toBeTruthy();
    fireEvent.click(screen.getByRole('tab', { name: 'Corp' }));
    expect(screen.queryByTestId('panel-usi')).toBeNull();
    expect(screen.queryByTestId('panel-polite')).toBeNull();
  });

  it('presetarea „dulap 3 coloane”, apoi tastatura: sagetile aleg compartimentul, campurile il schimba', () => {
    const onDraft = vi.fn();
    render(<Harness tip="dulap" onDraft={onDraft} />, { wrapper: wrap('ro') });
    fireEvent.click(screen.getByRole('tab', { name: 'Zone' }));
    fireEvent.change(screen.getByTestId('zones-preset'), { target: { value: 'wardrobe3' } });
    expect(last(onDraft).zones).toEqual(wardrobe3);
    const first = screen.getByTestId('zone-cell-0-0');
    expect(first.getAttribute('tabindex')).toBe('0');
    expect(screen.getByTestId('zone-cell-1-0').getAttribute('tabindex')).toBe('-1');
    // dreapta de doua ori: coloana 3, compartimentul de sus (politele); jos: sertarele
    fireEvent.keyDown(first, { key: 'ArrowRight' });
    fireEvent.keyDown(screen.getByTestId('zone-cell-1-0'), { key: 'ArrowRight' });
    fireEvent.keyDown(screen.getByTestId('zone-cell-2-0'), { key: 'ArrowDown' });
    expect(screen.getByTestId('zones-selected').textContent).toBe('Col. 3 · comp. 2');
    expect(screen.getByTestId('zones-selected').getAttribute('title')).toBe('Coloana 3, compartimentul 2');
    expect(screen.getByTestId('zone-cell-2-1').getAttribute('aria-pressed')).toBe('true');
    const count = screen.getByTestId('zone-count') as HTMLInputElement;
    expect(count.value).toBe('4');
    fireEvent.change(count, { target: { value: '5' } });
    fireEvent.keyDown(count, { key: 'Enter' });
    expect(last(onDraft).zones?.columns[2].cells[1]).toEqual({ type: 'DRAWERS', count: 5, heightMm: 720 });
    // interiorul e oprit la sertare
    expect((screen.getByTestId('zone-fill') as HTMLSelectElement).disabled).toBe(true);
  });

  it('separatorul dintre coloane: sagetile il muta cu 10 mm (Shift 50), cu latimea in aria-valuenow', () => {
    const onDraft = vi.fn();
    act(() => useQuotingWorkspace.setState({ panelTab: 'zones' }));
    render(<Harness tip="dulap" zones={wardrobe3} onDraft={onDraft} />, { wrapper: wrap('ro') });
    const sep = screen.getByTestId('zone-sep-col-0');
    expect(sep.getAttribute('role')).toBe('separator');
    const before = Number(sep.getAttribute('aria-valuenow'));
    fireEvent.keyDown(sep, { key: 'ArrowRight' });
    expect(last(onDraft).zones?.columns[0].widthMm).toBe(before + 10);
    fireEvent.keyDown(screen.getByTestId('zone-sep-col-0'), { key: 'ArrowLeft', shiftKey: true });
    expect(last(onDraft).zones?.columns[0].widthMm).toBe(before - 40);
    // separatorul din coloana 3 (polite / sertare): in sus micsoreaza compartimentul de sus
    const row = screen.getByTestId('zone-sep-cell-2-0');
    const h = Number(row.getAttribute('aria-valuenow'));
    fireEvent.keyDown(row, { key: 'ArrowUp' });
    expect(last(onDraft).zones?.columns[2].cells[0].heightMm).toBe(h - 10);
  });

  it('impartirea si „Fără zone”', () => {
    const onDraft = vi.fn();
    act(() => useQuotingWorkspace.setState({ panelTab: 'zones' }));
    render(<Harness tip="dulap" zones={wardrobe3} onDraft={onDraft} />, { wrapper: wrap('ro') });
    fireEvent.click(screen.getByTestId('zones-split-column'));
    expect(last(onDraft).zones?.columns).toHaveLength(4);
    fireEvent.click(screen.getByTestId('zones-split-cell'));
    expect(last(onDraft).zones?.columns[1].cells).toHaveLength(2);
    fireEvent.click(screen.getByTestId('zones-disable'));
    expect(last(onDraft).zones).toBeUndefined();
    expect(screen.getByTestId('zones-enable')).toBeTruthy();
  });

  it('doar citire: campurile si separatoarele nu se pot folosi', () => {
    act(() => useQuotingWorkspace.setState({ panelTab: 'zones' }));
    render(<Harness tip="dulap" zones={wardrobe3} readOnly />, { wrapper: wrap('ro') });
    expect((screen.getByTestId('zone-type') as HTMLSelectElement).disabled).toBe(true);
    expect(screen.getByTestId('zone-sep-col-0').getAttribute('tabindex')).toBe('-1');
  });

  it('in engleza: fila, presetarile si compartimentul ales', () => {
    act(() => useQuotingWorkspace.setState({ panelTab: 'zones' }));
    render(<Harness tip="dulap" zones={wardrobe3} />, { wrapper: wrap('en') });
    expect(screen.getByRole('tab', { name: 'Zones' })).toBeTruthy();
    expect(screen.getByTestId('zones-selected').getAttribute('title')).toBe('Column 1, compartment 1');
    expect([...(screen.getByTestId('zones-preset') as HTMLSelectElement).options].map((o) => o.textContent)).toContain('Chest of 4 drawers');
  });

  it('lista corpurilor arata zonele pe scurt (RO si EN)', () => {
    const a = addCabinet(empty, 'dulap');
    const d = updateCabinet(a.draft, a.draft.corpuri[0].id, { zones: wardrobe3 });
    const props = { draft: d, views: new Map(), catalog: new Map(), catalogItems: [], viewCosts: false, readOnly: false, onPatch: vi.fn(), onBulk: vi.fn(), onRemove: vi.fn(), onAdd: vi.fn(), productsTotal: null, pricingCurrent: true };
    const { unmount } = render(<CabinetList {...props} />, { wrapper: wrap('ro') });
    expect(screen.getByTestId('row-zones').textContent).toBe('3 coloane: haine · polițe · polițe + 4 sertare');
    unmount();
    render(<CabinetList {...props} />, { wrapper: wrap('en') });
    expect(screen.getByTestId('row-zones').textContent).toBe('3 columns: hanging · shelves · shelves + 4 drawers');
  });

  it('un dulap de hol (tip fara glisiere in optiuni) cu sertare in zone: alegerea glisierelor apare si ramane in ciorna', () => {
    const onDraft = vi.fn();
    const drawers = { columns: [{ cells: [{ type: 'DOOR' as const, fill: 'SHELVES' as const, count: 2 }, { type: 'DRAWERS' as const, count: 2, heightMm: 400 }] }] };
    const { unmount } = render(<Harness tip="hol_dulap" />, { wrapper: wrap('ro') });
    expect(screen.queryByTestId('opt-tipSertar')).toBeNull();
    unmount();
    render(<Harness tip="hol_dulap" zones={drawers} onDraft={onDraft} />, { wrapper: wrap('ro') });
    fireEvent.change(screen.getByTestId('opt-tipSertar'), { target: { value: 'tandembox' } });
    expect(last(onDraft).optiuni?.tipSertar).toBe('tandembox');
  });

  it('lista nu arata zone pe un tip la care motorul le ignora', () => {
    const a = addCabinet(empty, 'buc_colt');
    const d = { ...a.draft, corpuri: [{ ...(a.draft.corpuri[0] as DraftCabinet), zones: wardrobe3 }] } as QuotingDraft;
    render(<CabinetList draft={d} views={new Map()} catalog={new Map()} catalogItems={[]} viewCosts={false} readOnly={false} onPatch={vi.fn()} onBulk={vi.fn()} onRemove={vi.fn()} onAdd={vi.fn()} productsTotal={null} pricingCurrent />, { wrapper: wrap('ro') });
    expect(screen.queryByTestId('row-zones')).toBeNull();
  });
});
