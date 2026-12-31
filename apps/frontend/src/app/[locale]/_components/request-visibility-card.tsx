'use client';

import type { RequestVisibilityClosedReasonDto, RequestVisibilityDto } from '@marketplace/shared';
import { useFormatter, useTranslations } from 'next-intl';
import { useRequestVisibility } from '@/hooks/use-requests';
import { Link } from '@/i18n/routing';
import { APP_TIME_ZONE } from '@/lib/sla-deadline';
import { Card } from '@/components/ui/card';
import { cn } from '@/lib/utils';

// E-client-9 (C7-16): "Cine vede cererea" — ce vad firmele inainte de preluare (proiectul) si
// cine detine numele, adresa si contactele (firmele cu preluare ocupanta). Doua blocuri cu titlu mic (alaturate
// cand cardul sta in coloana lata a paginii), lista firmelor si nota de subsol.
export function RequestVisibilityCard({
  visibility,
  wide = false,
  settled = false,
}: {
  visibility: RequestVisibilityDto & RequestVisibilityClosedReasonDto;
  wide?: boolean;
  /** clientul a ales deja o oferta: nu mai e nimic de acceptat */
  settled?: boolean;
}) {
  const t = useTranslations('Requests.visibility');
  const tr = useTranslations('Requests');
  const format = useFormatter();
  const holders = visibility.contactHolders;
  // e4: firmele care au avut datele si au renuntat (fara nume; lipsa = slot vechi)
  const past = visibility.pastContactAccess ?? [];
  // au preluat-o si au plecat toate: acum nu lucreaza nimeni la cerere. `past` singur nu ajunge: nu stie firma plecata in
  // primele 30 de minute, care nu vazuse datele (lipsa campului = un raspuns mai vechi al serverului)
  const left = visibility.companiesLeft ?? (past.length > 0 && holders.length === 0);
  // a1: motivul pentru care firme noi nu mai vad cererea (lipsa = slot vechi → textul general)
  const reason = visibility.marketplaceClosedReason;
  // a6 (PO a6-1): cat cererea e in piata si nicio firma nu lucreaza pe raza ei, spunem asta
  // cinstit in locul textului "vizibila firmelor din zona" — fara niciun numar de firme
  const noCoverage = visibility.projectVisibleInMarketplace && visibility.coverage === 'NONE';
  // nota („accesul se incheie cand accepti oferta altei firme”) are sens doar cat mai e ceva de ales.
  // Preluarea firmei alese ramane OFFER_SENT pana la finalizare, deci alegerea se vede din motiv sau din pagina
  const over =
    settled ||
    reason === 'OFFER_ACCEPTED' ||
    (!visibility.projectVisibleInMarketplace && (holders.length > 0 ? holders.every((h) => h.claimStatus === 'COMPLETED') : left));

  return (
    <Card
      as="section"
      padding="none"
      aria-labelledby="request-visibility-title"
      className={cn('grid gap-x-8 gap-y-3.5 px-5 py-5 sm:px-6', wide && 'sm:grid-cols-2')}
    >
      <h2 id="request-visibility-title" className="heading-section sm:col-span-full">
        {t('title')}
      </h2>

      <div>
        <h3 className="mb-1 text-sm font-semibold">{t('projectLabel')}</h3>
        {noCoverage ? (
          // spusa linistit: aceeasi propozitie sta si sus, langa poza cererii
          <div data-testid="no-coverage-warning" className="mt-2 rounded-lg bg-surface-2 px-3.5 py-3 text-ui text-ink-2 shadow-well">
            <p className="font-medium">{t('noCoverage.title')}</p>
            <p className="mt-1">{t('noCoverage.body')}</p>
          </div>
        ) : (
          <p className="text-ui text-muted-foreground">
            {visibility.directCompanyName
              ? // plecata, firma poate sa nu mai vada nici ea cererea (oferta refuzata, termen depasit)
                t(left ? 'directSent' : 'directOnly', { company: visibility.directCompanyName })
              : visibility.projectVisibleInMarketplace
              ? t('projectVisible')
              : reason
                ? t(`closedReason.${reason}`)
                : t('projectClosed')}
          </p>
        )}
      </div>

      <div className="flex flex-col gap-1">
        <h3 className="text-sm font-semibold">{t('contactsLabel')}</h3>
        {holders.length === 0 && past.length === 0 && !left ? (
          <p className="text-ui text-muted-foreground">{t('contactsNone')}</p>
        ) : holders.length === 0 ? (
          // e4: o firma a avut datele si a renuntat — nu mai spunem "Nicio firma inca"
          <p className="text-ui text-muted-foreground">{t('contactsNoneNow')}</p>
        ) : (
          <ul className="divide-y divide-border text-ui">
            {holders.map((h) => {
              // contacte in asteptare (dupa perioada de gratie): ora de la care firma le vede;
              // altfel firma le are deja si aratam cand a preluat cererea
              const since = h.contactsVisibleFrom
                ? t('contactsFrom', {
                    time: format.dateTime(new Date(h.contactsVisibleFrom), {
                      hour: '2-digit',
                      minute: '2-digit',
                      timeZone: APP_TIME_ZONE,
                    }),
                  })
                : t('claimedOn', {
                    date: format.dateTime(new Date(h.claimedAt), {
                      day: 'numeric',
                      month: 'short',
                      hour: '2-digit',
                      minute: '2-digit',
                      timeZone: APP_TIME_ZONE,
                    }),
                  });
              return (
                <li key={h.claimSlotId} className="flex flex-col gap-0.5 py-2.5 first:pt-1 last:pb-0">
                  <div className="flex flex-wrap items-baseline justify-between gap-x-2.5 gap-y-0.5">
                    <span className="min-w-0 break-words font-medium">{h.companyName}</span>
                    <span className="tabular-nums text-muted-foreground">{since}</span>
                  </div>
                  {/* d5: ce vede firma, dupa regulile de vizibilitate (fisa de lucru a firmei) */}
                  <p className="text-muted-foreground">
                    {t(h.contactsVisibleFrom ? 'holderWillSee' : 'holderSees', { company: h.companyName })}
                  </p>
                  {/* PL-2 (D-OR-34): persoana de contact a firmei, din clipa in care firma vede datele tale */}
                  {h.companyContact && (
                    <p className="break-words text-muted-foreground [overflow-wrap:anywhere]">
                      {t('companyContact', {
                        name: h.companyContact.name,
                        email: h.companyContact.email,
                      })}
                      {h.companyContact.phone ? `, ${h.companyContact.phone}` : ''}
                    </p>
                  )}
                </li>
              );
            })}
          </ul>
        )}
        {past.length > 0 && (
          <ul aria-label={t('pastAccessLabel')} className="mt-1 flex flex-col gap-1 text-ui text-muted-foreground">
            {past.map((p, i) => (
              <li key={`${p.until}-${i}`}>
                {t('pastAccess', {
                  date: format.dateTime(new Date(p.until), {
                    day: 'numeric',
                    month: 'long',
                    hour: '2-digit',
                    minute: '2-digit',
                    timeZone: APP_TIME_ZONE,
                  }),
                })}
              </li>
            ))}
          </ul>
        )}
        {/* pagina nu mai are lista firmelor, dar ofertele si mesajele celor plecate raman de citit */}
        {left && !settled && (
          <Link href={`/requests/${visibility.requestId}/offers`} className="quiet-link self-start text-sm">
            {tr('cardOpenConversations')}
          </Link>
        )}
      </div>

      {!over && (
        <p className="border-t border-border pt-3 text-ui leading-relaxed text-muted-foreground sm:col-span-full">
          {t(visibility.directCompanyName ? 'noteDirect' : 'note')}
        </p>
      )}
    </Card>
  );
}

// Varianta legata de API: nimic cat se incarca sau la eroare (cardul e informativ, fisa ramane).
export function RequestVisibilitySection({ requestId, wide, settled }: { requestId: string; wide?: boolean; settled?: boolean }) {
  const visibility = useRequestVisibility(requestId);
  if (!visibility.data) return null;
  return <RequestVisibilityCard visibility={visibility.data} wide={wide} settled={settled} />;
}
