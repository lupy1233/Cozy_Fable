'use client';

import type { CalendarHolidayDto } from '@marketplace/shared';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { cn } from '@/lib/utils';
import { Card, Head, IconBtn } from '../../_ui';
import { pad2, useCalendarFormat } from './calendar-utils';

type DayKind = 'holiday' | 'forced' | 'weekend' | 'working';

interface DayCell {
  date: string;
  day: number;
  kind: DayKind;
  note: string | null;
}

// Aceeasi ordine ca la calculul termenelor (business-calendar.service): ziua adaugata de admin
// are prioritate (poate forta si o zi lucratoare), apoi weekendul, apoi sarbatoarea legala fixa.
function buildMonth(
  year: number,
  month: number,
  holidays: CalendarHolidayDto[],
  fixedHolidays: { date: string; name: string }[],
): { offset: number; cells: DayCell[] } {
  const overrides = new Map(holidays.map((h) => [h.date, h]));
  const fixed = new Map(fixedHolidays.map((h) => [h.date, h.name]));
  const days = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  // luni = 0 … duminica = 6
  const offset = (new Date(Date.UTC(year, month, 1)).getUTCDay() + 6) % 7;
  const cells: DayCell[] = [];
  for (let day = 1; day <= days; day += 1) {
    const date = `${year}-${pad2(month + 1)}-${pad2(day)}`;
    const weekend = (offset + day - 1) % 7 >= 5;
    const override = overrides.get(date);
    let kind: DayKind = 'working';
    let note: string | null = null;
    if (override) {
      kind = override.isWorkingDay ? 'forced' : 'holiday';
      note = override.name;
    } else if (weekend) {
      kind = 'weekend';
    } else if (fixed.has(date)) {
      kind = 'holiday';
      note = fixed.get(date) ?? null;
    }
    cells.push({ date, day, kind, note });
  }
  return { offset, cells };
}

// Luna la vedere: zilele libere, weekendurile si zilele lucratoare fortate, din datele anului ales.
export function MonthView({
  year,
  month,
  today,
  holidays,
  fixedHolidays,
  onPrev,
  onNext,
}: {
  year: number;
  /** 0 = ianuarie */
  month: number;
  today: string;
  holidays: CalendarHolidayDto[];
  fixedHolidays: { date: string; name: string }[];
  /** undefined = nu exista luna anterioara / urmatoare in anii disponibili */
  onPrev?: () => void;
  onNext?: () => void;
}) {
  const t = useTranslations('Admin.calendar');
  const fmt = useCalendarFormat();
  const { offset, cells } = buildMonth(year, month, holidays, fixedHolidays);
  const hasForced = holidays.some((h) => h.isWorkingDay);
  const kindLabel: Record<DayKind, string> = {
    holiday: t('legend.holiday'),
    forced: t('legend.forced'),
    weekend: t('legend.weekend'),
    working: t('legend.working'),
  };

  const legend: DayKind[] = ['holiday', 'weekend', 'working', ...(hasForced ? (['forced'] as const) : [])];

  return (
    <Card aria-labelledby="calendar-month-title">
      <Head id="calendar-month-title" title={<span aria-live="polite">{fmt.monthYear(year, month)}</span>}>
        <div className="adm-flex">
          <IconBtn label={t('prevMonth')} disabled={!onPrev} onClick={onPrev}>
            <ChevronLeft size={19} />
          </IconBtn>
          <IconBtn label={t('nextMonth')} disabled={!onNext} onClick={onNext}>
            <ChevronRight size={19} />
          </IconBtn>
        </div>
      </Head>
      <div className="adm-padded adm-stack">
        <div className="adm-days">
          {fmt.weekdays().map((w) => (
            <small key={w.long}>
              <span aria-hidden>{w.short}</span>
              <span className="sr-only">{w.long}</span>
            </small>
          ))}
          {Array.from({ length: offset }, (_, i) => (
            <span key={`empty-${i}`} aria-hidden />
          ))}
          {cells.map((c) => (
            <div key={c.date} title={c.note ?? undefined} className={cn('adm-day', `adm-day-${c.kind}`, c.date === today && 'adm-today')}>
              {c.day}
              <span className="sr-only">
                {' '}
                {kindLabel[c.kind]}
                {c.date === today ? `, ${t('today')}` : ''}
              </span>
              {c.note && <small>{c.note}</small>}
            </div>
          ))}
        </div>
        <div className="adm-actions adm-legend">
          {legend.map((k) => (
            <small key={k} className="adm-flex">
              <span aria-hidden className={cn('adm-swatch', `adm-day-${k}`)} />
              {kindLabel[k]}
            </small>
          ))}
        </div>
      </div>
    </Card>
  );
}
