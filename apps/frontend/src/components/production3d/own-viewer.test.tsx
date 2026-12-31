import { production } from '@marketplace/pricing';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { lazy, Suspense, type ComponentType } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import en from '../../messages/en.json';
import ro from '../../messages/ro.json';
import { ownProduction } from '@/lib/quoting/own-production-fixture';
import { ownSample, type OwnUnit } from './own-sample';
import { sampleModel } from './sample-model';
import type { ViewerCanvasProps } from './viewer-canvas';

/* docs/23 §11 — vizualizatorul la corpul facut dupa regulile firmei: legenda si montajul vorbesc cu cuvintele ei. Scena WebGL e inlocuita. */
vi.mock('./viewer-canvas', () => ({ default: (_: ViewerCanvasProps) => <div data-testid="fake-canvas" /> }));
vi.mock('next/dynamic', () => ({ default: (load: () => Promise<{ default: ComponentType<object> }>) => { const Loaded = lazy(load); return (props: object) => <Suspense fallback={<div data-testid="se-incarca" />}><Loaded {...props} /></Suspense>; } }));

const width = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'clientWidth');
beforeEach(() => {
  HTMLCanvasElement.prototype.getContext = vi.fn(() => ({})) as never;
  Object.defineProperty(HTMLElement.prototype, 'clientWidth', { configurable: true, get: () => 1100 });
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); if (width) Object.defineProperty(HTMLElement.prototype, 'clientWidth', width); });

type Source = Pick<production.ProductionResult, 'model'> & Partial<Pick<production.ProductionResult, 'rules' | 'construction'>>;
async function open({ model, rules, construction }: Source, locale: 'ro' | 'en' = 'ro', no = model.cabinets[0].no) {
  const { CabinetViewer } = await import('./cabinet-viewer');
  render(
    <NextIntlClientProvider locale={locale} messages={locale === 'ro' ? ro : en} timeZone="Europe/Bucharest">
      <CabinetViewer model={model} cabinetId={model.cabinets.find((c) => c.no === no)!.id} rules={rules} construction={construction} selectedPartId={null} onSelectPart={() => {}} />
    </NextIntlClientProvider>,
  );
  await waitFor(() => expect(screen.queryByTestId('se-incarca')).toBeNull(), { timeout: 30_000 });
}
const legend = (): string[] => {
  fireEvent.click(screen.getByTestId('production3d-mode-MACHINING'));
  return [...within(screen.getByTestId('production3d-legend')).getAllByRole('button')].map((b) => b.querySelector('b')?.textContent ?? '').filter(Boolean);
};
/* textul fiecarui pas, asa cum scrie in bara */
const steps = (): string[] => {
  fireEvent.click(screen.getByTestId('production3d-steps'));
  return [...screen.getByTestId('production3d-steps-bar').querySelectorAll('.p3-steps-text > div')].map((x) => x.textContent ?? '');
};
const said = async (kind: OwnUnit, locale: 'ro' | 'en') => { await open(ownSample(kind), locale); const words = { legend: legend(), steps: steps() }; cleanup(); return words; };
const both = async (kind: OwnUnit) => ({ ro: await said(kind, 'ro'), en: await said(kind, 'en') });

