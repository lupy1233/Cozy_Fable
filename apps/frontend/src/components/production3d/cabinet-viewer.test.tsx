import { production } from '@marketplace/pricing';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createTranslator, NextIntlClientProvider } from 'next-intl';
import type { ComponentType } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import en from '../../messages/en.json';
import ro from '../../messages/ro.json';
import { sampleModel } from './sample-model';
import type { CabinetViewerProps } from './cabinet-viewer';
import type { ViewerCanvasProps } from './viewer-canvas';

/* Productie — comenzile vizualizatorului. Scena WebGL e inlocuita: aici se verifica ce ii cer butoanele; desenul se verifica in browser. */

const canvas = vi.hoisted(() => ({ last: null as unknown, mounts: 0, crash: false }));
vi.mock('./viewer-canvas', async () => {
  const { useEffect } = await import('react');
  return {
    default: function FakeCanvas(props: ViewerCanvasProps) {
      if (canvas.crash) throw new Error('placa video');
      canvas.last = props;
      useEffect(() => { canvas.mounts += 1; }, []);
      return <div data-testid="fake-canvas" />;
    },
  };
});
vi.mock('next/dynamic', async () => {
  const { lazy, Suspense } = await import('react');
  return { default: (load: () => Promise<{ default: ComponentType<object> }>) => { const Loaded = lazy(load); return (props: object) => <Suspense fallback={<div data-testid="se-incarca" />}><Loaded {...props} /></Suspense>; } };
});
const scene = () => canvas.last as ViewerCanvasProps;

const model = sampleModel();
const cabinet = (no: string) => model.cabinets.find((c) => c.no === no)!;
const width = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'clientWidth');
let webgl: unknown = {};

type Extra = Pick<CabinetViewerProps, 'rules' | 'startStep' | 'onStepsClose' | 'stepMemory'>;
async function open(o: { no?: string; locale?: 'ro' | 'en'; selected?: string | null; boxWidth?: number; extra?: Extra } = {}) {
  const { CabinetViewer } = await import('./cabinet-viewer');
  Object.defineProperty(HTMLElement.prototype, 'clientWidth', { configurable: true, get: () => o.boxWidth ?? 1100 });
  const onSelectPart = vi.fn(), locale = o.locale ?? 'ro';
  const node = (selected: string | null, id = o.no ? cabinet(o.no).id : cabinet('C12').id, m = model, extra = o.extra) => (
    <NextIntlClientProvider locale={locale} messages={locale === 'ro' ? ro : en} timeZone="Europe/Bucharest">
      <CabinetViewer model={m} cabinetId={id} selectedPartId={selected} onSelectPart={onSelectPart} {...extra} />
    </NextIntlClientProvider>
  );
  const view = render(node(o.selected ?? null));
  await waitFor(() => expect(screen.queryByTestId('se-incarca')).toBeNull(), { timeout: 30_000 });
  return { onSelectPart, show: (selected: string | null, id?: string, m?: typeof model, extra?: Extra) => view.rerender(node(selected, id, m, extra)) };
}

beforeEach(() => { webgl = {}; HTMLCanvasElement.prototype.getContext = vi.fn(() => webgl) as never; });
afterEach(() => { canvas.crash = false; vi.restoreAllMocks(); if (width) Object.defineProperty(HTMLElement.prototype, 'clientWidth', width); });

