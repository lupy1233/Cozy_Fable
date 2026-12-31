import { createTranslator } from 'next-intl';
import { describe, expect, it } from 'vitest';
import type { RequestStatus } from '@marketplace/shared';
import en from '../../../../../messages/en.json';
import ro from '../../../../../messages/ro.json';
import { countOffers, expiresSoon, journeyFacts, requestSituation, type ClientQuestion, type SituationFacts } from './request-situation';

// Un rand pentru fiecare situatie a clientului (audit-client-core, sectiunea 3) si pentru fiecare propozitie care pana acum
// putea fi falsa. Se citesc textele adevarate din ro.json / en.json, nu cheile.

const NOW = new Date('2026-12-28T10:00:00Z'); // luni
const day = (iso: string) => new Date(iso).toLocaleDateString('ro-RO', { day: 'numeric', month: 'long', timeZone: 'Europe/Bucharest' });

type Holder = NonNullable<SituationFacts['visibility']>['contactHolders'][number];
const holder = (companyName: string, claimStatus: Holder['claimStatus'], i = 1): Holder => ({
  claimSlotId: `s${i}`,
  companyName,
  claimStatus,
  claimedAt: `2026-12-2${i}T08:00:00Z`,
  contactsVisibleFrom: null,
  companyContact: null,
});
const visibility = (over: Partial<NonNullable<SituationFacts['visibility']>> = {}): NonNullable<SituationFacts['visibility']> => ({
  requestId: 'r1',
  projectVisibleInMarketplace: true,
  contactHolders: [],
  marketplaceClosedReason: null,
  coverage: 'COVERED',
  directCompanyName: null,
  ...over,
});
const request = (status: RequestStatus, over: Partial<SituationFacts['request']> = {}): SituationFacts['request'] => ({
  status,
  expiresAt: '2027-01-04T10:00:00Z',
  publishedAt: '2026-12-26T10:00:00Z',
  repostUsed: false,
  cancelledAt: null,
  directCompany: null,
  ...over,
});
const quote = (status: string, i = 1, changes: string[] = []) => ({
  status,
  claimSlotId: `s${i}`,
  changeRequests: changes.map((c) => ({ status: c })),
}) as unknown as NonNullable<SituationFacts['quotes']>[number];
const question = (over: Partial<ClientQuestion> = {}): ClientQuestion => ({
  id: 'q1',
  claimSlotId: 's1',
  questionText: 'Preferi sertare sau uși la noptiere?',
  answerText: null,
  status: 'PENDING',
  answeredAt: null,
  createdAt: '2026-12-27T10:00:00Z',
  companyName: 'Beta Interior',
  ...over,
});
const stage = (name: string, completedAt: string | null) => ({ stage: name, done: !!completedAt, completedAt, completedByName: null });
const order = (over: Record<string, unknown> = {}) => ({
  requestId: 'r1',
  acceptedAt: '2026-12-08T10:00:00Z',
  deliveredAt: null,
  completedAt: null,
  autoCompleteAt: null,
  company: { name: 'Alfa Mobilier', cui: null, addressText: null, city: null, county: null },
  contact: null,
  stages: [stage('MEASUREMENTS', null), stage('CONTRACT', null), stage('PRODUCTION', null), stage('INSTALLATION', null)],
  ...over,
}) as unknown as NonNullable<SituationFacts['order']>;
const report = (over: Record<string, unknown> = {}) => ({
  status: 'OPEN', openedBy: 'CLIENT', reason: 'OTHER', note: null, response: null, createdAt: '2026-12-20T10:00:00Z', ...over,
}) as unknown as NonNullable<SituationFacts['report']>;

// cererea trimisa unei singure firme: numele vine cu cererea, ca butonul „Trimite la toate firmele”
const SENT_TO_ONE = { directCompany: { companyId: 'c', companyName: 'Beta Interior', slug: 'beta' } };

function situation(facts: SituationFacts, locale: 'ro' | 'en' = 'ro') {
  const errors: string[] = [];
  const t = createTranslator({ locale, messages: locale === 'ro' ? ro : en, onError: (e) => errors.push(String(e)) });
  const out = requestSituation(facts, { t: t as never, day, now: NOW });
  expect(errors).toEqual([]);
  return out;
}
const all = (s: ReturnType<typeof situation>) => [s.title, s.body, s.note].filter(Boolean).join(' ');

