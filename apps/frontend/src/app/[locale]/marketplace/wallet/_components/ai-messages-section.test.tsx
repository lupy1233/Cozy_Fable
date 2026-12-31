import { fireEvent, render, screen, within } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import {
  AI_MESSAGES_BLOCK_REASONS,
  resolvePlanFeatures,
  type AiMessageHistoryItemDto,
  type AiMessagesDto,
  type SubscriptionPlanDto,
} from '@marketplace/shared';
import { describe, expect, it, vi } from 'vitest';
import en from '../../../../../messages/en.json';
import ro from '../../../../../messages/ro.json';
import { AiMessageHistory } from './ai-message-history';
import { AiMessagesSection, aiMessagesShown } from './ai-messages-section';

// D-OR-41: ce spune sectiunea in fiecare situatie, cu pluralele in ambele limbi. Pagina intreaga are testele ei (page.test).
const T = ro.Billing.aiMessages;
const pack = (messages: number, priceRon = 100) => ({ id: `p${messages}`, messages, priceRon, vatRate: 21, vatRon: 21, totalRon: 121 });
const ai = (over: Partial<AiMessagesDto> = {}): AiMessagesDto => ({
  balance: 42,
  perUse: { AI_SKETCH_READS: 3, AI_3D_CHAT: 1 },
  periodStart: '2026-12-01',
  plan: [
    { feature: 'AI_SKETCH_READS', enabled: true, limit: 30, used: 30 },
    { feature: 'AI_3D_CHAT', enabled: true, limit: 150, used: 150 },
  ],
  blocked: null,
  packages: [pack(50)],
  ...over,
});
const plan = (tier: string, priceRon: number, over: Partial<SubscriptionPlanDto> = {}) =>
  ({ id: tier, tier, nameRo: tier, nameEn: tier, priceRon, features: resolvePlanFeatures([]), ...over }) as SubscriptionPlanDto;
const withAi = (tier: string, priceRon: number) =>
  plan(tier, priceRon, { features: { ...resolvePlanFeatures([]), AI_3D_CHAT: { enabled: true, limit: 150 } } });

const wrap = (ui: React.ReactNode, locale: 'ro' | 'en' = 'ro') => (
  <NextIntlClientProvider locale={locale} messages={locale === 'ro' ? ro : en} timeZone="Europe/Bucharest">
    {ui}
  </NextIntlClientProvider>
);
function show(data: AiMessagesDto, { locale = 'ro', ...props }: Partial<React.ComponentProps<typeof AiMessagesSection>> & { locale?: 'ro' | 'en' } = {}) {
  const onBuy = vi.fn();
  render(wrap(<AiMessagesSection data={data} plans={[]} canBuy readOnly={false} payDisabled={false} onBuy={onBuy} {...props} />, locale));
  return { onBuy };
}
const line = (feature: 'AI_3D_CHAT' | 'AI_SKETCH_READS') => screen.getByTestId(`ai-plan-${feature}`);

describe('aiMessagesShown', () => {
  it('cu mesaje in cont, mereu; fara ele, doar cand chiar se poate cumpara', () => {
    expect(aiMessagesShown(ai({ balance: 1, packages: [] }))).toBe(true);
    for (const blocked of AI_MESSAGES_BLOCK_REASONS) {
      expect(aiMessagesShown(ai({ balance: 1, blocked })), blocked).toBe(true);
      expect(aiMessagesShown(ai({ balance: 0, blocked })), blocked).toBe(false);
    }
    expect(aiMessagesShown(ai({ balance: 0 }))).toBe(true);
    expect(aiMessagesShown(ai({ balance: 0, packages: [] }))).toBe(false);
    for (const nothing of [null, undefined, [] as unknown as AiMessagesDto]) expect(aiMessagesShown(nothing)).toBe(false);
  });
});

