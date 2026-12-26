import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { defaultPieceConfig, quotingFromStudioSchema, type StudioDraftData } from '@marketplace/shared';
import { NextIntlClientProvider } from 'next-intl';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '@/lib/api';
import type { SessionRole } from '@/lib/session-hint';
import { SessionHintProvider } from '@/lib/session-hint-context';
import en from '../../messages/en.json';
import ro from '../../messages/ro.json';
import { SendToQuotingButton, toQuotingErrorKey } from './send-to-quoting';

// „Trimite în Ofertare”: cine vede butonul, ce pleaca la server si ce se intampla dupa raspuns.
const { calls, push, state } = vi.hoisted(() => ({
  calls: [] as { path: string; init?: RequestInit }[],
  push: vi.fn(),
  state: { data: null as unknown, mode: 'FULL', role: 'COMPANY_USER', create: (): unknown => ({ id: 'p9', number: 'OF-2026-0009', title: 'Dormitor', rooms: 1, cabinets: 1, skipped: 0 }) },
}));
vi.mock('@/lib/api', async (orig) => ({
  ...(await orig<typeof import('@/lib/api')>()),
  api: vi.fn(async (path: string, init?: RequestInit) => {
    calls.push({ path, init });
    if (path === '/auth/me') return { user: { id: 'u1', role: state.role } };
    if (path === '/quoting/access') return { mode: state.mode, permissions: { viewCosts: true, manageCatalog: true }, catalogStamp: 's1' };
    const r = state.create();
    if (r instanceof Error) throw r;
    return r;
  }),
}));
vi.mock('@/i18n/routing', () => ({ useRouter: () => ({ push }) }));
vi.mock('@/stores/studio-store', () => ({ useStudioStore: { getState: () => ({ snapshot: () => state.data }) } }));

const room = { widthM: 4, depthM: 3, wallHeightM: 2.6, wallColor: 'VAR', floorColor: 'STEJAR' };
const piece = (id: string) => ({ id, name: id, kind: 'DRESSER' as const, config: defaultPieceConfig('DRESSER'), updatedAt: 1 });
const scene = (id: string, name: string, pieceIds: string[]) => ({ id, name, room, openings: [], placements: pieceIds.map((pieceId, i) => ({ id: `${id}-${i}`, pieceId, x: i, z: 0, rotation: 0 as const })) });
const house = (activeSceneId: string): StudioDraftData => ({
  version: 3, activeSceneId, pieces: { a: piece('a'), b: piece('b'), nefolosita: piece('nefolosita') },
  scenes: [scene('s1', 'Dormitor', ['a']), scene('s2', 'Living', ['a', 'b']), scene('s3', 'Hol', [])],
});

function show(hint: SessionRole | null, messages = ro, locale = 'ro') {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <NextIntlClientProvider locale={locale} messages={messages} timeZone="Europe/Bucharest">
        <SessionHintProvider initialRole={hint}><SendToQuotingButton /></SessionHintProvider>
      </NextIntlClientProvider>
    </QueryClientProvider>,
  );
}
const posts = () => calls.filter((c) => c.init?.method === 'POST');
const bodyOf = (i: number) => JSON.parse(String(posts()[i].init!.body)) as StudioDraftData;

beforeEach(() => {
  calls.length = 0;
  push.mockClear();
  Object.assign(state, { data: house('s1'), mode: 'FULL', role: 'COMPANY_USER', create: () => ({ id: 'p9', number: 'OF-2026-0009', title: 'Dormitor', rooms: 1, cabinets: 1, skipped: 0 }) });
});

