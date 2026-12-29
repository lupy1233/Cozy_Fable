import { act, fireEvent, render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import type { QuoteDto, QuoteVersionDto } from '@marketplace/shared';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import ro from '../../../messages/ro.json';
import type { SceneStill } from '@/components/quoting3d/scene-still';
import { OfferHero, OfferThumb } from './offer-picture';

const P = ro.Quotes.picture;
const state = vi.hoisted(() => ({ still: {} as Record<number, unknown>, asked: [] as unknown[], held: 0, ar: false }));
vi.mock('@/components/quoting3d', () => ({
  Scene3dDialog: (p: { mode: string; title: string; startRoom?: number; onClose: () => void }) => (
    <div role="dialog" aria-label={p.title} data-mode={p.mode} data-room={p.startRoom}>
      <button type="button" onClick={p.onClose}>inchide</button>
    </div>
  ),
}));
vi.mock('@/lib/ar/support', () => ({ useArSupport: () => state.ar }));
vi.mock('./offer-ar', () => ({ default: (p: { view: { materials: unknown[] }; room: number }) => <i data-testid="ar" data-room={p.room} /> }));
vi.mock('@/components/quoting3d/scene-still', () => ({
  Quiet: ({ children }: { children: React.ReactNode }) => children,
  useNear: () => true,
  useSceneStill: (p: { room?: number }) => { state.asked.push(p); return state.still[p.room ?? 0]; },
}));
vi.mock('@/components/quoting3d/stills', () => ({ holdStills: () => { state.held += 1; return () => { state.held -= 1; }; } }));
vi.mock('@/hooks/use-quotes', () => ({ useQuoteScene3d: () => ({ data: { rooms: [], materials: [] }, isPending: false, isError: false, refetch: vi.fn() }) }));

const rooms = [{ name: 'Bucătărie', approximate: false }, { name: 'Dormitor', approximate: true }] as unknown as SceneStill['rooms'];
const view = { rooms, materials: [] } as unknown as SceneStill['view'];
const ready = (src: string): SceneStill => ({ status: 'ready', src, rooms, view });
const image = { id: 'f1', filename: 'fata.jpg', mimeType: 'image/jpeg', downloadUrl: '/fata.jpg' };
const pdf = { id: 'f2', filename: 'plan.pdf', mimeType: 'application/pdf', downloadUrl: '/plan.pdf' };
const version = (over: Partial<QuoteVersionDto> = {}) => ({ id: 'v1', version: 1, has3d: true, attachments: [], ...over }) as unknown as QuoteVersionDto;
const quote = { id: 'q1', companyName: 'Firma A' } as unknown as QuoteDto;
const show = (ui: React.ReactNode) => render(<NextIntlClientProvider locale="ro" messages={ro}>{ui}</NextIntlClientProvider>);

describe('OfferHero', () => {
  beforeEach(() => { state.still = { 0: ready('blob:0'), 1: ready('blob:1') }; state.asked = []; state.held = 0; state.ar = false; });

  it('mobila din 3D-ul firmei: camera se schimba din butoane, iar textul spune ce e orientativ', () => {
    show(<OfferHero quote={quote} version={version()} />);
    expect(screen.getByRole('img', { name: 'Mobila din oferta Firma A: Bucătărie' })).toHaveAttribute('src', 'blob:0');
    expect(screen.getByText(P.from3d)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Dormitor' }));
    expect(screen.getByRole('button', { name: 'Dormitor' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('img', { name: 'Mobila din oferta Firma A: Dormitor' })).toHaveAttribute('src', 'blob:1');
    expect(screen.getByText(P.from3dApprox)).toBeInTheDocument();
  });

  it('„Rotește în 3D” deschide fereastra la camera aratata; cat e deschisa, imaginile asteapta', async () => {
    vi.useFakeTimers();
    show(<OfferHero quote={quote} version={version()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Dormitor' }));
    fireEvent.click(screen.getByRole('button', { name: P.rotate }));
    expect(state.held).toBe(1);
    await act(async () => { await vi.advanceTimersByTimeAsync(40); });
    expect(screen.getByRole('dialog')).toHaveAttribute('data-room', '1');
    expect(screen.getByRole('dialog')).toHaveAttribute('data-mode', 'client');
    fireEvent.click(screen.getByRole('button', { name: 'inchide' }));
    expect(state.held).toBe(0);
    vi.useRealTimers();
  });

  it('cat se face imaginea, se deseneaza o schita', () => {
    state.still = { 0: { status: 'wait', src: null, rooms: [], view: null } satisfies SceneStill };
    const { container } = show(<OfferHero quote={quote} version={version()} />);
    expect(container.querySelector('.plan-draw')).toBeTruthy();
    expect(screen.queryByRole('img')).toBeNull();
  });

  it.each([['saver', P.saver], ['webgl', P.failed], ['failed', P.failed]] as const)('fara imagine (%s): spune de ce, iar 3D-ul ramane la un clic', (why, text) => {
    state.still = { 0: { status: 'none', src: null, rooms, view, why } satisfies SceneStill };
    show(<OfferHero quote={quote} version={version()} />);
    expect(screen.getByText(text)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: P.open })).toBeInTheDocument();
    // camerele nu se pot schimba pe o imagine care nu exista
    expect(screen.queryByRole('group')).toBeNull();
  });

  it('3D-ul nu a iesit, dar firma a trimis o poza: poza ei, cu numele ei', () => {
    state.still = { 0: { status: 'none', src: null, rooms, view, why: 'failed' } satisfies SceneStill };
    show(<OfferHero quote={quote} version={version({ attachments: [pdf, image] as never })} />);
    expect(screen.getByRole('img', { name: 'fata.jpg' })).toHaveAttribute('src', '/fata.jpg');
    expect(screen.getByText('Imagine trimisă de Firma A')).toBeInTheDocument();
  });

  it('pe un telefon care stie: camera aratata, prin camera telefonului; in rest butonul nu exista', async () => {
    const { unmount } = show(<OfferHero quote={quote} version={version()} />);
    expect(screen.queryByTestId('ar')).toBeNull();
    unmount();
    state.ar = true;
    show(<OfferHero quote={quote} version={version()} />);
    expect(await screen.findByTestId('ar')).toHaveAttribute('data-room', '0');
    fireEvent.click(screen.getByRole('button', { name: 'Dormitor' }));
    expect(screen.getByTestId('ar')).toHaveAttribute('data-room', '1');
  });

  it('oferta fara 3D: prima poza trimisa de firma', () => {
    show(<OfferHero quote={quote} version={version({ has3d: false, attachments: [pdf, image] as never })} />);
    expect(screen.getByRole('img', { name: 'fata.jpg' })).toHaveAttribute('src', '/fata.jpg');
    expect(state.asked).toHaveLength(0);
  });

  it('oferta fara nicio imagine: nu punem una de-a noastra, ci drumul spre firma', () => {
    const onAsk = vi.fn();
    const { unmount } = show(<OfferHero quote={quote} version={version({ has3d: false, attachments: [pdf] as never })} onAsk={onAsk} />);
    expect(screen.getByText(P.none)).toBeInTheDocument();
    expect(screen.queryByRole('img')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: P.ask }));
    expect(onAsk).toHaveBeenCalledTimes(1);
    unmount();
    show(<OfferHero quote={quote} version={version({ has3d: false })} />);
    expect(screen.queryByRole('button')).toBeNull();
  });
});

describe('OfferThumb', () => {
  beforeEach(() => { state.still = { 0: ready('blob:0') }; state.asked = []; });

  it('decorativa: numele firmei sta langa ea; firma fara oferta are o schita abia inceputa', () => {
    const { container, unmount } = show(<OfferThumb quote={quote} version={version()} rank={2} />);
    expect(container.firstElementChild).toHaveAttribute('aria-hidden', 'true');
    expect(container.querySelector('img')).toHaveAttribute('src', 'blob:0');
    expect(state.asked[0]).toMatchObject({ quoteId: 'q1', versionId: 'v1', rank: 2 });
    unmount();
    const empty = show(<OfferThumb quote={undefined} version={undefined} rank={3} />);
    expect(empty.container.querySelectorAll('path:not([stroke-dasharray])')).toHaveLength(3);
    expect(empty.container.querySelectorAll('path[stroke-dasharray]').length).toBeGreaterThan(3);
    expect(empty.container.querySelector('img')).toBeNull();
  });

  it('o schita nu trece drept mobila firmei: „fără imagine”, iar 3D-ul nefacut ramane anuntat', () => {
    const { unmount } = show(<OfferThumb quote={quote} version={version({ has3d: false })} rank={1} />);
    expect(screen.getByText(P.noneShort)).toBeInTheDocument();
    unmount();
    state.still = { 0: { status: 'none', src: null, rooms, view, why: 'saver' } satisfies SceneStill };
    show(<OfferThumb quote={quote} version={version()} rank={1} />);
    expect(screen.getByText(P.in3d)).toBeInTheDocument();
    expect(screen.queryByText(P.noneShort)).toBeNull();
  });
});

// pozele firmei au adrese semnate din nou la fiecare citire a ofertelor
describe('aceeasi poza, alta semnatura', () => {
  const photo = (sig: number) => version({ has3d: false, attachments: [{ ...image, downloadUrl: `https://files.test/fata.jpg?sig=${sig}` }] as never });
  const both = (sig: number) => (
    <NextIntlClientProvider locale="ro" messages={ro}>
      <OfferThumb quote={quote} version={photo(sig)} rank={1} />
      <OfferHero quote={quote} version={photo(sig)} />
    </NextIntlClientProvider>
  );
  it('raman pozele deja incarcate, in comparatie si in oferta deschisa', () => {
    const { container, rerender } = render(both(1));
    const before = [...container.querySelectorAll('img')];
    expect(before).toHaveLength(2);
    before.forEach((img) => fireEvent.load(img));
    rerender(both(2));
    const after = [...container.querySelectorAll('img')];
    expect(after.map((img, i) => img === before[i])).toEqual([true, true]);
    expect(after.map((img) => img.getAttribute('src'))).toEqual(Array(2).fill('https://files.test/fata.jpg?sig=1'));
  });
});

describe('o versiune noua cu mai putine camere', () => {
  it('arata prima ei camera, nu „nu s-a putut face”', () => {
    const page = (v: QuoteVersionDto) => <NextIntlClientProvider locale="ro" messages={ro}><OfferHero quote={quote} version={v} /></NextIntlClientProvider>;
    state.still = { 0: ready('blob:0'), 1: ready('blob:1') };
    const { rerender, container } = render(page(version()));
    fireEvent.click(screen.getByRole('button', { name: 'Dormitor' }));
    const one = [rooms[0]] as typeof rooms;
    state.still = { 0: { ...ready('blob:v2'), rooms: one }, 1: { status: 'none', src: null, rooms: one, view, why: 'failed' } };
    rerender(page(version({ id: 'v2', version: 2 })));
    expect(screen.queryByText(P.failed)).toBeNull();
    expect(container.querySelector('img')).toHaveAttribute('src', 'blob:v2');
  });

  it('fereastra 3D deschisa ramane deschisa cand vine versiunea noua', async () => {
    vi.useFakeTimers();
    const page = (v: QuoteVersionDto) => <NextIntlClientProvider locale="ro" messages={ro}><OfferHero quote={quote} version={v} /></NextIntlClientProvider>;
    state.still = { 0: ready('blob:0'), 1: ready('blob:1') };
    const { rerender } = render(page(version()));
    fireEvent.click(screen.getByRole('button', { name: P.rotate }));
    await act(async () => { await vi.advanceTimersByTimeAsync(40); });
    vi.useRealTimers();
    const open = screen.getByRole('dialog');
    rerender(page(version({ id: 'v2', version: 2 })));
    expect(screen.getByRole('dialog')).toBe(open);
  });
});
