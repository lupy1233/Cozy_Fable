import { production } from '@marketplace/pricing';
import { act, cleanup, fireEvent, render, renderHook, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NextIntlClientProvider } from 'next-intl';
import { useState, type ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { sampleModel } from '@/components/production3d/sample-model';
import { boardPlan, boardsOf, type CutCard } from '@/lib/quoting/cut-cards';
import { STOPPED, cutProject, twoInOneCut } from '@/lib/quoting/cut-fixture';
import { ownProduction } from '@/lib/quoting/own-production-fixture';
import { sampleProduction } from '@/lib/quoting/production-fixture';
import { productionIndex, type ProductionIndex } from '@/lib/quoting/production-model';
import { PRODUCTION_START, useQuotingWorkspace } from '@/stores/quoting-workspace-store';
import en from '../../../../../messages/en.json';
import ro from '../../../../../messages/ro.json';
import type { Highlight } from './bits';
import { CuttingTab } from './cutting-tab';
import { DrillingTab } from './drilling-tab';
import { drillStepsOf, holeLines } from '@/lib/quoting/drill-steps';
import { workOf } from './drill-player';
import { useSpokenPlaces } from './drill-tell';
import { createCodeReader } from './machine-mode';
import { useMeasuredFrom } from './player-parts';

// docs/23: „Pe rând” la debitare si la gaurire, si modul la masina. Regula cea mai importanta: o piesa care nu se taie ca in
// plan nu isi arata niciodata cota ca numar mare, iar una cu erori nu are niciun pas de gaurire.
vi.mock('@/i18n/routing', () => ({ Link: ({ children, href }: { children: ReactNode; href: string }) => <a href={href}>{children}</a> }));

type Tab = 'cut' | 'drill';
function Page({ index, tab, narrow = false, stale = false }: { index: ProductionIndex; tab: Tab; narrow?: boolean; stale?: boolean }) {
  const [partId, setPartId] = useState<string | null>(null);
  const [side, setSide] = useState<1 | 2>(1);
  const [highlight, setHighlight] = useState<Highlight | null>(null);
  const [detail, setDetail] = useState(false);
  const part = (partId && index.parts.get(partId)) || null;
  // ca in pagina adevarata: o piesa aleasa se vede de pe prima fata
  const onPart = (id: string | null) => {
    setPartId(id);
    setSide(1);
  };
  const common = { index, stale, part, onPart, onShow3d: () => {}, narrow };
  return tab === 'cut' ? (
    <CuttingTab {...common} onOpenFiles={() => {}} onOpenChecks={() => {}} canEditRules />
  ) : (
    <>
      <DrillingTab {...common} side={side} onSide={setSide} highlight={highlight} onHighlight={setHighlight} detail={detail} onDetail={setDetail} />
      {/* ce face Esc in pagina adevarata: nicio piesa aleasa */}
      <button type="button" data-testid="esc-piesa" onClick={() => setPartId(null)} />
    </>
  );
}
const page = (props: Parameters<typeof Page>[0], locale: 'ro' | 'en' = 'ro') => (
  <NextIntlClientProvider locale={locale} messages={locale === 'ro' ? ro : en} timeZone="Europe/Bucharest">
    <Page {...props} />
  </NextIntlClientProvider>
);
function show(props: Parameters<typeof Page>[0], locale: 'ro' | 'en' = 'ro') {
  const r = render(page(props, locale));
  return { ...r, change: (next: Parameters<typeof Page>[0]) => r.rerender(page(next, locale)) };
}
const step = (tab: Tab) => userEvent.click(within(screen.getByTestId(tab === 'cut' ? 'cutting-view' : 'drilling-view')).getByRole('radio', { name: 'Pe rând' }));
const next = () => userEvent.click(screen.getByTestId('player-next'));
/** ce afla cine nu vede ecranul, la pasul de gaurire */
const heard = () => screen.getByTestId('drill-player').querySelector('[aria-live]')!.textContent;
const player = () => screen.getByTestId('cut-player');
const at = () => Number(player().dataset.at);
const press = (key: string, more: Partial<KeyboardEventInit> = {}) => fireEvent.keyDown(document.activeElement ?? document.body, { key, bubbles: true, ...more });
/** un cititor de coduri de bare: literele vin la 5 ms una de alta, apoi Enter */
function scan(code: string) {
  let t = 1000;
  const send = (key: string) => {
    const e = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
    Object.defineProperty(e, 'timeStamp', { value: (t += 5) });
    act(() => void (document.activeElement ?? document.body).dispatchEvent(e));
    return e;
  };
  for (const c of code) send(c);
  return send('Enter');
}
const cutsOf = (index: ProductionIndex, board = 0): CutCard[] => boardPlan(index, boardsOf(index)[board].sheet)!.cards.flatMap((c) => (c.kind === 'CUT' ? [c] : []));
const mm = (n: number): string => String(Math.round(n * 10) / 10).replace('.', ',');

beforeEach(() => {
  useQuotingWorkspace.setState({ projectId: 'p1', productionPlace: { ...PRODUCTION_START } });
});
afterEach(() => vi.unstubAllGlobals());

describe('debitarea pe rand', () => {
  it('„Tot planul” ramane prima vedere; „Pe rând” arata prima taietura, cu masura ei, iar focusul e pe „Înainte”', async () => {
    const index = cutProject();
    show({ index, tab: 'cut' });
    expect(screen.getByTestId('cutting-sheets')).toBeInTheDocument();
    expect(screen.queryByTestId('cut-player')).toBeNull();
    await step('cut');
    const [first] = cutsOf(index);
    expect(screen.getByTestId('cut-measure').textContent).toContain(`${mm(first.step.stop!)}mm`);
    expect(screen.getByTestId('cut-count').textContent).toBe(`Tăietura 1 din ${boardPlan(index, boardsOf(index)[0].sheet)!.numbered}`);
    expect(screen.getByTestId('player-next')).toHaveFocus();
    // se lucreaza si din ciorna, dar pagina o spune
    expect(screen.getByTestId('player-draft').textContent).toContain('versiunea nu e înghețată');
    // si inapoi la planul intreg, la acelasi material
    await userEvent.click(within(screen.getByTestId('cutting-view')).getByRole('radio', { name: 'Tot planul' }));
    expect(screen.getByTestId('cutting-sheets')).toBeInTheDocument();
  });

  it('placile poarta numarul de pe etichete, cu tot cu cele taiate la fel: in lista, pe desen si in titlu', async () => {
    const index = cutProject([], undefined, {}, [[2100, 900, 14], [564, 540, 5], [716, 396, 4]]);
    const boards = boardsOf(index);
    const again = boards.findIndex((b) => b.sheet.repeat > 1);
    const { sheet, no, of } = boards[again];
    expect(no).toMatch(/^\d+–\d+$/);
    expect(of).toBe(index.totals.boards);
    show({ index, tab: 'cut' });
    await step('cut');
    const list = screen.getAllByTestId('cut-board-open');
    expect(list.map((b) => b.querySelector('b')!.textContent)).toEqual(boards.map((b) => b.no));
    await userEvent.click(list[again]);
    // cheia ramane asezarea, omul vede numarul de pe etichete
    expect(player().dataset.sheet).toBe(String(sheet.index));
    expect(list[again]).toHaveAccessibleName(`Plăcile ${no}, PAL alb de probă 18`);
    expect(within(player()).getByRole('img', { name: `Plăcile ${no}, PAL alb de probă 18, cu tăietura de acum` })).toBeInTheDocument();
    expect(screen.getByTestId('cut-card').textContent).toContain(`Plăcile ${no} din ${of}`);
  });

  it('dintr-o versiune inghetata nu mai scrie nimic despre ciorna', async () => {
    show({ index: cutProject([], undefined, { source: 'VERSION', versionNo: 2 }), tab: 'cut' });
    await step('cut');
    expect(screen.queryByTestId('player-draft')).toBeNull();
  });

  it('tastele: sagetile merg pas cu pas, Home si End la capete, Shift + sageata la alta placa; pe alegerea vederii raman ale ei', async () => {
    const index = cutProject();
    const boards = boardsOf(index);
    show({ index, tab: 'cut' });
    await step('cut');
    press('ArrowRight');
    press('ArrowRight');
    expect(at()).toBe(2);
    press('ArrowLeft');
    expect(at()).toBe(1);
    press('End');
    expect(screen.getByTestId('cut-card')).toHaveAttribute('data-kind', 'DONE');
    expect(screen.getByTestId('cut-card').textContent).toContain('Placa e gata.');
    press('Home');
    expect(at()).toBe(0);
    press('ArrowRight', { shiftKey: true });
    expect(player().dataset.sheet).toBe(String(boards[1].sheet.index));
    expect(at()).toBe(0);
    press('ArrowLeft', { shiftKey: true });
    expect(player().dataset.sheet).toBe(String(boards[0].sheet.index));
    // „?” arata tastele
    press('?');
    expect(screen.getByTestId('player-keys').textContent).toContain('Placa sau piesa următoare');
  });

  it('dupa ultima taietura „Înainte” devine „Placa următoare”; la capatul planului nu mai are unde merge, dar ramane pe loc', async () => {
    const index = cutProject();
    const boards = boardsOf(index);
    show({ index, tab: 'cut' });
    await step('cut');
    press('End');
    expect(screen.getByTestId('player-next').textContent).toBe('Placa următoare');
    await next();
    expect(player().dataset.sheet).toBe(String(boards[1].sheet.index));
    // ultima placa
    for (let i = 0; i < boards.length; i += 1) press('ArrowRight', { shiftKey: true });
    press('End');
    expect(screen.getByTestId('player-next')).toHaveAttribute('aria-disabled', 'true');
    expect(screen.getByTestId('cut-card').textContent).toContain('A fost ultima placă din plan.');
    const where = `${player().dataset.sheet}-${at()}`;
    await next();
    expect(`${player().dataset.sheet}-${at()}`).toBe(where);
    expect(screen.getByTestId('player-next')).toHaveFocus();
  });

  it.each([
    ['o eroare', STOPPED, 'Nu tăia încă C1-04'],
    ['un cod pe care pagina nu il stie', { code: 'COD_NOU', severity: 'ERROR' as const, partId: 'C1-04', message: 'Ceva nou.' }, 'Nu tăia încă C1-04'],
  ])('piesa oprita de %s: cota ei din plan nu apare niciodata ca numar mare', async (_, issue, headline) => {
    const index = cutProject([issue]);
    const boards = boardsOf(index);
    show({ index, tab: 'cut' });
    await step('cut');
    let stops = 0;
    for (let b = 0; b < boards.length; b += 1) {
      const plan = boardPlan(index, boards[b].sheet)!;
      const here = boards[b].sheet.pieces.some((p) => p.partId === 'C1-04');
      press('Home');
      // placa cu o piesa oprita incepe cu motivul
      if (here) {
        expect(screen.getByTestId('cut-card')).toHaveAttribute('data-kind', 'OPEN');
        expect(screen.getByTestId('cut-open-waits').textContent).toContain('C1-04');
      }
      for (const card of plan.cards) {
        if (card.kind === 'CUT' && card.stop.length) {
          stops += 1;
          expect(screen.queryByTestId('cut-measure')).toBeNull();
          expect(screen.queryByTestId('cut-board-measure')).toBeNull();
          expect(screen.getByTestId('cut-stop').textContent).toBe(headline);
          expect(screen.getByTestId('cut-planned').textContent).toBe(`În plan: ${mm(card.step.stop!)} mm`);
        } else if (card.kind === 'CUT' && card.step.stop !== null) {
          expect(screen.getByTestId('cut-measure').textContent).toContain(`${mm(card.step.stop)}mm`);
          expect(screen.queryByTestId('cut-out')?.dataset.part).not.toBe('C1-04');
        } else if (card.kind === 'DONE' && here) {
          // piesa oprita nu e numarata intre cele iesite
          expect(screen.getByTestId('cut-waits').textContent).toContain('C1-04');
          const free = boards[b].sheet.pieces.filter((p) => p.partId !== 'C1-04').length;
          expect(screen.getByTestId('cut-card').textContent).toContain(free === 1 ? 'A ieșit o piesă.' : `Au ieșit ${free}`);
        }
        press('ArrowRight');
      }
    }
    // cele trei bucati ale piesei si fasia cat latimea ei
    expect(stops).toBeGreaterThanOrEqual(3);
    // trece prin toate taieturile planului: pe un calculator ocupat dureaza
  }, 20_000);

  it('doua piese din aceeasi taietura: cea oprita nu are nici cota, nici drum mai departe; daca e chiar cea masurata, masura dispare', async () => {
    const pairOf = (index: ProductionIndex) => {
      const plan = boardPlan(index, boardsOf(index)[0].sheet)!;
      return plan.cards.findIndex((c) => c.kind === 'CUT' && c.step.off.filter((o) => o.kind === 'PIECE').length === 2);
    };
    const cases: [string, string][] = [['C1-02', 'C1-01'], ['C1-01', 'C1-02']];
    for (const [stopped, good] of cases) {
      const index = twoInOneCut([{ ...STOPPED, partId: stopped }]);
      const n = pairOf(index);
      expect(n).toBeGreaterThan(0);
      const { unmount } = show({ index, tab: 'cut' });
      await step('cut');
      for (let i = 0; i < n; i += 1) press('ArrowRight');
      const card = screen.getByTestId('cut-card');
      if (stopped === 'C1-02') {
        // piesa buna e intre opritor si panza: masura ei se vede; cealalta e doar numita
        expect(card).toHaveAttribute('data-kind', 'CUT');
        expect(screen.getByTestId('cut-measure').textContent).toContain('1400mm');
        expect(screen.getAllByTestId('cut-out').map((e) => e.dataset.part)).toEqual([good]);
        expect(screen.getByTestId('cut-waits').textContent).toContain(stopped);
        expect(card.textContent).not.toContain(`Iese ${stopped}`);
      } else {
        expect(card).toHaveAttribute('data-kind', 'STOP');
        expect(screen.queryByTestId('cut-measure')).toBeNull();
        expect(screen.queryByTestId('cut-out')).toBeNull();
        // omul stie ca hotararea atinge si piesa buna
        expect(card.textContent).toContain(`Din ea ies: ${good}`);
      }
      act(() => useQuotingWorkspace.setState({ productionPlace: { ...PRODUCTION_START } }));
      unmount();
    }
  });

  it('doua piese bune dintr-o taietura: amandoua cu codul, marimea si drumul lor, fara vorba despre rest', async () => {
    const index = twoInOneCut();
    const n = boardPlan(index, boardsOf(index)[0].sheet)!.cards.findIndex((c) => c.kind === 'CUT' && c.step.off.filter((o) => o.kind === 'PIECE').length === 2);
    show({ index, tab: 'cut' });
    await step('cut');
    for (let i = 0; i < n; i += 1) press('ArrowRight');
    const card = screen.getByTestId('cut-card');
    expect(card).toHaveAttribute('data-two', 'true');
    const outs = screen.getAllByTestId('cut-out');
    expect(outs.map((e) => e.dataset.part).sort()).toEqual(['C1-01', 'C1-02']);
    for (const out of outs) {
      expect(out.textContent).toContain(`Iese ${out.dataset.part}`);
      expect(out.textContent).toContain('fără cant');
      expect(within(out).getByTestId('cut-goes')).toBeInTheDocument();
    }
    expect(card.textContent).not.toContain('Rămâne doar marginea');
  });

  it('pe desen, numarul taierii si masura incap mereu si nu acopera pe jumatate codul altei piese; piesa din maini il are la vedere', async () => {
    show({ index: cutProject(), tab: 'cut' });
    await step('cut');
    const num = (e: Element, name: string) => Number(e.getAttribute(name));
    type Box = { x: number; y: number; w: number; h: number };
    const touch = (a: Box, b: Box) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
    let hidden = 0;
    let steps = 0;
    for (; screen.getByTestId('player-next').getAttribute('aria-disabled') !== 'true'; steps += 1) {
      const svg = screen.getByTestId('cut-board').querySelector('svg')!;
      const [, , wide, high] = svg.getAttribute('viewBox')!.split(' ').map(Number);
      const covers: Box[] = [...svg.querySelectorAll<SVGElement>('.adm-pr-pl-no')].map((g) => {
        const [x, y] = g.style.transform.match(/-?[\d.]+/g)!.map(Number);
        const r = num(g.querySelector('circle')!, 'r');
        return { x: x - r, y: y - r, w: 2 * r, h: 2 * r };
      });
      for (const r of svg.querySelectorAll('.adm-pr-pl-measure rect')) covers.push({ x: num(r, 'x'), y: num(r, 'y'), w: num(r, 'width'), h: num(r, 'height') });
      for (const c of covers) expect(c.x >= 0 && c.y >= 0 && c.x + c.w <= wide && c.y + c.h <= high, `pasul ${steps}`).toBe(true);
      for (const piece of svg.querySelectorAll<SVGElement>('[data-piece]')) {
        const inHand = piece.dataset.state === 'held' || piece.dataset.state === 'out';
        const body = piece.querySelector('.adm-pr-pl-body')!;
        const roomy = num(body, 'width') > 64 && num(body, 'height') > 26;
        const text = piece.querySelector('text');
        if (!text) {
          if (roomy) hidden += 1;
          expect(inHand && roomy, `${piece.dataset.piece} la pasul ${steps}`).toBe(false);
          continue;
        }
        const [first] = text.querySelectorAll('tspan');
        for (const line of text.querySelectorAll('tspan')) expect(num(line, 'font-size')).toBeGreaterThanOrEqual(12);
        if (inHand) continue;
        const [across, down] = [first.textContent!.length * num(first, 'font-size') * 0.5, num(first, 'font-size') * 0.7];
        const [w, h] = text.getAttribute('transform') ? [down, across] : [across, down];
        const ink = { x: num(first, 'x') - w / 2, y: num(first, 'y') - h / 2, w, h };
        for (const c of covers) expect(touch(c, ink), `${piece.dataset.piece} la pasul ${steps}`).toBe(false);
      }
      fireEvent.click(screen.getByTestId('player-next'));
    }
    expect(steps).toBeGreaterThan(30);
    // proba are sens: la unii pasi chiar s-au ascuns coduri
    expect(hidden).toBeGreaterThan(0);
    // trece prin toate taieturile planului: pe un calculator ocupat dureaza
  }, 20_000);

  it('o placa intreaga, fara nicio taietura: se vede piesa ei; oprita, ramane doar motivul, fara cote si fara drum', () => {
    const sizes: [number, number, number][] = [[2800, 2070, 1], [700, 500, 2]];
    for (const stopped of [false, true]) {
      const index = cutProject(stopped ? [{ ...STOPPED, partId: 'C1-01' }] : [], { kerfMm: 4, marginMm: 0, minOffcutMm: 250 }, {}, sizes);
      const board = boardsOf(index).find((b) => !b.sheet.cuts.length)!;
      act(() => useQuotingWorkspace.getState().setProductionPlace({ step: { kind: 'cut', fingerprint: index.dto.fingerprint, material: board.materialId, sheet: board.sheet.index, n: 0 } }));
      const { unmount } = show({ index, tab: 'cut' });
      const card = screen.getByTestId('cut-card');
      expect(card).toHaveAttribute('data-kind', 'OPEN');
      if (stopped) {
        expect(screen.getByTestId('cut-open-waits').textContent).toContain('C1-01');
        expect(screen.queryByTestId('cut-out')).toBeNull();
        expect(card.textContent).not.toMatch(/Iese|Merge|2800/);
      } else {
        expect(card.textContent).toContain('Placa întreagă');
        expect(screen.getByTestId('cut-out')).toHaveAttribute('data-part', 'C1-01');
      }
      unmount();
    }
  });

  it('alt calcul: aceeasi placa de la inceput si un rand care spune sa se verifice placile taiate; locul ramane la iesire si la intoarcere', async () => {
    const index = cutProject();
    const { unmount } = show({ index, tab: 'cut' });
    await step('cut');
    press('ArrowRight', { shiftKey: true });
    press('ArrowRight');
    press('ArrowRight');
    const sheet = player().dataset.sheet;
    unmount();
    // iesirea din pagina si intoarcerea: tot acolo
    const again = show({ index, tab: 'cut' });
    expect(player().dataset.sheet).toBe(sheet);
    expect(at()).toBe(2);
    again.change({ index: cutProject([], undefined, { fingerprint: 'FFFF0000' }), tab: 'cut' });
    expect(player().dataset.sheet).toBe(sheet);
    expect(at()).toBe(0);
    expect(screen.getByTestId('player-changed').textContent).toContain('Planul s-a schimbat');
    await next();
    expect(screen.queryByTestId('player-changed')).toBeNull();
  });

  it('un loc cerut din alta parte a paginii (fluxul de lucru) deschide direct placa aceea', () => {
    const index = cutProject();
    const board = boardsOf(index)[1];
    act(() => useQuotingWorkspace.getState().setProductionPlace({ step: { kind: 'cut', fingerprint: index.dto.fingerprint, material: board.materialId, sheet: board.sheet.index, n: 0 } }));
    show({ index, tab: 'cut' });
    expect(player().dataset.sheet).toBe(String(board.sheet.index));
    expect(screen.getByTestId('player-next')).toHaveFocus();
  });

  it('de la o piesa a planului la taietura care o scoate', async () => {
    const index = cutProject();
    show({ index, tab: 'cut' });
    fireEvent.click(screen.getAllByTestId('cutting-sheet')[0].querySelector('g[data-part]') as Element);
    const id = screen.getByTestId('cutting-piece-info').dataset.part!;
    await userEvent.click(screen.getByTestId('cutting-show-cut'));
    expect(screen.getAllByTestId('cut-out').map((e) => e.dataset.part)).toContain(id);
  });

  it('„Arată singur” merge cate o taietura pe secunda si se opreste la o apasare sau la capatul placii', async () => {
    vi.useFakeTimers();
    const seconds = (n: number) => {
      for (let i = 0; i < n; i += 1) act(() => void vi.advanceTimersByTime(1000));
    };
    try {
      const index = cutProject();
      const cards = boardPlan(index, boardsOf(index)[0].sheet)!.cards.length;
      show({ index, tab: 'cut' });
      fireEvent.click(within(screen.getByTestId('cutting-view')).getByRole('radio', { name: 'Pe rând' }));
      fireEvent.click(screen.getByTestId('player-auto'));
      expect(screen.getByTestId('player-auto')).toHaveAttribute('aria-pressed', 'true');
      seconds(3);
      expect(at()).toBe(3);
      fireEvent.click(screen.getByTestId('player-next'));
      seconds(3);
      expect(at()).toBe(4);
      press('p');
      seconds(cards + 2);
      expect(at()).toBe(cards - 1);
      expect(screen.getByTestId('player-auto')).toHaveAttribute('aria-pressed', 'false');
    } finally {
      vi.useRealTimers();
    }
  });

  it('in engleza: nicio cheie si niciun cuvant romanesc', async () => {
    const index = cutProject([STOPPED]);
    show({ index, tab: 'cut' }, 'en');
    await userEvent.click(within(screen.getByTestId('cutting-view')).getByRole('radio', { name: 'One by one' }));
    const text: string[] = [];
    for (let i = 0; i < 40; i += 1) {
      text.push(document.body.textContent!);
      press('ArrowRight');
    }
    expect(text.join(' ')).not.toMatch(/Quoting\.|production\.|Tăi|Placa|piese|cant\b|Rămâne|Iese|spre/);
    expect(text.join(' ')).toContain('Do not cut C1-04 yet');
  });
});

describe('gaurirea pe rand', () => {
  const index = () => productionIndex(sampleProduction());
  const card = () => screen.getByTestId('drill-card');

  it('intai cum se pune placa, apoi cate o grupa de gauri, apoi intoarsa placii', async () => {
    show({ index: index(), tab: 'drill' });
    await step('drill');
    expect(screen.getByTestId('drill-player')).toHaveAttribute('data-part', 'C1-01');
    expect(card()).toHaveAttribute('data-kind', 'PLACE');
    expect(card().textContent).toContain('Pune placa pe masă');
    expect(screen.getByTestId('drill-lie').textContent).toMatch(/în sus/);
    expect(screen.getByTestId('drill-lie').textContent).toMatch(/spre tine/);
    const seen: string[] = [];
    for (let i = 0; i < 4; i += 1) {
      await next();
      seen.push(`${card().dataset.kind}${screen.queryByTestId('drill-bit')?.textContent ?? ''}`);
    }
    // doua grupe pe fata 1, intoarsa, o grupa pe fata 2
    expect(seen).toEqual(['HOLESØ5', 'HOLESØ5', 'PLACE', 'HOLESØ5']);
    expect(screen.getByTestId('player-next').textContent).toBe('Piesa următoare');
    await next();
    expect(screen.getByTestId('drill-player')).toHaveAttribute('data-part', 'C1-02');
    expect(card()).toHaveAttribute('data-kind', 'PLACE');
    // niciodata „scula următoare”
    expect(document.body.textContent).not.toMatch(/scul/i);
  });

  it('gaura din muchie: numele muchiei si partea unde sta acum pe masa, ca „STÂNGA” sa nu fie luata drept stanga omului', async () => {
    const dto = sampleProduction();
    // un fund cu excentricele pe fata de jos: pe masa sta intors, deci muchia lui dreapta e la stanga omului
    const part = dto.model.parts[0];
    const flat: production.PartFrame = { origin: [0, 0, 0], u: '+X', v: '+Z', n: '+Y' };
    const cam: production.HoleOp = { kind: 'HOLE', face: 'B', p: 60, q: 60, d: 15, depth: 12.5, purpose: 'OTHER' };
    const bolt: production.HoleOp = { kind: 'HOLE', face: 'W2', p: 60, q: 9, d: 8, depth: 34, purpose: 'OTHER' };
    Object.assign(part, { kind: 'BOTTOM', position: undefined, frames: [flat], ops: [cam, bolt] });
    const { unmount } = show({ index: productionIndex(dto), tab: 'drill' });
    // aceleasi cuvinte si in tabelul desenului intreg; deasupra lui, de la ce muchii pleaca X si Y
    expect(screen.getByTestId('hole-table').textContent).toContain('În muchia DREAPTA, la stânga ta');
    expect(screen.getByTestId('hole-from').textContent).toBe('Cotele se măsoară: X, de la muchia din DREAPTA; Y, de la muchia din SPATE; Z, de la fața de jos.');
    await step('drill');
    await next();
    await next();
    expect(screen.getByTestId('drill-where').textContent).toBe('În muchia DREAPTA, la stânga ta');
    expect(screen.getByTestId('drill-bit').textContent).toBe('Ø8');
    // cotele spun muchia de la care se masoara, cu numele pe care il scrie si desenul pe latura aceea
    const labels = () => [...screen.getByTestId('drill-at').querySelectorAll('dt')].map((e) => e.textContent);
    expect(labels()).toEqual(['Z, de la fața de jos', 'Y, de la muchia din SPATE']);
    expect(screen.getByTestId('drill-board').textContent).toContain('SPATE · spre tine');
    expect(screen.getByTestId('drill-at').querySelector('dd')!.textContent).toBe('9mijlocul grosimii');
    // si cine nu vede ecranul le afla: burghiul, de unde se masoara, cotele, apoi sfaturile
    expect(heard()).toBe('Pasul 3 din 3. B, Ø8, Adâncime 34 mm, În muchia DREAPTA, la stânga ta, o gaură. Z, de la fața de jos: 9, mijlocul grosimii. Y, de la muchia din SPATE: 60. Ține burghiul drept, altfel iese prin fața plăcii.');
    unmount();
    // doua exemplare asezate diferit in corp: muchia nu are un nume, ramane doar partea
    Object.assign(part, { frames: [flat, { ...flat, u: '-X', v: '-Z' }] });
    act(() => useQuotingWorkspace.setState({ productionPlace: { ...PRODUCTION_START } }));
    show({ index: productionIndex(dto), tab: 'drill' });
    expect(screen.getByTestId('hole-table').textContent).toContain('În muchia din stânga ta');
    expect(screen.getByTestId('hole-from').textContent).toBe('Cotele se măsoară: X, din stânga ta; Y, dinspre tine; Z, de la fața de jos.');
    await step('drill');
    await next();
    expect(labels()).toEqual(['Y, dinspre tine', 'X, din stânga ta']);
    expect(heard()).toContain(' Y, dinspre tine: 60. X, din stânga ta: 660.');
    await next();
    expect(labels()).toEqual(['Z, de la fața de jos', 'Y, dinspre tine']);
  });

  it('pe un telefon scund cuvantul din stanga desenului ramane intreg; cand e loc, sta la mijlocul placii', async () => {
    const size = { w: 332, h: 86 };
    vi.spyOn(Element.prototype, 'clientWidth', 'get').mockImplementation(() => size.w);
    vi.spyOn(Element.prototype, 'clientHeight', 'get').mockImplementation(() => size.h);
    const dto = sampleProduction();
    // vazut de dedesubt, fundul are muchia DREAPTA in stanga omului: cel mai lung cuvant
    Object.assign(dto.model.parts[0], { kind: 'BOTTOM', position: undefined, frames: [{ origin: [0, 0, 0], u: '+X', v: '+Z', n: '+Y' }], ops: [{ kind: 'HOLE', face: 'B', p: 60, q: 60, d: 15, depth: 12.5, purpose: 'OTHER' }] });
    const look = async () => {
      act(() => useQuotingWorkspace.setState({ productionPlace: { ...PRODUCTION_START } }));
      const { unmount } = show({ index: productionIndex(dto), tab: 'drill' });
      await step('drill');
      await next();
      const drawing = screen.getByTestId('drill-board');
      const word = [...drawing.querySelectorAll('.adm-pr-pl-edgeword')].find((e) => e.hasAttribute('transform'))!;
      const board = drawing.querySelector('.adm-pr-pl-board')!;
      // o litera mare are cam 0,7 din marimea scrisului
      const seen = { text: word.textContent, y: Number(word.getAttribute('y')), half: (word.textContent!.length * Number(word.getAttribute('font-size')) * 0.7) / 2, middle: Number(board.getAttribute('y')) + Number(board.getAttribute('height')) / 2 };
      unmount();
      return seen;
    };
    const low = await look();
    expect(low.text).toBe('DREAPTA');
    // mijlocul placii e prea aproape de marginea de sus ca sa incapa cuvantul in dreptul lui
    expect(low.middle).toBeLessThan(low.half);
    expect(low.y - low.half).toBeGreaterThanOrEqual(0);
    expect(low.y + low.half).toBeLessThanOrEqual(size.h);
    Object.assign(size, { w: 640, h: 420 });
    const high = await look();
    expect(high.y).toBeCloseTo(high.middle, 5);
  });

  const hole = (face: production.HoleOp['face'], q: number, d: number, depth: number, purpose: production.HolePurpose, through?: boolean): production.HoleOp => ({ kind: 'HOLE', face, p: 200, q, d, depth, purpose, ...(through ? { through } : {}) });
  const project = (countersinkMm?: number) => {
    const dto = sampleProduction();
    // C1-01 e laterala stanga, C1-02 perechea ei; boltul il au amandoua
    dto.model.parts[0].ops = [
      { ...hole('A', 9, 5, 10, 'CAM_BOLT_FACE'), p: 37 }, hole('A', 300, 5, 12, 'SHELF_PIN'), hole('A', 100, 35, 13, 'HINGE_CUP'),
      hole('A', 400, 7, 18, 'CONFIRMAT_FACE', true), hole('W1', 9, 5, 33, 'CONFIRMAT_EDGE'),
    ];
    if (countersinkMm) dto.rules = { ...dto.rules, hand: { countersinkMm } };
    return productionIndex(dto);
  };

  it('ce trebuie stiut la grupa: cata placa ramane, doar piesa asta, restul dedesubt, burghiul drept; tesirea doar cu regula firmei', async () => {
    const told = async (index: ProductionIndex, locale: 'ro' | 'en' = 'ro') => {
      act(() => useQuotingWorkspace.setState({ productionPlace: { ...PRODUCTION_START } }));
      const { unmount } = show({ index, tab: 'drill' }, locale);
      await userEvent.click(within(screen.getByTestId('drilling-view')).getAllByRole('radio')[1]);
      const seen: Record<string, string[]> = {};
      while (drillStepsOf(index, 'C1-01').length - 1 > Number(screen.getByTestId('drill-player').dataset.step)) {
        await next();
        const lines = within(screen.getByTestId('drill-card')).queryByTestId('drill-tell');
        const text = lines ? [...lines.children].map((e) => e.textContent!) : [];
        const bit = `${screen.getByTestId('drill-bit').textContent}${screen.queryByTestId('drill-where') ? ' muchie' : ''}`;
        (seen[bit] ??= []).push(text.join(' '));
        // si cel care nu vede ecranul le afla
        for (const line of text) expect(heard()).toContain(line);
      }
      unmount();
      return seen;
    };
    const only = 'DOAR pe piesa asta, nu și pe C1-02.';
    const plain = await told(project());
    expect(plain).toEqual({
      // boltul: nimic de spus, deci nicio lista goala
      Ø5: expect.arrayContaining(['', `${only} Rămân doar 6 mm: pune opritor.`]),
      Ø35: [`${only} Rămân doar 5 mm: pune opritor și încearcă pe un rest.`],
      Ø7: [`${only} Trece prin placă: pune un rest dedesubt.`],
      'Ø5 muchie': [`${only} Ține burghiul drept, altfel iese prin fața plăcii.`],
    });
    expect(plain.Ø5).toHaveLength(2);
    // regula firmei adauga doar propozitia ei, la gaura prin care trece surubul
    expect(await told(project(10))).toEqual({ ...plain, Ø7: [`${only} Teșește de mână la Ø10, pe fața de sus: acolo intră capul. Trece prin placă: pune un rest dedesubt.`] });
    const english = await told(project(10.5), 'en');
    expect(english.Ø7).toEqual(['ONLY in this part, not in C1-02. Countersink by hand to Ø10.5, on the upper face: the head goes in there. Goes right through: put scrap underneath.']);
    expect(english.Ø35).toEqual(['ONLY in this part, not in C1-02. Only 5 mm left: use a depth stop and try it on scrap.']);
  });

  it('sub tabelul gaurilor, aceleasi sfaturi: fiecare spus o data, cu semnele randurilor la care e valabil', async () => {
    const list = (index: ProductionIndex, locale: 'ro' | 'en' = 'ro') => {
      const { unmount } = show({ index, tab: 'drill' }, locale);
      const table = within(screen.getByTestId('hole-table'));
      const box = screen.queryByTestId('hole-notes');
      const lines = box ? [...box.children].map((e) => e.textContent!) : null;
      const marks = Object.fromEntries(production.holeTable(index.programsOf('C1-01')[0]).map((r) => [r.purpose, r.mark]));
      for (const mark of Object.values(marks)) expect(table.getByTestId(`hole-row-${mark}`)).toBeInTheDocument();
      unmount();
      return { lines, marks };
    };
    const { lines, marks } = list(project(10));
    const own = ['SHELF_PIN', 'HINGE_CUP', 'CONFIRMAT_FACE', 'CONFIRMAT_EDGE'].map((p) => marks[p]).sort();
    expect([...lines!].sort()).toEqual([
      `${own.join(', ')}: DOAR pe piesa asta, nu și pe C1-02.`,
      `${marks.SHELF_PIN}: Rămân doar 6 mm: pune opritor.`,
      `${marks.HINGE_CUP}: Rămân doar 5 mm: pune opritor și încearcă pe un rest.`,
      `${marks.CONFIRMAT_FACE}: Teșește de mână la Ø10, pe fața de sus: acolo intră capul.`,
      // felul cum tii masina: valabil peste tot, deci fara semne si la urma
      'Trece prin placă: pune un rest dedesubt.',
      'Ține burghiul drept, altfel iese prin fața plăcii.',
    ].sort());
    expect(lines!.slice(-2)).toEqual(['Trece prin placă: pune un rest dedesubt.', 'Ține burghiul drept, altfel iese prin fața plăcii.']);
    expect(list(project(), 'en').lines).toContain(`${marks.SHELF_PIN}: Only 6 mm left: use a depth stop.`);
    // nimic de spus: nicio lista goala
    const quiet = sampleProduction();
    quiet.model.parts[0].ops = [{ ...hole('A', 9, 5, 10, 'CAM_BOLT_FACE'), p: 37 }];
    expect(list(productionIndex(quiet)).lines).toBeNull();
  });

  it('cuvintele cardului sunt ale desenului, la fiecare gaura din proiectul mare: aceeasi grupa, aceleasi cote, aceleasi muchii', () => {
    const seen = { steps: 0, turned: 0, unnamed: 0 };
    for (const allHoles of [false, true]) {
      const model = sampleModel(allHoles);
      const big = productionIndex({ ...sampleProduction(), model, plan: { ...sampleProduction().plan, materials: [] } });
      for (const part of model.parts) {
        for (const s of drillStepsOf(big, part.id)) {
          const work = workOf(big, part, s);
          if (s.kind !== 'HOLES') {
            expect(work).toBeNull();
            continue;
          }
          expect(work).toMatchObject({ mark: s.row.mark, side: s.side, purpose: s.row.purpose, count: s.row.points.length, d: s.row.d, depth: s.row.depth, through: s.row.through, face: s.row.face, lines: holeLines(s.row) });
          for (const [locale, messages] of [['ro', ro], ['en', en]] as const) {
            const words = production.edgeWords(part, s.program, locale);
            const from = messages.Quoting.production.drill.from;
            // X pleaca din stanga desenului, Y din partea de jos: numele de pe card e cel scris acolo, sau niciunul
            for (const [side, word] of [[work!.left, words.LEFT], [work!.bottom, words.BOTTOM]] as const) {
              expect(side === null).toBe(word === undefined);
              if (side) expect(from[side]).toContain(`<b>${word}</b>`);
              else seen.unnamed += 1;
            }
          }
          seen.steps += 1;
          if (s.side === 2) seen.turned += 1;
        }
      }
    }
    // proba chiar le are pe toate: piese intoarse si piese ale caror exemplare stau diferit
    expect(seen.steps).toBeGreaterThan(400);
    expect(seen.turned).toBeGreaterThan(20);
    expect(seen.unnamed).toBeGreaterThan(0);
  });

  it('ce se aude e ce scrie pe desen, la fiecare grupa din proiectul mare: muchiile si toate cotele; peste 8 la rand, capetele si pasul', () => {
    const round = (v: number) => Math.round(v * 10) / 10;
    const seen = { lines: 0, long: 0 };
    for (const [locale, messages] of [['ro', ro], ['en', en]] as const) {
      const wrapper = ({ children }: { children: ReactNode }) => <NextIntlClientProvider locale={locale} messages={messages}>{children}</NextIntlClientProvider>;
      const { places, from } = renderHook(() => ({ places: useSpokenPlaces(), from: useMeasuredFrom() }), { wrapper }).result.current;
      const numbers = (text: string) => (text.match(/\d+([.,]\d+)?/g) ?? []).map((n) => Number(n.replace(',', '.')));
      const model = sampleModel(true);
      const big = productionIndex({ ...sampleProduction(), model, plan: { ...sampleProduction().plan, materials: [] } });
      for (const part of model.parts) {
        for (const s of drillStepsOf(big, part.id)) {
          const work = workOf(big, part, s);
          const said = places(work);
          expect(said).toHaveLength(work ? work.lines.length : 0);
          work?.lines.forEach((line, i) => {
            const common = `${from(line.axis, work)}: `, along = `. ${from(line.along, work)}: `;
            const cut = said[i].indexOf(along);
            expect([said[i].startsWith(common), cut > 0, said[i].endsWith('.')]).toEqual([true, true, true]);
            expect(numbers(said[i].slice(common.length, cut))).toEqual(line.at.map(round));
            const values = said[i].slice(cut + along.length, -1);
            seen.lines += 1;
            if (line.values.length <= 8) return expect(numbers(values)).toEqual(line.values.map(round));
            // un sir: de la ... pana la ..., cu pasul lui (sau cu cel spus o data, la urma); din el ies toate gaurile
            seen.long += 1;
            const runs = values.split('; ').map(numbers);
            const every = /fiecare șir|each run/.test(values) ? runs.pop()! : null;
            const all = runs.flatMap(([a, b, step = every?.[every.length - 1] ?? NaN]) => (b === undefined ? [a] : Array.from({ length: Math.round((b - a) / step) + 1 }, (_, k) => a + k * step)));
            expect(all).toHaveLength(line.values.length);
            all.forEach((v, k) => expect(Math.abs(v - line.values[k])).toBeLessThan(0.11));
          });
        }
      }
    }
    // proba chiar are si randuri lungi
    expect(seen.lines).toBeGreaterThan(400);
    expect(seen.long).toBeGreaterThan(0);
  });

  it('siruri lungi de gauri: fiecare sir cu capetele lui, pasul spus o data; randurile diferite raman tabel', async () => {
    const dto = sampleProduction();
    const part = dto.model.parts[0];
    const pin = (p: number, q: number): production.HoleOp => ({ kind: 'HOLE', face: 'A', p, q, d: 5, depth: 12, purpose: 'SHELF_PIN' });
    const starts = [300, 700, 1150, 1600];
    const five = (q: number, from: number[]) => from.flatMap((x) => [0, 1, 2, 3, 4].map((i) => pin(x + i * 32, q)));
    Object.assign(part, { L: 2000, W: 600, ops: [...five(69, starts), ...five(549, starts)] });
    const { unmount } = show({ index: productionIndex(dto), tab: 'drill' });
    await step('drill');
    await next();
    const list = screen.getByTestId('drill-at');
    expect(list.tagName).toBe('DL');
    expect(list).toHaveAttribute('data-long', 'true');
    const [across, along] = [...list.querySelectorAll('dd')].map((dd) => [...dd.querySelectorAll(':scope > span')].map((e) => e.textContent));
    expect(across).toEqual(['69', '549']);
    expect(along).toEqual(['300 … 428', '700 … 828', '1150 … 1278', '1600 … 1728']);
    expect(card().textContent).toContain('fiecare șir: 5 găuri, din 32 în 32 mm');
    expect(card().textContent).toContain('40 de găuri în total');
    expect(heard()).toContain(', 40 de găuri. Y, de la muchia din SPATE: 69, 549. X, de la muchia de JOS: 300 până la 428; 700 până la 828; 1150 până la 1278; 1600 până la 1728; fiecare șir: 5 găuri, din 32 în 32 mm.');
    unmount();
    // pe al doilea rand sunt alte gauri: fiecare cota comuna cu ale ei
    Object.assign(part, { ops: [pin(100, 69), pin(400, 69), pin(700, 69), pin(250, 549), pin(900, 549)] });
    act(() => useQuotingWorkspace.setState({ productionPlace: { ...PRODUCTION_START } }));
    show({ index: productionIndex(dto), tab: 'drill' });
    await step('drill');
    await next();
    const table = within(screen.getByRole('table'));
    expect(table.getAllByRole('rowheader').map((e) => e.textContent)).toEqual(['69', '549']);
    expect(table.getAllByRole('cell').map((e) => [...e.children].map((c) => c.textContent))).toEqual([['100', '400', '700'], ['250', '900']]);
    expect(heard()).toContain('Y, de la muchia din SPATE: 69. X, de la muchia de JOS: 100, 400, 700. Y, de la muchia din SPATE: 549. X, de la muchia de JOS: 250, 900.');
  });

  it('lista pasilor arata unde e omul si duce direct la un pas', async () => {
    show({ index: index(), tab: 'drill' });
    await step('drill');
    const list = () => within(screen.getByTestId('drill-steps')).getAllByRole('button');
    expect(list()).toHaveLength(5);
    expect(list()[0]).toHaveAttribute('aria-current', 'step');
    await userEvent.click(list()[2]);
    expect(card()).toHaveAttribute('data-kind', 'HOLES');
    expect(list().map((e) => e.getAttribute('aria-current'))).toEqual([null, null, 'step', null, null]);
    // sagetile merg si de aici
    press('ArrowRight');
    expect(card().textContent).toContain('Întoarce placa');
  });

  it('pe tableta, unde lista face loc desenului, piesa se alege din titlu, in ordinea listei', async () => {
    vi.stubGlobal('matchMedia', (query: string) => ({ matches: query.includes('min-width: 1024px'), media: query, addEventListener: () => {}, removeEventListener: () => {} }));
    show({ index: index(), tab: 'drill' });
    await step('drill');
    const pick = screen.getByTestId('drill-pick') as HTMLSelectElement;
    const rows = screen.getAllByTestId('drilling-row').map((e) => e.dataset.part);
    expect([...pick.options].map((o) => o.value)).toEqual(rows);
    expect(pick.value).toBe('C1-01');
    await userEvent.selectOptions(pick, 'C1-04');
    expect(screen.getByTestId('drill-player')).toHaveAttribute('data-part', 'C1-04');
    expect(card()).toHaveAttribute('data-kind', 'PLACE');
  });

  it('cand pagina nu mai are o piesa aleasa (Esc), playerul nu sare la alta placa', async () => {
    show({ index: index(), tab: 'drill' });
    await userEvent.click(within(screen.getByTestId('drilling-list')).getByRole('button', { name: 'C1-04' }));
    await step('drill');
    await next();
    fireEvent.click(screen.getByTestId('esc-piesa'));
    expect(screen.getByTestId('drill-player')).toHaveAttribute('data-part', 'C1-04');
    expect(card()).toHaveAttribute('data-kind', 'HOLES');
  });

  it('piesa cu eroare nu are niciun pas: doar motivul, fara burghiu si fara cote', async () => {
    show({ index: index(), tab: 'drill' });
    await userEvent.click(within(screen.getByTestId('drilling-list')).getByRole('button', { name: 'C2-02' }));
    await step('drill');
    expect(card()).toHaveAttribute('data-kind', 'STOP');
    expect(card().textContent).toContain('Nu găuri încă C2-02');
    expect(card().textContent).toContain('iese din placa');
    expect(screen.queryByTestId('drill-bit')).toBeNull();
    expect(screen.queryByTestId('drill-board')).toBeNull();
  });

  it('piesa care se taie la alta cota decat in plan, la firma cu regulile ei: fara desen, fara gauri si fara pasi, cu motivul la vedere', async () => {
    const other = (dto: production.ProductionDto) => {
      const cabinet = dto.model.cabinets[1];
      dto.model.issues.push({ code: 'RUNNER_OTHER_BOX', severity: 'WARN', cabinetId: cabinet.id, cabinetNo: cabinet.no, message: 'Glisiera cere altă cutie.' });
      const part = dto.model.parts.find((p) => p.cabinetId === cabinet.id && p.ops.length)!;
      part.kind = 'BOX_FRONT';
      return { index: productionIndex(dto), id: part.id };
    };
    const own = other(ownProduction());
    show({ index: own.index, tab: 'drill' });
    const row = document.querySelector(`[data-testid="drilling-row"][data-part="${own.id}"]`) as HTMLElement;
    expect(row).toHaveTextContent('Piesa are avertizări');
    await userEvent.click(within(row).getByTestId('drilling-open'));
    const detail = screen.getByTestId('part-detail');
    expect(detail.dataset.part).toBe(own.id);
    expect(within(detail).getByTestId('part-issues')).toHaveTextContent('Cutia pe glisiere ascunse');
    expect(within(detail).getByTestId('part-no-program')).toHaveTextContent('Nu are încă desen de găurit: se taie la altă cotă decât în plan.');
    expect([detail.querySelector('svg[role="img"]'), within(detail).queryByTestId('hole-table')]).toEqual([null, null]);
    await step('drill');
    expect(screen.getByTestId('drill-card')).toHaveAttribute('data-kind', 'STOP');
    expect(screen.getByTestId('drill-card')).toHaveTextContent(`Nu găuri încă ${own.id}`);
    // fara regulile firmei, piesa isi pastreaza pasii si desenul, ca pana acum
    cleanup();
    const old = other(sampleProduction());
    show({ index: old.index, tab: 'drill' });
    await userEvent.click(within(document.querySelector(`[data-testid="drilling-row"][data-part="${old.id}"]`) as HTMLElement).getByTestId('drilling-open'));
    expect(screen.getByTestId('drill-card')).toHaveAttribute('data-kind', 'PLACE');
    await userEvent.click(within(screen.getByTestId('drilling-view')).getByRole('radio', { name: 'Tot desenul' }));
    expect(within(screen.getByTestId('part-detail')).getByTestId('hole-table')).toBeInTheDocument();
  });

  it('piesa cu alta cota si fara gauri: scrie ce e de facut, nu ca „se taie și se cantuiește”, si nu arata cota din plan', async () => {
    const dto = ownProduction(), cabinet = dto.model.cabinets[1], part = dto.model.parts.find((p) => p.cabinetId === cabinet.id && p.ops.length)!;
    dto.model.issues.push({ code: 'RUNNER_OTHER_BOX', severity: 'WARN', cabinetId: cabinet.id, cabinetNo: cabinet.no, message: 'Glisiera cere altă cutie.' });
    Object.assign(part, { kind: 'BOX_FRONT', ops: [] });
    show({ index: productionIndex(dto), tab: 'drill' });
    await userEvent.click(screen.getByTestId('drilling-only-holes'));
    await userEvent.click(within(document.querySelector(`[data-testid="drilling-row"][data-part="${part.id}"]`) as HTMLElement).getByTestId('drilling-open'));
    const detail = screen.getByTestId('part-detail');
    expect(within(detail).getByTestId('part-issues')).toHaveTextContent('Cutia pe glisiere ascunse');
    expect([within(detail).queryByTestId('part-no-program'), detail.querySelector('svg[role="img"]')]).toEqual([null, null]);
    await step('drill');
    expect(card()).toHaveTextContent('Nu tăia piesa ca în plan');
    expect(card()).toHaveTextContent('Cutia pe glisiere ascunse');
    // daca piesa e si oprita, cardul spune sa nu se taie deloc, ca ecranul piesei, nu ca se taie altfel
    cleanup();
    dto.model.issues.push({ code: 'HOLE_OUTSIDE', severity: 'ERROR', cabinetId: cabinet.id, cabinetNo: cabinet.no, partId: part.id, params: { d: 5, board: 'Laterală' }, message: 'O gaură iese din placă.' });
    show({ index: productionIndex(dto), tab: 'drill' });
    await userEvent.click(screen.getByTestId('drilling-only-holes'));
    await userEvent.click(within(document.querySelector(`[data-testid="drilling-row"][data-part="${part.id}"]`) as HTMLElement).getByTestId('drilling-open'));
    await step('drill');
    expect(card()).toHaveTextContent('Nu tăia încă piesa asta');
    expect(card()).not.toHaveTextContent('Nu tăia piesa ca în plan');
  });

  it('pe telefon: lista, piesa, inapoi; vederea aleasa ramane la piesa urmatoare', async () => {
    show({ index: index(), tab: 'drill', narrow: true });
    await step('drill');
    await userEvent.click(screen.getByRole('button', { name: 'C1-02' }));
    expect(screen.getByTestId('drill-player')).toHaveAttribute('data-part', 'C1-02');
    await userEvent.click(screen.getByTestId('drilling-back'));
    expect(screen.getByTestId('drilling-list')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'C1-04' }));
    expect(screen.getByTestId('drill-player')).toHaveAttribute('data-part', 'C1-04');
    await userEvent.click(screen.getByTestId('player-whole'));
    expect(screen.getByTestId('hole-table')).toBeInTheDocument();
  });

  it('cautarea intelege codul scris pe scurt si cuvintele', async () => {
    show({ index: index(), tab: 'drill' });
    const list = () => screen.getAllByTestId('drilling-row').map((e) => e.dataset.part);
    await userEvent.type(screen.getByTestId('drilling-search'), '1-4');
    expect(list()).toEqual(['C1-04']);
    await userEvent.clear(screen.getByTestId('drilling-search'));
    await userEvent.type(screen.getByTestId('drilling-search'), 'usa');
    expect(list()).toEqual(['C1-04']);
    await userEvent.clear(screen.getByTestId('drilling-search'));
    await userEvent.type(screen.getByTestId('drilling-search'), 'C9-99');
    await userEvent.click(within(screen.getByTestId('drilling-none')).getByRole('button', { name: 'Scoate filtrele' }));
    expect(list().length).toBeGreaterThan(1);
  });
});

