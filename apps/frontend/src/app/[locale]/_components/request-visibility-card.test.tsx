import { render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { describe, expect, it } from 'vitest';
import type { RequestVisibilityClosedReasonDto, RequestVisibilityDto } from '@marketplace/shared';
import ro from '../../../messages/ro.json';
import en from '../../../messages/en.json';
import { RequestVisibilityCard } from './request-visibility-card';

// E-client-9 (C7-16): cardul "Cine vede cererea".
// a6: acoperirea lipsa din fixture = exista firme in zona (COVERED)
type CardInput = Omit<RequestVisibilityDto, 'coverage'> & Partial<Pick<RequestVisibilityDto, 'coverage'>> & RequestVisibilityClosedReasonDto;
function renderCard(visibility: CardInput, locale: 'ro' | 'en' = 'ro', settled = false) {
  return render(
    <NextIntlClientProvider locale={locale} messages={locale === 'ro' ? ro : en} timeZone="Europe/Bucharest">
      <RequestVisibilityCard visibility={{ coverage: 'COVERED', ...visibility }} settled={settled} />
    </NextIntlClientProvider>,
  );
}

const holder = (over: Partial<RequestVisibilityDto['contactHolders'][number]> = {}) => ({
  claimSlotId: 's1',
  companyName: 'A Mobila Premium',
  claimStatus: 'ACTIVE' as const,
  claimedAt: '2026-09-30T08:00:00.000Z',
  contactsVisibleFrom: null,
  ...over,
});

describe('RequestVisibilityCard', () => {
  // PL-3: cererea trimisa prin formularul unei firme — doar acea firma vede proiectul, fara textul despre marketplace
  it('cerere directa: doar firma tinta vede proiectul, RO si EN', () => {
    const v = { requestId: 'r1', projectVisibleInMarketplace: false, contactHolders: [], marketplaceClosedReason: null, directCompanyName: 'Firma de probă' };
    const { unmount } = renderCard(v);
    expect(screen.getByText(ro.Requests.visibility.directOnly.replace('{company}', 'Firma de probă'))).toBeTruthy();
    expect(screen.queryByText(ro.Requests.visibility.projectClosed)).toBeNull();
    unmount();
    renderCard(v, 'en');
    expect(screen.getByText(en.Requests.visibility.directOnly.replace('{company}', 'Firma de probă'))).toBeTruthy();
  });

  it('fara preluari: proiectul e in lista firmelor, nimeni nu are contactele', () => {
    renderCard({ requestId: 'r1', projectVisibleInMarketplace: true, contactHolders: [] });
    expect(screen.getByRole('heading', { name: 'Cine vede cererea' })).toBeTruthy();
    expect(screen.getByText(ro.Requests.visibility.projectVisible)).toBeTruthy();
    expect(screen.getByText(ro.Requests.visibility.contactsNone)).toBeTruthy();
    expect(screen.getByText(ro.Requests.visibility.note)).toBeTruthy();
  });

  it('cu firme care detin contactele: lista numelor, proiect inchis', () => {
    renderCard({
      requestId: 'r1',
      projectVisibleInMarketplace: false,
      contactHolders: [holder(), holder({ claimSlotId: 's2', companyName: 'B Design', claimStatus: 'OFFER_SENT' })],
    });
    expect(screen.getByText(ro.Requests.visibility.projectClosed)).toBeTruthy();
    expect(screen.getByText('A Mobila Premium')).toBeTruthy();
    expect(screen.getByText('B Design')).toBeTruthy();
    expect(screen.queryByText(ro.Requests.visibility.contactsNone)).toBeNull();
    expect(screen.getAllByRole('listitem')).toHaveLength(2);
    // contactele sunt deja vizibile: langa nume apare momentul preluarii, in ora Romaniei
    expect(screen.getAllByText(/^preluată pe .*11:00/)).toHaveLength(2);
  });

  // a1: textul spune de ce firme noi nu mai vad cererea
  it.each([
    ['SLOTS_FULL', ro.Requests.visibility.closedReason.SLOTS_FULL],
    ['OFFER_ACCEPTED', ro.Requests.visibility.closedReason.OFFER_ACCEPTED],
    ['FIRST_OFFER_RULE', ro.Requests.visibility.closedReason.FIRST_OFFER_RULE],
    ['EXPIRED', ro.Requests.visibility.closedReason.EXPIRED],
  ] as const)('proiect inchis cu motivul %s', (reason, text) => {
    renderCard({ requestId: 'r1', projectVisibleInMarketplace: false, contactHolders: [], marketplaceClosedReason: reason });
    expect(screen.getByText(text)).toBeTruthy();
    expect(screen.queryByText(ro.Requests.visibility.projectClosed)).toBeNull();
  });

  // a6 (PO a6-1): avertisment doar la NONE si doar cat cererea e in piata; niciodata un numar
  it('nicio firma in zona (NONE): avertismentul in locul textului "vizibila", RO si EN', () => {
    const v = { requestId: 'r1', projectVisibleInMarketplace: true, contactHolders: [], coverage: 'NONE' as const };
    renderCard(v);
    const warning = screen.getByTestId('no-coverage-warning');
    expect(warning.textContent).toContain(ro.Requests.visibility.noCoverage.title);
    expect(warning.textContent).toContain(ro.Requests.visibility.noCoverage.body);
    expect(warning.textContent).not.toMatch(/\d/);
    expect(screen.queryByText(ro.Requests.visibility.projectVisible)).toBeNull();
    const { container } = renderCard(v, 'en');
    expect(container.textContent).toContain(en.Requests.visibility.noCoverage.title);
  });

  it.each(['COVERED', 'UNKNOWN'] as const)('acoperire %s: fara avertisment, textul obisnuit', (coverage) => {
    renderCard({ requestId: 'r1', projectVisibleInMarketplace: true, contactHolders: [], coverage });
    expect(screen.queryByTestId('no-coverage-warning')).toBeNull();
    expect(screen.getByText(ro.Requests.visibility.projectVisible)).toBeTruthy();
  });

  it('NONE dar cererea nu mai e in piata: motivul inchiderii, fara avertisment', () => {
    renderCard({ requestId: 'r1', projectVisibleInMarketplace: false, contactHolders: [], coverage: 'NONE', marketplaceClosedReason: 'EXPIRED' });
    expect(screen.queryByTestId('no-coverage-warning')).toBeNull();
    expect(screen.getByText(ro.Requests.visibility.closedReason.EXPIRED)).toBeTruthy();
  });

  it('contacte in asteptare (AFTER_GRACE): "din {ora}" in ora Romaniei, si in engleza', () => {
    const v = {
      requestId: 'r1',
      projectVisibleInMarketplace: true,
      contactHolders: [holder({ contactsVisibleFrom: '2026-09-30T08:30:00.000Z' })],
    };
    renderCard(v);
    expect(screen.getByText(/din 11:30/)).toBeTruthy();
    expect(screen.queryByText(/preluată pe/)).toBeNull();
    const { container } = renderCard(v, 'en');
    expect(container.textContent).toContain('Who can see this request');
    expect(container.textContent).toMatch(/from 11:30/);
  });

  // d5: dupa preluare, cardul spune ce date vede firma
  it('firma cu contacte: "Firma X iti vede numele, contactele alese si adresa completa"', () => {
    renderCard({ requestId: 'r1', projectVisibleInMarketplace: false, contactHolders: [holder()] });
    expect(screen.getByText('A Mobila Premium îți vede numele, contactele alese și adresa completă.')).toBeTruthy();
  });

  it('contacte in asteptare: "iti va vedea … de la ora afisata"', () => {
    renderCard({ requestId: 'r1', projectVisibleInMarketplace: true, contactHolders: [holder({ contactsVisibleFrom: '2026-09-30T08:30:00.000Z' })] });
    expect(screen.getByText(/A Mobila Premium îți va vedea numele/)).toBeTruthy();
  });

  // e4: o firma a avut datele si a renuntat — istoricul in locul lui "Nicio firma inca"
  it('istoric: "O firma a avut acces la datele tale pana pe …", fara "Nicio firma inca", RO si EN', () => {
    const v = {
      requestId: 'r1',
      projectVisibleInMarketplace: true,
      contactHolders: [],
      pastContactAccess: [{ until: '2026-11-10T13:05:00.000Z' }],
    };
    renderCard(v);
    expect(screen.queryByText(ro.Requests.visibility.contactsNone)).toBeNull();
    expect(screen.getByText(ro.Requests.visibility.contactsNoneNow)).toBeTruthy();
    expect(screen.getByText(/^O firmă a avut acces la datele tale până pe 10 noiembrie.*15:05\.$/)).toBeTruthy();
    const { container } = renderCard(v, 'en');
    expect(container.textContent).toMatch(/A company had access to your details until November 10.*3:05/);
  });

  it('istoric langa o firma care are acum datele: ambele apar', () => {
    renderCard({
      requestId: 'r1',
      projectVisibleInMarketplace: true,
      contactHolders: [holder()],
      pastContactAccess: [{ until: '2026-11-10T13:05:00.000Z' }],
    });
    expect(screen.getByText('A Mobila Premium')).toBeTruthy();
    expect(screen.getByText(/O firmă a avut acces/)).toBeTruthy();
    expect(screen.queryByText(ro.Requests.visibility.contactsNoneNow)).toBeNull();
  });

  // refuzata sau cu termenul depasit, firma e exclusa: nici ea nu mai vede cererea
  it('cerere directa, dupa ce firma a plecat: nu mai spunem ca vede proiectul', () => {
    const direct = { requestId: 'r1', projectVisibleInMarketplace: false, directCompanyName: 'Firma de probă', pastContactAccess: [{ until: '2026-11-10T13:05:00.000Z' }] };
    const { unmount } = renderCard({ ...direct, contactHolders: [] });
    expect(screen.getByText('Cererea a fost trimisă doar la Firma de probă. Celelalte firme nu o văd.')).toBeTruthy();
    expect(screen.queryByText(/vede proiectul/)).toBeNull();
    unmount();
    const english = renderCard({ ...direct, contactHolders: [] }, 'en');
    expect(screen.getByText('The request was sent only to Firma de probă. Other companies do not see it.')).toBeTruthy();
    english.unmount();
    // a preluat-o din nou: o vede iar
    renderCard({ ...direct, contactHolders: [holder({ companyName: 'Firma de probă' })] });
    expect(screen.getByText('Doar Firma de probă vede proiectul. Celelalte firme nu văd cererea.')).toBeTruthy();
  });

  // oferta refuzata in primele 30 de minute: firma e exclusa, dar datele nu le-a vazut niciodata, deci nu e in istoric
  it('cerere directa, firma plecata inainte sa vada datele: nici atunci nu spunem ca vede proiectul', () => {
    renderCard({ requestId: 'r1', projectVisibleInMarketplace: false, contactHolders: [], directCompanyName: 'Firma de probă', pastContactAccess: [], companiesLeft: true });
    expect(screen.getByText('Cererea a fost trimisă doar la Firma de probă. Celelalte firme nu o văd.')).toBeTruthy();
    expect(screen.queryByText(/vede proiectul/)).toBeNull();
    // „Nicio firmă încă” s-ar bate cap in cap cu „nu mai lucrează”
    expect(screen.getByText(ro.Requests.visibility.contactsNoneNow)).toBeTruthy();
    // oferta si mesajele ei raman de citit; nu mai e nicio preluare la care sa renunte
    expect(screen.getByRole('link', { name: 'Deschide conversațiile' }).getAttribute('href')).toMatch(/\/requests\/r1\/offers$/);
    expect(screen.queryByText(ro.Requests.visibility.noteDirect)).toBeNull();
  });

  // cand nu mai lucreaza nimeni la cerere, pagina nu mai are lista firmelor: de aici se ajunge la oferta si mesajele lor
  it('istoric: drumul spre conversatiile firmelor plecate, doar cat nu lucreaza nimeni si clientul nu a ales', () => {
    const left = { requestId: 'r1', projectVisibleInMarketplace: true, contactHolders: [], pastContactAccess: [{ until: '2026-11-10T13:05:00.000Z' }] };
    for (const v of [left, { ...left, projectVisibleInMarketplace: false, marketplaceClosedReason: 'EXPIRED' as const }]) {
      const { unmount } = renderCard(v);
      expect(screen.getByRole('link', { name: 'Deschide conversațiile' }).getAttribute('href')).toMatch(/\/requests\/r1\/offers$/);
      unmount();
    }
    renderCard(left, 'en');
    expect(screen.getByRole('link', { name: 'Open conversations' })).toBeTruthy();
  });

  it.each([
    ['clientul a ales deja (comanda are butonul ei)', { contactHolders: [], pastContactAccess: [{ until: '2026-11-10T13:05:00.000Z' }] }, true],
    ['alta firma lucreaza (lista firmelor are drumul)', { contactHolders: [holder()], pastContactAccess: [{ until: '2026-11-10T13:05:00.000Z' }] }, false],
    ['nu a preluat-o nimeni', { contactHolders: [] }, false],
  ])('fara acest drum cand %s', (_when, over, settled) => {
    renderCard({ requestId: 'r1', projectVisibleInMarketplace: false, ...over }, 'ro', settled);
    expect(screen.queryByRole('link')).toBeNull();
  });

  // dupa alegere (sau la o comanda inchisa) nu mai e nimic de renuntat ori de acceptat: nota ar fi falsa
  it('nota despre incheierea accesului: doar cat clientul mai alege', () => {
    const closed = { requestId: 'r1', projectVisibleInMarketplace: false, marketplaceClosedReason: 'OFFER_ACCEPTED' as const };
    // pe server preluarea firmei alese ramane OFFER_SENT pana la finalizarea comenzii
    for (const claimStatus of ['OFFER_SENT', 'COMPLETED'] as const) {
      const chosen = renderCard({ ...closed, contactHolders: [holder({ claimStatus })] });
      expect(screen.getByText('A Mobila Premium')).toBeTruthy();
      expect(screen.queryByText(ro.Requests.visibility.note)).toBeNull();
      chosen.unmount();
    }
    const over = renderCard({ ...closed, contactHolders: [], pastContactAccess: [{ until: '2026-11-10T13:05:00.000Z' }] });
    expect(screen.queryByText(ro.Requests.visibility.note)).toBeNull();
    over.unmount();
    renderCard({ requestId: 'r1', projectVisibleInMarketplace: false, contactHolders: [holder({ claimStatus: 'OFFER_SENT' })], marketplaceClosedReason: 'SLOTS_FULL' });
    expect(screen.getByText(ro.Requests.visibility.note)).toBeTruthy();
  });

  it('cererea trimisa unei singure firme: nota nu vorbeste despre „altă firmă”', () => {
    renderCard({ requestId: 'r1', projectVisibleInMarketplace: false, contactHolders: [], directCompanyName: 'Firma de probă' });
    expect(screen.getByText(ro.Requests.visibility.noteDirect)).toBeTruthy();
    expect(document.body.textContent).not.toMatch(/altei firme/);
  });

  // PL-2 (D-OR-14): persoana de contact a firmei apare doar cand serverul o trimite (dupa gratie)
  it('contactul firmei: apare cand e trimis, lipseste cand e null', () => {
    renderCard({
      requestId: 'r1',
      projectVisibleInMarketplace: false,
      contactHolders: [holder({ companyContact: { name: 'Persoana de proba', email: 'contact@example.test', phone: '0700000000' } })],
    });
    expect(screen.getByText(/Persoana de proba/)).toBeTruthy();
    expect(screen.getByText(/0700000000/)).toBeTruthy();
    renderCard({ requestId: 'r2', projectVisibleInMarketplace: false, contactHolders: [holder({ claimSlotId: 's9', companyName: 'Firma de proba', companyContact: null })] });
    expect(screen.getAllByText(/Persoana de proba/)).toHaveLength(1);
  });
});