describe('Mesaje AI: ce mai da abonamentul si cat ia o folosire', () => {
  it('ajung doar pentru chat: citirea spune cate ii trebuie', () => {
    show(ai({ balance: 2 }));
    expect(line('AI_3D_CHAT')).toHaveTextContent('S-au terminat. Acum fiecare mesaj trimis ia 1 din mesajele cumpărate.');
    expect(line('AI_SKETCH_READS')).toHaveTextContent('S-au terminat. Pentru citirea unei schițe sau propunerea din cerere îți trebuie 3 mesaje cumpărate.');
  });

  it('niciun mesaj cumparat: amandoua spun cate trebuie', () => {
    show(ai({ balance: 0 }));
    expect(line('AI_3D_CHAT')).toHaveTextContent('Pentru fiecare mesaj trimis îți trebuie 1 mesaj cumpărat.');
    expect(line('AI_SKETCH_READS')).toHaveTextContent('îți trebuie 3 mesaje cumpărate.');
  });

  it('functia pe care planul nu o are lipseste; cu limita 0 se folosesc doar cele cumparate', () => {
    show(
      ai({
        plan: [
          { feature: 'AI_SKETCH_READS', enabled: false, limit: 30, used: 0 },
          { feature: 'AI_3D_CHAT', enabled: true, limit: 0, used: 0 },
        ],
      }),
    );
    expect(screen.queryByTestId('ai-plan-AI_SKETCH_READS')).not.toBeInTheDocument();
    expect(line('AI_3D_CHAT')).toHaveTextContent('Chatul 3Dnimic inclusFiecare mesaj trimis ia 1 din mesajele cumpărate.');
    // nimic lunar, deci nimic de refacut luna viitoare
    expect(screen.queryByText(/se refac pe/)).not.toBeInTheDocument();
  });

  it('decembrie se reface pe 1 ianuarie, ianuarie pe 1 februarie', () => {
    const { rerender } = render(wrap(<AiMessagesSection data={ai()} plans={[]} canBuy readOnly={false} payDisabled={false} onBuy={vi.fn()} />));
    expect(screen.getByText('Cele din abonament se refac pe 1 ianuarie.')).toBeInTheDocument();
    rerender(wrap(<AiMessagesSection data={ai({ periodStart: '2027-01-01' })} plans={[]} canBuy readOnly={false} payDisabled={false} onBuy={vi.fn()} />));
    expect(screen.getByText('Cele din abonament se refac pe 1 februarie.')).toBeInTheDocument();
  });
});

describe('Mesaje AI: pachetele', () => {
  it('„Cumpără” trimite pachetul ales; oprit cat o plata e in curs sau platile sunt oprite', () => {
    const { onBuy } = show(ai({ packages: [pack(50), pack(150, 250)] }));
    fireEvent.click(screen.getByRole('button', { name: 'Cumpără pachetul de 150 de mesaje AI' }));
    expect(onBuy).toHaveBeenCalledWith(pack(150, 250));
    show(ai({ packages: [pack(400)] }), { payDisabled: true });
    expect(screen.getByRole('button', { name: 'Cumpără pachetul de 400 de mesaje AI' })).toBeDisabled();
  });

  it('mesaje in cont si nimic in vanzare: soldul si luna, fara loc pentru pachete', () => {
    show(ai({ packages: [] }), { canBuy: false, readOnly: true });
    expect(screen.getByTestId('ai-messages-balance')).toHaveTextContent('42');
    expect(screen.queryByRole('article')).not.toBeInTheDocument();
    expect(screen.queryByText(T.whoBuys)).not.toBeInTheDocument();
  });

  it.each([
    ['ro', ['1 mesaj AI', '2 mesaje AI', '19 mesaje AI', '20 de mesaje AI', '101 mesaje AI', '120 de mesaje AI']],
    ['en', ['1 AI message', '2 AI messages', '19 AI messages', '20 AI messages', '101 AI messages', '120 AI messages']],
  ] as const)('pluralele din titluri si din numele butoanelor (%s)', (locale, names) => {
    show(ai({ packages: [1, 2, 19, 20, 101, 120].map((n) => pack(n)) }), { locale });
    expect(screen.getAllByRole('heading', { level: 3 }).map((h) => h.textContent)).toEqual(names);
    expect(screen.getAllByRole('button').map((b) => b.getAttribute('aria-label'))).toEqual(
      names.map((n) => (locale === 'ro' ? `Cumpără pachetul de ${n}` : `Buy the pack of ${n}`)),
    );
  });
});