describe('asteptam firmele (IN_MARKETPLACE)', () => {
  it('vizibila firmelor din zona: cand expira, fara buton', () => {
    const s = situation({ request: request('IN_MARKETPLACE', { expiresAt: '2027-01-08T10:00:00Z' }), visibility: visibility() });
    expect(s.title).toBe('Așteptăm firmele');
    expect(s.body).toBe('Cererea e vizibilă firmelor verificate din zona ta. Expiră pe 8 ianuarie dacă nu o preia nimeni.');
    expect([s.tone, s.label, s.primary, s.quiet]).toEqual(['waiting', 'Disponibilă firmelor', null, null]);
  });

  it('cat nu stim cine o vede (se incarca) sau nu e in lista: nu spunem „din zona ta”', () => {
    for (const v of [undefined, visibility({ projectVisibleInMarketplace: false, marketplaceClosedReason: 'CLOSED' })]) {
      const s = situation({ request: request('IN_MARKETPLACE', { expiresAt: '2027-01-08T10:00:00Z' }), visibility: v });
      expect(all(s)).not.toMatch(/din zona ta/);
      expect(s.label).toBe('Publicată');
      expect(s.body).toMatch(/Te anunțăm când o firmă preia cererea\. Expiră pe 8 ianuarie/);
    }
  });

  it('nicio firma in zona: propozitia cinstita, cu termenul, in locul lui „e vizibila firmelor din zona ta”', () => {
    const s = situation({ request: request('IN_MARKETPLACE'), visibility: visibility({ coverage: 'NONE' }) });
    expect(s.title).toBe('Momentan nu avem firme partenere care lucrează în zona ta');
    // „Disponibilă firmelor” ar fi fals: nu e nicio firma care sa o vada
    expect(s.label).toBe('Publicată');
    expect(s.body).toMatch(/rămâne publicată până pe 4 ianuarie/);
    expect(all(s)).not.toMatch(/e vizibilă firmelor/);
    // o alarma rosie ar speria omul degeaba
    expect(s.tone).toBe('waiting');
  });

  it('trimisa unei singure firme: pe nume, fara „firmele din zona”', () => {
    const s = situation({
      request: request('IN_MARKETPLACE', { directCompany: { companyId: 'c', companyName: 'Beta Interior', slug: 'beta' } as never }),
      visibility: visibility({ projectVisibleInMarketplace: false, directCompanyName: 'Beta Interior' }),
    });
    expect(s.title).toBe('Așteptăm răspunsul firmei Beta Interior');
    expect(s.label).toBe('Trimisă unei firme');
    expect(s.body).toBe('Te anunțăm când preia cererea. Dacă nu o preia până pe 4 ianuarie, cererea expiră.');
  });

  it('firma aceea a plecat: nu mai asteptam raspunsul ei; butonul trimite cererea la toate firmele', () => {
    const facts = {
      request: request('IN_MARKETPLACE', { directCompany: { companyId: 'c', companyName: 'Beta Interior', slug: 'beta' } as never }),
      visibility: visibility({ projectVisibleInMarketplace: false, directCompanyName: 'Beta Interior', pastContactAccess: [{ until: '2026-12-27T10:00:00Z' }] }),
    };
    const s = situation(facts);
    expect(s.title).toBe('Beta Interior nu mai lucrează la cerere');
    expect(s.body).toBe('O poți trimite la toate firmele din zonă, cu un termen nou.');
    expect([s.tone, s.label, s.primary, s.quiet]).toEqual(['waiting', 'Trimisă unei firme', 'sendToAll', null]);
    const e = situation(facts, 'en');
    expect([e.title, e.body]).toEqual(['Beta Interior is no longer working on your request', 'You can send it to all the companies in your area, with a new expiry date.']);
    // cardul de sub poza nu o contrazice: refuzata, firma nu mai vede nici ea cererea
    expect([ro.Requests.direct.body, en.Requests.direct.body].join()).not.toMatch(/Doar această firmă o vede|Only this company sees/);
  });

  it('plecata in primele 30 de minute, cand inca nu vazuse datele: tot a plecat, ca pe „acasă”', () => {
    const early = { projectVisibleInMarketplace: false, directCompanyName: 'Beta Interior', pastContactAccess: [] };
    const s = situation({ request: request('IN_MARKETPLACE', SENT_TO_ONE), visibility: visibility({ ...early, companiesLeft: true }) });
    expect([s.title, s.body]).toEqual(['Beta Interior nu mai lucrează la cerere', ro.Requests.next.body.DIRECT_LEFT]);
    // nu a preluat-o inca
    expect(situation({ request: request('IN_MARKETPLACE', SENT_TO_ONE), visibility: visibility({ ...early, companiesLeft: false }) }).title).toBe('Așteptăm răspunsul firmei Beta Interior');
  });

  it('abia trimisa la toate firmele, cu raspunsul vechi despre cine o vede: nu mai trimite la un buton care a disparut', () => {
    const facts = {
      request: request('IN_MARKETPLACE', { expiresAt: '2027-01-08T10:00:00Z' }),
      visibility: visibility({ projectVisibleInMarketplace: false, directCompanyName: 'Beta Interior', companiesLeft: true, pastContactAccess: [{ until: '2026-12-27T10:00:00Z' }] }),
    };
    const s = situation(facts);
    expect([s.label, s.title, s.body]).toEqual(['Publicată', 'Așteptăm firmele', 'Te anunțăm când o firmă preia cererea. Expiră pe 8 ianuarie dacă nu o preia nimeni.']);
    expect(all(s)).not.toMatch(/Beta Interior|toate firmele/);
    expect(s.primary).toBeNull();
    expect(journeyFacts(facts).direct).toBe(false);
  });

  it('expira curand: data in titlu, ceas pe pastila, ce se mai poate face', () => {
    const soon = request('IN_MARKETPLACE', { expiresAt: '2026-12-29T10:00:00Z' });
    const s = situation({ request: soon, visibility: visibility() });
    expect([s.label, s.mark, s.title]).toEqual(['Expiră curând', 'clock', 'Cererea expiră pe 29 decembrie']);
    expect(s.body).toMatch(/o poți republica o singură dată/);
    expect(situation({ request: { ...soon, repostUsed: true }, visibility: visibility() }).body).toMatch(/poți începe o cerere nouă/);
  });

  it('expira curand, dupa ce firmele care o preluasera au plecat: nu spunem ca nu a preluat-o nimeni', () => {
    const soon = request('IN_MARKETPLACE', { expiresAt: '2026-12-29T10:00:00Z' });
    const after = visibility({ pastContactAccess: [{ until: '2026-12-27T10:00:00Z' }] });
    expect(situation({ request: soon, visibility: after }).body).toBe('Nicio firmă nu mai lucrează la cerere. Dacă expiră, o poți republica o singură dată.');
    expect(situation({ request: { ...soon, repostUsed: true }, visibility: after }).body).toBe('Nicio firmă nu mai lucrează la cerere. Dacă expiră, poți începe o cerere nouă.');
    for (const repostUsed of [false, true]) expect(situation({ request: { ...soon, repostUsed }, visibility: after }, 'en').body).toMatch(/^No company is working on it any more\. If it expires, you can /);
  });

  it('termenul trecut de cateva clipe: nicio data din trecut spusa la viitor', () => {
    expect(all(situation({ request: request('IN_MARKETPLACE', { expiresAt: '2026-12-28T09:59:00Z' }), visibility: visibility() }))).not.toMatch(/28 decembrie/);
  });
});

