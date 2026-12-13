'use client';
import { Presentation, RefreshCw, X } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { forwardRef, useEffect, useMemo, useRef, useState } from 'react';
import type { QuotingDraft } from '@marketplace/shared';
import { Button } from '@/components/ui/button';
import { useDocumentHeader } from '@/hooks/use-quoting-documents';
import { presentationModel } from '@/lib/quoting/presentation';
import type { WorkspaceCabinetView, WorkspaceTotals } from '@/lib/quoting/types';
import { cn } from '@/lib/utils';
import { cabinetName } from './cabinet-list';
import { STALE_VALUE } from './fields';
import { useQuotingFormat } from './format';
import { useCountdown } from './notices';
import { useCabinetTypeName, useRoomName } from './type-names';

// OR-4 etapa 2a — modul de prezentare (aplicatia veche: „Mod prezentare”): oferta ca pentru client, pe camere, doar cu
// preturile de vanzare. Ce nu apare: costul, manopera si orele, avertizarile, materialele, datele de contact ale
// clientului (doar numele). Cat pretul e al altei ciorne, sumele se estompeaza ca in spatiul de lucru (regula R3-7).
// Esc sau butonul de iesire revin la spatiul de lucru.

export const PresentationButton = forwardRef<HTMLButtonElement, { onClick: () => void }>(function PresentationButton({ onClick }, ref) {
  const t = useTranslations('Quoting.presentation');
  return (
    <Button ref={ref} type="button" size="sm" variant="outline" onClick={onClick} aria-label={t('enter')} title={t('enterHint')} data-testid="presentation-enter">
      <Presentation className="h-4 w-4" aria-hidden />
      <span className="hidden min-[1440px]:inline">{t('enter')}</span>
    </Button>
  );
});

function CompanyLogo({ src }: { src: string }) {
  const [failed, setFailed] = useState<string | null>(null);
  if (failed === src) return null;
  // eslint-disable-next-line @next/next/no-img-element -- adresa presemnata din storage, fara optimizarea Next
  return <img src={src} alt="" className="mb-2 max-h-14 max-w-[160px] object-contain" onError={() => setFailed(src)} data-testid="presentation-logo" />;
}

