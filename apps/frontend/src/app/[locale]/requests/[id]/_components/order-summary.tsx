'use client';

import type { ClientFulfillmentDto, WarrantyWindowDto } from '@marketplace/shared';
import { Check, House, Mail, Phone, ShieldCheck } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useId } from 'react';
import { Avatar } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { telHref } from '@/lib/tel';
import { cn } from '@/lib/utils';
import { useDayMonth } from '../../../_components/request-journey';

// „Cum avansează comanda”: etapele bifate de firma, ziua livrarii din oferta si omul cu care vorbesti. Doar de citit;
// confirmarea, problemele si recenzia raman pe pagina comenzii (/offers).
export function OrderSummary({
  order,
  deliveryDate,
  overdue = false,
  warranty,
}: {
  order: ClientFulfillmentDto;
  /** ziua livrarii din oferta acceptata, cat comanda nu e livrata */
  deliveryDate?: string | null;
  overdue?: boolean;
  /** comanda finalizata: pana cand se poate raporta o problema */
  warranty?: WarrantyWindowDto | null;
}) {
  const t = useTranslations('Fulfillment');
  const day = useDayMonth();
  const titleId = useId();
  const { company, contact, stages, deliveredAt } = order;
  // raspunsul fara firma si fara etape (comanda anulata sau abia creata) nu are ce arata
  if (!company && stages.length === 0) return null;
  const next = stages.findIndex((s) => !s.done);
  const home = deliveredAt
    ? { label: t('clientSummary.delivered'), detail: day(deliveredAt), done: true }
    : deliveryDate
      ? { label: t('clientSummary.deliveryByOffer'), detail: overdue ? t('clientSummary.deliveryPast', { date: day(deliveryDate) }) : day(deliveryDate), done: false }
      : null;
  const road = stages.length > 0 || !!home;
  const ContactTitle = road ? 'h3' : 'h2';

  return (
    <Card as="section" padding="none" aria-labelledby={titleId} className="overflow-hidden">
      <div className={cn('grid', (company || contact) && road && 'sm:grid-cols-2')}>
        {road && (
          <div className="p-5 sm:p-6">
            <h2 id={titleId} className="heading-section">
              {t(order.completedAt ? 'clientSummary.stagesDone' : 'clientProject.stagesTitle')}
            </h2>
            <ol className="mt-4">
              {stages.map((s, i) => (
                <Step key={s.stage} done={s.done} last={i === stages.length - 1 && !home} strong={s.done || i === next}>
                  <span className={cn('min-w-0', s.done && 'font-medium')}>{t(`stages.name.${s.stage}`)}</span>
                  <span className="shrink-0 text-right text-ui text-muted-foreground">
                    {s.done ? (s.completedAt ? day(s.completedAt) : '') : t('clientProject.stageNotDone')}
                  </span>
                </Step>
              ))}
              {home && (
                <Step done={home.done} last house>
                  <span className="min-w-0 font-medium">{home.label}</span>
                  <span className={cn('shrink-0 text-right text-ui font-medium', overdue ? 'text-crimson' : 'text-foreground')}>{home.detail}</span>
                </Step>
              )}
            </ol>
          </div>
        )}
        {(company || contact) && (
          <div className={cn('flex min-w-0 flex-col gap-4 bg-surface-2 p-5 sm:p-6', road && 'border-t border-border sm:border-l sm:border-t-0')}>
            {/* comanda incheiata, fara om de contact: ramane cine a facut-o */}
            <ContactTitle id={road ? undefined : titleId} className="heading-section">
              {t(order.completedAt && !contact ? 'clientSummary.madeBy' : 'clientProject.contactTitle')}
            </ContactTitle>
            <div className="flex items-center gap-3">
              <Avatar name={contact?.name ?? company?.name ?? ''} size={44} />
              <div className="min-w-0 text-sm">
                {contact && <p className="font-semibold">{contact.name}</p>}
                {company && <p className={contact ? 'text-muted-foreground' : 'font-semibold'}>{company.name}</p>}
              </div>
            </div>
            {contact && (
              <div className="flex flex-col gap-2.5">
                <p className="text-ui text-muted-foreground">{t('clientProject.contactRole')}</p>
                {contact.phone && (
                  <Button asChild variant="outline" size="lg" className="w-full justify-start">
                    <a href={telHref(contact.phone)}>
                      <Phone aria-hidden className="text-walnut" />
                      <span className="whitespace-nowrap">{contact.phone}</span>
                      <span className="sr-only"> ({t('clientSummary.call')})</span>
                    </a>
                  </Button>
                )}
                <Button asChild variant="outline" size="lg" className="h-auto min-h-11 w-full justify-start whitespace-normal py-2">
                  <a href={`mailto:${contact.email}`}>
                    <Mail aria-hidden className="text-walnut" />
                    <span className="min-w-0 text-left [overflow-wrap:anywhere]">{contact.email}</span>
                    <span className="sr-only"> ({t('clientSummary.email')})</span>
                  </a>
                </Button>
              </div>
            )}
          </div>
        )}
      </div>
      {warranty && (
        <p className="flex items-start gap-2.5 border-t border-border px-5 py-4 text-sm text-ink-2 sm:px-6">
          <ShieldCheck aria-hidden className="mt-0.5 size-4 shrink-0 text-sage" />
          <span>
            {warranty.open
              ? t('warranty.intro', { date: day(warranty.endsAt), months: warranty.months })
              : t('warranty.closed', { date: day(warranty.endsAt) })}
          </span>
        </p>
      )}
    </Card>
  );
}

// un punct de pe drum: bifa cand e facut, cerc gol cand urmeaza, casa la capat
function Step({ done, last, strong, house, children }: { done: boolean; last: boolean; strong?: boolean; house?: boolean; children: React.ReactNode }) {
  return (
    <li className="relative flex gap-3 pb-4 last:pb-0">
      {!last && <span aria-hidden className={cn('absolute bottom-0 left-[11px] top-6 w-0.5', done ? 'bg-sage/50' : 'bg-border-2')} />}
      <span
        aria-hidden
        className={cn(
          'relative grid size-6 shrink-0 place-items-center rounded-full [&_svg]:size-3.5',
          done ? 'bg-sage text-white' : house ? 'bg-walnut-soft text-walnut' : cn('border-2 bg-surface', strong ? 'border-walnut' : 'border-border-2'),
        )}
      >
        {done ? <Check strokeWidth={2.75} /> : house ? <House /> : null}
      </span>
      <span className={cn('flex min-w-0 flex-1 items-baseline justify-between gap-x-3 pt-0.5 text-sm leading-snug', !strong && !house && 'text-muted-foreground')}>
        {children}
      </span>
    </li>
  );
}