describe('Studio → Ofertare', () => {
  it('vizitatorul si clientul: niciun buton si nicio cerere la server', async () => {
    for (const hint of [null, 'CLIENT', 'ADMIN'] as const) {
      const { container, unmount } = show(hint);
      await new Promise((r) => setTimeout(r, 20));
      expect(container).toBeEmptyDOMElement();
      unmount();
    }
    expect(calls).toEqual([]);
  });

  it('firma fara acces intreg (doar citire): fara buton', async () => {
    state.mode = 'READ_ONLY';
    show('COMPANY_USER');
    await waitFor(() => expect(calls.map((c) => c.path)).toEqual(['/auth/me', '/quoting/access']));
    await new Promise((r) => setTimeout(r, 20));
    expect(screen.queryByTestId('studio-to-quoting')).toBeNull();
  });

  it('camera curenta: pleaca doar ea, cu piesele ei, valida pentru server; apoi se deschide proiectul', async () => {
    const user = userEvent.setup();
    show('COMPANY_USER');
    await user.click(await screen.findByTestId('studio-to-quoting'));
    expect(screen.getByTestId('studio-to-quoting-current')).toBeChecked();
    expect(screen.getByText('Camera „Dormitor”')).toBeInTheDocument();
    expect(screen.getByText('Toate cele 2 camere cu mobilă')).toBeInTheDocument();
    await user.click(screen.getByTestId('studio-to-quoting-create'));
    await waitFor(() => expect(push).toHaveBeenCalledWith('/quoting/p9'));
    expect(posts().map((c) => c.path)).toEqual(['/quoting/projects/from-studio']);
    expect(new Headers(posts()[0].init!.headers).get('Idempotency-Key')).toBeTruthy();
    expect([bodyOf(0).scenes.map((s) => s.id), Object.keys(bodyOf(0).pieces)]).toEqual([['s1'], ['a']]);
    expect(quotingFromStudioSchema.safeParse(bodyOf(0)).success).toBe(true);
    // cat se schimba pagina, butonul ramane oprit: a doua apasare nu face alt proiect
    expect(screen.getByTestId('studio-to-quoting-create')).toBeDisabled();
  });

  it('toate camerele cu mobila, fara cele goale; din camera goala se pot trimite doar celelalte', async () => {
    const user = userEvent.setup();
    state.data = house('s3');
    show('COMPANY_USER');
    await user.click(await screen.findByTestId('studio-to-quoting'));
    expect(screen.queryByTestId('studio-to-quoting-current')).toBeNull();
    expect(screen.getByTestId('studio-to-quoting-all')).toBeChecked();
    await user.click(screen.getByTestId('studio-to-quoting-create'));
    await waitFor(() => expect(push).toHaveBeenCalledTimes(1));
    expect([bodyOf(0).scenes.map((s) => s.id), Object.keys(bodyOf(0).pieces)]).toEqual([['s1', 's2'], ['a', 'b']]);
  });

  it('Studio gol: spune ce lipseste, fara buton de trimis', async () => {
    const user = userEvent.setup();
    state.data = { ...house('s3'), scenes: [house('s3').scenes[2]] };
    show('COMPANY_USER');
    await user.click(await screen.findByTestId('studio-to-quoting'));
    expect(screen.getByTestId('studio-to-quoting-empty')).toBeInTheDocument();
    expect(screen.queryByTestId('studio-to-quoting-create')).toBeNull();
  });

  it('eroarea serverului se arata in dialog, se poate incerca din nou cu aceeasi cheie doar cand raspunsul e necunoscut', async () => {
    const user = userEvent.setup();
    state.create = () => new ApiError('INTERNAL_ERROR' as never, 500, 'x');
    show('COMPANY_USER', en, 'en');
    await user.click(await screen.findByTestId('studio-to-quoting'));
    await user.click(screen.getByTestId('studio-to-quoting-create'));
    expect(await screen.findByTestId('studio-to-quoting-error')).toHaveTextContent('The project could not be made. Please try again.');
    await user.click(screen.getByTestId('studio-to-quoting-create'));
    await waitFor(() => expect(posts()).toHaveLength(2));
    const keys = posts().map((c) => new Headers(c.init!.headers).get('Idempotency-Key'));
    expect(keys[0]).toBe(keys[1]);
    expect(push).not.toHaveBeenCalled();
  });

  it('fiecare eroare are textul ei, in ambele limbi', () => {
    const e = (code: string, status: number, details?: unknown) => toQuotingErrorKey(new ApiError(code as never, status, 'x', details));
    const keys = [
      e('STUDIO_DRAFT_TOO_LARGE', 400), e('STUDIO_DRAFT_INVALID', 400), e('VALIDATION_ERROR', 400, { skipped: 2 }), e('VALIDATION_ERROR', 400),
      e('UNAUTHORIZED', 401), e('SUBSCRIPTION_INACTIVE', 403), e('RATE_LIMITED', 429), e('INTERNAL_ERROR', 500), toQuotingErrorKey(new TypeError('fetch')),
    ];
    expect(keys).toEqual(['tooLarge', 'invalid', 'nothing', 'tooMany', 'session', 'noAccess', 'busy', 'failed', 'failed']);
    for (const m of [ro, en]) for (const k of [...keys, 'offline']) expect((m.Studio.toQuoting.errors as Record<string, string>)[k], k).toBeTruthy();
  });
});
