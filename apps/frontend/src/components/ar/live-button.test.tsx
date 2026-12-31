import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { StrictMode, type ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ArButton } from '@/components/production3d/ar-button';
import { sampleModel } from '@/components/production3d/sample-model';
import type * as Way from '@/lib/ar/live/way';
import type { ArWhat } from '@/lib/ar/ar-what';
import en from '../../messages/en.json';
import ro from '../../messages/ro.json';

/* „Vezi in camera ta” pe un telefon cu Android, prin acelasi ArButton pe care il folosesc paginile. Telefonul (sesiunea) si desenul
   (three) sunt inlocuite; vizita, textele si butoanele sunt cele adevarate. */

const phone = vi.hoisted(() => ({ live: true, stages: 0, freed: 0, run: null as null | ((t: number, f: unknown) => void) }));
vi.mock('@/lib/ar/live/way', async (original) => ({ ...(await original<typeof Way>()), useLiveAr: () => phone.live }));
vi.mock('@/lib/ar/live/stage', () => ({
  Stage: class {
    constructor() { phone.stages++; }
    enter = async () => {}; space = () => 'local'; loop = (f: (t: number, f: unknown) => void) => { phone.run = f; };
    dress = async () => ({ width: 1, depth: 0.6 }); light = () => 1; draw = () => {}; dispose = () => { phone.freed++; };
  },
}));
const maker = vi.hoisted(() => ({ model: vi.fn(), file: vi.fn() }));
vi.mock('@/lib/ar/ar-file', () => ({ makeArModel: maker.model, makeArFile: maker.file }));
const toast = vi.hoisted(() => ({ message: vi.fn() }));
vi.mock('sonner', () => ({ toast }));
const report = vi.hoisted(() => vi.fn());
vi.mock('@/lib/monitoring', () => ({ reportClientError: report }));

class Session extends EventTarget {
  domOverlayState = { type: 'screen' }; renderState = {}; over = false;
  end = vi.fn(async () => { if (this.over) throw new Error('gata'); this.over = true; this.dispatchEvent(new Event('end')); });
  requestReferenceSpace = async () => 'viewer'; requestHitTestSource = async () => 'hits';
}
let session = new Session(), refuse: Error | null = null;
const requestSession = vi.fn(), made = { model: { meshes: [], size: [1, 2, 0.6], shift: [0, 0, 0], triangles: 0 }, pictures: new Map() };
const model = sampleModel(), id = (no: string) => model.cabinets.find((c) => c.no === no)!.id, base: ArWhat = { model, cabinetId: id('C11') };

const page = (what: ArWhat, { locale = 'ro', strict = false, twice = false }: { locale?: 'ro' | 'en'; strict?: boolean; twice?: boolean } = {}): ReactNode => {
  const one = <ArButton what={what} render={(button, text) => <button {...button} title={text.hint}>{text.label}</button>} />;
  const body = <NextIntlClientProvider locale={locale} messages={locale === 'ro' ? ro : en}>{one}{twice && one}</NextIntlClientProvider>;
  return strict ? <StrictMode>{body}</StrictMode> : body;
};
const button = () => screen.queryByTestId('ar-open'), overlay = () => document.querySelector('.ar-live-root');
const pass = (ms = 0) => act(async () => { await vi.advanceTimersByTimeAsync(ms); await vi.dynamicImportSettled(); await vi.advanceTimersByTimeAsync(ms ? 1 : 0); });
/* o suprafata la podea, telefonul la 1,5 m, privind in jos */
const seen = () => act(async () => {
  const flat = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, -2, 1], eye = [1, 0, 0, 0, 0, 0.8, -0.6, 0, 0, 0.6, 0.8, 0, 0, 1.5, 0, 1];
  const view = { transform: { matrix: eye }, projectionMatrix: [2, 0, 0, 0, 0, 1.5, 0, 0, 0, 0, -1, -1, 0, 0, -0.2, 0] };
  for (let i = 1; i < 10; i++) phone.run?.(i * 33, { getViewerPose: () => ({ transform: { position: { x: 0, y: 1.5, z: 0 } }, views: [view] }), getHitTestResults: () => [{ getPose: () => ({ transform: { matrix: flat } }) }] });
});

