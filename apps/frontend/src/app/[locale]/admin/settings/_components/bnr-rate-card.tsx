'use client';

import { Euro, Pencil, RefreshCw } from 'lucide-react';
import { useFormatter, useLocale, useTranslations } from 'next-intl';
import { useState } from 'react';
import { toast } from '@/components/ui/toaster';
import { useRefreshBnrRate } from '@/hooks/use-admin';
import { ApiError } from '@/lib/api';
import { formatRate } from '@/lib/money';
import { APP_TIME_ZONE } from '@/lib/sla-deadline';
import { cn } from '@/lib/utils';
import { Btn, Card } from '../../_ui';
import { DraftDialog } from './draft-dialog';
import { settingDef } from './setting-catalog';
import { SettingField, ValueNote } from './setting-controls';
import { useSettingValue } from './setting-value';
import { FIELD, normalizeSetting, textValue, useSettingsDraft } from './settings-drafts';
import { settingAnchor } from './settings-themes';
import type { SettingsData } from './use-pending-ops';

// PO 2026-12-10: cursul euro – leu — valoarea, de unde vine (BNR + data lui sau scris de mana),
// actualizarea la cerere si introducerea manuala (tine pana la urmatoarea actualizare BNR).
const RATE = 'eur_ron_rate';

export function BnrRateCard({ server, rateDate, data }: { server: string; rateDate: string | null; data: SettingsData }) {
  const t = useTranslations('Admin.settings');
  const format = useFormatter();
  const locale = useLocale();
  const refresh = useRefreshBnrRate();
  const { drafts, problems, failures, busy } = useSettingsDraft();
  const { number, shown } = useSettingValue();
  const [manual, setManual] = useState(false);

  const field = FIELD.setting(RATE);
  const value = normalizeSetting(settingDef(RATE), textValue(drafts, field, server));
  const changed = value !== server;
  const error = problems[field] ?? failures[field];

  // data cursului e o zi calendaristica (YYYY-MM-DD): amiaza UTC o tine in aceeasi zi la Bucuresti
  const longDate = (date: string) =>
    format.dateTime(new Date(`${date}T12:00:00Z`), { day: 'numeric', month: 'long', year: 'numeric', timeZone: APP_TIME_ZONE });

  const run = () =>
    refresh.mutate(undefined, {
      onSuccess: (res) => {
        const values = { rate: formatRate(res.rate, locale), date: longDate(res.date) };
        if (res.status === 'UPDATED') toast.success(t('bnr.updated', values));
        else toast.info(t('bnr.unchanged', values));
      },
      onError: (err) =>
        toast.error(t(err instanceof ApiError && err.code === 'EXCHANGE_RATE_SOURCE_UNAVAILABLE' ? 'bnr.unavailable' : 'bnr.failed')),
    });

  return (
    <Card id={settingAnchor(RATE)} aria-label={t('items.eur_ron_rate.label')} className="adm-rate adm-between adm-padded adm-anchor">
      <div>
        <div className="adm-flex">
          <Euro size={18} />
          <h3>{t('items.eur_ron_rate.label')}</h3>
        </div>
        <div>
          <strong>{number(value)}</strong> {t('units.ronPerEur')}
        </div>
        <small>{rateDate ? t('bnr.fromBnr', { date: longDate(rateDate) }) : t('bnr.manual')}</small>
        {(changed || error) && <ValueNote error={error} was={changed ? shown(RATE, server) : undefined} />}
      </div>
      <div className="adm-flex adm-wrap">
        <Btn onClick={run} disabled={refresh.isPending || busy}>
          <RefreshCw size={16} className={cn(refresh.isPending && 'animate-spin')} />
          {t('bnr.refresh')}
        </Btn>
        <Btn onClick={() => setManual(true)} disabled={busy}>
          <Pencil size={16} />
          {t('bnr.enter')}
        </Btn>
      </div>
      <DraftDialog open={manual} onClose={() => setManual(false)} title={t('items.eur_ron_rate.label')} hint={t('bnr.schedule')} data={data}>
        <SettingField settingKey={RATE} server={server} />
      </DraftDialog>
    </Card>
  );
}