describe('fereastra „expira curand”: din ziua lucratoare de dinainte, ca mementoul serverului', () => {
  it.each([
    ['2027-01-04T10:00:00Z', '2026-12-31T10:00:00Z', false], // luni: vineri e prima zi
    ['2027-01-04T10:00:00Z', '2027-01-01T10:00:00Z', true],
    ['2026-12-30T10:00:00Z', '2026-12-28T10:00:00Z', false],
    ['2026-12-30T10:00:00Z', '2026-12-29T00:30:00Z', true],
    ['2026-12-30T10:00:00Z', '2026-12-30T10:00:01Z', false], // a expirat
  ])('expira %s, acum %s → %s', (expires, now, soon) => expect(expiresSoon(expires, new Date(now))).toBe(soon));
});

describe('firmele pregatesc ofertele (CLAIMED_*)', () => {
  const two = [holder('Alfa Mobilier', 'ACTIVE', 1), holder('Beta Interior', 'ACTIVE', 2)];

  it('doua firme: numarul adevarat si drumul spre conversatii', () => {
    const s = situation({ request: request('CLAIMED_PARTIAL'), visibility: visibility({ contactHolders: two }) });
    expect(s.title).toBe('2 firme pregătesc ofertele');
    expect(s.body).toBe('Alte firme mai pot prelua cererea. Între timp poți vorbi cu firmele în conversații.');
    expect([s.tone, s.primary, s.quiet]).toEqual(['waiting', null, 'conversations']);
  });

  it('o singura firma: pe nume, la singular', () => {
    const s = situation({ request: request('CLAIMED_PARTIAL'), visibility: visibility({ contactHolders: [two[1]] }) });
    expect(s.title).toBe('Beta Interior pregătește oferta');
    expect(s.body).toMatch(/poți vorbi cu firma în conversații/);
  });

  it('locurile ocupate sau cererea directa: nu mai spunem ca alte firme o pot prelua', () => {
    const full = situation({ request: request('CLAIMED_FULL'), visibility: visibility({ contactHolders: two, projectVisibleInMarketplace: false, marketplaceClosedReason: 'SLOTS_FULL' }) });
    const direct = situation({ request: request('CLAIMED_PARTIAL', SENT_TO_ONE), visibility: visibility({ contactHolders: [two[1]], projectVisibleInMarketplace: false, directCompanyName: 'Beta Interior' }) });
    for (const s of [full, direct, situation({ request: request('CLAIMED_PARTIAL') })]) expect(all(s)).not.toMatch(/alte firme mai pot/i);
    expect(direct.title).toBe('Beta Interior pregătește oferta');
  });

  it('o firma a intrebat ceva: numele ei, intrebarea cuvant cu cuvant si „Răspunde”', () => {
    const s = situation({ request: request('CLAIMED_PARTIAL'), visibility: visibility({ contactHolders: two }), questions: [question()] });
    expect(s.title).toBe('Beta Interior așteaptă răspunsul tău');
    expect(s.quote).toBe('Preferi sertare sau uși la noptiere?');
    expect([s.tone, s.label, s.primary]).toEqual(['turn', 'E rândul tău', 'answer']);
    expect(situation({ request: request('CLAIMED_PARTIAL'), questions: [question({ companyName: null })] }).title).toBe('O firmă așteaptă răspunsul tău');
    expect(situation({ request: request('CLAIMED_PARTIAL'), questions: [question(), question({ id: 'q2' })] }).title).toBe('2 întrebări așteaptă răspunsul tău');
    // la o intrebare deja lamurita nu mai e randul clientului
    expect(situation({ request: request('CLAIMED_PARTIAL'), questions: [question({ status: 'ANSWERED' })] }).primary).toBeNull();
  });
});