beforeEach(() => {
  vi.useFakeTimers();
  Object.assign(phone, { live: true, stages: 0, freed: 0, run: null });
  session = new Session();
  refuse = null;
  requestSession.mockReset().mockImplementation(async () => { if (refuse) throw refuse; return session; });
  maker.model.mockReset().mockResolvedValue(made);
  maker.file.mockReset();
  toast.message.mockReset();
  report.mockReset();
  Object.defineProperty(navigator, 'xr', { configurable: true, value: { requestSession } });
  vi.stubGlobal('XRRay', class {});
  /* butonul se vede pe pagina (jsdom nu ii da nicio marime) */
  vi.stubGlobal('ResizeObserver', class { constructor(private readonly run: (seen: unknown[]) => void) {} observe() { queueMicrotask(() => this.run([{ contentRect: { width: 300 } }])); } disconnect() {} });
  vi.stubGlobal('matchMedia', () => ({ matches: false }));
});
afterEach(async () => { if (!session.over) await act(async () => { await session.end(); }); await pass(10); cleanup(); vi.useRealTimers(); vi.unstubAllGlobals(); });

describe('butonul', () => {
  it('apare dupa ce telefonul a raspuns ca poate; niciun fisier .usdz, iar mobila se socoteste o data, cand pagina e linistita', async () => {
    phone.live = false;
    const { rerender } = render(page(base));
    await pass(3000);
    expect(button()).toBeNull();
    phone.live = true;
    rerender(page({ ...base }));
    await pass(1);
    expect(button()).toHaveTextContent('Vezi în camera ta');
    expect(button()).toHaveAttribute('data-state', 'preparing');
    expect(maker.model).not.toHaveBeenCalled();
    await pass(1500);
    for (let i = 0; i < 4; i++) rerender(page({ ...base }));
    await pass(1500);
    expect(button()).toHaveAttribute('data-state', 'ready');
    expect(maker.model).toHaveBeenCalledTimes(1);
    expect(maker.file).not.toHaveBeenCalled();
    expect(phone.stages).toBe(0); // placa video nu e atinsa pana la apasare
  });
  it('o piesa aleasa din Studio isi spune pe nume; un corp suspendat nu are buton; o mobila prea mare isi retrage butonul', async () => {
    const { rerender } = render(page({ model, cabinetId: id('C7') }));
    await pass(1);
    expect(button()).toBeNull();
    maker.model.mockResolvedValue(null);
    rerender(page(base));
    await pass(1);
    expect(button()).not.toBeNull();
    await pass(1500);
    expect(button()).toBeNull();
  });
  it('mobila schimbata: calculul vechi se opreste', async () => {
    maker.model.mockImplementation(() => new Promise(() => {}));
    const { rerender, unmount } = render(page(base));
    await pass(1);
    await pass(1500);
    rerender(page({ model, cabinetId: id('C12') }));
    expect(maker.model.mock.calls[0][1].signal.aborted).toBe(true);
    await pass(1500);
    unmount();
    expect(maker.model.mock.calls.map(([, o]) => o.signal.aborted)).toEqual([true, true]);
  });
});

