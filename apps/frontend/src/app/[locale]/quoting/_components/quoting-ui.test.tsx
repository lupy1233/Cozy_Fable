import { fireEvent, render, renderHook, screen } from '@testing-library/react';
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
import { PricingNotice, ProjectWarnings, loadErrorFallback } from './notices';
import { SidePanel } from './side-panel';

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
