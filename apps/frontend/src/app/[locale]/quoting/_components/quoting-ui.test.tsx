import { act, fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import type { ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';
import type { QuotingDraft } from '@marketplace/shared';
import { ApiError } from '@/lib/api';
import ro from '../../../../messages/ro.json';
import { AdjustmentsButton } from './adjustments';
import { useQuotingErrorText } from './error-text';
import userEvent from '@testing-library/user-event';
import { addCabinet, type DraftCabinet } from '@/lib/quoting/workspace-model';
import type { WorkspaceCabinetView } from '@/lib/quoting/types';
import { NumField } from './fields';
import { MaterialTag } from './material-tag';
import { HeldEditsNotice, NewRulesNotice, PricingNotice, ProjectWarnings, loadErrorFallback } from './notices';
import en from '../../../../messages/en.json';
import { DRAWING_WAIT_MAX_MS, DRAWING_WAIT_MS, SidePanel, useDelayedFlag, useFullscreenPanel } from './side-panel';
import { CabinetList } from './cabinet-list';
import { TotalsBar } from './totals-bar';

vi.mock('@/i18n/routing', () => ({
  Link: ({ children, href }: { children: ReactNode; href: string }) => <a href={href}>{children}</a>,
}));

// OR-4 c1 — reparatiile din interfata: campul numeric (sageti, in bloc, limite fara taiere tacuta, camp neatins),
// discountul in lei, eticheta fara mostra cand catalogul n-are culoarea, avertizarile proiectului o data, erorile pe cod.

const wrap = ({ children }: { children: ReactNode }) => (
  <NextIntlClientProvider locale="ro" messages={ro} timeZone="Europe/Bucharest">
    {children}
  </NextIntlClientProvider>
);
const ui = (node: ReactNode) => render(node, { wrapper: wrap });

describe('NumField', () => {
  it('sageata pe campul gol nu scrie nimic; pe un numar scrie numarul rotunjit', () => {
    const onCommit = vi.fn();
    const { rerender } = ui(<NumField ariaLabel="L" value={undefined} onCommit={onCommit} />);
    fireEvent.keyDown(screen.getByLabelText('L'), { key: 'ArrowUp' });
    expect(onCommit).not.toHaveBeenCalled();
    rerender(<NumField ariaLabel="L" value={600} onCommit={onCommit} />);
    const input = screen.getByLabelText('L');
    fireEvent.change(input, { target: { value: '600,4' } });
    fireEvent.keyDown(input, { key: 'ArrowUp' });
    expect(onCommit).toHaveBeenLastCalledWith(601);
  });

  it('campul in bloc: sageata doar schimba textul; Enter aplica o data si goleste campul (bulk-depth-*)', () => {
    const onCommit = vi.fn();
    ui(<NumField bulk ariaLabel="Adancime" value={undefined} min={1} max={20_000} onCommit={onCommit} />);
    const input = screen.getByLabelText('Adancime') as HTMLInputElement;
    fireEvent.change(input, { target: { value: '500' } });
    fireEvent.keyDown(input, { key: 'ArrowDown' });
    expect(onCommit).not.toHaveBeenCalled();
    expect(input.value).toBe('499');
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(onCommit).toHaveBeenCalledTimes(1);
    expect(onCommit).toHaveBeenCalledWith(499);
    expect(input.value).toBe('');
    // iesirea din camp dupa aplicare nu mai scrie a doua oara
    fireEvent.blur(input);
    expect(onCommit).toHaveBeenCalledTimes(1);
  });

  it('valoare in afara limitelor: campul se marcheaza cu mesajul limitelor, nimic nu se scrie (fara taiere tacuta)', () => {
    const onCommit = vi.fn();
    ui(<NumField ariaLabel="L" value={600} min={1} max={20_000} onCommit={onCommit} />);
    const input = screen.getByLabelText('L');
    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: '30000' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(onCommit).not.toHaveBeenCalled();
    expect(input.getAttribute('aria-invalid')).toBe('true');
    expect(screen.getByRole('alert').textContent).toMatch(/20/);
  });

  it('o cota importata cu zecimale nu se rescrie doar trecand prin camp (numfield-silent-clamp-and-round)', () => {
    const onCommit = vi.fn();
    ui(<NumField ariaLabel="L" value={600.5} onCommit={onCommit} />);
    const input = screen.getByLabelText('L');
    fireEvent.focus(input);
    fireEvent.blur(input);
    expect(onCommit).not.toHaveBeenCalled();
  });

  it('virgula zecimala intr-un camp cu pas 0,5', () => {
    const onCommit = vi.fn();
    ui(<NumField ariaLabel="P" value={0} step={0.5} max={100} onCommit={onCommit} />);
    const input = screen.getByLabelText('P');
    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: '12,5' } });
    fireEvent.blur(input);
    expect(onCommit).toHaveBeenCalledWith(12.5);
  });
});

describe('discountul (Ajustari)', () => {
  const draft = (ajustari: Record<string, unknown>) => ({ camere: [], corpuri: [], extra: [], ajustari }) as unknown as QuotingDraft;

  it('„lei” ales fara discount ramane ales; 500 tastat ramane 500 lei, nu 100 % (discount-type-select-snaps-back)', () => {
    const onChange = vi.fn();
    const { rerender } = ui(<AdjustmentsButton draft={draft({})} viewCosts readOnly={false} installTotal={0} onChange={onChange} />);
    fireEvent.click(screen.getByTestId('adjustments-open'));
    fireEvent.change(screen.getByTestId('adjust-discount-type'), { target: { value: 'valoare' } });
    expect(onChange).toHaveBeenLastCalledWith({ discountTip: 'valoare' });
    rerender(<AdjustmentsButton draft={draft({ discountTip: 'valoare' })} viewCosts readOnly={false} installTotal={0} onChange={onChange} />);
    expect((screen.getByTestId('adjust-discount-type') as HTMLSelectElement).value).toBe('valoare');
    const input = screen.getByTestId('adjust-discount');
    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: '500' } });
    fireEvent.blur(input);
    expect(onChange).toHaveBeenLastCalledWith({ discountTip: 'valoare', discountVal: 500 });
  });

  it('trecerea pe procent a unei sume peste 100 o goleste, nu o face 100 %', () => {
    const onChange = vi.fn();
    ui(<AdjustmentsButton draft={draft({ discountTip: 'valoare', discountVal: 500 })} viewCosts readOnly={false} installTotal={0} onChange={onChange} />);
    fireEvent.click(screen.getByTestId('adjustments-open'));
    fireEvent.change(screen.getByTestId('adjust-discount-type'), { target: { value: 'procent' } });
    expect(onChange).toHaveBeenLastCalledWith({ discountTip: 'procent', discountVal: 0 });
  });
});