describe('vizita', () => {
  const open = async (what: ArWhat = base, how: Parameters<typeof page>[1] = {}) => { const view = render(page(what, how)); await pass(1); fireEvent.click(screen.getAllByTestId('ar-open')[0]); return view; };

  it('camera se cere chiar in apasare, cu locul textelor deja in pagina; pana raspunde telefonul, butonul spune ca se pregateste', async () => {
    let allow = (_: unknown) => {};
    requestSession.mockImplementation(() => new Promise((done) => { allow = done; }));
    await open();
    expect(requestSession).toHaveBeenCalledTimes(1);
    const { root } = requestSession.mock.calls[0][1].domOverlay;
    expect(root).toBe(overlay());
    expect(button()).toHaveTextContent('Se pregătește');
    expect(button()).toHaveAttribute('aria-busy', 'true');
    await pass(2000);
    expect(screen.queryByTestId('ar-live')).toBeNull();
    await act(async () => { allow(session); });
    await pass(1);
    expect(button()).toHaveTextContent('Vezi în camera ta');
    expect(screen.getByTestId('ar-live')).toHaveAttribute('data-phase', 'finding');
  });
  it('de la podea la „Gata”: tot ce s-a deschis se inchide, iar pagina ramane cu butonul ei in atentie', async () => {
    await open();
    await pass(1);
    await seen();
    fireEvent.click(screen.getByRole('button', { name: 'Pune aici' }));
    expect(screen.getByTestId('ar-live')).toHaveAttribute('data-phase', 'placed');
    fireEvent.click(screen.getByRole('button', { name: 'Gata' }));
    await pass(5);
    expect(overlay()).toBeNull();
    expect([phone.stages, phone.freed]).toEqual([1, 1]);
    expect(button()).toHaveFocus();
    expect(toast.message).not.toHaveBeenCalled();
    session = new Session();
    fireEvent.click(button()!);
    await pass(1);
    expect([requestSession.mock.calls.length, phone.stages]).toEqual([2, 2]);
    expect(maker.model).toHaveBeenCalledTimes(1);
  });
  it('refuzata: o propozitie si pagina ca inainte; a doua oara, unde se permite', async () => {
    refuse = new DOMException('no', 'NotAllowedError');
    await open();
    await pass(5);
    expect(overlay()).toBeNull();
    expect(toast.message.mock.calls).toEqual([['Camera nu s-a deschis. Încearcă din nou și permite accesul la ea.']]);
    fireEvent.click(button()!);
    await pass(5);
    expect(toast.message.mock.calls[1]).toEqual(['Camera e oprită pentru acest site. O poți permite din semnul de lângă adresa paginii.']);
    expect(button()).not.toHaveAttribute('aria-busy');
    expect(phone.freed).toBe(phone.stages);
  });
  it('ceva se strica dupa ce camera s-a deschis: se inchide, o propozitie, iar eroarea ajunge la noi', async () => {
    const broken = new Error('cadru');
    await open();
    await pass(1);
    await act(async () => { phone.run?.(33, { getViewerPose: () => { throw broken; } }); });
    await pass(5);
    expect([session.over, overlay(), phone.freed]).toEqual([true, null, 1]);
    expect(toast.message.mock.calls).toEqual([[ro.Production3d.ar.live.failed]]);
    expect(report.mock.calls).toEqual([[broken, 'locale']]);
    expect(button()).toHaveFocus();
  });
  it('panoul cu butonul se inchide in spatele camerei: vizita merge mai departe', async () => {
    let give = (_: unknown) => {};
    maker.model.mockImplementation(() => new Promise((done) => { give = done; }));
    const { unmount } = await open();
    await pass(1);
    unmount();
    expect(maker.model.mock.calls[0][1].signal.aborted).toBe(false);
    await act(async () => { give(made); });
    await pass(1);
    await seen();
    expect(screen.getByTestId('ar-live')).toHaveAttribute('data-phase', 'aiming');
    fireEvent.click(screen.getByRole('button', { name: 'Închide' }));
    await pass(5);
    expect(overlay()).toBeNull();
  });
  it('doua butoane pe pagina si apasari grabite: o singura camera', async () => {
    await open(base, { twice: true });
    fireEvent.click(screen.getAllByTestId('ar-open')[0]);
    fireEvent.click(screen.getAllByTestId('ar-open')[1]);
    await pass(1);
    expect(requestSession).toHaveBeenCalledTimes(1);
    expect(document.querySelectorAll('.ar-live-root').length).toBe(1);
  });
  it('atingerile de peste camera nu ajung la pagina din spate', async () => {
    const page = vi.fn();
    for (const type of ['pointerdown', 'click', 'focusin']) document.addEventListener(type, page);
    await open();
    page.mockClear();
    await pass(1);
    await seen();
    fireEvent.pointerDown(screen.getByTestId('ar-touch'));
    fireEvent.click(screen.getByRole('button', { name: 'Pune aici' }));
    expect(page).not.toHaveBeenCalled();
    for (const type of ['pointerdown', 'click', 'focusin']) document.removeEventListener(type, page);
  });
  it('in engleza si cu desenarea dubla a lui React din dezvoltare', async () => {
    await open(base, { locale: 'en', strict: true });
    await pass(1);
    expect(requestSession).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('status')).toHaveTextContent('Move your phone slowly, with the camera towards the floor');
  });
});