describe('modul la masina', () => {
  const open = async (index: ProductionIndex, tab: Tab = 'cut') => {
    show({ index, tab });
    await step(tab);
    await userEvent.click(screen.getByTestId('player-machine'));
    return screen.getByTestId('machine-mode');
  };

  it('peste toata pagina, cu focusul pe „Înainte”; Esc iese doar din el, iar playerul ramane la acelasi pas', async () => {
    const outside = vi.fn();
    window.addEventListener('keydown', outside);
    try {
      const root = await open(cutProject());
      expect(root).toHaveAttribute('role', 'dialog');
      expect(root).toHaveAttribute('data-full', 'page');
      expect(screen.getByTestId('player-next')).toHaveFocus();
      press('ArrowRight');
      press('ArrowRight');
      outside.mockClear();
      press('Escape');
      expect(screen.queryByTestId('machine-mode')).toBeNull();
      // Esc nu ajunge la pagina (care ar inchide piesa aleasa sau toata „Producție”)
      expect(outside).not.toHaveBeenCalled();
      expect(at()).toBe(2);
      expect(screen.getByTestId('player-next')).toHaveFocus();
    } finally {
      window.removeEventListener('keydown', outside);
    }
  });

  it.each(['cut', 'drill'] as const)('tableta intoarsa in maini (%s): modul ramane deschis, la acelasi pas; dupa iesire, playerul e tot acolo', async (tab) => {
    const index = tab === 'cut' ? cutProject() : productionIndex(sampleProduction());
    const { change } = show({ index, tab });
    await step(tab);
    await userEvent.click(screen.getByTestId('player-machine'));
    await next();
    const root = screen.getByTestId('machine-mode');
    const count = root.querySelector('.adm-pr-pl-mcount')!.textContent;
    expect(count).toMatch(/2 din/);
    for (const narrow of [true, false, true]) {
      change({ index, tab, narrow });
      // acelasi element: altfel tableta ar iesi din ecranul intreg si s-ar stinge
      expect(screen.getByTestId('machine-mode')).toBe(root);
      expect(root.querySelector('.adm-pr-pl-mcount')!.textContent).toBe(count);
    }
    await userEvent.click(screen.getByTestId('machine-exit'));
    expect(screen.queryByTestId('machine-mode')).toBeNull();
    expect(screen.getByTestId(tab === 'cut' ? 'cut-player' : 'drill-player')).toBeInTheDocument();
  });

  it('la gaurire, modul la masina deschis pe fata a doua nu intoarce piesa la prima: „Tot desenul” arata fata a doua', async () => {
    const index = productionIndex(sampleProduction());
    const two = index.dto.model.parts.find((p) => p.ops.length > 0 && drillStepsOf(index, p.id).some((s) => s.side === 2))!;
    show({ index, tab: 'drill' });
    await userEvent.click(within(screen.getByTestId('drilling-list')).getByText(two.id));
    await step('drill');
    for (let n = drillStepsOf(index, two.id).findIndex((s) => s.side === 2); n > 0; n--) await next();
    await userEvent.click(screen.getByTestId('player-machine'));
    await userEvent.click(screen.getByTestId('machine-exit'));
    await userEvent.click(within(screen.getByTestId('drilling-view')).getByRole('radio', { name: 'Tot desenul' }));
    expect(within(screen.getByTestId('part-detail')).getByRole('radio', { name: 'Fața 2' })).toBeChecked();
  });

  it('la gaurire, si fara modul la masina: „Pe rând” ales pe ecran lat ramane pe piesa lui cand tableta sta in picioare', async () => {
    const index = productionIndex(sampleProduction());
    const { change } = show({ index, tab: 'drill' });
    await step('drill');
    const part = screen.getByTestId('drill-player').dataset.part;
    change({ index, tab: 'drill', narrow: true });
    expect(screen.getByTestId('drill-player')).toHaveAttribute('data-part', part);
    await userEvent.click(screen.getByTestId('drilling-back'));
    expect(screen.getByTestId('drilling-list')).toBeInTheDocument();
  });

  it('un cod scanat duce la taietura care scoate piesa; Enter-ul cititorului nu apasa „Înainte”', async () => {
    const index = cutProject();
    await open(index);
    const enter = scan('C1-05');
    expect(enter.defaultPrevented).toBe(true);
    expect(screen.getAllByTestId('cut-out').map((e) => e.dataset.part)).toContain('C1-05');
    const here = at();
    scan('C9-99');
    expect(screen.getByTestId('machine-unknown').textContent).toBe('Cod necunoscut în acest calcul: C9-99');
    expect(at()).toBe(here);
    // un cod bun sterge mesajul
    scan('C1-05');
    expect(screen.getByTestId('machine-unknown').textContent).toBe('');
  });

  it('cititorul: si un cod venit incet se citeste; doua apasari de Space sau un Enter singur raman ale butonului', () => {
    const got: string[] = [];
    const read = createCodeReader((text) => got.push(text));
    const type = (keys: string[], gap: number, from: number) => keys.map((k, i) => read(k, from + i * gap));
    type([...'C15-07', 'Enter'], 300, 0);
    // Shift intre litere nu rupe codul
    type(['Shift', 'C', '1', '-', '2', 'Enter'], 5, 10_000);
    expect(got).toEqual(['C15-07', 'C1-2']);
    // prea scurt, sau dupa o pauza lunga: nu e un cod, deci tasta face ce face de obicei
    expect(type([' ', ' ', 'Enter'], 90, 20_000)).toEqual([false, false, false]);
    expect(type(['C', '1', '-', '2'], 5, 30_000).at(-1)).toBe(true);
    expect(read('Enter', 40_000)).toBe(false);
    expect(got).toHaveLength(2);
  });

  it('literele raman ale cititorului: „p” nu porneste nimic, „f” si „?” nu deschid nimic', async () => {
    await open(cutProject());
    for (const key of ['p', 'f', '?']) press(key);
    expect(screen.queryByTestId('player-keys')).toBeNull();
    expect(screen.queryByTestId('player-auto')).toBeNull();
    expect(at()).toBe(0);
  });

  it('la gaurire, codul de pe a doua eticheta duce la intoarsa placii', async () => {
    await open(productionIndex(sampleProduction()), 'drill');
    scan('C1-02');
    expect(screen.getByTestId('drill-player')).toHaveAttribute('data-part', 'C1-02');
    scan('C1-01_2');
    expect(screen.getByTestId('drill-player')).toHaveAttribute('data-part', 'C1-01');
    expect(screen.getByTestId('drill-card')).toHaveAttribute('data-kind', 'PLACE');
    expect(screen.getByTestId('drill-card').textContent).toContain('Întoarce placa');
  });

  it('ecranul ramane aprins si se cere iar cand omul se intoarce; refuzat, pagina o spune', async () => {
    const release = vi.fn(async () => undefined);
    const request = vi.fn(async (): Promise<unknown> => ({ release }));
    Object.defineProperty(navigator, 'wakeLock', { configurable: true, value: { request } });
    try {
      await open(cutProject());
      expect(request).toHaveBeenCalledTimes(1);
      expect(screen.queryByTestId('machine-awake')).toBeNull();
      await act(async () => void document.dispatchEvent(new Event('visibilitychange')));
      expect(request).toHaveBeenCalledTimes(2);
      request.mockRejectedValueOnce(new Error('refuzat'));
      await act(async () => void document.dispatchEvent(new Event('visibilitychange')));
      expect((await screen.findByTestId('machine-awake')).textContent).toContain('Ecranul se poate stinge');
      await userEvent.click(screen.getByTestId('machine-exit'));
      expect(release).toHaveBeenCalled();
    } finally {
      Reflect.deleteProperty(navigator, 'wakeLock');
    }
  });

  it('o piesa oprita ramane oprita si aici', async () => {
    const index = cutProject([STOPPED]);
    await open(index);
    scan('C1-04');
    expect(screen.getByTestId('cut-card')).toHaveAttribute('data-kind', 'STOP');
    expect(screen.queryByTestId('cut-measure')).toBeNull();
    expect(screen.queryByTestId('cut-board-measure')).toBeNull();
  });
});
