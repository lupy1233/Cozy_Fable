'use client';

import type { CreditHistoryItemDto } from '@marketplace/shared';
import { useFormatter, useTranslations } from 'next-intl';
import { ContactSafeText } from '@/components/ui/contact-safe-text';
import { APP_TIME_ZONE } from '@/lib/sla-deadline';
import { FirmSection } from '../../../_firm/section';
import { Btn, BtnLink, Loading, Notice } from '../../../admin/_ui';

// h3 (etapa 9): istoricul miscarilor de credite — cele mai noi primele, cu "Vezi mai multe".
// Suma = schimbarea creditelor disponibile; schimbarea rezervatelor apare separat cand exista.
export function CreditHistorySection({
  pending,
  error,
  items,
  hasMore,
  loadingMore,
  onLoadMore,
}: {
  pending: boolean;
  error: boolean;
  items: CreditHistoryItemDto[] | undefined;
  hasMore: boolean;
  loadingMore: boolean;
  onLoadMore: () => void;
}) {
  const tb = useTranslations('Billing');
  const format = useFormatter();
  const signed = (n: number) => format.number(n, { signDisplay: 'exceptZero' });
  const reasonText = (i: CreditHistoryItemDto) =>
    i.reason && (i.kind === 'REFUND' || i.kind === 'CONSUME') && tb.has(`history.reason.${i.reason}`)
      ? tb(`history.reason.${i.reason}`)
      : null;

  return (
    <FirmSection id="history" title={tb('history.title')} note={tb('history.hint')}>
      {pending && <Loading rows={4} className="adm-inner" />}
      {error && !pending && (
        <div className="adm-padded">
          <Notice tone="red" role="alert">
            {tb('history.loadFailed')}
          </Notice>
        </div>
      )}
      {!pending && !error && items?.length === 0 && <p className="adm-empty">{tb('history.empty')}</p>}
      {items && items.length > 0 && (
        <ul className="adm-rows" aria-label={tb('history.title')}>
          {items.map((i) => {
            const reason = reasonText(i);
            return (
              <li key={i.id} className="adm-row" data-testid="credit-history-row">
                <div className="adm-grow">
                  <b>{tb(`history.kind.${i.kind}`)}</b>
                  {reason && <small>{reason}</small>}
                  {i.claimSlotId && i.requestId && (
                    <div>
                      <BtnLink variant="link" className="adm-inline" href={`/marketplace/claims/${i.claimSlotId}`}>
                        {i.requestTitle?.trim() ? <ContactSafeText text={i.requestTitle.trim()} /> : tb('history.untitledRequest')}
                      </BtnLink>
                    </div>
                  )}
                  <small>{format.dateTime(new Date(i.createdAt), { dateStyle: 'medium', timeStyle: 'short', timeZone: APP_TIME_ZONE })}</small>
                </div>
                <div className="adm-rowend">
                  <b className={i.availableDelta > 0 ? 'adm-oktext' : i.availableDelta < 0 ? 'adm-error' : undefined}>
                    {tb('history.amount', { amount: signed(i.availableDelta) })}
                  </b>
                  {i.reservedDelta !== 0 && <small>{tb('history.reservedChange', { amount: signed(i.reservedDelta) })}</small>}
                  <small>
                    {tb('history.after', { available: format.number(i.availableAfter), reserved: format.number(i.reservedAfter) })}
                  </small>
                </div>
              </li>
            );
          })}
        </ul>
      )}
      {hasMore && (
        <div className="adm-padded adm-foottop">
          <Btn disabled={loadingMore} aria-busy={loadingMore} onClick={onLoadMore}>
            {tb('history.loadMore')}
          </Btn>
        </div>
      )}
    </FirmSection>
  );
}
