'use client';

import { useTranslations } from 'next-intl';
import { useCalendarCheck } from '@/hooks/use-admin';
import { Card, Head, Pair } from '../../_ui';
import { useCalendarFormat } from './calendar-utils';

// Calculatorul de termene: preluare facuta azi, cu 3 (S/M) si 5 (L) zile lucratoare.
export function DeadlineCheck({ today }: { today: string }) {
  const t = useTranslations('Admin.calendar');
  const fmt = useCalendarFormat();
  const three = useCalendarCheck(today, 3);
  const five = useCalendarCheck(today, 5);
  return (
    <Card aria-labelledby="calendar-check-title">
      <Head id="calendar-check-title" title={t('checkTitle')} />
      <div className="adm-padded adm-stack">
        <p>{t('checkHint', { date: fmt.full(today) })}</p>
        <div>
          {[
            { days: 3, q: three },
            { days: 5, q: five },
          ].map(({ days, q }) => (
            <Pair key={days} name={t('checkDays', { days })}>
              {q.data ? fmt.short(q.data.deadlineDate) : q.isError ? <span className="adm-error">{t('apiErrors.INTERNAL_ERROR')}</span> : '…'}
            </Pair>
          ))}
        </div>
      </div>
    </Card>
  );
}