describe('eticheta de material', () => {
  it('fara culoare in catalog: fara patrat de mostra; cu culoare: patratul', () => {
    const { rerender } = ui(<MaterialTag kind="PAL" color={null} />);
    expect(screen.queryByTestId('material-swatch')).toBeNull();
    rerender(<MaterialTag kind="MDF" color="#334455" />);
    expect(screen.getByTestId('material-swatch')).toBeTruthy();
  });
});

describe('avertizarile proiectului', () => {
  it('preturile vechi o singura data, cu numarul si zilele; restul dupa buton', () => {
    ui(<ProjectWarnings warnings={['Blatul lipseste in camera']} stale={[{ id: 'a', name: 'PAL alb', days: 200 }, { id: 'b', name: 'Balama', days: 190 }]} stalePriceDays={180} />);
    const lines = screen.getAllByTestId('project-warning');
    expect(lines).toHaveLength(1);
    expect(lines[0].textContent).toContain('2 prețuri neactualizate de peste 180 de zile');
    expect(lines[0].textContent).toContain('PAL alb, Balama');
    fireEvent.click(screen.getByTestId('project-warnings-toggle'));
    expect(screen.getAllByTestId('project-warning').map((l) => l.textContent)).toContain('Blatul lipseste in camera');
  });

  it('fara avertizari: nimic', () => {
    ui(<ProjectWarnings warnings={[]} stale={[]} stalePriceDays={180} />);
    expect(screen.queryByTestId('project-warnings')).toBeNull();
  });
});

describe('erorile pe cod (api-error-codes-never-mapped)', () => {
  it('codul API, codul de pret din details.pricing, fara retea si necunoscut → texte romanesti', () => {
    const { result } = renderHook(() => useQuotingErrorText(), { wrapper: wrap });
    const text = result.current;
    expect(text(new ApiError('SUBSCRIPTION_INACTIVE', 403, 'Subscription expired'))).toBe(ro.Quoting.apiErrors.SUBSCRIPTION_INACTIVE);
    expect(text(new ApiError('VALIDATION_ERROR', 400, 'x', { pricing: 'NO_SHEET_MATERIAL' }))).toBe(ro.Quoting.pricingErrors.NO_SHEET_MATERIAL);
    expect(text(Object.assign(new Error('Prea multe piese'), { code: 'TOO_MANY_PIECES' }))).toBe(ro.Quoting.pricingErrors.TOO_MANY_PIECES);
    expect(text(new TypeError('Failed to fetch'))).toBe(ro.Quoting.errors.network);
    expect(text(new ApiError('SOME_NEW_CODE' as never, 409, 'english text'))).toBe(ro.Quoting.errors.generic);
    expect(text(new ApiError('SOME_NEW_CODE' as never, 502, 'english text'))).toBe(ro.Quoting.apiErrors.INTERNAL_ERROR);
  });

  it('PR-1: piscina de calcul ocupata / calcul oprit → mesaje clare (nu „eroare pe server”), RO si EN', () => {
    const { result } = renderHook(() => useQuotingErrorText(), { wrapper: wrap });
    const busy = result.current(new ApiError('QUOTING_ENGINE_BUSY' as never, 503, 'busy', { reason: 'QUEUE_FULL', retryAfterSec: 5 }, 5));
    const stopped = result.current(new ApiError('QUOTING_ENGINE_TIMEOUT' as never, 503, 'stopped', { reason: 'TIME', limitMs: 30_000 }));
    expect(busy).toBe(ro.Quoting.apiErrors.QUOTING_ENGINE_BUSY);
    expect(stopped).toBe(ro.Quoting.apiErrors.QUOTING_ENGINE_TIMEOUT);
    expect([busy, stopped]).not.toContain(ro.Quoting.apiErrors.INTERNAL_ERROR);
    expect(en.Quoting.apiErrors.QUOTING_ENGINE_BUSY).toMatch(/busy/);
    expect(en.Quoting.apiErrors.QUOTING_ENGINE_TIMEOUT).toMatch(/stopped/);
  });
});

