import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NextIntlClientProvider } from 'next-intl';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { QUOTING_SEND_BLOCK_REASONS, QUOTING_SEND_PATHS, type QuotingSendOptionsDto } from '@marketplace/shared';
import { ApiError } from '@/lib/api';
import en from '../../../../messages/en.json';
import ro from '../../../../messages/ro.json';
import { DocumentsButton } from './documents-dialog';

// OR-6 — ecranul de trimitere: calea vine de la server (create / revise / reoffer / extra), fara cale se vede doar motivul;
// regimurile de TVA nepermise si impartirea pe camere au motivul pe ecran; imaginile au limita; trimiterea are cheie.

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
vi.mock('@/components/ui/toaster', () => ({ toast: { error: (m: string) => toastError(m), success: (m: string) => toastSuccess(m), message: vi.fn(), warning: vi.fn() } }));

const P = 'p1';
const S = ro.Quoting.send;
const version = (n: number) => ({ id: `v${n}`, versionNo: n, createdAt: '2026-12-10T10:00:00Z', totals: { products: 100, net: 1000, vat: 210, final: 1210 } });
const svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><rect width="10" height="10"/></svg>';

function opts(over: Partial<QuotingSendOptionsDto> = {}): QuotingSendOptionsDto {
  return {
    projectId: P,
    versionNo: 2,
    path: 'create',
    reason: null,
    quote: null,
    changeRequest: null,
    prices: [
      { vatMode: 'VAT_INCLUDED', allowed: true, reason: null, priceRon: 1210, priceEur: 242 },
      { vatMode: 'VAT_EXCLUDED', allowed: true, reason: null, priceRon: 1000, priceEur: 200 },
      { vatMode: 'NOT_VAT_PAYER', allowed: false, reason: 'VAT_PAYER', priceRon: 1000, priceEur: 200 },
    ],
    vat: { isVatPayer: true, rulesRatePercent: 21, platformRatePercent: 21 },
    eurRonRate: 5,
    defaults: {
      vatMode: 'VAT_INCLUDED',
      currency: 'RON',
      deliveryTermValue: 20,
      deliveryTermUnit: 'WORKING_DAYS',
      warrantyMonths: 24,
      includesTransport: true,
      includesAssembly: false,
      validityDays: 30,
      description: 'Bucătărie: corpuri cu fronturi MDF.',
    },
    roomSplit: { available: true, reason: null, rooms: [{ requestRoomId: 'r1', roomType: 'KITCHEN', price: 1210 }] },
    requiresDesignFee: false,
    images: [1, 2, 3, 4, 5].map((i) => ({ id: `front_2d:k${i}`, kind: 'front_2d' as const, label: `Bucătărie — perete ${i}`, previewSvg: svg })),
    maxImages: 4,
    ...over,
  };
}

let current: QuotingSendOptionsDto;
let sendResult: unknown;
async function setup(o: QuotingSendOptionsDto, messages = ro, locale = 'ro') {
  current = o;
  sendResult = { id: 'q1' };
  handler = (path, init) => {
    const m = init?.method ?? 'GET';
    if (path === `/quoting/projects/${P}/versions` && m === 'GET') return [version(2), version(1)];
    if (path === `/quoting/projects/${P}/documents`) return { items: [], used: 0, limit: 50 };
    if (path === `/quoting/projects/${P}/versions/2/send-options`) return current;
    if (path === `/quoting/projects/${P}/versions/2/send` && m === 'POST') return sendResult;
    return {};
  };
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  qc.setQueryData(['auth', 'me'], { id: 'u1' });
  render(
    <QueryClientProvider client={qc}>
      <NextIntlClientProvider locale={locale} messages={messages} timeZone="Europe/Bucharest">
        <DocumentsButton projectId={P} readOnly={false} viewCosts draftSaved />
      </NextIntlClientProvider>
    </QueryClientProvider>,
  );
  await userEvent.click(screen.getByTestId('documents-open'));
  await userEvent.click(await screen.findByTestId('documents-send'));
  await screen.findByTestId('send-panel');
}
const sendCall = () => calls.find((c) => c.path.endsWith('/versions/2/send') && c.init?.method === 'POST');

