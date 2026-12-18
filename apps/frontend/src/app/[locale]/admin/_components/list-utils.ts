import { APP_TIME_ZONE } from '@/lib/sla-deadline';

// Paginare pe client peste randuri deja incarcate (endpoint-urile fara parametru de pagina).
export function pageSlice<T>(rows: readonly T[], page: number, pageSize: number) {
  const pages = Math.max(1, Math.ceil(rows.length / pageSize));
  const current = Math.min(Math.max(1, page), pages);
  const start = (current - 1) * pageSize;
  return {
    pages,
    current,
    from: rows.length === 0 ? 0 : start + 1,
    to: Math.min(rows.length, start + pageSize),
    items: rows.slice(start, start + pageSize),
  };
}

// Zile calendaristice trecute de la o data YYYY-MM-DD, socotite in ora Romaniei (acelasi
// calendar ca backend-ul). Negativ = data e in viitor.
export function daysSinceDateOnly(dateOnly: string, now: Date = new Date()): number {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: APP_TIME_ZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(now);
  const part = (type: 'year' | 'month' | 'day') => Number(parts.find((p) => p.type === type)?.value ?? 0);
  const today = Date.UTC(part('year'), part('month') - 1, part('day'));
  const [y = 0, m = 1, d = 1] = dateOnly.split('-').map(Number);
  return Math.round((today - Date.UTC(y, m - 1, d)) / 86_400_000);
}