describe('oferte (OFFERS_RECEIVED, NEGOTIATION)', () => {
  const holders = [holder('Alfa Mobilier', 'OFFER_SENT', 1), holder('Beta Interior', 'OFFER_SENT', 2), holder('Gama Design', 'ACTIVE', 3)];

  it('numarul ofertelor vine din preluari pana se incarca ofertele; cine mai lucreaza', () => {
    const s = situation({ request: request('OFFERS_RECEIVED'), visibility: visibility({ contactHolders: holders }) });
    expect(s.title).toBe('Ai 2 oferte de comparat');
    expect(s.body).toMatch(/^O firmă încă lucrează la oferta ei/);
    expect([s.tone, s.primary]).toEqual(['turn', 'compareOffers']);
  });

  it('o oferta cu termenul trecut nu se mai numara; una singura nu se „compara”', () => {
    const facts = { request: request('OFFERS_RECEIVED'), visibility: visibility({ contactHolders: holders }), quotes: [quote('SENT', 1), quote('EXPIRED', 2)] };
    expect(countOffers(facts).offers).toBe(1);
    expect(situation(facts).title).toBe('Ai o ofertă de analizat');
    expect(situation(facts).primary).toBe('viewOffer');
  });

  it('termenul a trecut, dar serverul inca nu a inchis oferta: se numara ca expirata, ca in pagina ofertelor', () => {
    const version = (isExpired: boolean) => [{ id: 'v1', version: 1, isExpired }], late = { ...quote('SENT', 2), versions: version(true), acceptedVersionId: null };
    const facts = { request: request('OFFERS_RECEIVED'), visibility: visibility({ contactHolders: holders }), quotes: [{ ...quote('SENT', 1), versions: version(false) }, late] } as unknown as SituationFacts;
    expect(countOffers(facts)).toMatchObject({ offers: 1, expired: 1 });
    expect(situation(facts).title).toBe('Ai o ofertă de analizat');
    expect(situation({ ...facts, quotes: [late] } as unknown as SituationFacts).title).toBe('Oferta primită a expirat');
  });

  it('toate au expirat: nu mai e nimic de comparat', () => {
    const s = situation({ request: request('OFFERS_RECEIVED'), quotes: [quote('EXPIRED', 1), quote('EXPIRED', 2)] });
    expect(s.title).toBe('Ofertele primite au expirat');
    expect([s.tone, s.primary]).toEqual(['waiting', 'viewOffers']);
  });

  it('oferte si o intrebare: ofertele intai, intrebarea dedesubt', () => {
    const s = situation({ request: request('OFFERS_RECEIVED'), visibility: visibility({ contactHolders: holders }), questions: [question({ companyName: 'Gama Design' })] });
    expect(s.primary).toBe('compareOffers');
    expect(s.note).toBe('Gama Design așteaptă și un răspuns de la tine.');
  });

  it('modificare ceruta: e randul firmei, nu al clientului', () => {
    const s = situation({ request: request('NEGOTIATION'), visibility: visibility({ contactHolders: holders }), quotes: [quote('SENT', 1, ['PENDING'])] });
    expect(s.title).toBe('Așteptăm răspunsul firmei la modificarea cerută');
    expect([s.tone, s.primary, s.quiet]).toEqual(['waiting', null, 'viewOffer']);
  });

  it('firma a raspuns la modificare: iar e randul clientului, desi statusul a ramas „negociere”', () => {
    const s = situation({ request: request('NEGOTIATION'), visibility: visibility({ contactHolders: holders }), quotes: [quote('SENT', 1, ['FULFILLED']), quote('SENT', 2, ['REJECTED'])] });
    expect(s.title).toBe('Ai 2 oferte de comparat');
    expect(s.tone).toBe('turn');
    const mixed = situation({ request: request('NEGOTIATION'), visibility: visibility({ contactHolders: holders }), quotes: [quote('SENT', 1), quote('SENT', 2, ['PENDING'])] });
    expect(mixed.title).toBe('Ai o ofertă de analizat');
    expect(mixed.note).toBe('Pentru încă o ofertă așteptăm răspunsul firmei la modificarea cerută.');
  });

  it('negociere fara ofertele incarcate: textul general, fara numar', () => {
    const s = situation({ request: request('NEGOTIATION'), visibility: visibility({ contactHolders: holders }) });
    expect(s.title).toBe('Discuți modificările cu firma');
    expect([s.tone, s.primary]).toEqual(['waiting', 'viewOffers']);
  });
});