export function PresentationView({
  title,
  clientName,
  today,
  draft,
  views,
  totals,
  current,
  failed = false,
  retryAt = null,
  onRetry,
  onExit,
}: {
  title: string;
  clientName: string | null;
  // ziua platformei (Europe/Bucharest), ca la aplicatia veche: data ofertei aratate
  today: string;
  draft: QuotingDraft;
  views: Map<string, WorkspaceCabinetView>;
  totals: WorkspaceTotals | undefined;
  current: boolean;
  // runda 1 2a (presentation-hides-pricing-error): calculul a esuat (sau asteapta o noua incercare); fara motivul tehnic,
  // pe care clientul nu trebuie sa-l vada
  failed?: boolean;
  retryAt?: number | null;
  onRetry?: () => void;
  onExit: () => void;
}) {
  const t = useTranslations('Quoting');
  const tp = useTranslations('Quoting.presentation');
  const f = useQuotingFormat();
  const typeName = useCabinetTypeName();
  const roomName = useRoomName();
  const model = useMemo(() => presentationModel(draft, views, totals), [draft, views, totals]);
  // OR-4 2b: antetul firmei, din aceleasi date ca oferta PDF (numele firmei si regulile documentului)
  const header = useDocumentHeader().data;
  const contact = header ? [header.phone, header.email, header.address].filter(Boolean).join(' · ') : '';
  const exitRef = useRef<HTMLButtonElement>(null);
  // intrarea muta focusul pe iesire: tastatura nu ramane pe un buton ascuns al spatiului de lucru
  useEffect(() => exitRef.current?.focus(), []);
  const stale = !current && !!totals;
  const failedNow = failed && !current;
  const s = useCountdown(failedNow ? retryAt : null);
  const money = (n: number | null, cls = '') => (
    <span className={cn('relative font-mono tabular-nums', cls, stale && n !== null && STALE_VALUE)} data-stale={(stale && n !== null) || undefined}>
      {n === null ? '…' : f.money(n)}
    </span>
  );
  const date = today ? f.date(`${today}T12:00:00Z`) : '';
  const unknown = (tip: string) => t('list.unknownType', { tip });

  return (
    <section className="flex min-h-0 flex-1 flex-col overflow-y-auto rounded-xl border border-border bg-surface" aria-label={tp('label')} data-testid="presentation" data-stale={stale || undefined}>
      <div className="mx-auto flex w-full max-w-3xl flex-col gap-5 px-6 py-6">
        <header className="flex items-start justify-between gap-4 border-b border-border pb-4">
          <div className="min-w-0">
            {header?.companyName && (
              <div className="mb-2" data-testid="presentation-company">
                {/* OR-4 2d: logo-ul firmei (adresa presemnata de scurta durata; o adresa expirata nu lasa o imagine rupta) */}
                {header.logoUrl && <CompanyLogo src={header.logoUrl} />}
                <p className="font-serif text-lg leading-tight text-walnut">{header.companyName}</p>
                {header.slogan && <p className="text-meta text-muted-foreground">{header.slogan}</p>}
                {contact && <p className="text-meta text-muted-foreground">{contact}</p>}
              </div>
            )}
            <h1 className="font-serif text-2xl leading-tight" data-testid="presentation-title">
              {title}
            </h1>
            {(clientName || date) && (
              <p className="mt-1 text-ui text-muted-foreground" data-testid="presentation-client">
                {[clientName, date].filter(Boolean).join(' · ')}
              </p>
            )}
          </div>
          <Button ref={exitRef} type="button" size="sm" variant="outline" onClick={onExit} title={tp('exitHint')} data-testid="presentation-exit">
            <X className="h-4 w-4" aria-hidden />
            {tp('exit')}
          </Button>
        </header>

        {failedNow ? (
          <div role="status" className="flex flex-wrap items-center gap-2 text-meta text-muted-foreground" data-testid="presentation-price-failed">
            <span>
              {tp('priceFailed')}
              {s ? <span className="ml-1">{t('pricing.retryIn', { s })}</span> : null}
            </span>
            {!s && onRetry && (
              <Button type="button" size="sm" variant="outline" className="h-7 px-2" onClick={onRetry} data-testid="presentation-retry">
                <RefreshCw className="h-4 w-4" aria-hidden />
                {t('pricing.retry')}
              </Button>
            )}
          </div>
        ) : (
          stale && (
            <p role="status" className="text-meta text-muted-foreground" data-testid="presentation-recalculating">
              {t('panel.recalculating')}
            </p>
          )
        )}

        {model.rooms.length === 0 ? (
          <p className="text-ui text-muted-foreground" data-testid="presentation-empty">
            {tp('empty')}
          </p>
        ) : (
          model.rooms.map((g) => (
            <div key={g.key} data-testid="presentation-room">
              <div className="flex items-baseline justify-between gap-3 border-b border-border/70 pb-1">
                <h2 className="font-serif text-lg">{g.room ? roomName(g.room) : tp('noRoom')}</h2>
                {money(g.subtotal, 'text-ui font-semibold')}
              </div>
              <table className="w-full text-ui">
                <thead className="sr-only">
                  <tr>
                    <th>{tp('colItem')}</th>
                    <th>{tp('colSize')}</th>
                    <th>{tp('colQuantity')}</th>
                    <th>{tp('colPrice')}</th>
                  </tr>
                </thead>
                <tbody>
                  {g.lines.map((l) => (
                    <tr key={l.id} className="border-b border-border/40 last:border-0" data-testid="presentation-line">
                      <td className="py-1.5 pr-3">{cabinetName(l.cabinet, unknown, typeName)}</td>
                      <td className="whitespace-nowrap py-1.5 pr-3 font-mono text-meta text-muted-foreground">{t('units.mm', { value: f.dims(l.cabinet.latime, l.cabinet.inaltime, l.cabinet.adancime) })}</td>
                      <td className="whitespace-nowrap py-1.5 pr-3 text-meta text-muted-foreground">{l.quantity > 1 ? tp('quantity', { n: l.quantity }) : ''}</td>
                      <td className="whitespace-nowrap py-1.5 text-right">{l.toComplete ? (
                          <>
                            <span className="text-meta text-amber" data-testid="presentation-line-to-complete">{t('furniture.toComplete')}</span>
                            {/* montajul produsului are pret si intra in subtotal: se vede */}
                            {l.sale ? <span className="ml-1">+ {money(l.sale)}</span> : null}
                          </>
                        ) : (
                          money(l.sale)
                        )}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ))
        )}

        {model.other ? (
          <div className="flex items-baseline justify-between gap-3 border-b border-border/70 pb-1 text-ui" data-testid="presentation-other">
            <span className="text-muted-foreground">{t('list.otherLines')}</span>
            {money(model.other)}
          </div>
        ) : null}

        <table className="ml-auto w-full max-w-sm text-ui" data-testid="presentation-totals">
          <tbody>
            {(model.totals ?? []).map((r) => (
              <tr key={r.key} className={cn(r.key === 'final' && 'border-t border-border text-base font-semibold')} data-testid={`presentation-total-${r.key}`}>
                <th scope="row" className="py-1 pr-4 text-left font-normal text-muted-foreground">
                  {tp(`totals.${r.key}`)}
                </th>
                <td className="py-1 text-right">
                  {r.key === 'discount' ? '−' : ''}
                  {money(r.value)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {model.toComplete && (
          <p className="ml-auto mt-2 max-w-sm text-right text-meta text-muted-foreground" data-testid="presentation-to-complete">
            {tp('toCompleteNote')}
          </p>
        )}
        {stale && <span className="sr-only">{t('panel.recalculating')}</span>}
      </div>
    </section>
  );
}
