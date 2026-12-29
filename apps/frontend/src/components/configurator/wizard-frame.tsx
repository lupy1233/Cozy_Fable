'use client';

import type { RequestDto } from '@marketplace/shared';
import { Check, ChevronDown, CloudOff, Loader2, PencilLine } from 'lucide-react';
import { useFormatter, useTranslations } from 'next-intl';
import { createContext, useContext } from 'react';
import { LoadingRegion, Skeleton } from '@/components/ui/skeleton';
import { APP_TIME_ZONE } from '@/lib/sla-deadline';
import { cn } from '@/lib/utils';

// Piesele din rama formularului (antet, stare, incarcare). Ordinea fazelor si salvarea stau in configurator-wizard.

// Foaia pe care se raspunde. Pe telefon e lata cat ecranul, cu coltul de sus rotunjit: pozele raspunsurilor
// castiga 32px, iar bara de jos ajunge la marginile ecranului. Marginile interioare tin de StickyActionBar (-mx-5 / sm:-mx-7).
export const SHEET_CLASS =
  'min-w-0 bg-surface p-5 shadow max-sm:-mx-4 max-sm:rounded-t-[20px] sm:rounded-xl sm:p-7';

// Cererea din formularul unei firme merge doar la ea: frazele despre „firmele din zona” ar fi neadevarate acolo.
// Pasii citesc de aici numele firmei; lipsa = cererea merge la toate firmele (si in testele care randeaza un pas singur).
const DirectCompany = createContext<string | undefined>(undefined);
export const DirectCompanyProvider = DirectCompany.Provider;
export const useDirectCompany = () => useContext(DirectCompany);

// Starea ciornei, la vedere: progresul e mereu salvat in browser, iar copia de pe
// server (reluare de pe alt dispozitiv) urmeaza la ~1,5 s dupa fiecare schimbare.
// Fara role="status": pagina are deja o zona de stare (publicarea), iar anuntarea
// fiecarei salvari ar fi zgomot pentru cititoarele de ecran.
// `onlyProblems` (pasul de pornire): „Ciorna salvata" inainte de orice raspuns nu spune nimic; esecul se vede mereu.
export function DraftStatus({
  saving,
  failed,
  savedAt,
  onRetry,
  onlyProblems = false,
}: {
  saving: boolean;
  failed: boolean;
  savedAt: number;
  onRetry?: () => void;
  onlyProblems?: boolean;
}) {
  const t = useTranslations('Configurator');
  const format = useFormatter();
  if (failed && !saving) {
    // b3 (pasul 4): salvarea pe server a esuat (ex. 502 intamplator) — se poate reincerca
    return (
      <p className="flex min-h-11 flex-wrap items-center gap-x-2 rounded-lg bg-amber-soft px-3 text-ui text-ink-2 max-sm:basis-full">
        <CloudOff aria-hidden className="h-4 w-4 shrink-0 text-brass-ink" />
        {t('draft.localOnly')}
        {onRetry && (
          <button
            type="button"
            onClick={onRetry}
            className="inline-flex min-h-11 items-center font-semibold text-walnut-deep underline underline-offset-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-walnut"
          >
            {t('draft.retry')}
          </button>
        )}
      </p>
    );
  }
  if (onlyProblems) return null;
  return (
    <p className="inline-flex items-center gap-1.5 text-xs tabular-nums text-muted-foreground sm:pb-1.5">
      {saving ? (
        <Loader2 aria-hidden className="h-3.5 w-3.5 animate-spin" />
      ) : (
        <Check aria-hidden className="h-3.5 w-3.5 text-sage" strokeWidth={2.5} />
      )}
      {saving
        ? t('draft.saving')
        : savedAt > 0
          ? t('draft.savedAt', {
              time: format.dateTime(new Date(savedAt), { hour: '2-digit', minute: '2-digit', timeZone: APP_TIME_ZONE }),
            })
          : t('draft.saved')}
    </p>
  );
}

// Limitele de editare (docs/03 §4.3): 3 inainte de prima preluare, 1 dupa.
const MAX_PRE_CLAIM_EDITS = 3;
const MAX_POST_CLAIM_EDITS = 1;