describe('dupa acceptare', () => {
  it('comanda abia acceptata: firma pe nume si ce urmeaza, nu „0 din 4 etape”', () => {
    const s = situation({ request: request('ACCEPTED'), order: order(), deliveryDate: '2027-01-15' });
    expect(s.title).toBe('Alfa Mobilier pregătește comanda ta');
    expect(s.body).toBe('Urmează să stabilești direct cu firma măsurătorile, contractul și termenele. Potrivit ofertei, livrarea e pe 15 ianuarie.');
    expect([s.tone, s.primary, s.quiet]).toEqual(['good', null, 'order']);
  });

  it('in lucru: ultima etapa bifata e cea mai noua, oricare ar fi ordinea; 3D-ul e actiunea', () => {
    const stages = [stage('MEASUREMENTS', '2026-12-20T10:00:00Z'), stage('CONTRACT', '2026-12-16T10:00:00Z'), stage('PRODUCTION', null), stage('INSTALLATION', null)];
    const s = situation({ request: request('IN_EXECUTION'), order: order({ stages }), has3d: true });
    expect(s.title).toBe('Alfa Mobilier lucrează la mobila ta');
    expect(s.body).toBe('2 din 4 etape bifate. Ultima: Măsurători.');
    expect([s.primary, s.quiet]).toEqual(['furniture3d', 'order']);
  });

  it('intrebarea firmei alese, ramasa fara raspuns: se cere si aici, ca pe „acasă” si pe pagina comenzii, pana la livrare', () => {
    const asked = { order: order(), questions: [question({ companyName: 'Alfa Mobilier' })], has3d: true };
    for (const status of ['ACCEPTED', 'IN_EXECUTION'] as const) {
      const s = situation({ request: request(status), ...asked });
      expect([s.tone, s.label, s.title, s.quote], status).toEqual(['turn', 'E rândul tău', 'Alfa Mobilier așteaptă răspunsul tău', 'Preferi sertare sau uși la noptiere?']);
      expect([s.primary, s.quiet], status).toEqual(['answer', null]);
    }
    expect(situation({ request: request('IN_EXECUTION'), ...asked, questions: [question({ status: 'ANSWERED' })] }).title).toBe('Alfa Mobilier lucrează la mobila ta');
    expect(situation({ request: request('DELIVERED_BY_COMPANY'), ...asked }).primary).toBe('confirmDelivery');
    // un raport deschis schimba tot ce are de spus pagina, deci e primul
    expect(situation({ request: request('ACCEPTED'), ...asked, report: report() }).title).toBe('Ai raportat o problemă');
  });

  it('termenul de livrare trecut se spune, nu se promite', () => {
    const s = situation({ request: request('ACCEPTED'), order: order(), deliveryDate: '2026-12-20' });
    expect(s.body).not.toMatch(/20 decembrie/);
    expect(s.note).toBe(ro.Fulfillment.agreement.overdueHint);
  });

  it('raspuns fara firma si fara etape (panoul abia s-a creat): text general, fara cifre', () => {
    const s = situation({ request: request('ACCEPTED'), order: order({ company: null, stages: [] }) });
    expect(s.title).toBe('Firma pregătește comanda ta');
    expect(all(s)).not.toMatch(/\d/);
  });

  it('livrata: data finalizarii automate doar cand serverul o da', () => {
    const s = situation({ request: request('DELIVERED_BY_COMPANY'), order: order({ autoCompleteAt: '2027-01-02T10:00:00Z' }) });
    expect(s.title).toBe('Confirmă că ai primit mobila');
    expect(s.body).toMatch(/automat pe 2 ianuarie/);
    expect([s.tone, s.primary]).toEqual(['turn', 'confirmDelivery']);
    expect(all(situation({ request: request('DELIVERED_BY_COMPANY'), order: order() }))).not.toMatch(/\d/);
  });

  it('livrata, cu raportul firmei inca deschis: cerem confirmarea, dar nimic nu se confirma singur', () => {
    const byCompany = report({ openedBy: 'COMPANY', reason: 'CLIENT_UNRESPONSIVE' });
    // cat raportul e deschis serverul nu da nicio data; propozitia ramane adevarata si cat o parte din date inca se incarca
    for (const facts of [{ order: order(), report: byCompany }, { report: byCompany }, { order: order() }]) {
      const s = situation({ request: request('DELIVERED_BY_COMPANY'), ...facts });
      expect(s.title).toBe('Confirmă că ai primit mobila');
      expect(s.body).toBe('Verifică mobilierul, apoi confirmă primirea.');
      expect([s.tone, s.primary]).toEqual(['turn', 'confirmDelivery']);
    }
  });

  it('livrata, cu o problema raportata: nu mai cerem confirmarea', () => {
    const s = situation({ request: request('DELIVERED_BY_COMPANY'), order: order(), report: report() });
    expect(s.title).toBe('Ai raportat o problemă');
    expect(s.body).toMatch(/raportul din 20 decembrie\. Până îl închide, comanda nu se finalizează automat\./);
    expect([s.tone, s.primary, s.quiet]).toEqual(['problem', null, 'order']);
  });

  it('comanda blocata: raportul firmei cere un raspuns; al clientului asteapta echipa', () => {
    const byCompany = situation({ request: request('ACCEPTED'), order: order(), report: report({ openedBy: 'COMPANY', reason: 'CLIENT_UNRESPONSIVE', note: 'Nu am reușit să vorbim de două săptămâni.' }) });
    expect(byCompany.title).toBe(ro.Fulfillment.projectCase.respondTitle);
    expect(byCompany.quote).toMatch(/două săptămâni/);
    expect(all(byCompany)).not.toMatch(/Clientul nu mai răspunde/);
    expect([byCompany.tone, byCompany.primary]).toEqual(['turn', 'answer']);
    const answered = situation({ request: request('ACCEPTED'), order: order(), report: report({ openedBy: 'COMPANY', response: 'CONTESTED' }) });
    expect(answered.body).toBe(ro.Fulfillment.order.case.answered.CONTESTED);
    expect(answered.primary).toBeNull();
    const byClient = situation({ request: request('IN_EXECUTION'), order: order(), report: report({ response: 'CONFIRMED_CANCEL' }) });
    expect(byClient.title).toBe('Ai raportat o problemă');
    expect(byClient.note).toBe(ro.Fulfillment.order.case.firmSaid.CONFIRMED_CANCEL);
    // un raport inchis nu mai schimba nimic
    expect(situation({ request: request('IN_EXECUTION'), order: order(), report: report({ status: 'DISMISSED' }) }).title).toBe('Alfa Mobilier lucrează la mobila ta');
  });

  it('finalizata: recenzia se cere doar cand stim sigur ca lipseste', () => {
    expect(situation({ request: request('COMPLETED'), order: order(), review: null }).primary).toBe('review');
    expect(situation({ request: request('COMPLETED'), order: order(), review: null }).body).toBe('Poți lăsa firmei Alfa Mobilier o recenzie.');
    const done = situation({ request: request('COMPLETED'), order: order(), review: { createdAt: '2026-12-10T10:00:00Z' } });
    expect(done.body).toBe('Ai lăsat o recenzie pe 10 decembrie.');
    expect([done.tone, done.primary, done.quiet]).toEqual(['done', null, 'order']);
    expect(situation({ request: request('COMPLETED'), order: order() }).primary).toBeNull();
  });

  it('finalizata, cu o problema in garantie: nu intrebam „cum a fost”', () => {
    const s = situation({ request: request('COMPLETED'), order: order(), review: null, report: report({ reason: 'WARRANTY_CLAIM' }) });
    expect(s.title).toBe('Ai raportat o problemă');
    expect(s.primary).toBeNull();
  });

  it('disputa si anularea', () => {
    expect(situation({ request: request('DISPUTED'), order: order() })).toMatchObject({ tone: 'problem', primary: null, quiet: 'order' });
    const s = situation({ request: request('CANCELLED', { cancelledAt: '2026-12-22T10:00:00Z' }) });
    expect(s.body).toBe('Comanda a fost închisă de echipa Cozy Home pe 22 decembrie. Ofertele și conversațiile rămân ca istoric.');
    expect([s.tone, s.mark, s.quiet]).toEqual(['done', 'stopped', 'order']);
  });
});

