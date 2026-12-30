import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { newFirmSections } from '@marketplace/pricing';
import { NextIntlClientProvider } from 'next-intl';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { QuotingAccessDto } from '@/lib/quoting/types';
import ro from '../../../../../../messages/ro.json';
import { ProductionRules } from '../../../_components/production-rules';
import { HowWeWork } from './how-we-work';
import { applyAnswers, type AnswersBody } from './registry';

// Limitele valorilor noi se pot strange fata de cele cu care se citesc regulile salvate. O cota salvata care nu mai incape se arata asa
// cum e, cu o nota, si se schimba doar cand omul scrie alta. Tabelul strans de aici e inventat: adancimea la picioare, 8–13 in loc de 6–16.
// Datele nu trec prin server, care aduce o cota veche inauntrul limitelor inca de la citire (withinLimits): nota e o plasa de siguranta.
vi.mock('../../../../../../../../../packages/pricing/src/production/rules', async (original) => ({ ...(await original<Record<string, unknown>>()), PRODUCTION_INPUT_LIMITS: { 'legs.depthMm': [8, 13] } }));
let stored: Record<string, unknown>;
const sent: AnswersBody[] = [];
vi.mock('@/lib/api', async (orig) => ({
  ...(await orig<typeof import('@/lib/api')>()),
  api: vi.fn(async (_path: string, init?: RequestInit) => {
    if (init?.method === 'PATCH') { sent.push(JSON.parse(String(init.body)) as AnswersBody); stored = applyAnswers(stored, sent.at(-1)!); }
    return { sections: { ...newFirmSections(), production: stored }, schemaVersion: 1, updatedAt: null, isDefault: false, rates: { eurRate: 5, eurRateUpdatedAt: null } };
  }),
}));
vi.mock('@/i18n/routing', () => ({ Link: ({ children, href, ...props }: { children: ReactNode; href: string }) => <a href={href} {...props}>{children}</a> }));
vi.mock('next/navigation', async (orig) => ({ ...(await orig<Record<string, unknown>>()), useSearchParams: () => new URLSearchParams(window.location.search) }));

const show = (node: ReactNode) =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })}>
      <NextIntlClientProvider locale="ro" messages={ro} timeZone="Europe/Bucharest">
        {node}
      </NextIntlClientProvider>
    </QueryClientProvider>,
  );
beforeEach(() => { sent.length = 0; stored = { legs: { holes: 'AXILO_PRESS', depthMm: 15 } }; });

describe('o cota salvata, iesita din limitele de acum', () => {
  it('la intrebarea ei: valoarea si nota; nimic nu se salveaza singur, iar alta valoare trebuie sa incapa', async () => {
    window.history.replaceState(null, '', '/ro/quoting/rules/how-we-work?q=legs.holes');
    const user = userEvent.setup();
    show(<HowWeWork access={{ permissions: { viewCosts: true, manageCatalog: true } } as QuotingAccessDto} canEdit />);
    const depth = await screen.findByTestId('answer-legs.depthMm');
    expect(depth).toHaveValue('15');
    expect(depth).not.toHaveAttribute('aria-invalid');
    expect(screen.getByTestId('question-outside')).toHaveTextContent('Adâncimea găurilor: 15 mm. Cota salvată nu se mai poate găuri, acum merge doar între 8 mm și 13 mm.');
    /* corpul de proba se calculeaza cu ea, fiindca dupa ea se lucreaza */
    expect(await screen.findByTestId('question-change')).not.toHaveAttribute('data-mode', 'WAITING');
    expect(screen.getByTestId('question-main')).toHaveTextContent(ro.Quoting.howWeWork.actions.next);
    await user.clear(depth);
    await user.type(depth, '14');
    expect(screen.queryByTestId('question-outside')).toBeNull();
    await user.click(screen.getByTestId('question-main'));
    expect(screen.getByRole('alert')).toHaveTextContent('Scrie o valoare între 8 și 13 mm.');
    expect(sent).toEqual([]);
    await user.clear(depth);
    await user.type(depth, '12');
    await user.click(screen.getByTestId('question-main'));
    await waitFor(() => expect(stored).toEqual({ legs: { holes: 'AXILO_PRESS', depthMm: 12 } }));
  });

  it('in fila „Producție”: aceeasi nota sub camp, fara sa opreasca salvarea; campul se cere bun doar cand se scrie in el', async () => {
    const user = userEvent.setup(), onChange = vi.fn(), onInvalid = vi.fn();
    show(<ProductionRules value={stored} saved={stored} onChange={onChange} onInvalid={onInvalid} disabled={false} />);
    await user.click(within(screen.getByTestId('production-group-railsLegs')).getAllByRole('button')[0]!);
    await user.click(screen.getByTestId('production-more-railsLegs'));
    const depth = screen.getByTestId('rule-legs.depthMm'), note = ro.Quoting.rulesPage.production.outside.replace('{min}', '8').replace('{max}', '13');
    expect(depth).toHaveValue('15');
    expect(screen.getByTestId('rule-outside-legs.depthMm')).toHaveTextContent(note);
    expect([onChange.mock.calls.length, onInvalid.mock.calls.at(-1)]).toEqual([0, [[]]]);
    await user.clear(depth);
    await user.type(depth, '14');
    expect(onInvalid.mock.calls.at(-1)).toEqual([[ro.Quoting.rulesPage.production.fields.legs.depthMm.label]]);
    expect(screen.getByRole('alert')).toHaveTextContent('între 8 și 13 mm');
  });
});