describe('CabinetViewer', { timeout: 40_000 }, () => {
  it('modurile de culoare: „Prelucrări” arata legenda, iar randurile ei sting grupele', async () => {
    await open();
    expect(screen.getByRole('button', { name: 'Material' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.queryByTestId('production3d-legend')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Prelucrări' }));
    expect(scene().look.mode).toBe('MACHINING');
    const legend = screen.getByTestId('production3d-legend'), cam = within(legend).getByRole('button', { name: /Excentric și bolț/ });
    expect(cam).toHaveTextContent('24 de găuri · 8 piese');
    expect(within(legend).getByRole('button', { name: /Mâner/ })).toHaveTextContent('loc orientativ');
    fireEvent.click(cam);
    expect(cam).toHaveAttribute('aria-pressed', 'false');
    expect([...scene().look.hidden]).toEqual(['CAM']);
    fireEvent.click(within(legend).getByRole('button', { name: 'Arată tot' }));
    expect(scene().look.hidden.size).toBe(0);
  });

  it('ecran complet: pe tableta tinuta in picioare, in pagina, altfel meniurile raman in afara imaginii; pe laptop, al browserului', async () => {
    let narrow = true;
    const native = vi.fn(async () => undefined), proto = HTMLElement.prototype as { requestFullscreen?: unknown }, was = proto.requestFullscreen;
    proto.requestFullscreen = native;
    vi.spyOn(window, 'matchMedia').mockImplementation((query) => ({ matches: narrow && query.startsWith('(max-width'), media: query, addEventListener: () => undefined, removeEventListener: () => undefined }) as never);
    try {
      await open({ boxWidth: 780 });
      expect(screen.getByTestId('production3d-more')).toBeInTheDocument();
      fireEvent.click(screen.getByRole('button', { name: ro.Production3d.fullscreen }));
      await waitFor(() => expect(screen.getByTestId('production3d')).toHaveAttribute('data-full', 'page'));
      expect(native).not.toHaveBeenCalled();
      cleanup();
      narrow = false;
      await open({ boxWidth: 780 });
      fireEvent.click(screen.getByRole('button', { name: ro.Production3d.fullscreen }));
      expect(native).toHaveBeenCalledTimes(1);
      expect(screen.getByTestId('production3d')).not.toHaveAttribute('data-full');
    } finally { proto.requestFullscreen = was; }
  });

  it('deschide tot / închide tot, o singura usa la doua apasari, desfacerea', async () => {
    await open({ no: 'C2' });
    expect(scene().open.every((x) => x === 0)).toBe(true);
    act(() => scene().onToggleMotion(1));
    expect(scene().open).toEqual([0, 1]);
    fireEvent.click(screen.getByRole('button', { name: 'Închide tot' }));
    expect(scene().open).toEqual([0, 0]);
    fireEvent.click(screen.getByRole('button', { name: 'Deschide tot' }));
    expect(scene().open.every((x) => x > 0)).toBe(true);
    fireEvent.change(screen.getByRole('slider', { name: /Desfacere/ }), { target: { value: '40' } });
    expect(scene().explode).toBe(0.4);
    expect(screen.getByText('40 %')).toBeInTheDocument();
  });

  it('alegerea: apasarea trimite piesa, „Izolează” merge doar cu o piesa aleasa, eticheta de sub cursor are marimea', async () => {
    const { onSelectPart, show } = await open();
    expect(screen.getByRole('button', { name: 'Izolează' })).toBeDisabled();
    act(() => scene().onSelect('C12-01'));
    expect(onSelectPart).toHaveBeenCalledWith('C12-01');
    show('C12-01');
    fireEvent.click(screen.getByRole('button', { name: 'Izolează' }));
    expect(scene().look).toMatchObject({ selectedPartId: 'C12-01', isolate: true });
    /* piesa altui corp nu e aleasa aici */
    show('C2-01');
    expect(scene().look).toMatchObject({ selectedPartId: null, isolate: false });
    act(() => scene().onHover({ partId: 'C12-01', x: 40, y: 40 }));
    const part = model.parts.find((p) => p.id === 'C12-01')!;
    expect(screen.getByTestId('production3d-tooltip')).toHaveTextContent(`C12-01 · ${part.name}`);
    expect(screen.getByTestId('production3d-tooltip')).toHaveTextContent(`${part.length} × ${part.width} × ${part.thickness} mm`);
  });

  it('tasta R reincadreaza, dar nu cand se scrie intr-un camp; vederile si sectiunea', async () => {
    await open();
    const start = scene().view.nonce;
    fireEvent.keyDown(window, { key: 'r' });
    expect(scene().view).toEqual({ preset: 'corner', nonce: start + 1 });
    const input = document.body.appendChild(document.createElement('input'));
    fireEvent.keyDown(input, { key: 'r' });
    input.remove();
    expect(scene().view.nonce).toBe(start + 1);
    fireEvent.click(screen.getByRole('button', { name: 'Spate' }));
    expect(scene().view).toEqual({ preset: 'back', nonce: start + 2 });
    fireEvent.click(screen.getByRole('button', { name: 'Interior' }));
    expect(scene().open.some((x) => x > 0)).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Secțiune' }));
    expect(scene().section).toEqual({ axis: 'X', at: 0.5 });
    fireEvent.click(screen.getByRole('button', { name: 'Pe adâncime' }));
    fireEvent.change(screen.getByRole('slider', { name: 'Locul tăieturii' }), { target: { value: '25' } });
    expect(scene().section).toEqual({ axis: 'Z', at: 0.25 });
    fireEvent.click(screen.getByRole('button', { name: 'Închide secțiunea' }));
    expect(scene().section).toBeNull();
  });

  it('modelul recalculat pentru acelasi corp pastreaza vederea si usile; alt corp o ia de la inceput', async () => {
    const { show } = await open();
    fireEvent.click(screen.getByRole('button', { name: 'Față' }));
    fireEvent.click(screen.getByRole('button', { name: 'Deschide tot' }));
    const before = scene().view;
    show(null, cabinet('C12').id, structuredClone(model));
    expect(scene().view).toEqual(before);
    expect(scene().open.some((x) => x > 0)).toBe(true);
    /* modul de culoare ramane, ca sa se poata verifica gaurile corp cu corp */
    fireEvent.click(screen.getByRole('button', { name: 'Prelucrări' }));
    show(null, cabinet('C15').id);
    expect(scene().open.every((x) => x === 0)).toBe(true);
    expect(scene().view).toEqual({ preset: 'corner', nonce: 0 });
    expect(scene().look.mode).toBe('MACHINING');
  });

  it('telefon: bara scurta cu „Mai mult”; ecranul complet din pagina se inchide cu Escape', async () => {
    await open({ boxWidth: 393 });
    const user = userEvent.setup({ pointerEventsCheck: 0 });
    await user.click(await screen.findByRole('button', { name: 'Mai mult' }));
    expect(screen.queryByRole('button', { name: 'Spate' })).toBeNull();
    await user.click(await screen.findByRole('menuitemcheckbox', { name: 'Cote' }));
    expect(scene().showDimensions).toBe(true);
    await user.click(screen.getByRole('button', { name: 'Mai mult' }));
    expect(await screen.findByRole('menuitemcheckbox', { name: 'Cote' })).toHaveAttribute('aria-checked', 'true');
    await user.click(screen.getByRole('menuitem', { name: 'Ecran complet' }));
    await waitFor(() => expect(screen.getByTestId('production3d')).toHaveClass('fixed'));
    await waitFor(() => expect(screen.queryByRole('menu')).toBeNull());
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.getByTestId('production3d')).not.toHaveClass('fixed');
  });

  it('Escape inchide pe rand montajul si sectiunea, si doar cand corpul se vede', async () => {
    await open({ no: 'C2' });
    const escape = () => !fireEvent.keyDown(window, { key: 'Escape' });
    fireEvent.click(screen.getByRole('button', { name: 'Secțiune' }));
    fireEvent.click(screen.getByRole('button', { name: 'Montaj' }));
    expect(scene().steps).not.toBeNull();
    expect([escape(), scene().steps, scene().section]).toEqual([true, null, { axis: 'X', at: 0.5 }]);
    expect([escape(), scene().section, escape()]).toEqual([true, null, false]);
    fireEvent.click(screen.getByRole('button', { name: 'Montaj' }));
    screen.getByTestId('production3d').parentElement!.hidden = true;
    expect([escape(), scene().steps === null]).toEqual([false, false]);
  });

  it('telefon: cotele si numerele pornite nu pun butoane peste imagine', async () => {
    await open({ boxWidth: 393 });
    const user = userEvent.setup({ pointerEventsCheck: 0 });
    for (const name of ['Cote', 'Numere']) { await user.click(screen.getByRole('button', { name: 'Mai mult' })); await user.click(await screen.findByRole('menuitemcheckbox', { name })); }
    expect(scene().showDimensions).toBe(true);
    expect(screen.queryByRole('button', { name: /: oprește$/ })).toBeNull();
  });

  it('tableta: un singur rand; vederile si uneltele rare stau in doua meniuri, iar ce e pornit se vede si se opreste de peste scena', async () => {
    await open({ boxWidth: 660, selected: 'C12-01' });
    const user = userEvent.setup({ pointerEventsCheck: 0 });
    expect(screen.getByTestId('production3d')).toHaveAttribute('data-size', 'medium');
    expect(within(screen.getByRole('toolbar')).getAllByRole('button').map((b) => b.getAttribute('aria-label') ?? b.textContent)).toEqual(['Material', 'Prelucrări', 'Piese', 'Vedere: Colț', 'Montaj', 'Mai mult', 'Ecran complet']);
    await user.click(screen.getByRole('button', { name: 'Vedere: Colț' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Spate' }));
    expect(scene().view.preset).toBe('back');
    expect(screen.getByRole('button', { name: 'Vedere: Spate' })).toBeInTheDocument();
    for (const name of ['Cote', 'Izolează']) {
      await user.click(screen.getByRole('button', { name: 'Mai mult' }));
      await user.click(await screen.findByRole('menuitemcheckbox', { name }));
    }
    expect([scene().showDimensions, scene().look.isolate]).toEqual([true, true]);
    /* izolarea se opreste de peste imagine; cotele se vad singure, iar un buton pe imagine le-ar acoperi: se opresc din meniu */
    await user.click(await screen.findByRole('button', { name: 'Izolează: oprește' }));
    expect(screen.queryByRole('button', { name: /: oprește$/ })).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Mai mult' }));
    await user.click(await screen.findByRole('menuitemcheckbox', { name: 'Cote' }));
    expect([scene().showDimensions, scene().look.isolate]).toEqual([false, false]);
    expect(screen.queryByRole('button', { name: /: oprește$/ })).toBeNull();
    /* legenda se strange si se deschide de peste scena, cu focusul dupa ea */
    fireEvent.click(screen.getByRole('button', { name: 'Prelucrări' }));
    await user.click(screen.getByRole('button', { name: 'Închide legenda' }));
    expect(screen.queryByTestId('production3d-legend')).toBeNull();
    const pill = screen.getByTestId('production3d-legend-open');
    await waitFor(() => expect(pill).toHaveFocus());
    expect(pill).toHaveTextContent(/^Feronerie \d+$/);
    await user.click(pill);
    await waitFor(() => expect(screen.getByRole('button', { name: 'Închide legenda' })).toHaveFocus());
  });

  it('telefon: legenda vine doar la cerere, peste scena', async () => {
    await open({ boxWidth: 393 });
    fireEvent.click(screen.getByRole('button', { name: 'Prelucrări' }));
    expect(screen.queryByTestId('production3d-legend')).toBeNull();
    fireEvent.click(screen.getByTestId('production3d-legend-open'));
    expect(within(screen.getByTestId('production3d-legend')).getByRole('button', { name: /Excentric și bolț/ })).toBeInTheDocument();
  });

  it('EN: aceleasi comenzi, in engleza', async () => {
    await open({ locale: 'en' });
    for (const name of ['Material', 'Machining', 'Parts', 'Front', 'Corner', 'Back', 'Inside', 'Section', 'Dimensions', 'Numbers', 'Open all', 'Save the image', 'Full screen']) expect(screen.getByRole('button', { name })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Machining' }));
    expect(screen.getByRole('button', { name: /Cam and bolt/ })).toHaveTextContent('24 holes · 8 pieces');
    expect(screen.getByRole('slider', { name: /Exploded view/ })).toHaveAttribute('aria-valuetext', '0%');
    /* numele piesei vine din motor in romana: in engleza se spune felul placii */
    act(() => scene().onHover({ partId: 'C12-01', x: 40, y: 40 }));
    expect(screen.getByTestId('production3d-tooltip')).toHaveTextContent('C12-01 · Side panel');
  });

  it('fara WebGL: mesaj clar si desenul corpului, fara scena', async () => {
    /* raspunsul browserului se retine o data pe pagina: modulul se incarca din nou */
    vi.resetModules();
    webgl = null;
    await open();
    expect(screen.getByTestId('production3d-no-webgl')).toHaveTextContent('Corpul nu se poate arăta în 3D aici');
    expect(screen.queryByTestId('fake-canvas')).toBeNull();
    /* in locul scenei: desenul izometric al corpului, ca imagine */
    const drawing = screen.getByRole('img', { name: 'Desenul corpului C12, cu piesele puțin depărtate' });
    expect(decodeURIComponent(drawing.getAttribute('src')!)).toContain('data-cabinet="C12"');
  });
  it('fisierul 3D nu ajunge: eroarea ramane in cutia lui, iar „Încearcă din nou” il cere iar', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    vi.resetModules();
    vi.doMock('./viewer-panel', () => { throw new Error('Loading chunk failed'); });
    await open();
    expect(await screen.findByTestId('production3d-failed')).toHaveTextContent('Corpul nu s-a putut desena în 3D.Restul paginii merge la fel.');
    vi.doMock('./viewer-panel', () => ({ default: () => <div data-testid="a-venit" /> }));
    fireEvent.click(screen.getByRole('button', { name: 'Încearcă din nou' }));
    expect(await screen.findByTestId('a-venit')).toBeInTheDocument();
    expect(screen.queryByTestId('production3d-failed')).toBeNull();
    vi.doUnmock('./viewer-panel');
    vi.resetModules();
  });
  it('scena se strica la un corp: comenzile raman, alt corp merge fara apasare', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    canvas.crash = true;
    const { show } = await open();
    expect(screen.getByTestId('production3d-failed')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Prelucrări' })).toBeInTheDocument();
    canvas.crash = false;
    show(null, cabinet('C15').id);
    expect(screen.queryByTestId('production3d-failed')).toBeNull();
    expect(scene().viewer.cabinet.no).toBe('C15');
  });
  it('browserul ia contextul grafic: mesaj; cand il da inapoi scena se face din nou, cu usile cum erau', async () => {
    await open();
    fireEvent.click(screen.getByRole('button', { name: 'Deschide tot' }));
    const before = canvas.mounts, doors = scene().open;
    act(() => scene().onContext?.(false));
    expect(screen.getByTestId('production3d-failed')).toBeInTheDocument();
    act(() => scene().onContext?.(true));
    expect(screen.queryByTestId('production3d-failed')).toBeNull();
    expect(canvas.mounts).toBe(before + 1);
    expect(scene().open).toEqual(doors);
    /* nu il mai da inapoi: butonul face alta scena */
    act(() => scene().onContext?.(false));
    fireEvent.click(screen.getByRole('button', { name: 'Încearcă din nou' }));
    expect(screen.queryByTestId('production3d-failed')).toBeNull();
    expect(canvas.mounts).toBe(before + 2);
  });
  it('corpul nu mai exista: mesaj, nu eroare', async () => {
    const { show } = await open();
    show(null, 'nu-exista');
    expect(screen.getByRole('status')).toHaveTextContent('Corpul nu mai este în proiect.');
  });
});

describe('Montajul pas cu pas', { timeout: 40_000 }, () => {
  const bar = () => screen.getByTestId('production3d-steps-bar');
  /* textul pasului de acum, cel care se vede (pe telefon numele sta intre sageti, restul dedesubt) */
  const now = () => { const seen = document.body.appendChild(document.createElement('div')); bar().querySelectorAll('[data-current]').forEach((x) => seen.append(x.cloneNode(true), ' ')); seen.remove(); return seen; };
  const step = () => scene().steps!.views[scene().steps!.index];

  it('butonul „Montaj” pune bara pasilor in locul desfacerii; inainte si inapoi, cu feroneria si nota pasului', async () => {
    await open({ no: 'C2' });
    expect(scene().steps).toBeNull();
    expect(screen.queryByTestId('production3d-steps-bar')).toBeNull();
    const button = screen.getByRole('button', { name: 'Montaj' });
    expect(button).toHaveAttribute('aria-pressed', 'false');
    fireEvent.click(button);
    expect(button).toHaveAttribute('aria-pressed', 'true');
    expect(screen.queryByTestId('production3d-explode')).toBeNull();
    const views = scene().steps!.views;
    expect(bar()).toHaveAccessibleName('Montajul corpului C2, pas cu pas');
    expect(bar()).toHaveTextContent(`Pasul 1 din ${views.length}`);
    expect(now()).toHaveTextContent('Pregătește plăcile pe masă');
    expect(now()).toHaveTextContent(/8 bolțuri de excentric/);
    expect(now()).toHaveTextContent('sunt în oglindă');
    /* la capete butonul ramane cu focus, dar nu face nimic */
    const next = screen.getByRole('button', { name: 'Pasul următor' }), previous = screen.getByRole('button', { name: 'Pasul dinainte' });
    expect(next).toHaveFocus();
    expect(previous).toHaveAttribute('aria-disabled', 'true');
    fireEvent.click(previous);
    expect(scene().steps!.index).toBe(0);
    fireEvent.click(next);
    expect(step().step.kind).toBe('FRAME');
    expect(now()).toHaveTextContent('Începe carcasa pe laterala din stânga');
    expect(now()).toHaveTextContent(/4 excentrice/);
    for (let i = 0; i < 20; i++) fireEvent.click(next);
    expect(scene().steps!.index).toBe(views.length - 1);
    expect(next).toHaveAttribute('aria-disabled', 'true');
    expect(step().stages.every((x) => x === 'PLACED' || x === 'COMING')).toBe(true);
  });

  it('sagetile merg in bara, iar pasul se anunta politicos, o singura data', async () => {
    await open({ no: 'C2' });
    fireEvent.click(screen.getByRole('button', { name: 'Montaj' }));
    fireEvent.keyDown(document.activeElement!, { key: 'ArrowRight' });
    fireEvent.keyDown(document.activeElement!, { key: 'ArrowRight' });
    expect(scene().steps!.index).toBe(2);
    fireEvent.keyDown(document.activeElement!, { key: 'ArrowLeft' });
    fireEvent.keyDown(document.activeElement!, { key: 'ArrowLeft', altKey: true });
    expect(scene().steps!.index).toBe(1);
    const live = bar().querySelector('[aria-live="polite"]')!;
    expect(live).toHaveTextContent(new RegExp(`^Pasul 2 din ${scene().steps!.views.length}: Începe carcasa pe laterala din stânga\\. Piesele .+4 excentrice`));
    for (const seen of bar().querySelectorAll('[data-current]')) expect(seen.closest('[aria-hidden="true"]')).not.toBeNull();
    /* in afara barei sagetile nu schimba pasul */
    fireEvent.keyDown(screen.getByRole('button', { name: 'Prelucrări' }), { key: 'ArrowRight' });
    expect(scene().steps!.index).toBe(1);
  });

  it('usile, desfacerea, sectiunea, cotele si izolarea se opresc cat tine montajul si revin cum erau', async () => {
    const { show, onSelectPart } = await open({ no: 'C2', selected: 'C2-01' });
    fireEvent.click(screen.getByRole('button', { name: 'Deschide tot' }));
    fireEvent.change(screen.getByRole('slider', { name: /Desfacere/ }), { target: { value: '40' } });
    fireEvent.click(screen.getByRole('button', { name: 'Secțiune' }));
    fireEvent.click(screen.getByRole('button', { name: 'Cote' }));
    fireEvent.click(screen.getByRole('button', { name: 'Izolează' }));
    const before = scene();
    expect([before.explode, before.section, before.showDimensions, before.look.isolate, before.open.some((x) => x > 0)]).toEqual([0.4, { axis: 'X', at: 0.5 }, true, true, true]);
    fireEvent.click(screen.getByRole('button', { name: 'Montaj' }));
    expect([scene().explode, scene().section, scene().showDimensions, scene().look.isolate, scene().open.some((x) => x > 0)]).toEqual([0, null, false, false, false]);
    for (const name of ['Secțiune', 'Cote', 'Izolează']) expect(screen.getByRole('button', { name })).toBeDisabled();
    expect(screen.queryByTestId('production3d-section-bar')).toBeNull();
    /* doua apasari pe o usa nu o deschid; piesa se poate alege in continuare, iar culorile si numerele merg */
    act(() => scene().onToggleMotion(0));
    expect(scene().open.every((x) => x === 0)).toBe(true);
    act(() => scene().onSelect('C2-02'));
    expect(onSelectPart).toHaveBeenCalledWith('C2-02');
    fireEvent.click(screen.getByRole('button', { name: 'Prelucrări' }));
    fireEvent.click(screen.getByRole('button', { name: 'Numere' }));
    expect([scene().look.mode, scene().showNumbers]).toEqual(['MACHINING', true]);
    fireEvent.click(screen.getByRole('button', { name: 'Interior' }));
    expect(scene().open.every((x) => x === 0)).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Închide montajul' }));
    expect(screen.getByRole('button', { name: 'Montaj' })).toHaveFocus();
    expect([scene().steps, scene().explode, scene().section, scene().showDimensions, scene().look.isolate]).toEqual([null, 0.4, { axis: 'X', at: 0.5 }, true, true]);
    expect(scene().open).toEqual(before.open);
    /* alt corp: vederea obisnuita, de la inceput */
    fireEvent.click(screen.getByRole('button', { name: 'Montaj' }));
    show(null, cabinet('C15').id);
    expect(scene().steps).toBeNull();
    expect(screen.getByTestId('production3d-explode')).toBeInTheDocument();
  });

  it('regulile paginii ajung la pasi: sfaturile de lucru de mana ale firmei, si dupa ce se schimba', async () => {
    const hand = { backScrewStepMm: 120 }, back = () => { while (step().step.kind !== 'BACK') fireEvent.click(screen.getByRole('button', { name: 'Pasul următor' })); };
    const { show } = await open({ no: 'C2', extra: { rules: { hand } } });
    fireEvent.click(screen.getByRole('button', { name: 'Montaj' }));
    back();
    expect(now()).toHaveTextContent('Pune șuruburile spatelui (de exemplu 2,5 × 25) din 120 în 120 mm.');
    show(null, cabinet('C2').id, model, { rules: {} });
    expect(step().step.kind).toBe('BACK');
    expect(now()).not.toHaveTextContent('Pune șuruburile spatelui');
  });

  it('telefon: butonul cu numele lui, bara sub scena; EN: aceleasi texte in engleza', async () => {
    await open({ boxWidth: 393 });
    const button = screen.getByRole('button', { name: 'Montaj' });
    expect(button).toHaveClass('min-h-11', 'min-w-11');
    fireEvent.click(button);
    for (const name of ['Pasul dinainte', 'Pasul următor', 'Închide montajul']) expect(screen.getByRole('button', { name })).toHaveClass('min-h-11', 'min-w-11');
    expect(now().textContent).toMatch(/^Pasul 1 din \d+Pregătește plăcile pe masă Piesele .*8 bolțuri de excentric/);
    cleanup();
    await open({ no: 'C2', locale: 'en' });
    fireEvent.click(screen.getByRole('button', { name: 'Assembly' }));
    fireEvent.click(screen.getByRole('button', { name: 'Next step' }));
    expect(bar()).toHaveTextContent('Step 2 of');
    expect(now()).toHaveTextContent(/Start the carcass on the left side panel.*4 cams/);
  });

  it('pornit din alta pagina: o data la fiecare corp; inchiderea o spune paginii, nu il redeschide', async () => {
    const onStepsClose = vi.fn();
    const { show } = await open({ no: 'C2', extra: { startStep: 1, onStepsClose } });
    expect(scene().steps!.index).toBe(1);
    expect(screen.getByRole('button', { name: 'Pasul următor' })).toHaveFocus();
    /* modelul recalculat nu il intoarce la pasul de pornire */
    fireEvent.click(screen.getByRole('button', { name: 'Pasul următor' }));
    show(null, cabinet('C2').id, structuredClone(model));
    expect(scene().steps!.index).toBe(2);
    fireEvent.click(screen.getByRole('button', { name: 'Închide montajul' }));
    expect(onStepsClose).toHaveBeenCalledTimes(1);
    expect(scene().steps).toBeNull();
    show(null, cabinet('C2').id);
    expect(scene().steps).toBeNull();
    show(null, cabinet('C15').id);
    expect(scene().steps!.index).toBe(1);
    /* pornirea s-a terminat: corpurile se vad obisnuit, iar aceeasi cerere poate porni din nou montajul */
    show(null, cabinet('C15').id, model, { startStep: null });
    show(null, cabinet('C2').id, model, { startStep: null });
    expect(scene().steps).toBeNull();
    show(null, cabinet('C2').id, model, { startStep: 0 });
    expect(scene().steps!.index).toBe(0);
  });

  it('tableta intoarsa: corpul se deseneaza din nou, iar montajul continua de la pasul lui; inchis, sau la alt corp, nu', async () => {
    const stepMemory: NonNullable<Extra['stepMemory']> = { current: null }, next = () => fireEvent.click(screen.getByRole('button', { name: 'Pasul următor' }));
    const again = async (no: string, extra: Extra = {}) => { cleanup(); return open({ no, extra: { stepMemory, ...extra } }); };
    await open({ no: 'C2', extra: { stepMemory } });
    expect(stepMemory.current).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Montaj' }));
    next(); next();
    expect(stepMemory.current).toEqual({ cabinetId: cabinet('C2').id, n: 2 });
    await again('C2');
    expect(scene().steps!.index).toBe(2);
    /* si cand montajul a fost pornit din flux, de la primul pas */
    await again('C2', { startStep: 0 });
    expect(scene().steps!.index).toBe(2);
    await again('C15');
    expect([scene().steps, stepMemory.current]).toEqual([null, null]);
    await again('C2', { startStep: 0 });
    expect(scene().steps!.index).toBe(0);
    fireEvent.click(screen.getByRole('button', { name: 'Închide montajul' }));
    expect(stepMemory.current).toBeNull();
  });

  it('„Arată singur”: pas dupa pas pana la ultimul, se opreste la orice atingere si nu se citeste cu voce fiecare pas', async () => {
    await open({ no: 'C2' });
    fireEvent.click(screen.getByRole('button', { name: 'Montaj' }));
    const total = scene().steps!.views.length, dots = () => [...bar().querySelectorAll('.p3-steps-dots > i')].filter((i) => i.hasAttribute('data-done')).length;
    expect(bar().querySelectorAll('.p3-steps-dots > i')).toHaveLength(total);
    vi.useFakeTimers();
    try {
      const wait = (ms: number) => act(() => { vi.advanceTimersByTime(ms); }), play = (name = 'Arată singur') => fireEvent.click(screen.getByRole('button', { name }));
      /* nu porneste singur */
      wait(20_000);
      expect([scene().steps!.index, dots()]).toEqual([0, 1]);
      play();
      expect(bar().querySelector('.sr-only')).toHaveAttribute('aria-live', 'off');
      /* mai multe placi de pus = mai mult timp, dar cel mult 4 secunde */
      const first = Math.min(4000, 1200 + 250 * scene().steps!.views[0].boards);
      wait(first - 20);
      expect(scene().steps!.index).toBe(0);
      wait(40);
      expect([scene().steps!.index, dots()]).toEqual([1, 2]);
      /* un pas dat cu mana, scena atinsa sau „Oprește” il opresc */
      fireEvent.click(screen.getByRole('button', { name: 'Pasul următor' }));
      wait(20_000);
      expect(scene().steps!.index).toBe(2);
      play();
      fireEvent.pointerDown(screen.getByTestId('fake-canvas'));
      wait(20_000);
      expect(scene().steps!.index).toBe(2);
      play();
      play('Oprește');
      wait(20_000);
      expect(scene().steps!.index).toBe(2);
      play();
      for (let i = 0; i < total; i++) wait(4_000);
      expect(scene().steps!.index).toBe(total - 1);
      expect(bar().querySelector('.sr-only')).toHaveAttribute('aria-live', 'polite');
      /* la ultimul pas o ia de la capat */
      play();
      expect(scene().steps!.index).toBe(0);
      fireEvent.click(screen.getByRole('button', { name: 'Închide montajul' }));
      wait(20_000);
      expect(scene().steps).toBeNull();
    } finally { vi.useRealTimers(); }
  });

  it('fiecare nume, nota si piesa de feronerie are text in ambele limbi, cu pluralele romanesti', () => {
    for (const texts of [ro.Production3d.steps, en.Production3d.steps]) {
      expect(Object.keys(texts.titles).sort()).toEqual([...production.ASSEMBLY_TITLES].sort());
      expect(Object.keys(texts.notes).sort()).toEqual([...production.ASSEMBLY_NOTES].sort());
      expect(Object.keys(texts.hardware).sort()).toEqual([...production.HARDWARE_KINDS].sort());
    }
    const t = createTranslator({ locale: 'ro', messages: ro, namespace: 'Production3d.steps' });
    expect([1, 3, 20].map((count) => t('hardware.CAM', { count }))).toEqual(['un excentric', '3 excentrice', '20 de excentrice']);
    expect([1, 2, 24].map((count) => t('hardware.RUNNER', { count }))).toEqual(['o pereche de glisiere', '2 perechi de glisiere', '24 de perechi de glisiere']);
  });
});