/* ------------------------------ runda 2 ------------------------------ */
describe('runda 2 — campul numeric (G3)', () => {
  it('text respins, apoi limitele se schimba (% → lei) cu campul parasit: textul bun acum se aplica', () => {
    const onCommit = vi.fn();
    const { rerender } = ui(<NumField ariaLabel="D" value={0} max={100} onCommit={onCommit} />);
    const input = screen.getByLabelText('D');
    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: '500' } });
    fireEvent.blur(input);
    expect(onCommit).not.toHaveBeenCalled();
    expect(input.getAttribute('aria-invalid')).toBe('true');
    rerender(<NumField ariaLabel="D" value={0} max={10_000_000} onCommit={onCommit} />);
    expect(onCommit).toHaveBeenCalledWith(500);
    expect(input.getAttribute('aria-invalid')).toBeNull();
  });

  it('text respins, campul reluat si parasit dupa schimbarea limitelor: se verifica din nou si se aplica (nu „neatins”)', () => {
    const onCommit = vi.fn();
    const { rerender } = ui(<NumField ariaLabel="D" value={0} max={100} onCommit={onCommit} />);
    const input = screen.getByLabelText('D');
    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: '500' } });
    fireEvent.blur(input);
    // omul revine in camp, apoi limitele se schimba cat e in el: se aplica la iesire
    fireEvent.focus(input);
    rerender(<NumField ariaLabel="D" value={0} max={10_000_000} onCommit={onCommit} />);
    expect(onCommit).not.toHaveBeenCalled();
    fireEvent.blur(input);
    expect(onCommit).toHaveBeenCalledWith(500);
  });

  it('sagetile pe un text in afara limitelor: il marcheaza, nu il taie la limita si nu scrie nimic', () => {
    const onCommit = vi.fn();
    ui(<NumField ariaLabel="D" value={50} max={100} onCommit={onCommit} />);
    const input = screen.getByLabelText('D') as HTMLInputElement;
    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: '500' } });
    fireEvent.keyDown(input, { key: 'ArrowDown' });
    expect(onCommit).not.toHaveBeenCalled();
    expect(input.value).toBe('500');
    expect(input.getAttribute('aria-invalid')).toBe('true');
  });

  it('inaltimea usilor: golirea campului revine la toata inaltimea (onClear), nu la valoarea veche', () => {
    const onCommit = vi.fn();
    const onClear = vi.fn();
    ui(<NumField ariaLabel="H" value={800} min={0} max={20_000} onCommit={onCommit} onClear={onClear} />);
    const input = screen.getByLabelText('H');
    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: '' } });
    fireEvent.blur(input);
    expect(onClear).toHaveBeenCalledTimes(1);
    expect(onCommit).not.toHaveBeenCalled();
  });

  it('discountul: 500 cu %, apoi „lei” — 500 lei se aplica (nu ramane afisat un numar care nu e valoarea)', () => {
    const draft = (ajustari: Record<string, unknown>) => ({ camere: [], corpuri: [], extra: [], ajustari }) as unknown as QuotingDraft;
    const onChange = vi.fn();
    const { rerender } = ui(<AdjustmentsButton draft={draft({ discountTip: 'procent', discountVal: 0 })} viewCosts readOnly={false} installTotal={0} onChange={onChange} />);
    fireEvent.click(screen.getByTestId('adjustments-open'));
    const input = screen.getByTestId('adjust-discount');
    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: '500' } });
    fireEvent.blur(input);
    expect(onChange).not.toHaveBeenCalled();
    fireEvent.change(screen.getByTestId('adjust-discount-type'), { target: { value: 'valoare' } });
    expect(onChange).toHaveBeenLastCalledWith({ discountTip: 'valoare', discountVal: 0 });
    rerender(<AdjustmentsButton draft={draft({ discountTip: 'valoare', discountVal: 0 })} viewCosts readOnly={false} installTotal={0} onChange={onChange} />);
    expect(onChange).toHaveBeenLastCalledWith({ discountTip: 'valoare', discountVal: 500 });
  });
});

// runda 3 (R3-1): valoarea si limitele schimbate in acelasi randament nu aplica textul vechi; doar limitele schimbate
// (textul respins) il aplica. Cele doua comportamente, impreuna
describe('runda 3 — campul numeric: valoare si limite (R3-1)', () => {
  const draft = (ajustari: Record<string, unknown>) => ({ camere: [], corpuri: [], extra: [], ajustari }) as unknown as QuotingDraft;
  const adjust = (ajustari: Record<string, unknown>, onChange: (aj: Record<string, unknown>) => void) => (
    <AdjustmentsButton draft={draft(ajustari)} viewCosts readOnly={false} installTotal={0} onChange={onChange} />
  );

  it('(a) doar limitele se schimba: textul respins (500 la %) se aplica dupa trecerea pe lei', () => {
    const onChange = vi.fn();
    const { rerender } = ui(adjust({ discountTip: 'procent', discountVal: 0 }, onChange));
    fireEvent.click(screen.getByTestId('adjustments-open'));
    const input = screen.getByTestId('adjust-discount');
    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: '500' } });
    fireEvent.blur(input);
    expect(onChange).not.toHaveBeenCalled();
    fireEvent.change(screen.getByTestId('adjust-discount-type'), { target: { value: 'valoare' } });
    rerender(adjust({ discountTip: 'valoare', discountVal: 0 }, onChange));
    expect(onChange).toHaveBeenLastCalledWith({ discountTip: 'valoare', discountVal: 500 });
  });

  it('(b) valoarea si limitele deodata: montaj 10 % → pe corp ramane 0, fara a doua scriere si fara marcaj rosu', () => {
    const onChange = vi.fn();
    const start = { montaj: { method: 'PERCENT', percent: 10 } };
    const { rerender } = ui(adjust(start, onChange));
    fireEvent.click(screen.getByTestId('adjustments-open'));
    expect((screen.getByTestId('install-value') as HTMLInputElement).value).toBe('10');
    fireEvent.change(screen.getByTestId('install-method'), { target: { value: 'PER_CABINET' } });
    expect(onChange).toHaveBeenCalledTimes(1);
    const next = onChange.mock.calls[0][0] as Record<string, unknown>;
    expect(next.montaj).toEqual({ method: 'PER_CABINET', perCabinet: 0 });
    // randamentul cu ciorna noua: valoarea (10 → 0) si limitele (100 → 100.000) se schimba deodata
    rerender(adjust(next, onChange));
    const input = screen.getByTestId('install-value') as HTMLInputElement;
    // nicio scriere in plus (deci nici salvare automata): 10 lei pe corp nu apar din textul vechi
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(input.value).toBe('0');
    expect(input.getAttribute('aria-invalid')).toBeNull();
  });

  it('(b) invers: 150 lei pe corp → procentual arata 0, fara „Între 0 și 100” pe o valoare buna', () => {
    const onChange = vi.fn();
    const { rerender } = ui(adjust({ montaj: { method: 'PER_CABINET', perCabinet: 150 } }, onChange));
    fireEvent.click(screen.getByTestId('adjustments-open'));
    fireEvent.change(screen.getByTestId('install-method'), { target: { value: 'PERCENT' } });
    const next = onChange.mock.calls[0][0] as Record<string, unknown>;
    expect(next.montaj).toEqual({ method: 'PERCENT', percent: 0 });
    rerender(adjust(next, onChange));
    const input = screen.getByTestId('install-value') as HTMLInputElement;
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(input.value).toBe('0');
    expect(input.getAttribute('aria-invalid')).toBeNull();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('(b) campul singur: valoare 10 → 0 si maxim 100 → 100.000 in acelasi randament, nefocalizat → nimic aplicat', () => {
    const onCommit = vi.fn();
    const { rerender } = ui(<NumField ariaLabel="M" value={10} max={100} step={0.5} onCommit={onCommit} />);
    rerender(<NumField ariaLabel="M" value={0} max={100_000} step={1} onCommit={onCommit} />);
    expect(onCommit).not.toHaveBeenCalled();
    expect((screen.getByLabelText('M') as HTMLInputElement).value).toBe('0');
  });
});

