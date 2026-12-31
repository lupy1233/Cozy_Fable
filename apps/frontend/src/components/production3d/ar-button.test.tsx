import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { StrictMode, type ReactNode } from 'react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ArWhat } from '@/lib/ar/ar-what';
import type * as FileModule from '@/lib/ar/ar-file';
import { inspectUsdz } from '@/lib/ar/usdz-inspect';
import en from '../../messages/en.json';
import ro from '../../messages/ro.json';
import { ArButton, type ArButtonProps } from './ar-button';
import { fromProduction } from './room-production';
import { SAMPLE_VISUALS, sampleModel, sampleScene } from './sample-model';

/* Butonul „Vezi in camera ta”: cand apare, cand deschide si cand dispare. Telefonul e inlocuit (jsdom nu e un iPhone);
   fisierul e cel adevarat in ultimul test, in rest unul de proba, ca sa putem alege cand e gata. */

const phone = vi.hoisted(() => ({ ar: true, opened: [] as [string, string][] }));
vi.mock('@/lib/ar/support', () => ({ useArSupport: () => phone.ar, openQuickLook: (url: string, name: string) => { phone.opened.push([url, name]); } }));
const maker = vi.hoisted(() => ({ make: null as unknown, real: null as unknown }));
vi.mock('@/lib/ar/ar-file', async (original) => {
  maker.real = (await original<typeof FileModule>()).makeArFile;
  return { makeArFile: (...a: unknown[]) => (maker.make as (...x: unknown[]) => unknown)(...a) };
});

const model = sampleModel(), { rooms } = sampleScene(), room = fromProduction(model, rooms[0], SAMPLE_VISUALS), id = (no: string) => model.cabinets.find((c) => c.no === no)!.id;
const base: ArWhat = { model, cabinetId: id('C11') }, wall: ArWhat = { model, cabinetId: id('C7') };
/* fiecare fisier cerut asteapta sa fie dat gata de mana */
interface Job { what: ArWhat; signal: AbortSignal; done: (bytes: Uint8Array | null) => void; fail: (e: Error) => void }
let jobs: Job[] = [], blobs: Blob[] = [], revoked: string[] = [];
/* jsdom nu aseaza pagina: un element are marime cat timp nu e intr-o fila ascunsa; `show` = fila s-a deschis */
let show = () => {};
class Sizes {
  constructor(private readonly run: (seen: { contentRect: { width: number } }[]) => void) {}
  private on = false;
  observe(el: Element) { this.on = true; show = () => { if (this.on) this.run([{ contentRect: { width: el.closest('[hidden]') ? 0 : 300 } }]); }; queueMicrotask(show); }
  disconnect() { this.on = false; }
}
const file = new Uint8Array([1, 2, 3]);

const page = (what: ArWhat, extra: { locale?: 'ro' | 'en'; hidden?: boolean; strict?: boolean } = {}): ReactNode => {
  const { locale = 'ro', hidden = false, strict = false } = extra, draw: ArButtonProps['render'] = (button, text) => <button {...button} title={text.hint}>{text.label}</button>;
  const body = <NextIntlClientProvider locale={locale} messages={locale === 'ro' ? ro : en}><div hidden={hidden}><ArButton what={what} render={draw} /></div></NextIntlClientProvider>;
  return strict ? <StrictMode>{body}</StrictMode> : body;
};
const button = () => screen.queryByTestId('ar-open');
/* trece timpul si lasa programul adus la cerere sa ajunga */
const pass = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); await vi.dynamicImportSettled(); await vi.advanceTimersByTimeAsync(0); });
const finish = (job: Job, bytes: Uint8Array | null = file) => act(async () => { job.done(bytes); await vi.advanceTimersByTimeAsync(0); });