// Mod editare: a cata editare este si cate mai raman, din contoarele cererii
// deja incarcate (preClaimEditsUsed / postClaimEditsUsed). Salvarea consuma una.
// `folded` = sub antet, pe ecrane mici, in fazele cu intrebari: randul principal, restul la o atingere
// (altfel nota de 200px impingea primul raspuns sub marginea ecranului la fiecare pas).
export function EditNotice({
  request,
  repost = false,
  folded = false,
  className,
}: {
  request: RequestDto;
  repost?: boolean;
  folded?: boolean;
  className?: string;
}) {
  const t = useTranslations('Configurator');
  const preClaim = request.status === 'IN_MARKETPLACE';
  const postClaim = request.status === 'CLAIMED_PARTIAL' || request.status === 'CLAIMED_FULL';
  let title: string;
  let notes: string[] = [];
  let used = 0;
  let max = 0;
  // f6-2: cererea expirata — salvarea o republica; nu se numara la editari. `repost` tine nota pe
  // loc si in secundele de dupa republicare, cand cererea reincarcata e deja din nou in piata
  // (altfel aparea „editarea 1 din 3… consuma una”, desi republicarea nu consuma editari).
  if (repost || (request.status === 'EXPIRED' && !request.repostUsed)) {
    title = t('edit.repostTitle');
    notes = [t('edit.repostNote')];
  } else if (preClaim || postClaim) {
    max = preClaim ? MAX_PRE_CLAIM_EDITS : MAX_POST_CLAIM_EDITS;
    used = Math.min(max, preClaim ? request.preClaimEditsUsed : request.postClaimEditsUsed);
    // cu toate editarile folosite serverul refuza salvarea: fara notele despre "consuma una"
    title = used >= max ? t('edit.noneLeft') : t('edit.counter', { current: used + 1, max });
    if (used < max) notes = [preClaim ? t('edit.preClaimNote', { max }) : t('edit.postClaimNote'), t('edit.saveHint')];
  } else return null;

  const body = (
    <>
      {max > 1 && (
        <span aria-hidden className="grid max-w-[12rem] grid-flow-col gap-1.5">
          {Array.from({ length: max }, (_, i) => (
            <span key={i} className={cn('h-1.5 rounded-full', i <= used ? 'bg-brass' : 'bg-brass/25')} />
          ))}
        </span>
      )}
      {notes.map((note) => (
        <p key={note} className="text-ui text-ink-2">
          {note}
        </p>
      ))}
    </>
  );

  if (folded && notes.length > 0) {
    return (
      <details className={cn('group rounded-lg bg-amber-soft', className)}>
        <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 px-3.5 text-ui font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-walnut [&::-webkit-details-marker]:hidden">
          <PencilLine aria-hidden className="h-4 w-4 shrink-0 text-brass-ink" />
          <span className="min-w-0 flex-1">{title}</span>
          <ChevronDown aria-hidden className="h-4 w-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-180" />
        </summary>
        <div className="flex flex-col gap-2 px-3.5 pb-3.5">{body}</div>
      </details>
    );
  }
  return (
    <div className={cn('flex flex-col gap-2.5 rounded-lg bg-amber-soft p-4', className)}>
      <p className="flex items-start gap-2 text-sm font-semibold">
        <PencilLine aria-hidden className="mt-0.5 h-4 w-4 shrink-0 text-brass-ink" />
        {title}
      </p>
      {body}
    </div>
  );
}

// Incarcarea are forma formularului: nimic nu sare cand vine continutul. Textul ramane pentru cititoarele de ecran.
export function WizardSkeleton({ label }: { label: string }) {
  return (
    <LoadingRegion label={label} className="flex flex-col gap-3 max-sm:-mt-4 sm:gap-6">
      <Skeleton className="h-7 w-40 sm:h-11 sm:w-72" />
      <Skeleton className="h-11 w-full rounded-lg sm:h-[62px] sm:rounded-xl" />
      <div className={SHEET_CLASS}>
        <Skeleton className="h-7 w-3/5 max-w-sm" />
        <Skeleton className="mt-3 h-4 w-4/5 max-w-lg" />
        <div className="mt-6 grid gap-4 sm:grid-cols-3">
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} className="h-28 rounded-xl sm:h-80" />
          ))}
        </div>
      </div>
    </LoadingRegion>
  );
}