describe('runda 2 — panoul lateral', () => {
  const d = addCabinet({ camere: [], corpuri: [], extra: [], ajustari: {} } as unknown as QuotingDraft, 'buc_baza');
  const cabinet = d.draft.corpuri[0] as DraftCabinet;
  const view = (warnings: string[]): WorkspaceCabinetView =>
    ({
      cabinetId: cabinet.id,
      quantity: 1,
      zone: 'base',
      carcass: null,
      front: null,
      layout: null,
      warnings,
      workHours: 1,
      sale: 100,
      contents: { pieces: [], hardware: [], consumables: [] },
    }) as unknown as WorkspaceCabinetView;
  const panel = (readOnly: boolean, v?: WorkspaceCabinetView) =>
    ui(
      <SidePanel
        cabinet={cabinet}
        draft={d.draft}
        view={v}
        catalog={new Map()}
        catalogItems={[]}
        viewCosts={false}
        readOnly={readOnly}
        pricingPending={false}
        onPatch={vi.fn()}
        onDuplicate={vi.fn()}
        onRemove={vi.fn()}
      />,
    );

  it('OR-4 2d — pe telefon (onClose dat): bara „Înapoi la listă” sus, cu buton mare care inchide panoul; pe PC nu apare', () => {
    const onClose = vi.fn();
    const { unmount } = ui(
      <SidePanel cabinet={cabinet} draft={d.draft} view={undefined} catalog={new Map()} catalogItems={[]} viewCosts={false} readOnly={false} pricingPending={false} onPatch={vi.fn()} onDuplicate={vi.fn()} onRemove={vi.fn()} onClose={onClose} compact={false} />,
    );
    const back = screen.getByTestId('panel-close');
    expect(back).toHaveTextContent(ro.Quoting.panel.backToList);
    expect(back.className).toMatch(/\bh-11\b/);
    fireEvent.click(back);
    expect(onClose).toHaveBeenCalledTimes(1);
    unmount();
    panel(false);
    expect(screen.queryByTestId('panel-close-bar')).toBeNull();
  });

  it('OR-4 2d — panoul deschis pe tot ecranul ia focusul; lista de dedesubt e inerta cat e deschis, apoi revine', async () => {
    const list = document.createElement('section');
    list.dataset.testid = 'cabinet-list';
    const row = document.createElement('button');
    list.appendChild(row);
    const close = document.createElement('button');
    close.dataset.testid = 'panel-close';
    document.body.append(list, close);
    row.focus();
    const { rerender, unmount } = renderHook(({ open }) => useFullscreenPanel(open), { initialProps: { open: true } });
    expect(list.hasAttribute('inert')).toBe(true);
    await waitFor(() => expect(document.activeElement).toBe(close));
    rerender({ open: false });
    expect(list.hasAttribute('inert')).toBe(false);
    unmount();
    list.remove();
    close.remove();
  });

  it('doar citire (abonament expirat): toate campurile panoului sunt dezactivate, si de la tastatura', async () => {
    panel(true);
    const head = screen.getByTestId('panel-head');
    const fields = screen.getByTestId('panel-fields');
    const controls = [...head.querySelectorAll('input, select, button'), ...fields.querySelectorAll('input, select, button')];
    expect(controls.length).toBeGreaterThan(5);
    for (const c of controls) expect(c).toBeDisabled();
    const width = screen.getByTestId('panel-width') as HTMLInputElement;
    const before = width.value;
    await userEvent.type(width, '9');
    expect(width.value).toBe(before);
    expect(document.activeElement).not.toBe(width);
  });

  it('acces complet: campurile sunt active', () => {
    panel(false);
    expect(screen.getByTestId('panel-width')).toBeEnabled();
    expect(screen.getByTestId('panel-type')).toBeEnabled();
  });

  it('avertizarile (R9): numarul la vedere, cea care schimba pretul prima si intreaga, restul dupa „+N”', () => {
    const advice = 'Corp suspendat lat — prindeți în minim 3 puncte pe perete.';
    const price = 'Corp prea îngust (150 mm) pentru 3 uși — ușile NU au fost incluse în preț.';
    panel(false, view([advice, 'Fronturi peste 2350 mm — necesită 5 balamale și PAL perfect drept.', price]));
    expect(screen.getByTestId('panel-warnings-count').textContent).toMatch(/3 avertizări/);
    const shown = screen.getAllByTestId('panel-warning');
    expect(shown).toHaveLength(1);
    expect(shown[0].textContent).toContain(price);
    expect(shown[0].getAttribute('data-price')).toBe('true');
    fireEvent.click(screen.getByTestId('panel-warnings-toggle'));
    expect(screen.getAllByTestId('panel-warning').map((x) => x.textContent?.replace('Schimbă prețul: ', ''))).toEqual([price, advice, 'Fronturi peste 2350 mm — necesită 5 balamale și PAL perfect drept.']);
  });
});

