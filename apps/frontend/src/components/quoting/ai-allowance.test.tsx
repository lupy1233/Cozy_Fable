import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, render, renderHook, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { useState, type ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '@/lib/api';
import en from '../../messages/en.json';
import ro from '../../messages/ro.json';
import { AiAllowanceNote, aiAllowance, monthRestart, useAiRefusal, type AiUsage, type AiUse } from './ai-allowance';

// D-OR-41 — regula „mai pot folosi AI-ul?” si propozitiile ei, pentru ambele ecrane din Ofertare. Date inventate.
let company: () => unknown;
const asked = vi.fn();
vi.mock('@/lib/api', async (orig) => ({
  ...(await orig<typeof import('@/lib/api')>()),
  api: vi.fn(async (path: string) => {
    asked(path);
    return company();
  }),
}));
vi.mock('@/i18n/routing', () => ({
  Link: ({ children, href, ...rest }: { children: ReactNode; href: string }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

const OWNER = { myRole: 'OWNER', permissions: ['QUOTING_USE', 'BILLING_MANAGE'] };
const EMPLOYEE = { myRole: 'EMPLOYEE_MANAGED', permissions: ['QUOTING_USE'] };

/** o citire (3 mesaje) la limita lunii; `pack` = [cumparate, pretul, se poate cumpara] */
const usage = (o: Partial<AiUsage> = {}, [balance, perUse, canBuy]: [number, number, boolean] = [0, 3, false]): AiUsage => ({
  configured: true, enabled: true, limit: 30, used: 30, periodStart: '2026-12-01', pack: { balance, perUse, canBuy }, ...o,
});

/** `known` = firma deja citita de cadrul paginii, ca in aplicatie */
function Frame({ children, locale = 'ro', timeZone = 'Europe/Bucharest', known }: { children: ReactNode; locale?: 'ro' | 'en'; timeZone?: string; known?: unknown }) {
  const [client] = useState(() => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    if (known) qc.setQueryData(['company', 'me'], known);
    return qc;
  });
  return (
    <QueryClientProvider client={client}>
      <NextIntlClientProvider locale={locale} messages={locale === 'ro' ? ro : en} timeZone={timeZone}>
        {children}
      </NextIntlClientProvider>
    </QueryClientProvider>
  );
}
async function note(u: AiUsage, use: AiUse, locale: 'ro' | 'en' = 'ro', timeZone?: string): Promise<string | null> {
  const { unmount } = render(<Frame locale={locale} timeZone={timeZone}><AiAllowanceNote usage={u} use={use} /></Frame>);
  await act(() => new Promise<void>((r) => { setTimeout(r, 0); })); // raspunsul despre firma
  const text = screen.queryByTestId('ai-allowance')?.querySelector('p')?.textContent?.trim() ?? null;
  unmount();
  return text;
}

beforeEach(() => {
  company = () => OWNER;
  asked.mockClear();
});

describe('aiAllowance: intai luna, apoi mesajele cumparate, cu pretul intreg', () => {
  it.each<[string, AiUsage, ReturnType<typeof aiAllowance>['state'], { left?: number; also?: number; missing?: number }]>([
    ['AI-ul platformei nu e pornit, orice ar avea firma', usage({ configured: false, used: 0 }, [42, 3, true]), 'OFF', { left: 30 }],
    ['functia nu e in plan: mesajele cumparate asteapta in cont', usage({ enabled: false, limit: 0, used: 0 }, [42, 3, false]), 'NOT_IN_PLAN', {}],
    ['mai sunt folosiri din luna, fara pachete', usage({ used: 12 }), 'MONTH', { left: 18 }],
    ['mai sunt folosiri din luna si mesaje cumparate: platesc intai cele din luna', usage({ used: 29 }, [42, 3, true]), 'MONTH', { left: 1, also: 42 }],
    ['luna terminata, nimic cumparat, nimic in vanzare', usage(), 'MONTH_OVER', {}],
    ['luna terminata, raspuns fara `pack` (server de dinaintea pachetelor)', usage({ pack: undefined }), 'MONTH_OVER', {}],
    ['luna terminata, destule cumparate', usage({}, [42, 3, true]), 'BOUGHT', {}],
    ['luna terminata, exact cate cere o citire', usage({}, [3, 3, false]), 'BOUGHT', {}],
    ['sold 2, pret 3: nu ajunge, lipseste 1', usage({}, [2, 3, true]), 'SHORT', { missing: 1 }],
    ['sold 2, pret 1 (un mesaj in chat): ajunge', usage({}, [2, 1, true]), 'BOUGHT', {}],
    ['sold 2, pret 3, pachetele scoase din vanzare: firma are totusi mesaje, deci se spune ce lipseste', usage({}, [2, 3, false]), 'SHORT', { missing: 1 }],
    ['sold 0, pachete in vanzare', usage({}, [0, 3, true]), 'SHORT', { missing: 3 }],
    ['limita lunara 0, cu mesaje cumparate', usage({ limit: 0, used: 0 }, [42, 3, false]), 'BOUGHT', {}],
    ['limita lunara 0, nimic cumparat, pachete in vanzare', usage({ limit: 0, used: 0 }, [0, 1, true]), 'SHORT', { missing: 1 }],
    ['limita lunara 0, nimic cumparat, nimic in vanzare', usage({ limit: 0, used: 0 }), 'NOT_IN_PLAN', {}],
    ['limita micsorata in timpul lunii (folosite peste limita): nimic ramas, nu minus', usage({ limit: 10, used: 30 }), 'MONTH_OVER', { left: 0 }],
  ])('%s', (_name, u, state, more) => {
    const a = aiAllowance(u);
    expect(a).toMatchObject({ state, ready: state === 'MONTH' || state === 'BOUGHT', note: state === 'BOUGHT' || state === 'SHORT', left: more.left ?? 0, also: more.also ?? 0, missing: more.missing ?? 0 });
  });
});

describe('monthRestart: prima zi a lunii urmatoare, in ora Romaniei', () => {
  it.each([
    ['2026-12-01', '2027-01-01'],
    ['2027-01-01', '2027-02-01'],
    ['2027-03-01', '2027-04-01'], // luna cu ora de vara
  ])('%s → %s', (from, to) => {
    expect(new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Bucharest', dateStyle: 'short' }).format(monthRestart(from))).toBe(to);
  });
});

describe('AiAllowanceNote', () => {
  it('nimic de spus cat tine luna, fara AI in plan, cu AI-ul oprit sau fara pachete: nici text, nici intrebare despre firma', async () => {
    for (const u of [usage({ used: 3 }, [42, 3, true]), usage(), usage({ enabled: false }, [42, 3, false]), usage({ configured: false }, [42, 3, false])]) expect(await note(u, 'sketch')).toBeNull();
    expect(asked).not.toHaveBeenCalled();
  });

  it('platesc cele cumparate: se spune inainte de folosire, cu pretul unei citiri', async () => {
    const bought = usage({}, [42, 3, true]);
    expect(await note(usage({}, [42, 1, true]), 'chat')).toBe('Mesajele din abonament s-au terminat luna asta. Se folosesc cele cumpărate: mai ai 42.');
    expect(await note(bought, 'sketch')).toBe('Citirile din abonament s-au terminat luna asta. Se folosesc mesajele cumpărate: citirea unei schițe ia 3, iar tu mai ai 42.');
    expect(await note(bought, 'sketches')).toContain('citirea schițelor bifate ia 3, iar tu mai ai 42.'); // un singur pret pentru toate
    expect(await note(bought, 'request')).toContain('propunerea din cerere ia 3, iar tu mai ai 42.');
    expect(await note(usage({}, [42, 1, true]), 'chat', 'en')).toBe('The messages in your plan are used up for this month. The bought ones are used now: 42 left.');
    expect(await note(bought, 'sketch', 'en')).toBe('The AI reads in your plan are used up for this month. Your bought messages are used now: reading a sketch takes 3, and you have 42 left.');
    expect(asked).not.toHaveBeenCalled(); // rolul conteaza doar cand e ceva de cumparat
  });

  it('nu ajung: ce lipseste si cand se reface luna, in ora Romaniei si cand browserul e in alt fus', async () => {
    expect(await note(usage({}, [2, 3, true]), 'sketch')).toBe('Citirile din abonament s-au terminat luna asta și se refac pe 1 ianuarie. Citirea unei schițe ia 3 mesaje cumpărate: ai 2, mai lipsește 1.');
    expect(await note(usage({}, [1, 3, true]), 'request')).toContain('Propunerea din cerere ia 3 mesaje cumpărate: ai 1, mai lipsesc 2.');
    expect(await note(usage({}, [0, 3, true]), 'sketch')).toContain('Citirea unei schițe ia 3 mesaje cumpărate și nu ai niciunul.');
    expect(await note(usage({}, [0, 1, true]), 'chat', 'ro', 'America/Los_Angeles')).toBe('Mesajele din abonament s-au terminat luna asta și se refac pe 1 ianuarie. Nu ai mesaje cumpărate.');
    expect(await note(usage({}, [2, 3, true]), 'sketch', 'en')).toBe('The AI reads in your plan are used up for this month and start again on January 1. Reading a sketch takes 3 bought messages: you have 2, so you need 1 more.');
  });

  it('limita lunara 0: nicio luna terminata si nicio data', async () => {
    const none = { limit: 0, used: 0 };
    expect(await note(usage(none, [42, 1, false]), 'chat')).toBe('Abonamentul nu include mesaje lunare. Se folosesc cele cumpărate: mai ai 42.');
    expect(await note(usage(none, [0, 3, true]), 'sketch')).toBe('Abonamentul nu include citiri lunare. Citirea unei schițe ia 3 mesaje cumpărate și nu ai niciunul.');
    expect(await note(usage(none, [42, 1, false]), 'chat', 'en')).toBe('Your plan does not include monthly messages. The bought ones are used now: 42 left.');
  });

  it('proprietarul: „Cumpara mesaje”, in fila noua, direct la sectiunea din portofel', async () => {
    render(<Frame><AiAllowanceNote usage={usage({}, [2, 3, true])} use="sketch" /></Frame>);
    const link = await screen.findByRole('link', { name: 'Cumpără mesaje (se deschide în filă nouă)' });
    expect(link).toHaveAttribute('href', '/marketplace/wallet#ai-messages');
    expect(link).toHaveAttribute('target', '_blank');
    expect(screen.queryByText(/Doar proprietarul/)).toBeNull();
  });

  it('angajatul: cine poate cumpara, fara legatura', async () => {
    company = () => EMPLOYEE;
    const { unmount } = render(<Frame><AiAllowanceNote usage={usage({}, [2, 3, true])} use="sketch" /></Frame>);
    expect(await screen.findByText(/Doar proprietarul sau un manager al firmei poate cumpăra mesaje\.$/)).toBeInTheDocument();
    expect(screen.queryByRole('link')).toBeNull();
    unmount();
    render(<Frame locale="en"><AiAllowanceNote usage={usage({}, [2, 3, true])} use="sketch" /></Frame>);
    expect(await screen.findByText(/Only the owner or a manager can buy messages\.$/)).toBeInTheDocument();
  });

  it('nimic in vanzare, dar au ramas 2 mesaje: ce lipseste, fara „cumpara” pentru nimeni', async () => {
    for (const who of [OWNER, EMPLOYEE]) {
      const { unmount } = render(<Frame known={who}><AiAllowanceNote usage={usage({}, [2, 3, false])} use="sketch" /></Frame>);
      expect(screen.getByTestId('ai-allowance').textContent).toMatch(/ai 2, mai lipsește 1\.$/); // nici propozitia, nici legatura dupa ea
      unmount();
    }
    expect(asked).not.toHaveBeenCalled();
  });

  it('pana se stie rolul: nici legatura, nici propozitia despre proprietar', async () => {
    company = () => new Promise(() => undefined);
    expect(await note(usage({}, [2, 3, true]), 'sketch')).toMatch(/mai lipsește 1\.$/);
  });
});

describe('useAiRefusal: refuzul sosit dupa trimitere', () => {
  const refused = (packBalance?: number, packPerUse?: number) => new ApiError('PLAN_LIMIT_REACHED', 403, 'x', { feature: 'AI_SKETCH_READS', limit: 30, periodStart: '2026-12-01', packBalance, packPerUse });
  const text = (use: AiUse, e: unknown, known?: AiUsage, locale: 'ro' | 'en' = 'ro') =>
    renderHook(() => useAiRefusal(use), { wrapper: ({ children }) => <Frame locale={locale}>{children}</Frame> }).result.current(e, known);

  it('cu cifrele serverului, nu cu cele de pe ecran', () => {
    const screenSays = usage({}, [42, 3, true]);
    expect(text('chat', refused(0, 1), screenSays)).toBe('Mesajul nu a plecat: nu mai erau mesaje, nici din abonament, nici cumpărate.');
    expect(text('sketch', refused(2, 3), screenSays)).toBe('Citirea nu a pornit: ia 3 mesaje cumpărate și mai ai 2.');
    expect(text('request', refused(0, 3), screenSays)).toBe('Propunerea nu a pornit: ia 3 mesaje cumpărate și nu mai ai niciunul.');
    expect(text('chat', refused(0, 1), screenSays, 'en')).toBe('The message was not sent: there were no messages left, neither in your plan nor bought.');
    expect(text('sketch', refused(2, 3), screenSays, 'en')).toBe('The reading did not start: it takes 3 bought messages and you have 2 left.');
  });

  it('firma fara pachete (serverul trimite mereu cifrele, si 0): ecranul scrie textul de dinainte', () => {
    expect(text('sketch', refused(0, 3), usage())).toBeNull();
    expect(text('sketch', refused(0, 3), undefined)).toBeNull();
    expect(text('sketch', refused(2, 3), undefined)).not.toBeNull(); // are mesaje, chiar daca ecranul inca nu stia
  });

  it('alta eroare sau un server care nu trimite cifrele: nu e treaba pachetelor', () => {
    expect(text('sketch', refused(), usage({}, [42, 3, true]))).toBeNull();
    expect(text('sketch', new ApiError('AI_PROVIDER_UNAVAILABLE', 503, 'x', { packBalance: 2, packPerUse: 3 }), usage({}, [42, 3, true]))).toBeNull();
    expect(text('sketch', new Error('x'), usage({}, [42, 3, true]))).toBeNull();
  });
});