/* cele doua programe aduse la cerere sunt incarcate dinainte: pe un calculator ocupat prima lor aducere dura mai mult decat `pass` */
beforeAll(async () => { await Promise.all([import('@/lib/ar/ar-file'), import('@/components/ar/live-button')]); });
beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('ResizeObserver', Sizes);
  phone.ar = true; phone.opened = []; jobs = []; blobs = []; revoked = [];
  maker.make = (what: ArWhat, { signal }: { signal: AbortSignal }) => new Promise((done, fail) => { jobs.push({ what, signal, done, fail }); });
  URL.createObjectURL = vi.fn((b: Blob) => { blobs.push(b); return `blob:proba/${blobs.length}`; }) as never;
  URL.revokeObjectURL = vi.fn((u: string) => { revoked.push(u); });
});
afterEach(() => { cleanup(); vi.useRealTimers(); vi.unstubAllGlobals(); });

describe('cand apare', () => {
  it('pe un telefon fara Quick Look si pe calculator nu e nimic in pagina si nu se lucreaza nimic', async () => {
    phone.ar = false;
    const { container } = render(page(base));
    await pass(5000);
    expect(container.querySelector('button, a, img')).toBeNull();
    expect(container.textContent).toBe('');
    expect(jobs).toEqual([]);
  });

  it('un corp suspendat sau un front fara corp nu are buton; un corp de jos si camera, da', () => {
    const { rerender } = render(page(wall));
    expect(button()).toBeNull();
    rerender(page({ model, cabinetId: id('C3') }));
    expect(button()).toBeNull();
    rerender(page(base));
    expect(button()).toHaveTextContent('Vezi în camera ta');
    rerender(page({ room }));
    expect(button()).toHaveAttribute('title', 'Mărime reală, culori orientative');
    rerender(page({ room, cabinet: 6 }));
    expect(button()).toBeNull();
    expect(button()).toBeNull();
  });

  it('in engleza', () => {
    render(page({ room }, { locale: 'en' }));
    expect(button()).toHaveTextContent('View in your room');
    expect(button()).toHaveAttribute('title', 'Real size, indicative colours');
  });
});

describe('deschiderea', () => {
  it('fisierul se face dinainte, iar apasarea il deschide pe loc, din acelasi gest', async () => {
    render(page(base));
    expect(button()).toHaveAttribute('data-state', 'preparing');
    await pass(1000);
    expect(jobs.length).toBe(1);
    await finish(jobs[0]);
    expect(button()).toHaveAttribute('data-state', 'ready');
    expect(blobs[0].type).toBe('model/vnd.usdz+zip');
    expect(phone.opened).toEqual([]);
    fireEvent.click(button()!);
    expect(phone.opened).toEqual([['blob:proba/1', 'corp.usdz']]);
    fireEvent.click(button()!);
    expect(phone.opened.length).toBe(2);
  });

  it('numele fisierului: camera sau corp, in limba paginii', async () => {
    const { rerender } = render(page({ room }));
    await pass(1000);
    await finish(jobs[0]);
    fireEvent.click(button()!);
    rerender(page({ room, cabinet: 0 }));
    await pass(1000);
    await finish(jobs[1]);
    fireEvent.click(button()!);
    rerender(page({ room, cabinet: 0 }, { locale: 'en' }));
    fireEvent.click(button()!);
    expect(phone.opened.map((o) => o[1])).toEqual(['camera.usdz', 'corp.usdz', 'cabinet.usdz']);
  });

  it('apasat prea devreme: fisierul porneste imediat si se deschide singur cand e gata', async () => {
    render(page(base));
    fireEvent.click(button()!);
    expect(button()).toHaveTextContent('Se pregătește');
    expect(button()).toHaveAttribute('aria-busy', 'true');
    expect(button()).toBeEnabled();
    await pass(0);
    expect(jobs.length).toBe(1);
    await pass(1500);
    expect(jobs.length).toBe(1); // nici momentul linistit nu mai cere inca unul
    await finish(jobs[0]);
    expect(phone.opened).toEqual([['blob:proba/1', 'corp.usdz']]);
    expect(button()).toHaveTextContent('Vezi în camera ta');
    expect(button()).not.toHaveAttribute('aria-busy');
    await pass(5000);
    expect(phone.opened.length).toBe(1);
  });

  it('dupa 4 secunde apasarea se uita: nimic nu se deschide de capul lui, iar urmatoarea merge', async () => {
    render(page(base));
    fireEvent.click(button()!);
    await pass(4100);
    expect(button()).toHaveTextContent('Vezi în camera ta');
    await finish(jobs[0]);
    expect(phone.opened).toEqual([]);
    fireEvent.click(button()!);
    expect(phone.opened.length).toBe(1);
  });

  it('nu se deschide daca omul a trecut intre timp la alt corp, la alta fila sau la alta aplicatie', async () => {
    const { rerender } = render(page(base));
    fireEvent.click(button()!);
    await pass(0);
    rerender(page({ model, cabinetId: id('C12') }));
    expect(button()).toHaveTextContent('Vezi în camera ta');
    await finish(jobs[0]);
    await pass(1000);
    await finish(jobs[1]);
    expect(phone.opened).toEqual([]);

    const other: ArWhat = { model, cabinetId: id('C10') };
    rerender(page(other));
    fireEvent.click(button()!);
    await pass(0);
    rerender(page(other, { hidden: true }));
    await finish(jobs[2]);
    expect(phone.opened).toEqual([]);

    rerender(page(base));
    fireEvent.click(button()!);
    await pass(0);
    const seen = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
    act(() => { document.dispatchEvent(new Event('visibilitychange')); });
    seen.mockReturnValue('visible');
    await finish(jobs[3]);
    expect(phone.opened).toEqual([]);
  });
});