// runda 3 (R3-7b): pretul calculat pentru o ciorna mai veche decat cea afisata (asteptarea dupa 429, calcul renuntat, fara
// retea) nu sta langa valorile noi ca pret curent
describe('runda 3 — pretul in asteptare (R3-7b)', () => {
  const d = addCabinet({ camere: [], corpuri: [], extra: [], ajustari: {} } as unknown as QuotingDraft, 'buc_baza');
  const cabinet = d.draft.corpuri[0] as DraftCabinet;
  const view = {
    cabinetId: cabinet.id,
    quantity: 1,
    zone: 'base',
    carcass: null,
    front: null,
    layout: null,
    warnings: [],
    workHours: 2,
    sale: 942,
    contents: { pieces: [], hardware: [], consumables: [] },
  } as unknown as WorkspaceCabinetView;
  const panel = (pricingCurrent: boolean) =>
    ui(
      <SidePanel
        cabinet={cabinet}
        draft={d.draft}
        view={view}
        catalog={new Map()}
        catalogItems={[]}
        viewCosts={false}
        readOnly={false}
        pricingPending={!pricingCurrent}
        pricingCurrent={pricingCurrent}
        onPatch={vi.fn()}
        onDuplicate={vi.fn()}
        onRemove={vi.fn()}
      />,
    );
  const list = (pricingCurrent: boolean) =>
    ui(
      <CabinetList
        draft={d.draft}
        views={new Map([[cabinet.id, view]])}
        catalog={new Map()}
        catalogItems={[]}
        viewCosts={false}
        readOnly={false}
        onPatch={vi.fn()}
        onBulk={vi.fn()}
        onRemove={vi.fn()}
        onAdd={vi.fn()}
        productsTotal={pricingCurrent ? 942 : 900}
        pricingCurrent={pricingCurrent}
      />,
    );

  it('panoul: pretul vechi estompat, cu „se recalculează…” pe acelasi rand; orele la fel; pretul curent fara marcaj', async () => {
    const stale = panel(false);
    expect(screen.getByTestId('panel-price').getAttribute('data-stale')).toBe('true');
    // runda 2 2a: deschis cu pretul vechi, estomparea vine dupa DRAWING_WAIT_MS (fara clipire la un calcul scurt)
    await waitFor(() => expect(screen.getByTestId('panel-price').className).toMatch(/opacity-40/));
    expect(screen.getByTestId('panel-price-stale').textContent).toBe('se recalculează…');
    expect(screen.getByTestId('panel-hours-row').getAttribute('data-stale')).toBe('true');
    stale.unmount();
    panel(true);
    expect(screen.getByTestId('panel-price').getAttribute('data-stale')).toBeNull();
    expect(screen.queryByTestId('panel-price-stale')).toBeNull();
    expect(screen.getByTestId('panel-hours-row').getAttribute('data-stale')).toBeNull();
  });

  it('randul: pretul si orele vechi estompate, cu „se recalculează…” pentru cititorul de ecran; pretul curent fara marcaj', () => {
    const stale = list(false);
    const sale = screen.getByTestId('row-sale');
    expect(sale.getAttribute('data-stale')).toBe('true');
    expect(sale.className).toMatch(/opacity-40/);
    expect(sale.textContent).toContain('se recalculează…');
    // textul ascuns e pozitionat absolut: celula il tine in lista care se deruleaza (altfel un rand de sub marginea listei
    // lungeste pagina cu ~24 px la 1366 × 650 cat pretul asteapta — masurat in browser)
    expect(sale.querySelector('.sr-only')).not.toBeNull();
    expect(sale.className).toMatch(/(^|\s)relative(\s|$)/);
    expect(screen.getByTestId('row-hours').getAttribute('data-stale')).toBe('true');
    stale.unmount();
    list(true);
    expect(screen.getByTestId('row-sale').getAttribute('data-stale')).toBeNull();
    expect(screen.getByTestId('row-sale').textContent).not.toContain('recalculează');
  });
});

// etapa 2a, punctul 0: aceeasi regula si pe sume — suma grupei, totalurile din bara de sus si totalul montajului din
// „Ajustări” calculate pentru o ciorna mai veche se estompeaza (niciun pret salvat aratat ca actual langa editari)
describe('etapa 2a — totalurile cat pretul asteapta (punctul 0)', () => {
  const d = addCabinet({ camere: [], corpuri: [], extra: [], ajustari: {} } as unknown as QuotingDraft, 'buc_baza');
  const cabinet = d.draft.corpuri[0] as DraftCabinet;
  const view = {
    cabinetId: cabinet.id,
    quantity: 1,
    zone: 'base',
    carcass: null,
    front: null,
    layout: null,
    warnings: [],
    workHours: 2,
    sale: 942,
    contents: { pieces: [], hardware: [], consumables: [] },
  } as unknown as WorkspaceCabinetView;
  const totals = { products: 942, discount: 50, installation: 120, transport: 0, vat: 192.28, final: 1204.28, hours: 2 } as never;

  it('runda 1 2a (new-zone-group-subtotal-dims-instantly): o grupa aparuta cat pretul e vechi se estompeaza abia dupa 300 ms', () => {
    vi.useFakeTimers();
    try {
      const props = (draft: QuotingDraft, views: Map<string, WorkspaceCabinetView>, pricingCurrent: boolean) => ({
        draft,
        views,
        catalog: new Map(),
        catalogItems: [],
        viewCosts: false,
        readOnly: false,
        onPatch: vi.fn(),
        onBulk: vi.fn(),
        onRemove: vi.fn(),
        onAdd: vi.fn(),
        productsTotal: 942,
        pricingCurrent,
      });
      const r = ui(<CabinetList {...props(d.draft, new Map([[cabinet.id, view]]), true)} />);
      // corpul trece intr-o zona fara corpuri (sus): grupa noua, inca cu pretul vechi
      const wall = { ...d.draft, corpuri: [{ ...cabinet, tip: 'buc_suspendat' }] } as QuotingDraft;
      r.rerender(<CabinetList {...props(wall, new Map([[cabinet.id, { ...view, zone: 'wall' } as WorkspaceCabinetView]]), false)} />);
      const sub = () => screen.getByTestId('group-subtotal');
      expect(sub().closest('[data-group]')?.getAttribute('data-group')).toBe('wall');
      expect(sub().getAttribute('data-stale')).toBe('true');
      expect(sub().className).not.toMatch(/opacity-40/);
      act(() => void vi.advanceTimersByTime(350));
      expect(sub().className).toMatch(/opacity-40/);
    } finally {
      vi.useRealTimers();
    }
  });

  it('suma grupei: estompata, cu „se recalculează…” pentru cititorul de ecran; curenta fara marcaj', () => {
    const list = (pricingCurrent: boolean) =>
      ui(
        <CabinetList
          draft={d.draft}
          views={new Map([[cabinet.id, view]])}
          catalog={new Map()}
          catalogItems={[]}
          viewCosts={false}
          readOnly={false}
          onPatch={vi.fn()}
          onBulk={vi.fn()}
          onRemove={vi.fn()}
          onAdd={vi.fn()}
          productsTotal={942}
          pricingCurrent={pricingCurrent}
        />,
      );
    const stale = list(false);
    const sub = screen.getByTestId('group-subtotal');
    expect(sub.getAttribute('data-stale')).toBe('true');
    expect(sub.className).toMatch(/opacity-40/);
    expect(sub.className).toMatch(/(^|\s)relative(\s|$)/);
    expect(sub.querySelector('.sr-only')?.textContent).toContain('se recalculează…');
    stale.unmount();
    list(true);
    expect(screen.getByTestId('group-subtotal').getAttribute('data-stale')).toBeNull();
    expect(screen.getByTestId('group-subtotal').textContent).not.toContain('recalculează');
  });

  it('bara de sus: produsele, discountul, montajul, orele si totalul estompate; curente fara marcaj', () => {
    const stale = ui(<TotalsBar totals={totals} workHours={2} current={false} />);
    for (const id of ['total-products', 'total-discount', 'total-installation', 'total-hours', 'total-final']) {
      const el = screen.getByTestId(id);
      expect(el.getAttribute('data-stale'), id).toBe('true');
      expect(el.className, id).toMatch(/opacity-40/);
      expect(el.getAttribute('title'), id).toBe('se recalculează…');
    }
    expect(screen.getByTestId('total-final').querySelector('.sr-only')?.textContent).toContain('se recalculează…');
    stale.unmount();
    ui(<TotalsBar totals={totals} workHours={2} current />);
    for (const id of ['total-products', 'total-discount', 'total-installation', 'total-hours', 'total-final']) expect(screen.getByTestId(id).getAttribute('data-stale'), id).toBeNull();
  });

  it('„Ajustări”: totalul montajului estompat cat pretul asteapta', () => {
    const draft = { camere: [], corpuri: [], extra: [], ajustari: {} } as unknown as QuotingDraft;
    const { rerender } = ui(<AdjustmentsButton draft={draft} viewCosts readOnly={false} installTotal={120} installStale onChange={vi.fn()} />);
    fireEvent.click(screen.getByTestId('adjustments-open'));
    expect(screen.getByTestId('install-total').getAttribute('data-stale')).toBe('true');
    expect(screen.getByTestId('install-total').className).toMatch(/opacity-40/);
    rerender(<AdjustmentsButton draft={draft} viewCosts readOnly={false} installTotal={120} onChange={vi.fn()} />);
    expect(screen.getByTestId('install-total').getAttribute('data-stale')).toBeNull();
  });
});

