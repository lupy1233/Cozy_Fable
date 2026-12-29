import { render, renderHook, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import type { ReactNode } from 'react';
import { describe, expect, it } from 'vitest';
import { REQUEST_STATUSES, sortDashboardActions, type DashboardActionItemDto, type DashboardActionKind, type RequestStatus } from '@marketplace/shared';
import en from '../../../messages/en.json';
import ro from '../../../messages/ro.json';
import {
  byNewest,
  pickFocus,
  requestStandings,
  StandingPill,
  useStandingWords,
  type ListedRequest,
  type OpenReport,
  type Standing,
} from './request-standing';

const NOW = new Date('2026-12-28T10:00:00Z');
const inDays = (n: number) => new Date(NOW.getTime() + n * 86_400_000).toISOString();

const request = (id: string, status: RequestStatus, over: Partial<ListedRequest> = {}): ListedRequest => ({
  id,
  status,
  title: `Cererea ${id}`,
  city: 'Cluj-Napoca',
  publishedAt: inDays(-5),
  expiresAt: null,
  createdAt: inDays(-6),
  roomTypes: ['KITCHEN'],
  activeClaims: 0,
  quotesCount: 0,
  directCompanyName: null,
  ...over,
});
const todo = (kind: DashboardActionKind, requestId: string, over: Partial<DashboardActionItemDto> = {}): DashboardActionItemDto => ({
  kind,
  requestId,
  claimSlotId: null,
  title: `Cererea ${requestId}`,
  count: null,
  dueAt: null,
  ...over,
});
const offers = (id: string, count: number) => todo('OFFERS_TO_REVIEW', id, { count });
const question = (id: string, count = 1) => todo('CLARIFICATION_TO_ANSWER', id, { count });
const delivery = (id: string, dueAt: string | null) => todo('DELIVERY_TO_CONFIRM', id, { dueAt });
const expiring = (id: string, dueAt: string) => todo('REQUEST_EXPIRING', id, { dueAt });

const wrapper = (locale: 'ro' | 'en') =>
  function Messages({ children }: { children: ReactNode }) {
    return (
      <NextIntlClientProvider locale={locale} messages={locale === 'ro' ? ro : en} timeZone="Europe/Bucharest">
        {children}
      </NextIntlClientProvider>
    );
  };
const words = (locale: 'ro' | 'en' = 'ro') => renderHook(() => useStandingWords(), { wrapper: wrapper(locale) }).result.current;
/** ce citeste clientul: pastila, propozitia, butonul si unde duce */
const read = (s: Standing, locale: 'ro' | 'en' = 'ro') => {
  const w = words(locale);
  const { container, unmount } = render(<StandingPill standing={s} />, { wrapper: wrapper(locale) });
  const pill = container.textContent;
  unmount();
  return { pill, line: w.line(s), cta: w.cta(s), href: s.cta.href, turn: s.turn };
};
const one = (r: ListedRequest, actions: DashboardActionItemDto[] | null = []) => requestStandings([r], actions, { now: NOW })[0].standing;

describe('ce spune o cerere', () => {
  it('oferte: numarul vine din lucrurile de facut, nu din toate ofertele primite vreodata', () => {
    const s = one(request('a', 'OFFERS_RECEIVED', { quotesCount: 5, activeClaims: 3 }), [offers('a', 2)]);
    expect(read(s)).toEqual({ pill: 'E rândul tău', line: 'Ai 2 oferte de comparat.', cta: 'Compară ofertele', href: '/requests/a/offers', turn: true });
  });

  it('o singura oferta nu se „compara”', () => {
    const s = one(request('a', 'OFFERS_RECEIVED', { quotesCount: 3 }), [offers('a', 1)]);
    expect(read(s)).toMatchObject({ line: 'Ai o ofertă de analizat.', cta: 'Vezi oferta' });
  });

  it('toate ofertele au expirat: nu mai spune „E rândul tău” si nici un numar', () => {
    expect(read(one(request('a', 'OFFERS_RECEIVED', { quotesCount: 1 })))).toEqual({
      pill: 'Oferte primite',
      line: 'Oferta primită a expirat. Vezi ce poți face.',
      cta: 'Vezi oferta',
      href: '/requests/a/offers',
      turn: false,
    });
    expect(read(one(request('a', 'NEGOTIATION', { quotesCount: 3 })))).toMatchObject({
      line: 'Ofertele primite nu mai sunt valabile. Vezi ce poți face.',
      cta: 'Vezi ofertele',
      turn: false,
    });
  });

  it('modificari in discutie: statusul nu spune cine raspunde, deci fara „E rândul tău” si fara numar', () => {
    const s = one(request('a', 'NEGOTIATION', { quotesCount: 3 }), [offers('a', 3)]);
    expect(read(s)).toEqual({ pill: 'Discuți modificări', line: 'Discuți modificările cu firma.', cta: 'Compară ofertele', href: '/requests/a/offers', turn: false });
    expect(s.things).toBe(0);
    // dar o intrebare a altei firme chiar il asteapta pe client
    expect(read(one(request('a', 'NEGOTIATION'), [offers('a', 1), question('a')]))).toMatchObject({ pill: 'E rândul tău', cta: 'Răspunde' });
  });

  it('o firma a intrebat ceva: cererea nu mai arata ca oricare alta', () => {
    const s = one(request('a', 'CLAIMED_PARTIAL', { activeClaims: 2 }), [question('a', 3)]);
    expect(read(s)).toMatchObject({ pill: 'E rândul tău', line: '3 întrebări așteaptă răspunsul tău.', cta: 'Răspunde', href: '/requests/a/offers' });
  });

  it('oferte si o intrebare la aceeasi cerere: un singur buton, al doilea lucru pe un rand', () => {
    const s = one(request('a', 'OFFERS_RECEIVED'), [offers('a', 2), question('a')]);
    expect(read(s).cta).toBe('Compară ofertele');
    expect(words().also(s)).toBe('O firmă așteaptă răspunsul tău.');
    expect(s.things).toBe(2);
  });

  it('livrare: termenul de confirmare automata; cu un raport deschis nu mai cere confirmarea', () => {
    const normal = one(request('a', 'DELIVERED_BY_COMPANY'), [delivery('a', new Date(Date.now() + 3.5 * 86_400_000).toISOString())]);
    expect(read(normal)).toMatchObject({ pill: 'E rândul tău', line: 'Confirmă că ai primit mobila.', cta: 'Confirmă livrarea' });
    expect(words().deadline(normal)).toBe('se confirmă automat în 3 zile');
    const reported = one(request('a', 'DELIVERED_BY_COMPANY'), [delivery('a', null)]);
    expect(read(reported)).toEqual({
      pill: 'Problemă raportată',
      line: 'Echipa Cozy Home analizează problema raportată.',
      cta: 'Vezi comanda',
      href: '/requests/a/offers',
      turn: false,
    });
  });

  it('comanda in lucru cu un raport deschis: al firmei cere raspunsul clientului, celelalte sunt la echipa', () => {
    const withReport = (status: RequestStatus, report: OpenReport, actions: DashboardActionItemDto[] = []) =>
      requestStandings([request('a', status)], actions, { now: NOW, reports: new Map([['a', report]]) })[0].standing;
    const asked = withReport('ACCEPTED', { openedBy: 'COMPANY', reason: 'MUTUAL_CANCEL_REQUEST', response: null });
    expect(read(asked)).toEqual({
      pill: 'E rândul tău',
      line: ro.Fulfillment.clientSummary.reported.MUTUAL_CANCEL_REQUEST,
      cta: 'Răspunde',
      href: '/requests/a/offers',
      turn: true,
    });
    expect(asked.things).toBe(1);
    expect(read(withReport('IN_EXECUTION', { openedBy: 'COMPANY', reason: 'OTHER', response: null })).line).toBe(ro.Fulfillment.clientSummary.reported.OTHER);
    // dupa livrare raportul firmei doar se citeste (pagina comenzii nu mai are unde raspunde): ramane de confirmat livrarea.
    // Fara termen: cat raportul e deschis, nimic nu se confirma singur
    for (const response of [null, 'CONTESTED'] as const) {
      const received = withReport('DELIVERED_BY_COMPANY', { openedBy: 'COMPANY', reason: 'CLIENT_UNRESPONSIVE', response }, [delivery('a', null)]);
      expect(read(received)).toEqual({ pill: 'E rândul tău', line: 'Confirmă că ai primit mobila.', cta: 'Confirmă livrarea', href: '/requests/a/offers', turn: true });
      expect(received.deadline).toBeNull();
    }
    expect(read(withReport('DELIVERED_BY_COMPANY', { openedBy: 'CLIENT', reason: 'OTHER', response: null }, [delivery('a', null)]))).toMatchObject({ pill: 'Problemă raportată', cta: 'Vezi comanda', turn: false });
    for (const report of [
      { openedBy: 'COMPANY', reason: 'CLIENT_UNRESPONSIVE', response: 'CONTESTED' },
      { openedBy: 'CLIENT', reason: 'FIRM_UNRESPONSIVE', response: null },
    ] as OpenReport[]) {
      expect(read(withReport('ACCEPTED', report))).toMatchObject({ pill: 'Problemă raportată', cta: 'Vezi comanda', turn: false });
    }
  });

  it('intrebarea firmei alese, ramasa fara raspuns: se cere si aici cat pagina comenzii o cere, deci pana la livrare', () => {
    for (const status of ['ACCEPTED', 'IN_EXECUTION'] as const) {
      expect(read(one(request('a', status), [question('a')])), status).toEqual({
        pill: 'E rândul tău',
        line: 'O firmă așteaptă răspunsul tău.',
        cta: 'Răspunde',
        href: '/requests/a/offers',
        turn: true,
      });
    }
    // firma e inca pe cerere pana la confirmare, deci serverul mai numara intrebarea
    const delivered = one(request('a', 'DELIVERED_BY_COMPANY'), [delivery('a', inDays(3)), question('a')]);
    expect(read(delivered)).toMatchObject({ line: 'Confirmă că ai primit mobila.', cta: 'Confirmă livrarea' });
    expect([delivered.things, delivered.also]).toEqual([1, null]);
  });

  it('asteapta o firma: data doar cat mai e in viitor', () => {
    expect(read(one(request('a', 'IN_MARKETPLACE', { expiresAt: '2026-12-30T10:00:00Z' }))).line).toMatch(/^Așteptăm ca o firmă să o preia, până pe 30 decembrie/);
    expect(read(one(request('a', 'IN_MARKETPLACE', { expiresAt: inDays(-1) }))).line).toBe('Așteptăm ca o firmă să o preia.');
    expect(read(one(request('a', 'IN_MARKETPLACE', { expiresAt: inDays(1) }), [expiring('a', inDays(1))]))).toMatchObject({ pill: 'Expiră curând', cta: 'Vezi cererea', turn: false });
  });

  it('trimisa unei singure firme: vorbeste despre firma aceea', () => {
    const direct = { directCompanyName: 'Beta Interior', activeClaims: 1 };
    expect(read(one(request('a', 'IN_MARKETPLACE', direct))).line).toBe('Așteptăm răspunsul firmei Beta Interior.');
    expect(read(one(request('a', 'CLAIMED_PARTIAL', direct))).line).toBe('Beta Interior pregătește oferta.');
    expect(read(one(request('a', 'EXPIRED', direct))).line).toBe('Beta Interior nu a preluat-o la timp. Vezi ce poți face.');
    // „Disponibilă firmelor” ar fi fals: o vede o singura firma. Aceeasi eticheta ca pe pagina cererii
    expect(read(one(request('a', 'IN_MARKETPLACE', direct))).pill).toBe('Trimisă unei firme');
    expect(read(one(request('a', 'IN_MARKETPLACE', direct), [expiring('a', inDays(1))])).pill).toBe('Expiră curând');
    // nici „acasă”, nici lista nu stiu daca vreo firma lucreaza in zona cererii; „Disponibilă firmelor” o spune doar pagina ei
    expect(read(one(request('a', 'IN_MARKETPLACE'))).pill).toBe('Publicată');
  });

  it('firma aceea a plecat dupa ce a trimis oferta: nu mai asteptam nimic de la ea', () => {
    const left = { directCompanyName: 'Beta Interior', quotesCount: 1 };
    for (const status of ['IN_MARKETPLACE', 'EXPIRED'] as const) {
      const s = one(request('a', status, left));
      expect(read(s), status).toMatchObject({ line: 'Beta Interior nu mai lucrează la cerere. O poți trimite la toate firmele.', cta: 'Vezi cererea', href: '/requests/a' });
      expect(read(s, 'en').line, status).toBe('Beta Interior is no longer working on it. You can send it to all companies.');
    }
    // pana nu apasa el, nu o mai vede nimeni: printre lucrurile de facut, nu printre cele care asteapta
    expect(one(request('a', 'IN_MARKETPLACE', left)).group).toBe('todo');
    expect(one(request('a', 'IN_MARKETPLACE', { ...left, quotesCount: 0 })).group).toBe('open');
    expect(one(request('a', 'IN_MARKETPLACE', { quotesCount: 1 })).group).toBe('open');
  });

  it('firma aceea a plecat fara nicio oferta (termen depasit, renuntare): o spune serverul, ofertele nu', () => {
    const missed = { directCompanyName: 'Beta Interior', quotesCount: 0, companiesLeft: true };
    for (const status of ['IN_MARKETPLACE', 'EXPIRED'] as const) {
      const s = one(request('a', status, missed));
      expect(read(s), status).toMatchObject({ line: 'Beta Interior nu mai lucrează la cerere. O poți trimite la toate firmele.', cta: 'Vezi cererea', href: '/requests/a' });
      expect(read(s, 'en').line, status).toBe('Beta Interior is no longer working on it. You can send it to all companies.');
    }
    expect(one(request('a', 'IN_MARKETPLACE', missed)).group).toBe('todo');
    // nu a preluat-o inca nimeni
    const waiting = { ...missed, companiesLeft: false };
    expect(read(one(request('a', 'IN_MARKETPLACE', waiting))).line).toBe('Așteptăm răspunsul firmei Beta Interior.');
    expect(one(request('a', 'IN_MARKETPLACE', waiting)).group).toBe('open');
    expect(read(one(request('a', 'EXPIRED', waiting))).line).toBe('Beta Interior nu a preluat-o la timp. Vezi ce poți face.');
  });

  it('expirata dupa ce firmele au plecat: „nicio firma nu a preluat-o” ar fi fals', () => {
    expect(read(one(request('a', 'EXPIRED'))).line).toBe('Nicio firmă nu a preluat-o la timp. Vezi ce poți face.');
    const s = one(request('a', 'EXPIRED', { quotesCount: 2 }));
    expect(read(s).line).toBe('Nicio firmă nu mai lucrează la cerere. Vezi ce poți face.');
    expect(read(s, 'en').line).toBe('No company is working on it any more. See your options.');
    // au plecat fara sa trimita vreo oferta
    expect(read(one(request('a', 'EXPIRED', { companiesLeft: true }))).line).toBe('Nicio firmă nu mai lucrează la cerere. Vezi ce poți face.');
    expect(read(one(request('a', 'EXPIRED', { companiesLeft: false }))).line).toBe('Nicio firmă nu a preluat-o la timp. Vezi ce poți face.');
  });

  it('o firma la lucru = o conversatie, nu „conversațiile”', () => {
    expect(read(one(request('a', 'CLAIMED_PARTIAL', { activeClaims: 1 })))).toMatchObject({ line: 'O firmă pregătește oferta.', cta: 'Vezi conversația' });
    expect(read(one(request('a', 'CLAIMED_FULL', { activeClaims: 3 })))).toMatchObject({ line: '3 firme pregătesc ofertele.', cta: 'Deschide conversațiile' });
  });

  it('expirata: nu promite republicarea, fiindca lista nu stie daca s-a folosit deja', () => {
    const s = read(one(request('a', 'EXPIRED')));
    expect(s).toMatchObject({ pill: 'Expirată', cta: 'Vezi cererea', href: '/requests/a' });
    expect(s.line).not.toMatch(/republic/i);
  });

  it('fiecare status are pastila, propozitie si buton, in ambele limbi', () => {
    for (const locale of ['ro', 'en'] as const) {
      for (const status of REQUEST_STATUSES) {
        for (const actions of [[], null]) {
          const s = read(one(request('a', status, { activeClaims: 2 }), actions), locale);
          // un text lipsa ar aparea ca cheia lui, ex. „Requests.next.line.X”
          for (const text of [s.pill, s.line, s.cta]) expect(text, `${locale} ${status}`).not.toMatch(/Requests\.|Fulfillment\.|Quotes\.|[{}]/);
        }
      }
    }
  });
});

describe('cand lista de lucruri de facut lipseste sau e taiata', () => {
  it('fara raspunsul serverului vorbeste statusul, fara numere', () => {
    const s = one(request('a', 'OFFERS_RECEIVED', { quotesCount: 4 }), null);
    expect(read(s)).toMatchObject({ pill: 'E rândul tău', line: 'Compară ofertele primite și alege una.', cta: 'Compară ofertele' });
    expect(read(one(request('a', 'NEGOTIATION'), null))).toMatchObject({ turn: false, cta: 'Vezi ofertele' });
  });

  it('la capatul listei „nu e in ea” nu inseamna „a expirat”', () => {
    const ten = Array.from({ length: 10 }, (_, i) => offers(`x${i}`, 1));
    const list = [...ten.map((a) => request(a.requestId, 'OFFERS_RECEIVED')), request('cut', 'OFFERS_RECEIVED', { quotesCount: 2 })];
    const cut = requestStandings(list, ten, { now: NOW }).find((x) => x.request.id === 'cut')!;
    expect(read(cut.standing)).toMatchObject({ turn: true, line: 'Compară ofertele primite și alege una.' });
  });

  it('o cerere stearsa nu reapare din lucrurile de facut vechi; una inca nelistata apare doar la cerere', () => {
    expect(requestStandings([], [offers('gone', 3)], { now: NOW })).toEqual([]);
    const [ghost] = requestStandings([], [offers('new', 3)], { now: NOW, unlisted: true });
    expect(ghost.request).toMatchObject({ id: 'new', title: 'Cererea new', roomTypes: [] });
    expect(read(ghost.standing)).toMatchObject({ line: 'Ai 3 oferte de comparat.', href: '/requests/new/offers' });
  });
});

describe('ordinea si cardul mare', () => {
  const ids = (xs: { request: { id: string } }[]) => xs.map((x) => x.request.id);

  it('intai termenul cel mai apropiat, cum le trimite serverul; expirarea apropiata nu trece in fata ofertelor', () => {
    // sortDashboardActions = ordinea adevarata a serverului: fara termen la urma
    const actions = sortDashboardActions([offers('offers', 3), question('asked'), expiring('soon', inDays(1)), delivery('delivered', inDays(3))]);
    expect(actions[0].requestId).toBe('soon');
    const list = requestStandings(
      [
        request('done', 'COMPLETED', { publishedAt: inDays(0) }),
        request('soon', 'IN_MARKETPLACE'),
        request('asked', 'CLAIMED_PARTIAL'),
        request('work', 'ACCEPTED', { publishedAt: inDays(-1) }),
        request('offers', 'OFFERS_RECEIVED'),
        request('delivered', 'DELIVERED_BY_COMPANY'),
      ],
      actions,
      { now: NOW },
    );
    expect(ids(list)).toEqual(['delivered', 'offers', 'asked', 'soon', 'work', 'done']);
    expect(pickFocus(list)?.request.id).toBe('delivered');
    expect(pickFocus(list.filter((x) => x.request.id !== 'delivered'))?.request.id).toBe('offers');
  });

  it('fara nimic de facut: mesajele necitite, apoi modificarile in discutie, apoi expirarea, apoi stadiul', () => {
    const list = requestStandings(
      [request('soon', 'IN_MARKETPLACE'), request('talk', 'NEGOTIATION'), request('claimed', 'CLAIMED_FULL'), request('work', 'IN_EXECUTION'), request('old', 'COMPLETED')],
      [offers('talk', 1), expiring('soon', inDays(1))],
      { now: NOW },
    );
    const without = (...gone: string[]) => list.filter((x) => !gone.includes(x.request.id));
    expect(pickFocus(list, new Map([['claimed', 2]]))?.request.id).toBe('claimed');
    // un mesaj ramas necitit la o comanda incheiata nu ocupa cardul mare la nesfarsit
    expect(pickFocus(list, new Map([['old', 1]]))?.request.id).toBe('talk');
    expect(pickFocus(list)?.request.id).toBe('talk');
    expect(pickFocus(without('talk'))?.request.id).toBe('soon');
    expect(pickFocus(without('talk', 'soon'))?.request.id).toBe('work');
    expect(pickFocus(without('talk', 'soon', 'work'))?.request.id).toBe('claimed');
    expect(pickFocus([])).toBeNull();
  });

  it('intre doua la fel, cea mai noua', () => {
    const list = requestStandings([request('old', 'ACCEPTED', { publishedAt: inDays(-30) }), request('new', 'ACCEPTED', { publishedAt: inDays(-2) })], [], { now: NOW });
    expect(pickFocus(list)?.request.id).toBe('new');
    expect(ids([...list].sort(byNewest))).toEqual(['new', 'old']);
  });
});

describe('StandingPill', () => {
  it('„Expiră curând” are ceas, „Anulată” o linie: semnul nu e doar culoare', () => {
    const { rerender } = render(<StandingPill standing={one(request('a', 'IN_MARKETPLACE'), [expiring('a', inDays(1))])} />, { wrapper: wrapper('ro') });
    expect(screen.getByText('Expiră curând').parentElement?.querySelector('svg')).toHaveClass('lucide-clock');
    rerender(<StandingPill standing={one(request('a', 'CANCELLED'))} />);
    expect(screen.getByText('Anulată').parentElement?.querySelector('svg')).toHaveClass('lucide-minus');
  });
});