describe('expirata', () => {
  it('se mai poate republica: cu modificari sau asa cum e', () => {
    const s = situation({ request: request('EXPIRED'), visibility: visibility() });
    expect(s.body).toBe(ro.Requests.repostHint);
    expect([s.primary, s.quiet]).toEqual(['repostWithChanges', 'repost']);
  });
  it('trimisa unei firme: numele ei, nu „nicio firma”', () => {
    expect(situation({ request: request('EXPIRED', SENT_TO_ONE), visibility: visibility({ directCompanyName: 'Beta Interior' }) }).body).toMatch(/^Beta Interior nu a preluat-o la timp/);
  });
  it('firmele care o preluasera au plecat: propozitia nu mai spune ca nu a preluat-o nimeni', () => {
    const past = { pastContactAccess: [{ until: '2026-12-20T10:00:00Z' }] };
    const direct = situation({ request: request('EXPIRED', SENT_TO_ONE), visibility: visibility({ directCompanyName: 'Beta Interior', ...past }) });
    expect(direct.body).toBe('Beta Interior nu mai lucrează la cerere. O poți trimite la toate firmele din zonă, cu un termen nou.');
    // republicata ar ajunge tot la firma care a plecat, iar republicarea e una singura: butonul plin e celalalt
    expect([direct.primary, direct.quiet]).toEqual(['sendToAll', 'repostWithChanges']);
    const open = situation({ request: request('EXPIRED'), visibility: visibility(past) });
    expect(open.body).toBe('Nicio firmă nu mai lucrează la cerere. O poți republica o singură dată, așa cum este sau cu modificări, cu un termen nou.');
    expect([open.primary, open.quiet]).toEqual(['repostWithChanges', 'repost']);
    expect(situation({ request: request('EXPIRED'), visibility: visibility(past) }, 'en').body).toBe('No company is working on it any more. You can repost it once, as it is or with changes, with a new expiry date.');
    // plecate inainte sa vada datele: serverul o spune altfel, propozitiile sunt aceleasi
    const early = { companiesLeft: true, pastContactAccess: [] };
    expect(situation({ request: request('EXPIRED', SENT_TO_ONE), visibility: visibility(early) }).body).toBe(direct.body);
    expect(situation({ request: request('EXPIRED'), visibility: visibility(early) }).body).toBe(open.body);
  });
  it('trimisa unei firme si deja republicata: tot se mai poate trimite la toate firmele', () => {
    const facts = { request: request('EXPIRED', { ...SENT_TO_ONE, repostUsed: true }), visibility: visibility({ directCompanyName: 'Beta Interior' }) };
    const never = situation(facts);
    expect(never.body).toBe('Beta Interior nu a preluat-o la timp. O poți trimite la toate firmele din zonă, cu un termen nou.');
    expect([never.primary, never.quiet]).toEqual(['sendToAll', 'newRequest']);
    expect(situation(facts, 'en').body).toBe('Beta Interior did not claim it in time. You can send it to all the companies in your area, with a new expiry date.');
    const left = situation({ ...facts, visibility: visibility({ directCompanyName: 'Beta Interior', companiesLeft: true }) });
    expect(left.body).toMatch(/^Beta Interior nu mai lucrează la cerere\. O poți trimite/);
    expect([left.primary, left.quiet]).toEqual(['sendToAll', 'newRequest']);
  });
  it('republicarea folosita: o cerere noua', () => {
    expect(situation({ request: request('EXPIRED', { repostUsed: true }) })).toMatchObject({ body: ro.Requests.repostUsedNote, primary: null, quiet: 'newRequest' });
  });
});