// etapa 2a, punctul 1 (local-path-drawing-flicker-on-count-option-edit): pe calea locala (proprietar / manager) pretul
// vine in ~120 ms; desenul exact ramane cat asteptarea e scurta si se schimba doar daca trece de 300 ms. Calea prin
// server (angajatul) ramane ca in runda 3: desenul urmeaza imediat ciorna
describe('etapa 2a — desenul cat calculul local e in zbor (punctul 1)', () => {
  const layout = {
    width: 650,
    height: 720,
    base: 100,
    depth: 560,
    approximate: false,
    panels: [
      { role: 'SIDE', name: 'L', component: null, kind: 'corp', materialId: null, x: -316.5, y: 460, z: 0, w: 18, h: 720, d: 560, normal: 'x', hinge: null },
      { role: 'DOOR', name: 'U', component: 'DOOR', kind: 'front', materialId: null, x: 0, y: 460, z: 290, w: 646, h: 716, d: 18, normal: 'z', hinge: 'LEFT' },
    ],
  };
  const priced = { id: 'a', tip: 'buc_baza', latime: 650, inaltime: 720, adancime: 560, usi: 1, sertare: 0, polite: 1, optiuni: {} } as DraftCabinet;
  const view = { cabinetId: 'a', quantity: 1, zone: 'base', carcass: null, front: null, layout, warnings: [], workHours: 2, sale: 942, contents: { pieces: [], hardware: [], consumables: [] } } as unknown as WorkspaceCabinetView;
  const draft = { camere: [], corpuri: [priced], extra: [], ajustari: {} } as unknown as QuotingDraft;
  const panel = (cabinet: DraftCabinet, localPricing: boolean) =>
    ui(
      <SidePanel
        cabinet={cabinet}
        pricedCabinet={priced}
        draft={draft}
        view={view}
        catalog={new Map()}
        catalogItems={[]}
        viewCosts
        readOnly={false}
        pricingPending
        pricingCurrent={false}
        localPricing={localPricing}
        onPatch={vi.fn()}
        onDuplicate={vi.fn()}
        onRemove={vi.fn()}
      />,
    );
  const svg = () => screen.queryByTestId('front-drawing-empty') === null && !!document.querySelector('[data-testid="side-panel"] svg');

  it('usile 1 → 2 pe calea locala: la 100 ms desenul exact e tot acolo; dupa 300 ms fara pret, „Se calculează desenul…”', () => {
    vi.useFakeTimers();
    try {
      panel({ ...priced, usi: 2 }, true);
      act(() => void vi.advanceTimersByTime(100));
      expect(svg()).toBe(true);
      expect(screen.queryByText('Desen aproximativ')).toBeNull();
      act(() => void vi.advanceTimersByTime(250));
      expect(screen.getByTestId('front-drawing-empty').textContent).toBe('Se calculează desenul…');
    } finally {
      vi.useRealTimers();
    }
  });

  it('deschiderea schimbata pe calea locala: fara „Desen aproximativ” in primele 300 ms, apoi marcat', () => {
    vi.useFakeTimers();
    try {
      panel({ ...priced, optiuni: { deschidere: 'push' } }, true);
      act(() => void vi.advanceTimersByTime(100));
      expect(svg()).toBe(true);
      expect(screen.queryByText('Desen aproximativ')).toBeNull();
      act(() => void vi.advanceTimersByTime(250));
      expect(screen.getByText('Desen aproximativ')).toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });

  it('calea prin server: neschimbata — usile 1 → 2 arata imediat „Se calculează desenul…”', () => {
    panel({ ...priced, usi: 2 }, false);
    expect(screen.getByTestId('front-drawing-empty').textContent).toBe('Se calculează desenul…');
  });

  it('runda 1 2a (drawing-placeholder-blink-on-rapid-edits): editarile dese repornesc asteptarea, dar cel mult DRAWING_WAIT_MAX_MS', () => {
    vi.useFakeTimers();
    try {
      const { result, rerender } = renderHook(({ k }) => useDelayedFlag(true, DRAWING_WAIT_MS, k, DRAWING_WAIT_MAX_MS), { initialProps: { k: 0 } });
      for (let i = 1; i <= 5; i++) {
        act(() => void vi.advanceTimersByTime(200));
        rerender({ k: i });
        expect(result.current, `editarea ${i}`).toBe(false);
      }
      act(() => void vi.advanceTimersByTime(250));
      expect(result.current).toBe(true);
      // odata trecuta, o editare noua nu o mai ascunde
      rerender({ k: 6 });
      expect(result.current).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });

  it('runda 1 2a (new-cabinet-drawing-placeholder-on-ctrl-enter): copia fara pret se deseneaza din sursa cat tine asteptarea', () => {
    const copy = { ...priced, id: 'b' };
    const one = (waited: boolean) =>
      ui(
        <SidePanel
          cabinet={copy}
          pricedCabinet={undefined}
          draft={draft}
          view={undefined}
          catalog={new Map()}
          catalogItems={[]}
          viewCosts
          readOnly={false}
          pricingPending
          pricingCurrent={false}
          localPricing
          drawingWaitedLong={waited}
          sourceLayout={layout}
          onPatch={vi.fn()}
          onDuplicate={vi.fn()}
          onRemove={vi.fn()}
        />,
      );
    const r = one(false);
    expect(svg()).toBe(true);
    r.unmount();
    one(true);
    expect(screen.getByTestId('front-drawing-empty').textContent).toBe('Se calculează desenul…');
  });

  it('runda 2 2a (panel-contents-warnings-dim-instantly-on-mount): deschis cu pretul vechi, „ce intră”, avertizarile si pretul se estompeaza dupa 300 ms; vazute curente, imediat', async () => {
    const withWarn = { ...view, warnings: ['Avertizare veche'], contents: { pieces: [{ name: 'Lateral', count: 2, length: 720, width: 560 }], hardware: [], consumables: [] } } as unknown as WorkspaceCabinetView;
    const el = (current: boolean, path: 'local' | 'server') => (
      <SidePanel
        cabinet={priced}
        pricedCabinet={priced}
        draft={draft}
        view={withWarn}
        catalog={new Map()}
        catalogItems={[]}
        viewCosts={path === 'local'}
        readOnly={false}
        pricingPending={!current}
        pricingCurrent={current}
        localPricing={path === 'local'}
        drawingWaitedLong={path === 'server' ? !current : undefined}
        onPatch={vi.fn()}
        onDuplicate={vi.fn()}
        onRemove={vi.fn()}
      />
    );
    const ids = ['panel-contents', 'panel-warnings', 'panel-price', 'panel-hours-row'];
    for (const path of ['local', 'server'] as const) {
      // montat cu pretul vechi (alt corp deschis in timpul calculului): marcat imediat, estompat abia dupa asteptare
      const r = ui(el(false, path));
      for (const id of ids) {
        expect(screen.getByTestId(id).getAttribute('data-stale'), id).toBe('true');
        expect(screen.getByTestId(id).className, `${path} ${id}`).not.toMatch(/opacity-40/);
      }
      await waitFor(() => expect(screen.getByTestId('panel-contents').className).toMatch(/opacity-40/));
      for (const id of ids) expect(screen.getByTestId(id).className, `${path} ${id}`).toMatch(/opacity-40/);
      r.unmount();
      // vazut curent, apoi editat: estomparea (tranzitia cu intarziere) porneste imediat
      const c = ui(el(true, path));
      c.rerender(el(false, path));
      for (const id of ids) expect(screen.getByTestId(id).className, `${path} ${id}`).toMatch(/opacity-40/);
      c.unmount();
    }
  });

  it('runda 1 2a (contents-popover-not-marked-stale): „Ce intră” si avertizarile corpului calculat se estompeaza; lista spune ca se recalculeaza', async () => {
    const withWarn = { ...view, warnings: ['Avertizare veche'], contents: { pieces: [{ name: 'Lateral', count: 2, length: 720, width: 560 }], hardware: [], consumables: [] } } as unknown as WorkspaceCabinetView;
    const render1 = (current: boolean) =>
      ui(
        <SidePanel
          cabinet={priced}
          pricedCabinet={priced}
          draft={draft}
          view={withWarn}
          catalog={new Map()}
          catalogItems={[]}
          viewCosts
          readOnly={false}
          pricingPending={false}
          pricingCurrent={current}
          localPricing
          onPatch={vi.fn()}
          onDuplicate={vi.fn()}
          onRemove={vi.fn()}
        />,
      );
    const r = render1(false);
    expect(screen.getByTestId('panel-contents').getAttribute('data-stale')).toBe('true');
    expect(screen.getByTestId('panel-warnings').getAttribute('data-stale')).toBe('true');
    await userEvent.click(screen.getByTestId('contents-open'));
    expect(screen.getByTestId('contents-stale').textContent).toBe('se recalculează…');
    expect(screen.getByTestId('contents-list').getAttribute('data-stale')).toBe('true');
    r.unmount();
    render1(true);
    expect(screen.getByTestId('panel-contents').getAttribute('data-stale')).toBeNull();
    await userEvent.click(screen.getByTestId('contents-open'));
    expect(screen.queryByTestId('contents-stale')).toBeNull();
  });
});

// etapa 2a, punctul 4 (held-body-promise-broken-by-other-login) si docs/19 punctul 1: editarile tinute se salveaza la
// reactivare si cu proiectul parasit; se pierd si cand altcineva se conecteaza in acest browser (R3-2)
describe('docs/23 §11 — proiectul salvat inaintea regulilor de constructie', () => {
  it('spune ca pretul poate fi altul si ca ofertele trimise raman; legatura spre reguli doar pentru cine le poate vedea', () => {
    const { unmount } = ui(<NewRulesNotice link />);
    expect(screen.getByTestId('new-rules').textContent).toContain('Ofertele trimise deja nu s-au schimbat');
    expect(screen.getByRole('link', { name: 'Vezi regulile' }).getAttribute('href')).toContain('/quoting/rules/how-we-work');
    unmount();
    ui(<NewRulesNotice link={false} />);
    expect(screen.queryByRole('link', { name: 'Vezi regulile' })).toBeNull();
  });
});
describe('etapa 2a — mesajul editarilor tinute', () => {
  it('RO: fara promisiunea „se salvează când îl redeschizi”; spune ca se pierd si la conectarea altcuiva', () => {
    ui(<HeldEditsNotice />);
    const text = screen.getByTestId('held-edits').textContent ?? '';
    expect(text).toContain('altcineva se conectează în acest browser');
    expect(text).toContain('chiar dacă între timp ai ieșit din proiect');
    expect(text).not.toContain('când îl redeschizi');
  });
  it('EN: aceeasi promisiune', () => {
    const body = (en as { Quoting: { save: { heldBody: string } } }).Quoting.save.heldBody;
    expect(body).toContain('someone else logs in on this browser');
    expect(body).toContain('even if you have left the project');
    expect(body).not.toContain('when you reopen it');
  });
});

// etapa 2a, docs/19 „Probleme cunoscute dupa OR-4, punctul 1”, 3 (list-row-first-warning-unsorted)
describe('etapa 2a — avertizarea de pe rand', () => {
  it('randul arata prima avertizarea care schimba pretul (sortata ca in panou), marcata ca atare', () => {
    const d = addCabinet({ camere: [], corpuri: [], extra: [], ajustari: {} } as unknown as QuotingDraft, 'buc_baza');
    const c = d.draft.corpuri[0] as DraftCabinet;
    const advice = 'Uși late de 696 mm — peste 600 mm se recomandă două uși.';
    const price = 'Corp prea îngust (150 mm) pentru 3 uși — ușile NU au fost incluse în preț.';
    const v = { cabinetId: c.id, quantity: 1, zone: 'base', carcass: null, front: null, layout: null, warnings: [advice, price], workHours: 1, sale: 100, contents: { pieces: [], hardware: [], consumables: [] } } as unknown as WorkspaceCabinetView;
    ui(
      <CabinetList
        draft={d.draft}
        views={new Map([[c.id, v]])}
        catalog={new Map()}
        catalogItems={[]}
        viewCosts={false}
        readOnly={false}
        onPatch={vi.fn()}
        onBulk={vi.fn()}
        onRemove={vi.fn()}
        onAdd={vi.fn()}
        productsTotal={100}
        pricingCurrent
      />,
    );
    const row = screen.getByTestId('row-warning');
    expect(row.textContent).toContain(price);
    expect(row.textContent).not.toContain(advice);
    expect(row.getAttribute('data-price')).toBe('true');
    expect(row.textContent).toContain('+1');
  });
});

describe('runda 2 — mesajele spatiului de lucru', () => {
  it('preturi vechi, cine nu poate edita catalogul: trimis la proprietar / manager, nu „Verifică catalogul”', () => {
    ui(<ProjectWarnings warnings={[]} stale={[{ id: 'a', name: 'PAL alb', days: 200 }] as never} stalePriceDays={180} canEditCatalog={false} />);
    const text = screen.getByTestId('project-warning').textContent ?? '';
    expect(text).toMatch(/proprietarului sau managerului/);
    expect(text).not.toMatch(/Verifică catalogul/);
  });

  it('calculul a renuntat: butonul „Recalculează”; cat se reincearca singur, doar numaratoarea', () => {
    const onRetry = vi.fn();
    const { rerender } = ui(<PricingNotice reason="Serverul nu raspunde." retryAt={null} onRetry={onRetry} />);
    fireEvent.click(screen.getByTestId('pricing-retry'));
    expect(onRetry).toHaveBeenCalledTimes(1);
    rerender(<PricingNotice reason="Serverul nu raspunde." retryAt={Date.now() + 10_000} onRetry={onRetry} />);
    expect(screen.queryByTestId('pricing-retry')).toBeNull();
  });

  it('accesul cu 404 (contul nu mai e intr-o firma): ecran propriu, nu „Reîncearcă”; proiectul cu 404: „proiectul nu exista”', () => {
    const access = loadErrorFallback(new ApiError('NOT_FOUND', 404, 'User is not a member of any company'), () => undefined);
    ui(<>{access}</>);
    expect(screen.getByTestId('quoting-no-company')).toBeInTheDocument();
    const project = loadErrorFallback(new ApiError('QUOTING_PROJECT_NOT_FOUND' as never, 404, 'x'), () => undefined, true);
    ui(<>{project}</>);
    expect(screen.getByTestId('project-not-found')).toBeInTheDocument();
  });
});

// etapa 2a, R8 (masurat in browser la 960–1440 px, sume de 7 cifre, RO si EN): totalurile cedeaza loc, butoanele niciodata.
// Randul de totaluri e de un singur rand vizibil, asezat de la dreapta in ordinea importantei: ce nu incape trece pe randul
// ascuns, de la produse spre total. Masuratorile (latimi reale) sunt in raportul etapei; aici se pazeste regula din marcaj
describe('R8 — bara de totaluri la latimi mici', () => {
  it('un singur rand vizibil, in ordinea importantei: totalul cu TVA ultimul care dispare', () => {
    const totals = { products: 1_037_452.01, discount: 10, afterDiscount: 1_037_442.01, installation: 543, transport: 0, net: 1_037_985.01, vat: 197_217.15, final: 1_235_202.16 };
    ui(<TotalsBar totals={totals} workHours={21} current />);
    const dl = screen.getByTestId('totals');
    for (const cls of ['flex-row-reverse', 'flex-wrap', 'overflow-hidden', 'h-6', 'min-w-0']) expect(dl.className, cls).toContain(cls);
    const order = [...dl.children].map((c) => c.querySelector('dd')?.getAttribute('data-testid'));
    expect(order).toEqual(['total-final', 'total-hours', 'total-installation', 'total-discount', 'total-products']);
    for (const c of dl.children) expect(c.className).toContain('shrink-0');
  });
});
