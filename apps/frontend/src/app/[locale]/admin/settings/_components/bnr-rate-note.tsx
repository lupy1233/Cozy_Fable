'use client';

import { RefreshCw } from 'lucide-react';
import { useFormatter, useLocale, useTranslations } from 'next-intl';
import { Button } from '@/components/ui/button';
import { toast } from '@/components/ui/toaster';
import { useRefreshBnrRate } from '@/hooks/use-admin';
import { ApiError } from '@/lib/api';
import { formatRate } from '@/lib/money';
import { APP_TIME_ZONE } from '@/lib/sla-deadline';

// PO 2026-12-10: sub randul „Curs euro – leu” — de unde vine cursul (BNR + data lui sau scris
// de mana), cand se actualizeaza singur si butonul care il aduce acum.
export function BnrRateNote({ rateDate }: { rateDate: string | null }) {
  const t = useTranslations('Admin.settings.bnr');
  const format = useFormatter();
  const locale = useLocale();
  const refresh = useRefreshBnrRate();

  // data cursului e o zi calendaristica (YYYY-MM-DD): amiaza UTC o tine in aceeasi zi la Bucuresti
  const longDate = (date: string) =>
    format.dateTime(new Date(`${date}T12:00:00Z`), { day: 'numeric', month: 'long', year: 'numeric', timeZone: APP_TIME_ZONE });

  const run = () =>
    refresh.mutate(undefined, {
      onSuccess: (res) => {
        const values = { rate: formatRate(res.rate, locale), date: longDate(res.date) };
        if (res.status === 'UPDATED') toast.success(t('updated', values));
        else toast.info(t('unchanged', values));
      },
      onError: (err) =>
        toast.error(t(err instanceof ApiError && err.code === 'EXCHANGE_RATE_SOURCE_UNAVAILABLE' ? 'unavailable' : 'failed')),
    });

  return (
    <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3 border-b border-background py-4 last:border-b-0">
      <p className="min-w-0 flex-[1_1_320px] text-ui text-muted-foreground">
        <span className="font-medium text-ink-2">{rateDate ? t('fromBnr', { date: longDate(rateDate) }) : t('manual')}</span>{' '}
        {t('schedule')}
      </p>
      <Button type="button" variant="outline" size="lg" className="h-11" onClick={run} disabled={refresh.isPending}>
        <RefreshCw aria-hidden className={refresh.isPending ? 'size-4 animate-spin' : 'size-4'} />
        {t('refresh')}
      </Button>
    </div>
  );
}