describe('in engleza', () => {
  it.each([
    'DRAFT', 'IN_MARKETPLACE', 'CLAIMED_PARTIAL', 'CLAIMED_FULL', 'OFFERS_RECEIVED', 'NEGOTIATION', 'ACCEPTED', 'IN_EXECUTION',
    'DELIVERED_BY_COMPANY', 'COMPLETED', 'DISPUTED', 'EXPIRED', 'CANCELLED',
  ] as RequestStatus[])('%s: nu ramane nicio cheie sau valoare necompletata', (status) => {
    for (const facts of [{ request: request(status) }, { request: request(status), visibility: visibility({ contactHolders: [holder('Alfa Mobilier', 'ACTIVE')] }), order: order(), review: null, quotes: [quote('SENT')], questions: [question()], has3d: true, deliveryDate: '2027-01-15' }] as SituationFacts[]) {
      const s = situation(facts, 'en');
      expect(s.title.length).toBeGreaterThan(3);
      expect(`${s.label} ${all(s)}`).not.toMatch(/[{}]|Requests\.|Fulfillment\.|undefined|null/);
    }
  });
});

describe('drumul cererii primeste aceleasi cifre ca titlul', () => {
  it('firme, oferte deschise, etape', () => {
    const facts: SituationFacts = {
      request: request('OFFERS_RECEIVED'),
      visibility: visibility({ contactHolders: [holder('Alfa Mobilier', 'OFFER_SENT', 1), holder('Beta Interior', 'OFFER_SENT', 2)] }),
      quotes: [quote('SENT', 1), quote('EXPIRED', 2)],
    };
    expect(journeyFacts(facts)).toMatchObject({ claims: 2, offers: 1, stagesTotal: null, direct: false });
    expect(journeyFacts({ request: request('ACCEPTED'), order: order({ stages: [] }) })).toMatchObject({ offers: null, stagesDone: null, stagesTotal: null });
  });
});