describe('fisierul', () => {
  it('se face o data pentru aceeasi mobila, oricat se redeseneaza pagina', async () => {
    const { rerender } = render(page({ ...base }));
    await pass(300);
    for (let i = 0; i < 5; i++) rerender(page({ ...base }));
    await pass(1000);
    await finish(jobs[0]);
    for (let i = 0; i < 5; i++) rerender(page({ ...base }));
    await pass(5000);
    expect(jobs.length).toBe(1);
    expect(button()).toHaveAttribute('data-state', 'ready');
  });

  it('cat omul rasfoieste corpurile nu se lucreaza; la schimbare calculul vechi se opreste, iar fisierul vechi pleaca din memorie', async () => {
    const { rerender, unmount } = render(page(base));
    for (const no of ['C12', 'C10', 'C2', 'C11']) { await pass(200); rerender(page({ model, cabinetId: id(no) })); }
    expect(jobs.length).toBe(0);
    await pass(1000);
    expect(jobs.map((j) => (j.what as { cabinetId: string }).cabinetId)).toEqual([id('C11')]);
    rerender(page({ model, cabinetId: id('C12') }));
    expect(jobs[0].signal.aborted).toBe(true);
    await finish(jobs[0]);
    expect(blobs.length).toBe(0);
    await pass(1000);
    await finish(jobs[1]);
    expect(button()).toHaveAttribute('data-state', 'ready');
    unmount();
    expect(revoked).toEqual([]); // telefonul poate fi inca la citirea lui
    await pass(61_000);
    expect(revoked).toEqual(['blob:proba/1']);
  });

  it('nu se poate face: butonul se retrage; o singura pierdere de retea se incearca din nou', async () => {
    const { rerender } = render(page(base));
    await pass(1000);
    await finish(jobs[0], null);
    expect(button()).toBeNull();

    rerender(page({ model, cabinetId: id('C12') }));
    expect(button()).not.toBeNull();
    await pass(1000);
    await act(async () => { jobs[1].fail(new Error('retea')); await vi.advanceTimersByTimeAsync(0); });
    expect(button()).toHaveAttribute('data-state', 'preparing');
    await pass(2100);
    await finish(jobs[2]);
    expect(button()).toHaveAttribute('data-state', 'ready');

    rerender(page({ model, cabinetId: id('C10') }));
    await pass(1000);
    await act(async () => { jobs[3].fail(new Error('unu')); await vi.advanceTimersByTimeAsync(0); });
    fireEvent.click(button()!);
    await pass(2100);
    await act(async () => { jobs[4].fail(new Error('doi')); await vi.advanceTimersByTimeAsync(0); });
    expect(button()).toBeNull();
    expect(phone.opened).toEqual([]);
  });

  it('cat fila cu butonul e ascunsa nu se face niciun fisier; porneste cand se deschide', async () => {
    const { rerender } = render(page(base, { hidden: true }));
    await pass(5000);
    expect(jobs).toEqual([]);
    rerender(page(base));
    act(() => show());
    await pass(1000);
    expect(jobs.length).toBe(1);
    act(() => show()); // o alta marime (telefonul intors) nu mai cere inca unul
    await pass(3000);
    expect(jobs.length).toBe(1);
  });

  it('cu requestIdleCallback (alte browsere de iPhone) asteapta un moment liber; pagina care pleaca il anuleaza', async () => {
    const waiting = new Map<number, () => void>(), cancel = vi.fn((n: number) => { waiting.delete(n); });
    let n = 0;
    vi.stubGlobal('requestIdleCallback', (run: () => void) => { waiting.set(++n, run); return n; });
    vi.stubGlobal('cancelIdleCallback', cancel);
    const { rerender, unmount } = render(page(base));
    await pass(1000);
    expect([waiting.size, jobs.length]).toEqual([1, 0]);
    rerender(page({ model, cabinetId: id('C12') }));
    expect(waiting.size).toBe(0);
    await pass(1000);
    await act(async () => { [...waiting.values()][0](); });
    await pass(0);
    expect(jobs.length).toBe(1);
    unmount();
    expect(jobs[0].signal.aborted).toBe(true);
  });

  it('desenat de doua ori de React in dezvoltare: tot un singur fisier', async () => {
    render(page(base, { strict: true }));
    await pass(1000);
    expect(jobs.length).toBe(1);
    await finish(jobs[0]);
    expect(button()).toHaveAttribute('data-state', 'ready');
  });
});

