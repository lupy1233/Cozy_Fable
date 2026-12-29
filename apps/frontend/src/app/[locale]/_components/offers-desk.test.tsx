import { act, fireEvent, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { NextIntlClientProvider } from 'next-intl';
import { useState } from 'react';
import type { ChatThreadDto, QuoteDto } from '@marketplace/shared';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import ro from '../../../messages/ro.json';
import { OffersDesk } from './offers-desk';

// Trecerea de la o firma la alta: panoul conversatiei se monteaza din nou, dar ce ai inceput sa scrii ramane la firma lui.
const state = vi.hoisted(() => ({ sending: [] as { ok: () => void; fail: () => void }[], bodies: [] as unknown[] }));
vi.mock('@/hooks/use-chat', () => ({
  useMessages: () => ({ data: [], isPending: false, isSuccess: true }),
  useSendMessage: () => ({
    isPending: false,
    mutateAsync: (input: { body?: string }) => {
      state.bodies.push(input.body);
      return new Promise<void>((ok, fail) => { state.sending.push({ ok, fail: () => fail(new TypeError('Failed to fetch')) }); });
    },
  }),
  useUploadChatAttachment: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useMarkThreadRead: () => ({ mutate: vi.fn() }),
}));
vi.mock('./offer-picture', () => ({ FurnitureSketch: () => null, OfferHero: () => null }));
vi.mock('./offer-card', () => ({ OfferCard: (p: { negotiationEnded?: boolean }) => <i data-testid="offer" data-ended={String(!!p.negotiationEnded)} /> }));
vi.stubGlobal('IntersectionObserver', class { observe() {} disconnect() {} });

const thread = (id: string, companyName: string, over: Partial<ChatThreadDto> = {}) =>
  ({ id: `th-${id}`, claimSlotId: `sl-${id}`, requestId: 'r1', companyName, unreadCount: 0, claimStatus: 'ACTIVE', readOnly: false, negotiationEndedByCompany: false, lastMessage: null, createdAt: '2026-12-21T10:00:00.000Z', ...over }) as unknown as ChatThreadDto;
const both = [thread('a', 'Alfa'), thread('b', 'Beta')];

function Desk({ threads = both, quotes = new Map() }: { threads?: ChatThreadDto[]; quotes?: Map<string, QuoteDto> }) {
  const [slot, setSlot] = useState(threads[0].claimSlotId);
  return <OffersDesk threads={threads} quoteByClaim={quotes} selected={threads.find((t) => t.claimSlotId === slot)!} onSelect={setSlot} includesPaidDesign={false} others={1} />;
}
const show = (ui: React.ReactNode) =>
  render(
    <NextIntlClientProvider locale="ro" messages={ro} timeZone="Europe/Bucharest">
      <QueryClientProvider client={new QueryClient()}>{ui}</QueryClientProvider>
    </NextIntlClientProvider>,
  );
const go = (name: string) => fireEvent.click(screen.getByRole('tab', { name: new RegExp(name) }));
const field = () => screen.getByRole('textbox');
const write = (value: string) => fireEvent.change(field(), { target: { value } });
const send = () => fireEvent.click(screen.getByRole('button', { name: ro.Chat.send }));
const answer = (how: 'ok' | 'fail', i = 0) => act(async () => state.sending[i][how]());

describe('OffersDesk — ciorna mesajului', () => {
  beforeEach(() => { state.sending = []; state.bodies = []; });

  it('ramane la firma ei: nu trece la alta si te asteapta la intoarcere', () => {
    show(<Desk />);
    write('Vreau blat mai gros');
    go('Beta');
    expect(field()).toHaveValue('');
    write('Aveți mostre?');
    go('Alfa');
    expect(field()).toHaveValue('Vreau blat mai gros');
    go('Beta');
    expect(field()).toHaveValue('Aveți mostre?');
  });

  it('mesajul trimis nu se intoarce ca ciorna', async () => {
    show(<Desk />);
    write('Vreau blat mai gros');
    send();
    await answer('ok');
    expect(field()).toHaveValue('');
    go('Beta');
    go('Alfa');
    expect(field()).toHaveValue('');
  });

  it('nici cand a trecut la alta firma inainte sa plece: altfel l-ar trimite a doua oara', async () => {
    show(<Desk />);
    write('Vreau blat mai gros');
    send();
    write('Vreau blat mai gros și încă ceva');
    go('Beta');
    write('Aveți mostre?');
    await answer('ok');
    expect(field()).toHaveValue('Aveți mostre?');
    go('Alfa');
    expect(field()).toHaveValue('și încă ceva');
    expect(state.bodies).toEqual(['Vreau blat mai gros']);
  });

  it('intors cat e inca pe drum: campul e gol; daca nu a plecat, textul il asteapta', async () => {
    show(<Desk />);
    write('Vreau blat mai gros');
    send();
    go('Beta');
    go('Alfa');
    expect(field()).toHaveValue('');
    go('Beta');
    await answer('fail');
    go('Alfa');
    expect(field()).toHaveValue('Vreau blat mai gros');
  });
});

describe('OffersDesk — firma care a incheiat negocierea', () => {
  it('oferta afla din conversatie, deci nu mai propune o modificare pe care serverul ar refuza-o', () => {
    const quote = { id: 'q', claimSlotId: 'sl-a', status: 'SENT', versions: [] } as unknown as QuoteDto;
    const { unmount } = show(<Desk threads={[thread('a', 'Alfa', { negotiationEndedByCompany: true })]} quotes={new Map([['sl-a', quote]])} />);
    expect(screen.getByTestId('offer')).toHaveAttribute('data-ended', 'true');
    unmount();
    show(<Desk threads={[thread('a', 'Alfa')]} quotes={new Map([['sl-a', quote]])} />);
    expect(screen.getByTestId('offer')).toHaveAttribute('data-ended', 'false');
  });
});