describe('„Cine vede cererea” nu s-a incarcat: nu spunem ce au facut firmele', () => {
  it('expirata, trimisa unei singure firme: republicarea nu e pe butonul principal', () => {
    const s = situation({ request: request('EXPIRED', SENT_TO_ONE), visibility: undefined });
    expect(s.body).toBe(ro.Requests.next.body.DIRECT_LEFT);
    expect(s).toMatchObject({ primary: 'sendToAll', quiet: 'repostWithChanges' });
    expect(situation({ request: request('EXPIRED', { ...SENT_TO_ONE, repostUsed: true }), visibility: undefined })).toMatchObject({ body: ro.Requests.next.body.DIRECT_LEFT, primary: 'sendToAll', quiet: 'newRequest' });
  });

  it('trimisa tuturor si gata sa expire, ori expirata: doar ce poate face clientul', () => {
    const next = ro.Requests.next.body;
    const soon = { expiresAt: new Date(NOW.getTime() + 60 * 60_000).toISOString() };
    expect(situation({ request: request('IN_MARKETPLACE', soon) }).body).toBe(next.EXPIRING_UNKNOWN);
    expect(situation({ request: request('IN_MARKETPLACE', { ...soon, repostUsed: true }) }).body).toBe(next.EXPIRING_LAST_UNKNOWN);
    expect(situation({ request: request('EXPIRED') }).body).toBe(ro.Requests.repostHintUnknown);
    expect(situation({ request: request('IN_MARKETPLACE', SENT_TO_ONE) }).title).toBe('Trimisă doar la Beta Interior');
  });
});