describe('de la apasare la fisier', () => {
  it('corpul din pagina ajunge in fisier, la marimea lui, cu poza lemnului', async () => {
    vi.useRealTimers();
    maker.make = maker.real;
    /* jsdom nu are canvas: pictorul primeste pixelii si da inapoi o poza de proba */
    let painted = 0;
    vi.stubGlobal('ImageData', class { constructor(readonly data: Uint8ClampedArray, readonly width: number, readonly height: number) {} });
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({ putImageData: (i: ImageData) => { painted += i.width * i.height * 4 === i.data.length ? 1 : 0; } } as never);
    vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation((done, type) => done({ type, arrayBuffer: async () => new ArrayBuffer(900) } as Blob));
    const oak = room.cabinets.findIndex((c, i) => c.box.min[1] < 200 && room.boards.some((b) => b.cabinet === i && b.front && room.looks[b.look].grain));
    render(page({ room, cabinet: oak }));
    fireEvent.click(button()!);
    await vi.waitFor(() => expect(phone.opened.length).toBe(1), { timeout: 20_000 });
    expect(painted).toBe(1);
    const parts = blobs[0], bytes = await new Promise<Uint8Array>((done) => { const r = new FileReader(); r.onload = () => done(new Uint8Array(r.result as ArrayBuffer)); r.readAsArrayBuffer(parts); }), facts = inspectUsdz(bytes);
    expect(facts.crcOk && facts.entries.every((e) => e.start % 64 === 0)).toBe(true);
    expect(facts.pictures).toEqual(['textures/wood_1.jpg']);
    const { min, max } = room.cabinets[oak].box;
    expect(facts.min[1]).toBe(0);
    expect(facts.size[1] * 1000).toBeGreaterThanOrEqual(max[1] - 1);
    expect(facts.size[0] * 1000).toBeGreaterThanOrEqual(max[0] - min[0] - 1);
  }, 30_000);
});
