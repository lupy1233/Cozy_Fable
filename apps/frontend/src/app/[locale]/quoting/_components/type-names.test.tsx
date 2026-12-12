import { render, renderHook, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import type { ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';
import type { QuotingDraft } from '@marketplace/shared';
import { CABINET_TYPE_DEFS, MAX_DRAFT_ROOMS, addCabinet } from '@/lib/quoting/workspace-model';
import ro from '../../../../messages/ro.json';
import en from '../../../../messages/en.json';
import { CabinetList } from './cabinet-list';
import { useCabinetTypeName } from './type-names';

vi.mock('@/i18n/routing', () => ({
  Link: ({ children, href }: { children: ReactNode; href: string }) => <a href={href}>{children}</a>,
}));

// etapa 2a — numele tipurilor de corpuri in limba interfetei (registrul motorului are doar numele romanesti)
const wrapper = (locale: 'ro' | 'en', messages: Record<string, unknown>) =>
  function W({ children }: { children: ReactNode }) {
    return (
      <NextIntlClientProvider locale={locale} messages={messages} timeZone="Europe/Bucharest">
        {children}
      </NextIntlClientProvider>
    );
  };
type Msgs = { Quoting: { cabinetTypes: Record<string, string> } };

describe('numele tipurilor de corpuri (RO / EN)', () => {
  it('fiecare tip din registru are nume in ro.json si en.json; RO = numele din registru, EN = alt text', () => {
    const roNames = (ro as unknown as Msgs).Quoting.cabinetTypes;
    const enNames = (en as unknown as Msgs).Quoting.cabinetTypes;
    const keys = Object.keys(CABINET_TYPE_DEFS);
    expect(keys.length).toBeGreaterThan(40);
    for (const k of keys) {
      expect(roNames[k], k).toBe(CABINET_TYPE_DEFS[k].nume);
      expect(enNames[k], k).toBeTruthy();
      expect(enNames[k], k).not.toBe(roNames[k]);
    }
    // nicio cheie in plus (un tip scos din motor nu lasa traduceri moarte)
    expect(Object.keys(roNames).sort()).toEqual([...keys].sort());
    expect(Object.keys(enNames).sort()).toEqual([...keys].sort());
  });

  it('un tip fara cheie (adaugat in motor, netradus) se arata cu numele din registru; un tip necunoscut nu atinge mesajele', () => {
    const partial = { ...en, Quoting: { ...(en as unknown as Msgs).Quoting, cabinetTypes: {} } };
    const h = renderHook(() => useCabinetTypeName(), { wrapper: wrapper('en', partial) });
    expect(h.result.current('buc_baza')).toBe(CABINET_TYPE_DEFS.buc_baza.nume);
    const full = renderHook(() => useCabinetTypeName(), { wrapper: wrapper('en', en) });
    expect(full.result.current('buc_baza')).toBe('Base unit with doors');
    // „constructor” nu e in registru: numele corpului personalizat, nu Object.prototype
    expect(full.result.current('constructor')).toBe(CABINET_TYPE_DEFS.custom.nume);
  });

  it('in engleza, lista arata numele englezesti (rand si lista tipurilor noi)', () => {
    const d = addCabinet({ camere: [], corpuri: [], extra: [], ajustari: {} } as unknown as QuotingDraft, 'buc_baza').draft;
    render(
      <CabinetList
        draft={d}
        views={new Map()}
        catalog={new Map()}
        catalogItems={[]}
        viewCosts={false}
        readOnly={false}
        onPatch={vi.fn()}
        onBulk={vi.fn()}
        onRemove={vi.fn()}
        onAdd={vi.fn()}
        productsTotal={null}
        pricingCurrent
      />,
      { wrapper: wrapper('en', en) },
    );
    const open = screen.getByTestId('row-open');
    expect(open.textContent).toBe('Base unit with doors');
    expect(open.getAttribute('aria-label')).toContain('1. Base unit with doors');
    const options = [...(screen.getByTestId('new-type') as HTMLSelectElement).options].map((o) => o.textContent);
    expect(options).toContain('Wall unit with doors');
    expect(options).not.toContain(CABINET_TYPE_DEFS.buc_suspendat.nume);
  });
});

// runda 2 2a (r1-remove-prunes-any-emptied-room, b): butonul „Adaugă” spune de ce nu adauga cand tipului ii trebuie o camera
// noua si proiectul are deja toate camerele
describe('lista: adăugarea la limita camerelor', () => {
  const list = (draft: QuotingDraft) =>
    render(
      <CabinetList
        draft={draft}
        views={new Map()}
        catalog={new Map()}
        catalogItems={[]}
        viewCosts={false}
        readOnly={false}
        onPatch={vi.fn()}
        onBulk={vi.fn()}
        onRemove={vi.fn()}
        onAdd={vi.fn()}
        productsTotal={null}
        pricingCurrent
      />,
      { wrapper: wrapper('ro', ro) },
    );

  it('50 de camere de dormitor, tipul ales e de bucătărie: butonul e oprit, cu motivul; cu o bucătărie în proiect, merge', () => {
    const rooms = Array.from({ length: MAX_DRAFT_ROOMS }, (_, i) => ({ id: `r${i}`, tip: 'dormitor' }));
    const { unmount } = list({ camere: rooms, corpuri: [], extra: [], ajustari: {} } as unknown as QuotingDraft);
    const add = screen.getByTestId('add-cabinet') as HTMLButtonElement;
    expect(add.disabled).toBe(true);
    expect(add.title).toBe('Proiectul are deja 50 de camere, cât se poate salva.');
    unmount();
    list({ camere: [...rooms.slice(1), { id: 'k', tip: 'bucatarie' }], corpuri: [], extra: [], ajustari: {} } as unknown as QuotingDraft);
    expect((screen.getByTestId('add-cabinet') as HTMLButtonElement).disabled).toBe(false);
  });
});