describe('SendPanel (OR-6)', () => {
  beforeEach(() => {
    calls.length = 0;
    toastError.mockReset();
    toastSuccess.mockReset();
    vi.spyOn(window, 'confirm').mockReturnValue(true);
  });

  it.each(QUOTING_SEND_PATHS)('calea %s: textul caii pe ecran si formularul', async (path) => {
    await setup(opts({ path, quote: path === 'create' ? null : { id: 'q1', status: path === 'reoffer' ? 'EXPIRED' : 'SENT', versionsUsed: path === 'extra' ? 3 : 1, versionsLimit: 3 }, changeRequest: path === 'revise' ? { id: 'c1', text: 'Mai ieftin, vă rog' } : null }));
    const box = await screen.findByTestId('send-path');
    expect(box).toHaveAttribute('data-path', path);
    expect(box).toHaveTextContent(S.paths[path]);
    if (path === 'revise') expect(screen.getByTestId('send-change-request')).toHaveTextContent('Mai ieftin, vă rog');
    if (path === 'extra') expect(box).toHaveTextContent('3 din 3');
    expect(screen.getByTestId('send-form')).toBeInTheDocument();
    expect(screen.queryByTestId('send-reason')).toBeNull();
  });

  it.each(QUOTING_SEND_BLOCK_REASONS)('fara cale (%s): doar motivul, fara formular si fara buton de trimitere', async (reason) => {
    await setup(opts({ path: null, reason }));
    const box = await screen.findByTestId('send-reason');
    expect(box).toHaveAttribute('data-reason', reason);
    expect(box).toHaveTextContent(S.reasons[reason]);
    expect(screen.queryByTestId('send-form')).toBeNull();
    expect(screen.queryByTestId('send-submit')).toBeNull();
  });

  it('campurile vin din versiune; regimul nepermis are motivul; transportul / montajul din versiune', async () => {
    await setup(opts());
    await screen.findByTestId('send-form');
    expect(screen.getByTestId('send-term')).toHaveValue('20');
    expect(screen.getByTestId('send-warranty')).toHaveValue('24');
    expect(screen.getByTestId('send-validity')).toHaveValue('30');
    expect(screen.getByTestId('send-description')).toHaveValue('Bucătărie: corpuri cu fronturi MDF.');
    expect(screen.getByTestId('send-vat-VAT_INCLUDED')).toBeChecked();
    expect(screen.getByTestId('send-vat-NOT_VAT_PAYER')).toBeDisabled();
    expect(screen.getByTestId('send-vat-reason-NOT_VAT_PAYER')).toHaveTextContent(S.vatReasons.VAT_PAYER);
    expect(screen.getByTestId('send-includes')).toHaveTextContent('Transport inclus · montaj neinclus');
  });

  it('cote diferite: regimurile cu TVA au motivul cu ambele cote; nimic permis → butonul e oprit', async () => {
    await setup(
      opts({
        prices: [
          { vatMode: 'VAT_INCLUDED', allowed: false, reason: 'RATE_DIFFERS', priceRon: 1210, priceEur: 242 },
          { vatMode: 'VAT_EXCLUDED', allowed: false, reason: 'RATE_DIFFERS', priceRon: 1000, priceEur: 200 },
          { vatMode: 'NOT_VAT_PAYER', allowed: false, reason: 'VAT_PAYER', priceRon: 1000, priceEur: 200 },
        ],
        vat: { isVatPayer: true, rulesRatePercent: 19, platformRatePercent: 21 },
      }),
    );
    expect(await screen.findByTestId('send-vat-reason-VAT_INCLUDED')).toHaveTextContent('(19%)');
    expect(screen.getByTestId('send-vat-reason-VAT_INCLUDED')).toHaveTextContent('(21%)');
    expect(screen.getByTestId('send-submit')).toBeDisabled();
  });

  it('impartirea pe camere indisponibila: bifa oprita, cu motivul', async () => {
    await setup(opts({ roomSplit: { available: false, reason: 'UNLINKED_CABINETS', rooms: [] } }));
    expect(await screen.findByTestId('send-room-prices')).toBeDisabled();
    expect(screen.getByTestId('send-room-reason')).toHaveTextContent(S.roomReasons.UNLINKED_CABINETS);
  });

  it('imaginile: implicit primele maxImages, a cincea nu se poate bifa pana nu se scoate una', async () => {
    await setup(opts());
    const boxes = await screen.findAllByTestId('send-image');
    expect(boxes.filter((b) => (b as HTMLInputElement).checked)).toHaveLength(4);
    expect(boxes[4]).toBeDisabled();
    await userEvent.click(boxes[0]);
    expect(boxes[4]).not.toBeDisabled();
    await userEvent.click(boxes[4]);
    expect(screen.getByTestId('send-images')).toHaveTextContent('4 din 4');
  });

  it('trimiterea: corpul validat, cu cheie de idempotenta; succes → mesaj si inapoi la versiuni', async () => {
    await setup(opts());
    await userEvent.selectOptions(await screen.findByTestId('send-currency'), 'EUR');
    await userEvent.click(screen.getByTestId('send-submit'));
    await waitFor(() => expect(sendCall()).toBeTruthy());
    const c = sendCall()!;
    expect((c.init!.headers as Record<string, string>)['Idempotency-Key']).toMatch(/^[0-9a-f-]{36}$/);
    expect(JSON.parse(String(c.init!.body))).toEqual({
      path: 'create',
      vatMode: 'VAT_INCLUDED',
      currency: 'EUR',
      deliveryTermValue: 20,
      deliveryTermUnit: 'WORKING_DAYS',
      warrantyMonths: 24,
      validityDays: 30,
      description: 'Bucătărie: corpuri cu fronturi MDF.',
      withRoomPrices: true,
      imageIds: ['front_2d:k1', 'front_2d:k2', 'front_2d:k3', 'front_2d:k4'],
    });
    expect(window.confirm).toHaveBeenCalledWith(expect.stringContaining('242'));
    await waitFor(() => expect(toastSuccess).toHaveBeenCalledWith(S.sent));
    expect(await screen.findByTestId('documents-send')).toBeInTheDocument();
  });

  it('garantia goala: mesajul campului, nimic trimis', async () => {
    await setup(opts({ defaults: { ...opts().defaults, warrantyMonths: null } }));
    await userEvent.click(await screen.findByTestId('send-submit'));
    expect(screen.getByTestId('send-invalid')).toHaveTextContent(S.invalid.warrantyMonths);
    expect(sendCall()).toBeUndefined();
  });

  it('proiectare platita: fara taxa nu pleaca; cu taxa, taxa si ce include sunt in corp', async () => {
    await setup(opts({ requiresDesignFee: true }));
    await userEvent.click(await screen.findByTestId('send-submit'));
    expect(screen.getByTestId('send-invalid')).toHaveTextContent(S.invalid.designFee);
    const [fee, inc] = within(screen.getByTestId('send-design-fee')).getAllByRole('textbox');
    await userEvent.type(fee, '500');
    await userEvent.type(inc, 'Randări 3D');
    await userEvent.click(screen.getByTestId('send-submit'));
    await waitFor(() => expect(sendCall()).toBeTruthy());
    expect(JSON.parse(String(sendCall()!.init!.body))).toMatchObject({ designFee: 500, designIncludes: 'Randări 3D' });
  });

  it('proiectare platita: eticheta taxei arata moneda aleasa; confirmarea arata taxa', async () => {
    await setup(opts({ requiresDesignFee: true }));
    const box = await screen.findByTestId('send-design-fee');
    expect(box).toHaveTextContent('Taxa de proiectare (lei)');
    await userEvent.selectOptions(screen.getByTestId('send-currency'), 'EUR');
    expect(box).toHaveTextContent('Taxa de proiectare (EUR)');
    expect(box).not.toHaveTextContent('lei');
    const [fee, inc] = within(box).getAllByRole('textbox');
    await userEvent.type(fee, '120,5');
    await userEvent.type(inc, 'Randări 3D');
    await userEvent.click(screen.getByTestId('send-submit'));
    await waitFor(() => expect(sendCall()).toBeTruthy());
    expect(window.confirm).toHaveBeenCalledWith(expect.stringMatching(/242.*120,50/));
    expect(JSON.parse(String(sendCall()!.init!.body))).toMatchObject({ currency: 'EUR', designFee: 120.5 });
  });

  it('taxa cu separator de mii („1.500”) e refuzata pe ecran, nu trimisa ca 1,5', async () => {
    await setup(opts({ requiresDesignFee: true }));
    const [fee, inc] = within(await screen.findByTestId('send-design-fee')).getAllByRole('textbox');
    await userEvent.type(fee, '1.500');
    await userEvent.type(inc, 'Randări 3D');
    await userEvent.click(screen.getByTestId('send-submit'));
    expect(screen.getByTestId('send-invalid')).toHaveTextContent(S.invalid.designFee);
    expect(sendCall()).toBeUndefined();
  });

  it('refuzul serverului (409 cu motiv): motivul pe ecran, ca mesaj', async () => {
    await setup(opts());
    sendResult = new ApiError('QUOTING_SEND_NOT_ALLOWED', 409, 'x', { reason: 'WAITING_FOR_CLIENT' });
    await userEvent.click(await screen.findByTestId('send-submit'));
    await waitFor(() => expect(toastError).toHaveBeenCalledWith(S.reasons.WAITING_FOR_CLIENT));
  });

  it('EN: textele caii si ale motivului exista', async () => {
    await setup(opts({ path: null, reason: 'MANAGED_EMPLOYEE' }), en as unknown as typeof ro, 'en');
    expect(await screen.findByTestId('send-reason')).toHaveTextContent(en.Quoting.send.reasons.MANAGED_EMPLOYEE);
  });
});

it('contactul ascuns din cererea clientului se citeste „…”, nu semnul de lucru', async () => {
  await setup(opts({ path: 'reoffer', quote: { id: 'q1', status: 'SENT', versionsUsed: 1, versionsLimit: 3 } as never, changeRequest: { id: 'c1', text: 'Sunați-mă la ⟦contact⟧ după ora 18.' } as never }));
  const asked = await screen.findByTestId('send-change-request');
  expect(asked).toHaveTextContent('Sunați-mă la … după ora 18.');
  expect(asked).not.toHaveTextContent('⟦');
});
