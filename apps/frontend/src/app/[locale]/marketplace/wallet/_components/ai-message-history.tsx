'use client';

import type { AiMessageHistoryItemDto } from '@marketplace/shared';
import { useFormatter, useTranslations } from 'next-intl';
import { APP_TIME_ZONE } from '@/lib/sla-deadline';
import { Btn, Loading, Notice } from '../../../admin/_ui';

// D-OR-41: miscarile mesajelor AI cumparate, ca la istoricul creditelor: cele mai noi primele, cu „Vezi mai multe”.
// Fara miscari nu apare nimic: firma vede doar pachetele.
export function AiMessageHistory({
  pending,
  error,
  items,
  hasMore,
  loadingMore,
  onLoadMore,
}: {
  /** se incarca si sigur are ce arata (firma are mesaje in cont) */
  pending: boolean;
  error: boolean;
  items: AiMessageHistoryItemDto[] | undefined;
  hasMore: boolean;
  loadingMore: boolean;
  onLoadMore: () => void;
}) {
  const tb = useTranslations('Billing');
  const format = useFormatter();
  if (!pending && !error && !items?.length) return null;

  const signed = (i: AiMessageHistoryItemDto) => format.number(i.type === 'USE' ? -i.amount : i.amount, { signDisplay: 'exceptZero' });
  const title = (i: AiMessageHistoryItemDto) =>
    i.type === 'USE' && i.feature ? tb(`aiMessages.history.use.${i.feature}`) : tb(`aiMessages.history.kind.${i.type}`);

  return (
    <>
      <div className="adm-padded adm-foottop">
        <h3 id="ai-messages-history">{tb('aiMessages.history.title')}</h3>
        <small>{tb('aiMessages.history.note')}</small>
      </div>
      {pending && <Loading rows={4} className="adm-inner" />}
      {error && !pending && (
        <div className="adm-padded">
          <Notice tone="red" role="alert">
            {tb('history.loadFailed')}
          </Notice>
        </div>
      )}
      {items && items.length > 0 && (
        <ul className="adm-rows" aria-labelledby="ai-messages-history">
          {items.map((i) => (
            <li key={i.id} className="adm-row" data-testid="ai-message-history-row">
              <div className="adm-grow">
                <b>{title(i)}</b>
                {i.type === 'REFUND' && i.feature && <small>{tb(`aiMessages.history.use.${i.feature}`)}</small>}
                <small>
                  {format.dateTime(new Date(i.createdAt), { dateStyle: 'medium', timeStyle: 'short', timeZone: APP_TIME_ZONE })}
                  {i.memberName && ` · ${i.memberName}`}
                </small>
              </div>
              <div className="adm-rowend">
                <b className={i.type === 'USE' ? 'adm-error' : 'adm-oktext'}>
                  {tb('aiMessages.history.amount', { n: i.amount, amount: signed(i) })}
                </b>
              </div>
            </li>
          ))}
        </ul>
      )}
      {hasMore && (
        <div className="adm-padded adm-foottop">
          <Btn disabled={loadingMore} aria-busy={loadingMore} aria-label={tb('aiMessages.history.loadMoreAria')} onClick={onLoadMore}>
            {tb('history.loadMore')}
          </Btn>
        </div>
      )}
    </>
  );
}