describe('Mesaje AI: soldul asteapta', () => {
  const PLANS = [plan('Silver', 199), withAi('Platinum', 599), withAi('Gold', 299)];

  it.each([
    ['NO_ACTIVE_SUBSCRIPTION', T.blocked.NO_ACTIVE_SUBSCRIPTION, ro.Marketplace.subscriptionStatus.reactivate],
    ['PLAN_WITHOUT_AI', 'Planul firmei tale nu include AI-ul din Ofertare, așa că mesajele așteaptă în cont până la un plan care îl include, de exemplu Gold.', T.seePlans],
    ['AI_NOT_CONFIGURED', T.blocked.AI_NOT_CONFIGURED, null],
  ] as const)('%s: de ce si ce e de facut; nimic de cumparat', (blocked, text, action) => {
    show(ai({ blocked, packages: [pack(50)] }), { plans: PLANS });
    expect(screen.getByTestId('ai-messages-balance')).toHaveTextContent('42');
    expect(screen.getByText(text)).toBeInTheDocument();
    expect(screen.queryAllByRole('link').map((a) => [a.textContent, a.getAttribute('href')])).toEqual(action ? [[action, '#subscription']] : []);
    expect(screen.queryByRole('article')).not.toBeInTheDocument();
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });

  it('angajatul citeste motivul, fara butonul care duce la plata; planurile necunoscute = propozitia fara exemplu', () => {
    show(ai({ blocked: 'PLAN_WITHOUT_AI' }), { plans: undefined, canBuy: false, readOnly: true });
    expect(screen.getByText(/până la un plan care îl include\.$/)).toBeInTheDocument();
    expect(screen.queryByRole('link')).not.toBeInTheDocument();
  });
});

describe('Istoricul mesajelor AI', () => {
  const move = (over: Partial<AiMessageHistoryItemDto> = {}): AiMessageHistoryItemDto => ({
    id: 'm1', createdAt: '2026-12-29T10:15:00.000Z', type: 'USE', amount: 1, feature: 'AI_3D_CHAT', memberName: null, ...over,
  });
  const list = (props: Partial<React.ComponentProps<typeof AiMessageHistory>> = {}, locale: 'ro' | 'en' = 'ro') =>
    render(wrap(<AiMessageHistory pending={false} error={false} items={[]} hasMore={false} loadingMore={false} onLoadMore={vi.fn()} {...props} />, locale));

  it('fara miscari nu apare nimic, nici titlul', () => {
    expect(list().container).toBeEmptyDOMElement();
    expect(list({ items: undefined }).container).toBeEmptyDOMElement();
  });

  it('eroare: spune ca nu s-a putut incarca', () => {
    list({ items: undefined, error: true });
    expect(screen.getByRole('alert')).toHaveTextContent(ro.Billing.history.loadFailed);
  });

  it('cat se incarca pagina urmatoare, butonul e oprit', () => {
    list({ items: [move()], hasMore: true, loadingMore: true });
    expect(screen.getByRole('button', { name: T.history.loadMoreAria })).toBeDisabled();
    expect(within(screen.getByRole('list', { name: T.history.title })).getAllByRole('listitem')).toHaveLength(1);
  });

  it('o folosire fara functie cunoscuta are totusi un nume', () => {
    list({ items: [move({ feature: null })] });
    expect(screen.getByTestId('ai-message-history-row')).toHaveTextContent(T.history.kind.USE);
  });

  it.each([
    ['ro', ['-1 mesaj', '-2 mesaje', '-19 mesaje', '-20 de mesaje', '-101 mesaje', '-120 de mesaje']],
    ['en', ['-1 message', '-2 messages', '-19 messages', '-20 messages', '-101 messages', '-120 messages']],
  ] as const)('pluralele sumelor (%s)', (locale, amounts) => {
    list({ items: [1, 2, 19, 20, 101, 120].map((amount) => move({ id: String(amount), amount })) }, locale);
    expect(screen.getAllByTestId('ai-message-history-row').map((r) => r.querySelector('.adm-rowend')?.textContent)).toEqual(amounts);
  });
});
