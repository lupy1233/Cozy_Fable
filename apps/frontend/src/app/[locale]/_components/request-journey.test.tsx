import { render, screen, within } from '@testing-library/react';
import { REQUEST_STATUSES, type RequestStatus } from '@marketplace/shared';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import en from '../../../messages/en.json';
import ro from '../../../messages/ro.json';
import { RequestJourney, type RequestJourneyProps } from './request-journey';

// Drumul cererii, unul singur pentru tot site-ul (acasa, pagina cererii, pagina ofertelor).

function show(props: RequestJourneyProps, locale: 'ro' | 'en' = 'ro') {
  const view = render(
    <NextIntlClientProvider locale={locale} messages={locale === 'ro' ? ro : en} timeZone="Europe/Bucharest">
      <RequestJourney {...props} />
    </NextIntlClientProvider>,
  );
  const list = screen.getByRole('list', { name: (locale === 'ro' ? ro : en).Requests.journey.label });
  return { ...view, steps: within(list).getAllByRole('listitem') };
}
const current = (steps: HTMLElement[]) => steps.map((s) => s.getAttribute('aria-current'));

beforeEach(() => vi.useFakeTimers({ now: new Date('2026-12-28T10:00:00Z'), toFake: ['Date'] }));
afterEach(() => vi.useRealTimers());

describe('RequestJourney', () => {
  it('evidentiaza pasul curent', () => {
    show({ status: 'OFFERS_RECEIVED' });
    expect(screen.getByText('Oferte primite').closest('li')?.getAttribute('aria-current')).toBe('step');
    expect(screen.getByText('Publicată').closest('li')?.getAttribute('aria-current')).toBeNull();
  });

  // inainte: disparea la cererile oprite; acum ramane si spune unde s-a oprit, fara pas curent
  it('la o cerere oprita drumul ramane, fara pas curent, cu starea scrisa dedesubt', () => {
    const { container, steps } = show({ status: 'CANCELLED' });
    expect(current(steps)).toEqual([null, null, null, null, null]);
    expect(container.textContent).toContain(ro.Requests.clientStatus.CANCELLED);
  });

  it.each(REQUEST_STATUSES.map((s) => [s]))('%s: cinci pasi si cel mult unul curent', (status) => {
    const { steps } = show({ status: status as RequestStatus });
    expect(steps).toHaveLength(5);
    expect(current(steps).filter(Boolean).length).toBeLessThanOrEqual(1);
  });

  it('randul de pe telefon: pasul, din cate, si ce se stie despre el', () => {
    const { container } = show({ status: 'OFFERS_RECEIVED', facts: { publishedAt: '2026-12-22T08:00:00Z', claims: 3, offers: 3 } });
    expect(container.textContent).toContain('Pasul 3 din 5: Oferte primite');
    expect(screen.getAllByText('3 oferte').length).toBeGreaterThan(0);
    expect(screen.getAllByText('22 decembrie').length).toBeGreaterThan(0);
  });

  it('ce nu se stie nu se scrie', () => {
    const { container } = show({ status: 'IN_EXECUTION' });
    expect(container.textContent).not.toMatch(/\d+ (firme|oferte|etape)|undefined|NaN|Invalid/);
  });

  it('in lucru: etapele bifate; „0 din 4” nu se scrie', () => {
    const v = show({ status: 'IN_EXECUTION', facts: { acceptedAt: '2026-12-08T08:00:00Z', stagesDone: 2, stagesTotal: 4 } });
    expect(v.container.textContent).toContain('din 8 decembrie, 2 din 4 etape');
    v.unmount();
    const none = show({ status: 'ACCEPTED', facts: { acceptedAt: '2026-12-08T08:00:00Z', stagesDone: 0, stagesTotal: 4 } });
    expect(none.container.textContent).toContain('din 8 decembrie');
    expect(none.container.textContent).not.toContain('0 din 4');
  });

  // dupa acceptare serverul nu mai trimite toate firmele: un numar vechi ar fi fals
  it('dupa alegere nu mai numara firmele si ofertele', () => {
    const { container } = show({ status: 'IN_EXECUTION', facts: { claims: 1, offers: 1 } });
    expect(container.textContent).not.toMatch(/o firmă|o ofertă/);
  });

  it('trimisa unei singure firme: pasii vorbesc despre „firma”, iar cererea nu a fost „publicata”', () => {
    const { container } = show({ status: 'IN_MARKETPLACE', facts: { direct: true } });
    expect(screen.getByText('Firma pregătește oferta')).toBeTruthy();
    expect(screen.queryByText('Firmele pregătesc ofertele')).toBeNull();
    expect(container.textContent).toContain('Pasul 1 din 5: Trimisă firmei');
    expect(container.textContent).not.toContain('Publicată');
  });

  // cuvintele lui „acum” („pregătesc”, „în lucru, din …”) raman la pasul la care se lucreaza
  describe('un pas trecut spune ce s-a intamplat', () => {
    const facts = { acceptedAt: '2026-12-08T08:00:00Z' };

    it.each([['DELIVERED_BY_COMPANY'], ['COMPLETED'], ['DISPUTED'], ['CANCELLED']] as const)('%s: preluata de firme, oferta aleasa si ziua ei', (status) => {
      const { container, steps } = show({ status, facts });
      expect(steps[1]).toHaveTextContent('Preluată de firme (încheiat)');
      expect(steps[3]).toHaveTextContent(/^Ofertă aleasă \(încheiat\) ?8 decembrie$/);
      expect(container.textContent).not.toMatch(/pregăte|în lucru|din 8/i);
    });

    it('comanda in lucru: firmele nu mai pregatesc nimic, dar lucrul e de acum', () => {
      const { steps } = show({ status: 'IN_EXECUTION', facts });
      expect(steps[1]).toHaveTextContent('Preluată de firme (încheiat)');
      expect(steps[3]).toHaveTextContent(/^În lucru \(pasul curent\) ?din 8 decembrie$/);
    });

    it('trimisa unei singure firme; si in engleza', () => {
      const { container, unmount } = show({ status: 'CANCELLED', facts: { ...facts, direct: true } });
      expect(screen.getByText('Preluată de firmă')).toBeTruthy();
      expect(container.textContent).not.toMatch(/pregăte|firme\b/);
      unmount();
      const { steps } = show({ status: 'COMPLETED', facts }, 'en');
      expect(steps[1]).toHaveTextContent('Claimed by companies (done)');
      expect(steps[3]).toHaveTextContent(/^Offer chosen \(done\) ?December 8$/);
    });
  });

  it('anul apare doar cand nu e anul acesta', () => {
    const { container } = show({ status: 'COMPLETED', facts: { publishedAt: '2025-11-02T08:00:00Z', completedAt: '2026-01-15T08:00:00Z' } });
    expect(container.textContent).toContain('2 noiembrie 2025');
    expect(container.textContent).toContain('Finalizată pe 15 ianuarie');
    expect(container.textContent).not.toContain('2026');
  });

  it('in engleza', () => {
    const { container } = show({ status: 'CLAIMED_PARTIAL', facts: { claims: 1 } }, 'en');
    expect(container.textContent).toContain('Step 2 of 5: Companies prepare offers');
    expect(container.textContent).toContain('one company');
  });
});
