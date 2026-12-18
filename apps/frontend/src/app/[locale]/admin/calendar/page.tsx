'use client';

import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { useAdminCalendar } from '@/hooks/use-admin';
import { Btn, Card, FormField, Head, LoadFailed, Loading, Notice, PageHead, Pair, SelectInput } from '../_ui';
import { todayInBucharest, useCalendarFormat } from './_components/calendar-utils';
import { DeadlineCheck } from './_components/deadline-check';
import { HolidaysSection } from './_components/holidays-section';
import { MonthView } from './_components/month-view';

// E-admin-platform-25: calendarul de lucru folosit la termenele firmelor (SLA, expirarea
// cererilor, retragerea ofertei). Sarbatorile fixe vin automat; aici se gestioneaza doar
// sarbatorile mobile si puntile (zi libera / zi lucratoare fortata). Termenele deja
// calculate nu se schimba.

export default function AdminCalendarPage() {
  const t = useTranslations('Admin');
  const today = todayInBucharest();
  const currentYear = Number(today.slice(0, 4));
  const years = [currentYear, currentYear + 1, currentYear + 2];
  const [year, setYear] = useState(currentYear);
  // luna la vedere (0 = ianuarie); porneste de la luna curenta
  const [month, setMonth] = useState(Number(today.slice(5, 7)) - 1);
  const calendar = useAdminCalendar(year);
  const fmt = useCalendarFormat();

  // luna anterioara / urmatoare trece si in anul vecin, cat timp anul e printre cei disponibili
  const goPrev =
    month > 0
      ? () => setMonth(month - 1)
      : years.includes(year - 1)
        ? () => {
            setYear(year - 1);
            setMonth(11);
          }
        : undefined;
  const goNext =
    month < 11
      ? () => setMonth(month + 1)
      : years.includes(year + 1)
        ? () => {
            setYear(year + 1);
            setMonth(0);
          }
        : undefined;

  const gaps = calendar.data?.coverage.filter((c) => c.missing.length > 0) ?? [];

  return (
    <>
      <PageHead title={t('calendar.title')} note={t('calendar.hint')}>
        <FormField label={t('calendar.year')} className="adm-yearfield">
          <SelectInput value={year} onChange={(e) => setYear(Number(e.target.value))}>
            {years.map((y) => (
              <option key={y} value={y}>
                {y}
              </option>
            ))}
          </SelectInput>
        </FormField>
      </PageHead>

      {gaps.length > 0 && (
        <div className="adm-stack adm-alerts">
          {gaps.map((c) => (
            <Notice
              key={c.year}
              tone="orange"
              role="alert"
              action={c.year !== year && years.includes(c.year) && <Btn onClick={() => setYear(c.year)}>{t('calendar.goToYear', { year: c.year })}</Btn>}
            >
              {t('calendar.coverageMissing', { year: c.year, dates: c.missing.map(fmt.full).join(', ') })}
            </Notice>
          ))}
        </div>
      )}

      <div className="adm-withside">
        <div className="adm-col">
          {calendar.isLoading && <Loading rows={10} />}
          {calendar.isError && <LoadFailed onRetry={() => void calendar.refetch()}>{t('calendar.apiErrors.INTERNAL_ERROR')}</LoadFailed>}
          {calendar.data && (
            <>
              <MonthView
                year={year}
                month={month}
                today={today}
                holidays={calendar.data.holidays}
                fixedHolidays={calendar.data.fixedHolidays}
                onPrev={goPrev}
                onNext={goNext}
              />
              <HolidaysSection holidays={calendar.data.holidays} today={today} />
            </>
          )}
        </div>

        <aside className="adm-col">
          <DeadlineCheck today={today} />
          {calendar.data && (
            <Card aria-labelledby="calendar-fixed-title">
              <Head id="calendar-fixed-title" title={t('calendar.fixedTitle')} />
              <div className="adm-padded adm-pairs">
                {calendar.data.fixedHolidays.map((h) => (
                  <Pair key={h.date} name={h.name}>
                    {fmt.dayMonth(h.date)}
                  </Pair>
                ))}
              </div>
            </Card>
          )}
        </aside>
      </div>
    </>
  );
}