describe('corpul firmei in vizualizator', { timeout: 60_000 }, () => {
  it('surubul carcasei e eurosurubul 7 × 50 in romana si „confirmat screw” in engleza, in legenda si la montaj', async () => {
    const words = await both('base');
    expect(words.ro.legend).toContain('Euroșurub 7 × 50');
    expect(words.en.legend).toContain('7 × 50 confirmat screw');
    expect(words.ro.steps.join(' ')).toContain('6 euroșuruburi 7 × 50');
    expect(words.en.steps.join(' ')).toContain('6 confirmat screws 7 × 50');
    expect([...words.ro.legend, ...words.ro.steps].join(' ')).not.toMatch(/confirmat|adeziv/i);
    expect([...words.en.legend, ...words.en.steps].join(' ')).not.toMatch(/euro ?screw|glue/i);
  });
  it('lateralele pe fund, clipsurile plintei si spatele din 100 in 100, cu cotele corpului', async () => {
    const { ro: r, en: e } = await both('base');
    const text = r.steps.join(' '), english = e.steps.join(' ');
    for (const x of ['din 100 în 100 mm', 'Reglează toate picioarele la 120 mm.', '70 mm']) expect(text).toContain(x);
    for (const x of ['every 100 mm', 'Set all the legs to 120 mm.', '70 mm']) expect(english).toContain(x);
    expect(text + english).not.toMatch(/\{|undefined|NaN/);
  });
  it('prinderea demontabila, Rafix, glisierele ascunse si coloana fara spate la aparat sunt spuse', async () => {
    const seen = await both('seen'), wardrobe = await both('wardrobe'), chest = await both('chest'), column = await both('column');
    expect(seen.ro.legend).toEqual(expect.arrayContaining(['Prindere cu carcasă Ø25', 'Semn de poziție']));
    expect(seen.ro.steps.join(' ')).toContain('4 prinderi cu carcasă Ø25');
    expect(wardrobe.ro.legend).toContain('Prindere Rafix');
    expect(wardrobe.en.steps.join(' ')).toContain('6 Rafix fittings');
    expect([chest.ro.legend.includes('Glisieră ascunsă'), chest.en.legend.includes('Hidden runner')]).toEqual([true, true]);
    expect([chest.ro.steps[0].includes('3 perechi de glisiere ascunse'), chest.en.steps[0].includes('3 pairs of hidden runners')]).toEqual([true, true]);
    expect(column.ro.steps.join(' ')).toContain((ro as { Production3d: { steps: { notes: { BACK_NICHE: string } } } }).Production3d.steps.notes.BACK_NICHE);
  });
  it('plinta din profil la metru: lungimea si retragerea ei se spun la pasul cu picioarele, in ambele limbi', async () => {
    const free = { tip: 'buc_baza', latime: 600, inaltime: 750, adancime: 530, usi: 1, polite: 1, sertare: 0, palId: 'alb', palFrontId: 'alb', optiuni: { soclu: 'plinta', subBlat: true, lateralaVazutaDr: true } };
    const text = async (from: string, locale: 'ro' | 'en') => { await open(ownProduction({ construction: { plinth: { kitchen: from } } }, {}, [free]), locale); const said = steps().join(' '); cleanup(); return said; };
    const [r, e] = [await text('PVC', 'ro'), await text('PVC', 'en')];
    expect(r).toContain('Pune picioarele și plinta');
    expect(r).toContain('Plinta e profil la metru, 600 mm la corpul acesta: după ce corpul stă drept, se prinde cu clipsuri de picioarele din față, la 70 mm în spatele feței fundului.');
    expect(r).toContain('La fiecare capăt liber, o bucată de 482 mm din același profil merge din spatele celei din față până la perete.');
    expect(e).toContain('The plinth is a profile sold by the metre, 600 mm for this cabinet: once the cabinet stands straight, clip it to the front legs, 70 mm behind the front of the bottom.');
    expect(e).toContain('At each free end, a 482 mm piece of the same profile runs from behind the front one to the wall.');
    expect(await text('BODY', 'ro')).not.toContain('profil');
  });
  it('la corpul dinainte cuvintele raman cele vechi', async () => {
    const model = sampleModel(true), screwed = model.cabinets.find((c) => c.hardware.some((h) => h.kind === 'CONFIRMAT') && c.hardware.some((h) => h.kind === 'RUNNER'))!;
    await open({ model }, 'ro', screwed.no);
    const words = [...legend(), ...steps()].join(' ');
    expect(words).toContain('Confirmat');
    expect(words).toContain('Glisieră');
    expect(words).not.toMatch(/euroșurub|ascuns|demontabil|Rafix/i);
  });
});
