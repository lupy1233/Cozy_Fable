import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { QuotingAiProposalDto } from '@marketplace/shared';
import { NextIntlClientProvider } from 'next-intl';
import { StrictMode, type ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '@/lib/api';
import en from '../../messages/en.json';
import ro from '../../messages/ro.json';
import { AiSketchButton } from './ai-proposal';
import { ImportFromRequestButton } from './import-from-request';

// OR-5 — dialogul citirii cu AI (schita in proiect, propunerea din cerere); date inventate, niciun apel real.
const calls: { path: string; init?: RequestInit }[] = [];
let handler: (path: string, init?: RequestInit) => unknown;
vi.mock('@/lib/api', async (orig) => {
  const real = await orig<typeof import('@/lib/api')>();
  return {
    ...real,
    api: vi.fn(async (path: string, init?: RequestInit) => {
      calls.push({ path, init });
      const r = handler(path, init);
      if (r instanceof Error) throw r;
      return r;
    }),
  };
});
const toastError = vi.fn();
const toastSuccess = vi.fn();
vi.mock('@/components/ui/toaster', () => ({ toast: { error: (m: string) => toastError(m), success: (m: string) => toastSuccess(m), message: vi.fn() } }));
vi.mock('@/hooks/use-billing', async (orig) => ({ ...(await orig<typeof import('@/hooks/use-billing')>()), useSubscriptionPlans: () => ({ data: [] }) }));
vi.mock('@/i18n/routing', () => ({
  Link: ({ children, href, ...rest }: { children: ReactNode; href: string }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

const PROJECT = '22222222-2222-4222-8222-222222222222';
const SLOT = '11111111-1111-4111-8111-111111111111';
const USAGE = { enabled: true, limit: 10, used: 3, periodStart: '2026-12-01', configured: true, clientPhotosEnabled: false, pack: { balance: 0, perUse: 3, canBuy: false } };
const pick = (category: string, name: string | null, fromNote = false) => ({ id: name ? `id-${name}` : null, name, category, fromNote, flag: null });
const cabinet = (key: string, tip: string, frontZone: string, front: ReturnType<typeof pick>, sale: number | null = 900) => ({
  key, wall: 0, order: 0, tip, nume: '', latime: 800, inaltime: 720, adancime: 560, cantitate: 1, usi: 2, sertare: 0, polite: 1, zonesSummary: null,
  frontZone, carcass: null, front, frontOverrides: 0, semne: ['ai'], incredere: 'mare', observatii: '', sale,
});
const PROPOSAL = {
  readId: '0a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d',
  issuedAt: 1,
  token: 'a'.repeat(64),
  model: 'claude-opus-5-5',
  response: { descriereGenerala: '', camere: [], extra: [], ipoteze: [], intrebariClient: [] },
  hints: { frontUpper: 'PAL', frontLower: 'MDF' },
  rooms: [
    {
      index: 0, tip: 'bucatarie', nume: 'Bucătărie de probă',
      materials: { carcass: pick('PAL', 'PAL alb de probă'), frontLower: pick('MDF', 'MDF de probă', true), frontUpper: pick('PAL', 'PAL stejar de probă', true), frontTall: null, worktop: null },
      walls: [],
      cabinets: [
        cabinet('ai:0a1b2c3d4e5f:0-0-0', 'buc_baza', 'frontLower', pick('MDF', 'MDF de probă', true)),
        cabinet('ai:0a1b2c3d4e5f:0-0-1', 'buc_suspendat', 'frontUpper', pick('PAL', 'PAL stejar de probă', true), null),
      ],
    },
  ],
  description: 'O bucătărie în L.',
  extra: [],
  assumptions: ['Înălțimea blatului 900 mm'],
  clientQuestions: [],
  totalSale: 900,
  usage: { ...USAGE, used: 4 },
  clientPhotosSent: false,
} as unknown as QuotingAiProposalDto;

function mount(node: ReactNode, messages = ro, locale = 'ro') {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  qc.setQueryData(['auth', 'me'], { id: 'u1' });
  render(
    <QueryClientProvider client={qc}>
      <NextIntlClientProvider locale={locale} messages={messages} timeZone="Europe/Bucharest">
        {node}
      </NextIntlClientProvider>
    </QueryClientProvider>,
  );
  return qc;
}

const SKETCHES = { items: [{ id: 's1', filename: 'schita-de-proba.png', mimeType: 'image/png', sizeBytes: 10, status: 'SAFE', url: null, createdAt: '2026-12-13T10:00:00Z' }], used: 1, limit: 50 };

beforeEach(() => {
  calls.length = 0;
  toastError.mockReset();
  toastSuccess.mockReset();
});

describe('AiSketchButton — schita in proiect', () => {
  function setup(read: () => unknown = () => PROPOSAL, usage = USAGE) {
    const onImported = vi.fn(async () => true);
    handler = (path) => {
      if (path === '/quoting/ai/usage') return usage;
      if (path.endsWith('/sketches')) return SKETCHES;
      if (path === '/quoting/ai/sketch-reads') return read();
      if (path === '/quoting/ai/imports') return { id: PROJECT, projectId: PROJECT, batchId: 'b1', added: 2, updated: 0, cabinets: 2, draftRevision: 4 };
      return {};
    };
    mount(<AiSketchButton projectId={PROJECT} readOnly={false} draftSaved onImported={onImported} />);
    return { onImported };
  }

  it('in StrictMode (ca in dev): schita gata se bifeaza singura si „Citeste” e activ (gasit in browser)', async () => {
    handler = (path) => (path === '/quoting/ai/usage' ? USAGE : path.endsWith('/sketches') ? SKETCHES : {});
    mount(
      <StrictMode>
        <AiSketchButton projectId={PROJECT} readOnly={false} draftSaved onImported={async () => true} />
      </StrictMode>,
    );
    await userEvent.click(screen.getByTestId('ai-sketch-open'));
    await waitFor(() => expect(screen.getByRole('checkbox', { name: 'schita-de-proba.png' })).toBeChecked());
    expect(screen.getByTestId('ai-read')).toBeEnabled();
  });

  it('D-OR-37: avertismentul „nu incarca datele clientului” langa incarcare si in nota (RO + EN)', async () => {
    setup();
    await userEvent.click(screen.getByTestId('ai-sketch-open'));
    expect(screen.getByTestId('sketch-no-client-data')).toHaveTextContent('Nu încărca datele clientului');
    expect(screen.getByText(/Nu scrie aici datele clientului \(nume, telefon, e-mail, adresă\)/)).toBeInTheDocument();
  });

  it('D-OR-37: EN — the warning exists', async () => {
    handler = (path) => (path === '/quoting/ai/usage' ? USAGE : path.endsWith('/sketches') ? SKETCHES : {});
    mount(<AiSketchButton projectId={PROJECT} readOnly={false} draftSaved onImported={async () => true} />, en, 'en');
    await userEvent.click(screen.getByTestId('ai-sketch-open'));
    expect(screen.getByTestId('sketch-no-client-data')).toHaveTextContent("Do not upload the client's details");
    expect(screen.getByText(/Do not write the client's details here/)).toBeInTheDocument();
  });

  it('AUR „fronturi PAL sus, MDF jos”: mentiunea pleaca, propunerea arata materialele pe zone; „Adauga” trimite corpurile bifate', async () => {
    const { onImported } = setup();
    await userEvent.click(screen.getByTestId('ai-sketch-open'));
    expect(await screen.findByTestId('ai-usage')).toHaveTextContent('3 din 10');
    await waitFor(() => expect(screen.getByRole('checkbox', { name: 'schita-de-proba.png' })).toBeChecked());
    await userEvent.type(screen.getByTestId('ai-note'), 'fronturi PAL sus, MDF jos');
    await userEvent.click(screen.getByTestId('ai-read'));
    const read = calls.find((c) => c.path === '/quoting/ai/sketch-reads')!;
    expect(JSON.parse(read.init!.body as string)).toEqual({ projectId: PROJECT, attachmentIds: ['s1'], note: 'fronturi PAL sus, MDF jos' });
    // o cheie de idempotenta noua la fiecare citire (raspunsul nu se pastreaza pe server)
    expect((read.init!.headers as Record<string, string>)['Idempotency-Key']).toMatch(/^[0-9a-f-]{36}$/);

    const materials = await screen.findByTestId('ai-room-materials');
    expect(within(materials).getByTestId('ai-zone-frontUpper')).toHaveAttribute('data-category', 'PAL');
    expect(within(materials).getByTestId('ai-zone-frontLower')).toHaveAttribute('data-category', 'MDF');
    expect(within(within(materials).getByTestId('ai-zone-frontUpper')).getByText('din mențiuni')).toBeInTheDocument();
    expect(screen.getByText('Înălțimea blatului 900 mm')).toBeInTheDocument();
    expect(screen.getByTestId('ai-total')).toHaveTextContent('(fără cele de completat)');

    await userEvent.click(screen.getByTestId('ai-add'));
    const imp = calls.find((c) => c.path === '/quoting/ai/imports')!;
    const body = JSON.parse(imp.init!.body as string);
    expect(body).toMatchObject({ readId: PROPOSAL.readId, token: PROPOSAL.token, projectId: PROJECT, keys: ['ai:0a1b2c3d4e5f:0-0-0', 'ai:0a1b2c3d4e5f:0-0-1'] });
    expect(body.claimSlotId).toBeUndefined();
    await waitFor(() => expect(onImported).toHaveBeenCalled());
    expect(toastSuccess).toHaveBeenCalledWith('2 corpuri au intrat în proiect.');
  });

  it('limita lunii: mesajul cu cifra planului; furnizorul cazut: „nu s-a numarat”', async () => {
    let n = 0;
    setup(() => (n++ === 0 ? new ApiError('PLAN_LIMIT_REACHED', 403, 'x', { feature: 'AI_SKETCH_READS', limit: 10 }) : new ApiError('AI_PROVIDER_UNAVAILABLE', 503, 'x', { reason: 'UNAVAILABLE' })));
    await userEvent.click(screen.getByTestId('ai-sketch-open'));
    await waitFor(() => expect(screen.getByTestId('ai-read')).toBeEnabled());
    await userEvent.click(screen.getByTestId('ai-read'));
    await waitFor(() => expect(toastError).toHaveBeenCalledWith(expect.stringContaining('toate cele 10 citiri AI')));
    await userEvent.click(screen.getByTestId('ai-read'));
    await waitFor(() => expect(toastError).toHaveBeenLastCalledWith(expect.stringContaining('Citirea nu s-a numărat')));
    // doua citiri, doua chei diferite
    const keys = calls.filter((c) => c.path === '/quoting/ai/sketch-reads').map((c) => (c.init!.headers as Record<string, string>)['Idempotency-Key']);
    expect(new Set(keys).size).toBe(2);
  });

  it('revizia: in timpul citirii dialogul nu se inchide; „Inapoi” pastreaza propunerea („Vezi propunerea”, fara alta citire)', async () => {
    let release: (v: unknown) => void = () => undefined;
    setup(() => new Promise((r) => { release = r; }));
    await userEvent.click(screen.getByTestId('ai-sketch-open'));
    await waitFor(() => expect(screen.getByTestId('ai-read')).toBeEnabled());
    await userEvent.click(screen.getByTestId('ai-read'));
    expect(screen.getByRole('button', { name: 'Renunță' })).toBeDisabled();
    await userEvent.keyboard('{Escape}');
    expect(screen.getByTestId('ai-sketch-dialog')).toBeInTheDocument();
    release(PROPOSAL);
    await screen.findByTestId('ai-proposal');
    await userEvent.click(screen.getByRole('button', { name: 'Înapoi' }));
    await userEvent.click(screen.getByTestId('ai-show-proposal'));
    expect(await screen.findByTestId('ai-proposal')).toBeInTheDocument();
    expect(calls.filter((c) => c.path === '/quoting/ai/sketch-reads')).toHaveLength(1);
  });

  it('revizia: stergerea esuata a unei schite arata eroarea', async () => {
    setup();
    const base = handler;
    handler = (path, init) => (init?.method === 'DELETE' ? new ApiError('FORBIDDEN', 403, 'x') : base(path, init));
    await userEvent.click(screen.getByTestId('ai-sketch-open'));
    await userEvent.click(await screen.findByRole('button', { name: 'Șterge schița' }));
    await waitFor(() => expect(toastError).toHaveBeenCalled());
  });

  it('la limita, butonul „Citeste” e inactiv (nicio cerere)', async () => {
    setup(undefined, { ...USAGE, used: 10 });
    await userEvent.click(screen.getByTestId('ai-sketch-open'));
    expect(await screen.findByTestId('ai-usage')).toHaveTextContent('10 din 10');
    expect(screen.getByTestId('ai-read')).toBeDisabled();
  });
});

describe('Propunerea AI din cerere (fisa preluarii)', () => {
  const ACCESS = { mode: 'FULL', readOnlyReason: null, lastExpired: null, permissions: { viewCosts: false, manageCatalog: false }, engineVersion: 'x', today: '2026-12-13', catalogStamp: null };
  const ROOMS = [
    { id: 'r1', roomType: 'KITCHEN', has3d: false },
    { id: 'r2', roomType: 'PIECE_WARDROBE', has3d: true },
  ];
  function setup(usage = USAGE, messages = ro, locale = 'ro') {
    handler = (path) => {
      if (path === '/quoting/access') return ACCESS;
      if (path === '/quoting/ai/usage') return usage;
      if (path === '/quoting/ai/request-proposals') return PROPOSAL;
      if (path === '/quoting/ai/imports') return { id: PROJECT, projectId: PROJECT, batchId: 'b1', added: 2, updated: 0, cabinets: 2, draftRevision: 1 };
      return {};
    };
    mount(<ImportFromRequestButton claimSlotId={SLOT} claimStatus="ACTIVE" rooms={ROOMS} />, messages, locale);
  }

  it('bucataria bifata din oficiu, camera cu 3D nu; fara poze: textul o spune; „Adauga” in proiectul preluarii', async () => {
    setup();
    await userEvent.click(await screen.findByTestId('ai-request-open'));
    const rooms = await screen.findAllByTestId('ai-room');
    expect(within(rooms[0]).getByRole('checkbox')).toBeChecked();
    expect(within(rooms[1]).getByRole('checkbox')).not.toBeChecked();
    expect(await screen.findByText(/Pozele clientului nu se trimit/)).toBeInTheDocument();
    // textul vine dupa contor (comutatorul din Admin); cu comutatorul pornit, cel fara poze lipseste
    expect(screen.getByText(/trec înaintea răspunsurilor clientului/)).toBeInTheDocument();
    expect(screen.queryByText(/pe schiță/)).toBeNull();
    await userEvent.click(screen.getByTestId('ai-read'));
    const read = calls.find((c) => c.path === '/quoting/ai/request-proposals')!;
    expect(JSON.parse(read.init!.body as string)).toEqual({ claimSlotId: SLOT, roomIds: ['r1'], note: '' });
    await userEvent.click(await screen.findByTestId('ai-add'));
    const imp = calls.find((c) => c.path === '/quoting/ai/imports')!;
    expect(JSON.parse(imp.init!.body as string)).toMatchObject({ claimSlotId: SLOT });
    expect(await screen.findByTestId('ai-open-project')).toHaveAttribute('href', `/quoting/${PROJECT}`);
  });

  it('EN: textele exista (comutatorul de poze pornit)', async () => {
    setup({ ...USAGE, clientPhotosEnabled: true }, en as unknown as typeof ro, 'en');
    await userEvent.click(await screen.findByTestId('ai-request-open'));
    expect(await screen.findByText(/the photos of those rooms/)).toBeInTheDocument();
    expect(screen.queryByText(/client photos are not sent/)).toBeNull();
    expect(screen.getByTestId('ai-usage')).toHaveTextContent('3 of 10 (7 left)');
  });
});

// D-OR-41 — aceleasi reguli in ambele dialoguri: intai luna, apoi mesajele cumparate, o citire cere pretul ei intreg
describe.each([
  { name: 'citirea schitei', open: 'ai-sketch-open', path: '/quoting/ai/sketch-reads', what: 'citirea unei schițe', whatEn: 'reading a sketch', failed: 'Citirea' },
  { name: 'propunerea din cerere', open: 'ai-request-open', path: '/quoting/ai/request-proposals', what: 'propunerea din cerere', whatEn: 'the proposal from the request', failed: 'Propunerea' },
])('Mesajele cumparate, $name', ({ open, path: readPath, what, whatEn, failed }) => {
  const OWNER = { myRole: 'OWNER', permissions: ['QUOTING_USE', 'BILLING_MANAGE'] };
  const EMPLOYEE = { myRole: 'EMPLOYEE_MANAGED', permissions: ['QUOTING_USE'] };
  const capital = (t: string) => t[0].toUpperCase() + t.slice(1);
  const over = (balance: number, canBuy = true, more: Partial<typeof USAGE> = {}) => ({ ...USAGE, used: 10, ...more, pack: { balance, perUse: 3, canBuy } });
  let server: { usage: typeof USAGE; company: unknown; read: () => unknown };
  beforeEach(() => {
    server = { usage: USAGE, company: OWNER, read: () => PROPOSAL };
  });

  async function show(locale: 'ro' | 'en' = 'ro') {
    handler = (path) => {
      if (path === '/quoting/access') return { mode: 'FULL', readOnlyReason: null, lastExpired: null, permissions: { viewCosts: false, manageCatalog: false }, engineVersion: 'x', today: '2026-12-13', catalogStamp: null };
      if (path === '/quoting/ai/usage') return server.usage;
      if (path === '/companies/me') return server.company;
      if (path.endsWith('/sketches')) return SKETCHES;
      return path === readPath ? server.read() : {};
    };
    const qc = mount(
      open === 'ai-sketch-open' ? (
        <AiSketchButton projectId={PROJECT} readOnly={false} draftSaved onImported={async () => true} />
      ) : (
        <ImportFromRequestButton claimSlotId={SLOT} claimStatus="ACTIVE" rooms={[{ id: 'r1', roomType: 'KITCHEN', has3d: false }]} />
      ),
      (locale === 'ro' ? ro : en) as typeof ro,
      locale,
    );
    await userEvent.click(await screen.findByTestId(open));
    return qc;
  }
  const line = () => screen.findByTestId('ai-usage');
  const sent = () => calls.filter((c) => c.path === readPath).length;
  const startRead = async () => {
    await waitFor(() => expect(screen.getByTestId('ai-read')).toBeEnabled());
    await userEvent.click(screen.getByTestId('ai-read'));
  };

  it('in timpul lunii: contorul de pana acum si cate mesaje sunt cumparate', async () => {
    server.usage = { ...USAGE, pack: { balance: 42, perUse: 3, canBuy: true } };
    await show();
    expect((await line()).textContent).toBe('Citiri AI luna aceasta: 3 din 10 (mai ai 7). Ai și 42 de mesaje cumpărate.');
  });

  it('luna terminata, destule cumparate: pretul se spune inainte, citirea porneste, iar portofelul si chatul se recitesc', async () => {
    server.usage = over(42);
    server.read = () => ({ ...PROPOSAL, usage: over(39) });
    const qc = await show();
    const others = [['billing', 'ai-messages'], ['billing', 'ai-messages', 'history'], ['quoting', 'ai-chat3d-usage']];
    for (const key of others) qc.setQueryData(key, {});
    expect(await line()).toHaveTextContent(`Citirile din abonament s-au terminat luna asta. Se folosesc mesajele cumpărate: ${what} ia 3, iar tu mai ai 42.`);
    await startRead();
    await screen.findByTestId('ai-proposal');
    for (const key of others) expect(qc.getQueryState(key)?.isInvalidated).toBe(true);
    await userEvent.click(screen.getByRole('button', { name: 'Înapoi' }));
    expect(await line()).toHaveTextContent('iar tu mai ai 39.');
  });

  it('2 cumparate la un pret de 3: ce lipseste si de cand; proprietarul are legatura, angajatul afla cine poate cumpara', async () => {
    server.usage = over(2);
    const short = `Citirile din abonament s-au terminat luna asta și se refac pe 1 ianuarie. ${capital(what)} ia 3 mesaje cumpărate: ai 2, mai lipsește 1.`;
    await show();
    const link = await screen.findByRole('link', { name: 'Cumpără mesaje (se deschide în filă nouă)' });
    expect(link).toHaveAttribute('href', '/marketplace/wallet#ai-messages');
    expect(link).toHaveAttribute('target', '_blank');
    expect(await line()).toHaveTextContent(short);
    expect(await line()).not.toHaveTextContent('Doar proprietarul');
    expect(screen.getByTestId('ai-read')).toBeDisabled();
    cleanup();
    server.company = EMPLOYEE;
    await show();
    await screen.findByText(/Doar proprietarul sau un manager al firmei poate cumpăra mesaje\./);
    expect(await line()).toHaveTextContent(short);
    expect(screen.queryByTestId('ai-buy')).toBeNull();
    expect(screen.getByTestId('ai-read')).toBeDisabled();
    expect(sent()).toBe(0);
  });

  it('la limita, nimic cumparat si nimic in vanzare: exact randul de dinainte, pentru proprietar si pentru angajat', async () => {
    server.usage = over(0, false);
    for (const company of [OWNER, EMPLOYEE]) {
      server.company = company;
      await show();
      expect((await line()).textContent).toBe('Citiri AI luna aceasta: 10 din 10 (mai ai 0).');
      expect(screen.queryByTestId('ai-buy')).toBeNull();
      expect(screen.getByTestId('ai-read')).toBeDisabled();
      cleanup();
    }
  });

  it('limita lunara 0: doar cu mesaje cumparate, fara „0 din 0”; fara ele, functia nu e in plan', async () => {
    server.usage = over(5, false, { limit: 0, used: 0 });
    await show();
    expect(await line()).toHaveTextContent(`Abonamentul nu include citiri lunare. Se folosesc mesajele cumpărate: ${what} ia 3, iar tu mai ai 5.`);
    expect(await line()).not.toHaveTextContent('0 din 0');
    await waitFor(() => expect(screen.getByTestId('ai-read')).toBeEnabled());
    cleanup();
    server.usage = over(0, false, { limit: 0, used: 0 });
    await show();
    expect((await line()).textContent).toBe('Citirea schițelor cu AI nu e inclusă în planul firmei.');
    expect(screen.getByTestId('ai-read')).toBeDisabled();
  });

  it('AI-ul oprit sau functia in afara planului: textele de dinainte, si cand in cont au ramas mesaje cumparate', async () => {
    for (const [usage, text] of [
      [{ ...over(42, false), configured: false }, 'Cititorul AI nu e pornit încă pe platformă.'],
      [over(42, false, { enabled: false, limit: 0, used: 0 }), 'Citirea schițelor cu AI nu e inclusă în planul firmei.'],
    ] as const) {
      server.usage = usage;
      await show();
      expect((await line()).textContent).toBe(text);
      expect(screen.getByTestId('ai-read')).toBeDisabled();
      cleanup();
    }
  });

  it('refuz sosit dupa trimitere: motivul cu cifrele serverului, contorul recitit, mentiunile raman scrise', async () => {
    server.usage = over(42);
    server.read = () => {
      server.usage = over(2); // un coleg a folosit intre timp restul
      return new ApiError('PLAN_LIMIT_REACHED', 403, 'x', { feature: 'AI_SKETCH_READS', limit: 10, periodStart: '2026-12-01', packBalance: 2, packPerUse: 3 });
    };
    await show();
    await userEvent.type(screen.getByTestId('ai-note'), 'fronturi PAL sus');
    await startRead();
    await waitFor(() => expect(toastError).toHaveBeenCalledWith(`${failed} nu a pornit: ia 3 mesaje cumpărate și mai ai 2.`));
    await waitFor(async () => expect(await line()).toHaveTextContent('ai 2, mai lipsește 1.'));
    expect(screen.getByTestId('ai-note')).toHaveValue('fronturi PAL sus');
    expect(screen.getByTestId('ai-read')).toBeDisabled();
    expect(sent()).toBe(1);
  });

  it('acelasi refuz la o firma fara pachete (serverul trimite „0 cumparate”): textul de dinainte', async () => {
    server.read = () => {
      server.usage = over(0, false);
      return new ApiError('PLAN_LIMIT_REACHED', 403, 'x', { feature: 'AI_SKETCH_READS', limit: 10, periodStart: '2026-12-01', packBalance: 0, packPerUse: 3 });
    };
    await show();
    await startRead();
    await waitFor(() => expect(toastError).toHaveBeenCalledWith('Ai folosit toate cele 10 citiri AI ale lunii. Limita se reface la începutul lunii viitoare sau cu un plan mai mare.'));
  });

  it('EN', async () => {
    server.usage = over(42);
    await show('en');
    expect(await line()).toHaveTextContent(`The AI reads in your plan are used up for this month. Your bought messages are used now: ${whatEn} takes 3, and you have 42 left.`);
    cleanup();
    server.usage = over(2);
    server.company = EMPLOYEE;
    await show('en');
    await screen.findByText(/Only the owner or a manager can buy messages\./);
    expect(await line()).toHaveTextContent(`start again on January 1. ${capital(whatEn)} takes 3 bought messages: you have 2, so you need 1 more.`);
  });
});

it('mai multe schite bifate: tot o citire, deci un singur pret, spus pentru toate', async () => {
  handler = (path) => {
    if (path === '/quoting/ai/usage') return { ...USAGE, used: 10, pack: { balance: 42, perUse: 3, canBuy: true } };
    return path.endsWith('/sketches') ? { ...SKETCHES, items: [...SKETCHES.items, { ...SKETCHES.items[0], id: 's2', filename: 'a-doua.png' }] } : {};
  };
  mount(<AiSketchButton projectId={PROJECT} readOnly={false} draftSaved onImported={async () => true} />);
  await userEvent.click(screen.getByTestId('ai-sketch-open'));
  await waitFor(() => expect(screen.getByTestId('ai-usage')).toHaveTextContent('citirea schițelor bifate ia 3'));
  await userEvent.click(screen.getByRole('checkbox', { name: 'a-doua.png' }));
  expect(screen.getByTestId('ai-usage')).toHaveTextContent('citirea unei schițe ia 3');
});
