'use client';

import { aiUsesLeft, type AiPackUsageDto } from '@marketplace/shared';
import { ExternalLink } from 'lucide-react';
import { useFormatter, useTranslations } from 'next-intl';
import type { ReactNode } from 'react';
import { Link } from '@/i18n/routing';
import { ApiError } from '@/lib/api';
import { APP_TIME_ZONE } from '@/lib/app-time-zone';
import { companyCan } from '@/lib/company-permissions';
import { cn } from '@/lib/utils';
import { useMyCompany } from '@/hooks/use-company';

/* D-OR-41 — cat mai poate folosi firma AI-ul din Ofertare si ce scrie ecranul despre asta. Singurul loc cu regula: chatul 3D,
   citirea schitei si propunerea din cerere intreaba de aici. Intai luna abonamentului, apoi mesajele cumparate; o folosire
   cere pretul ei intreg. Firma care nu are si nu poate cumpara mesaje vede textele de dinainte, cuvant cu cuvant. */

/** la ce se foloseste, pentru propozitii; o citire are un singur pret, oricate schite sunt bifate */
export type AiUse = 'chat' | 'sketch' | 'sketches' | 'request';

/** partea comuna a celor doua contoare; `pack` lipseste cand raspunde un server de dinaintea pachetelor */
export interface AiUsage {
  configured: boolean;
  enabled: boolean;
  limit: number;
  used: number;
  periodStart: string;
  pack?: AiPackUsageDto;
}

export type AiAllowanceState =
  | 'OFF' // AI-ul platformei nu e pornit
  | 'NOT_IN_PLAN'
  | 'MONTH' // mai sunt folosiri din abonament
  | 'BOUGHT' // luna s-a terminat (sau planul nu da nimic lunar): platesc mesajele cumparate
  | 'SHORT' // nici mesajele cumparate nu ajung
  | 'MONTH_OVER'; // luna s-a terminat, iar firma nu are si nu poate cumpara mesaje

export interface AiAllowance {
  state: AiAllowanceState;
  /** se poate porni o folosire acum */
  ready: boolean;
  /** AiAllowanceNote are ceva de spus si tine locul contorului lunii */
  note: boolean;
  /** folosirile ramase din abonament */
  left: number;
  /** mesajele cumparate de spus langa contor, cat mai tine luna (0 = nimic de spus) */
  also: number;
  /** mesajele cumparate care mai lipsesc pentru o folosire (doar la SHORT) */
  missing: number;
  pack: AiPackUsageDto;
}

const NO_PACK: AiPackUsageDto = { balance: 0, perUse: 0, canBuy: false };
/** firma are mesaje cumparate sau le poate cumpara acum; altfel ecranul nu pomeneste de ele */
const hasPacks = (pack: AiPackUsageDto | undefined): boolean => !!pack && (pack.balance > 0 || pack.canBuy);

export function aiAllowance(u: AiUsage): AiAllowance {
  const pack = u.pack ?? NO_PACK;
  const packs = hasPacks(pack);
  const left = aiUsesLeft({ ...u, pack });
  const state = ((): AiAllowanceState => {
    if (!u.configured) return 'OFF';
    // zero folosiri pe luna si niciun mesaj de cumparat = functia nu e folosibila (ca planFeatureUsable)
    if (!u.enabled || (u.limit <= 0 && !packs)) return 'NOT_IN_PLAN';
    if (left.plan > 0) return 'MONTH';
    if (left.pack > 0) return 'BOUGHT';
    return packs ? 'SHORT' : 'MONTH_OVER';
  })();
  return {
    state,
    ready: state === 'MONTH' || state === 'BOUGHT',
    note: state === 'BOUGHT' || state === 'SHORT',
    left: left.plan,
    also: state === 'MONTH' ? pack.balance : 0,
    missing: state === 'SHORT' ? pack.perUse - pack.balance : 0,
    pack,
  };
}

/** ziua in care se reface luna: prima zi a lunii urmatoare. `periodStart` e deja luna Romaniei; amiaza UTC ramane in aceeasi zi acolo */
export function monthRestart(periodStart: string): Date {
  const [year, month] = periodStart.split('-').map(Number);
  return new Date(Date.UTC(year, month, 1, 12));
}

/** Propozitiile despre mesajele cumparate: inainte de o folosire platita din ele, sau ce lipseste, cand se reface luna si cine
    poate cumpara. In celelalte stari nu scrie nimic. `lead` = titlul care sta pe acelasi rand (pe telefon conteaza fiecare rand). */
export function AiAllowanceNote({ usage, use, lead, className }: { usage: AiUsage; use: AiUse; lead?: ReactNode; className?: string }) {
  const t = useTranslations('Quoting.ai.allowance');
  const format = useFormatter();
  const { state, note, missing, pack } = aiAllowance(usage);
  const short = state === 'SHORT';
  // rolul conteaza doar cand e ceva de cumparat; pana se stie, nu promite nimic
  const company = useMyCompany(short && pack.canBuy);
  if (!note) return null;

  const manager = companyCan(company.data, 'BILLING_MANAGE');
  const values = { use, perUse: pack.perUse, balance: pack.balance };
  const month =
    usage.limit <= 0
      ? t('month.none', { use })
      : short
        ? t('month.overUntil', { use, date: format.dateTime(monthRestart(usage.periodStart), { day: 'numeric', month: 'long', timeZone: APP_TIME_ZONE }) })
        : t('month.over', { use });
  return (
    <div className={cn('flex min-w-0 flex-1 flex-wrap items-center gap-x-4 text-muted-foreground', className)} data-testid="ai-allowance" data-state={state}>
      <p className="min-w-0 flex-1 basis-60 text-pretty">
        {lead} {month} {short ? t('bought.missing', { ...values, missing }) : t('bought.pays', values)}
        {short && pack.canBuy && company.data && !manager && ` ${t('buy.who')}`}
      </p>
      {short && pack.canBuy && manager && (
        // fila noua: ciorna nesalvata si textul scris raman aici
        <Link
          href="/marketplace/wallet#ai-messages"
          target="_blank"
          className="inline-flex min-h-8 items-center gap-1.5 font-medium text-walnut underline underline-offset-2 hover:text-walnut-deep focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-walnut max-lg:min-h-11"
          data-testid="ai-buy"
        >
          {t('buy.link')}{' '}
          <ExternalLink className="h-3.5 w-3.5" aria-hidden />
          <span className="sr-only">({t('buy.newTab')})</span>
        </Link>
      )}
    </div>
  );
}

/** Refuzul la limita sosit dupa trimitere (un coleg a folosit ultimele mesaje), cu cifrele serverului. `null` = nu e refuzul
    acesta sau firma nu are de-a face cu pachetele: ecranul scrie textul lui de dinainte. */
export function useAiRefusal(use: AiUse): (e: unknown, known: AiUsage | undefined) => string | null {
  const t = useTranslations('Quoting.ai.allowance');
  return (e, known) => {
    if (!(e instanceof ApiError) || e.code !== 'PLAN_LIMIT_REACHED') return null;
    const d = e.details as { packBalance?: number; packPerUse?: number } | undefined;
    if (d?.packBalance === undefined || d.packPerUse === undefined) return null;
    return d.packBalance > 0 || hasPacks(known?.pack) ? t('refused', { use, perUse: d.packPerUse, balance: d.packBalance }) : null;
  };
}
