'use client';

import { FileQuestion, RefreshCw, TriangleAlert, UserX } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useEffect, useState, type ReactNode } from 'react';
import { Link } from '@/i18n/routing';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/empty-state';
import { ApiError } from '@/lib/api';
import type { SaverSnapshot } from '@/lib/quoting/draft-saver';
import type { StalePrice } from '@/lib/quoting/types';
import { plainWarning } from '@/lib/quoting/warnings';
import { AccessBlocked, isAccessBlocked } from '../../marketplace/_components/access-blocked';

// OR-4 — mesajele spatiului de lucru: salvarea (motivul + reincercarea), calculul (eroarea + reluarea), avertizarile
// proiectului (o singura data, nu pe fiecare rand) si erorile de incarcare cu ecran propriu.

// secundele ramase pana la `at` (Date.now), reimprospatate o data pe secunda; null = nimic programat / a trecut
export function useCountdown(at: number | null): number | null {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (at == null) return;
    setNow(Date.now());
    const id = window.setInterval(() => setNow(Date.now()), 1_000);
    return () => window.clearInterval(id);
  }, [at]);
  if (at == null) return null;
  const s = Math.ceil((at - now) / 1_000);
  return s > 0 ? s : null;
}

type SaveInfo = SaverSnapshot & { retry: () => void };

export function SaveBadge({ save, reason }: { save: SaveInfo; reason: string | null }) {
  const t = useTranslations('Quoting.save');
  if (save.state === 'readonly') return null;
  const tone = save.state === 'conflict' || save.state === 'error' ? 'crimson' : save.state === 'saved' || save.state === 'idle' ? 'sage' : 'muted';
  return (
    <Badge tone={tone} className="shrink-0" data-testid="save-state" data-state={save.state} title={reason ?? undefined}>
      {t(save.state)}
    </Badge>
  );
}

// salvarea a esuat: motivul (pe cod), cand se reincearca singura si butonul de reincercare acum
export function SaveErrorNotice({ save, reason }: { save: SaveInfo; reason: string }) {
  const t = useTranslations('Quoting.save');
  const s = useCountdown(save.retryAt);
  return (
    <Alert
      tone="crimson"
      className="py-1.5"
      data-testid="save-error"
      action={
        <Button type="button" size="sm" variant="outline" onClick={save.retry} data-testid="save-retry">
          <RefreshCw className="h-4 w-4" />
          {t('retry')}
        </Button>
      }
    >
      <span className="font-medium">{t('errorTitle')}</span> {reason}
      {s ? <span className="ml-1 text-muted-foreground">{t('retryIn', { s })}</span> : null}
    </Alert>
  );
}

// abonamentul a expirat cu editari nesalvate: se arata ciorna salvata; editarile raman in fila pana la reactivare
export function HeldEditsNotice() {
  const t = useTranslations('Quoting.save');
  return (
    <Alert tone="amber" className="py-1.5" title={t('heldTitle')} data-testid="held-edits">
      {t('heldBody')}
    </Alert>
  );
}

// docs/23 §11: ciorna salvata inainte ca regulile firmei sa hotarasca si constructia corpului; dispare la prima salvare.
// La lansare, data de aici devine ziua lansarii.
export const OWN_RULES_SINCE = '2026-12-30T00:00:00.000Z';
export function NewRulesNotice({ link }: { link: boolean }) {
  const t = useTranslations('Quoting.save');
  return (
    <Alert
      tone="amber"
      className="adm-pr-newrules py-1.5"
      title={t('newRulesTitle')}
      data-testid="new-rules"
      action={
        link ? (
          <Button asChild size="sm" variant="outline">
            <Link href="/quoting/rules/how-we-work">{t('newRulesLink')}</Link>
          </Button>
        ) : undefined
      }
    >
      {t('newRulesBody')}
    </Alert>
  );
}

// calculul a esuat: motivul; cat se reincearca singur, numaratoarea; dupa ce a renuntat (eroare definitiva sau dupa
// reincercari), butonul „Recalculează” — altfel ramanea „…” pana la iesirea din proiect (pricing-gives-up-no-retry)
export function PricingNotice({ reason, retryAt, onRetry }: { reason: string; retryAt: number | null; onRetry?: () => void }) {
  const t = useTranslations('Quoting.pricing');
  const s = useCountdown(retryAt);
  return (
    <Alert
      tone="amber"
      className="py-1.5"
      data-testid="pricing-error"
      action={
        !s && onRetry ? (
          <Button type="button" size="sm" variant="outline" onClick={onRetry} data-testid="pricing-retry">
            <RefreshCw className="h-4 w-4" />
            {t('retry')}
          </Button>
        ) : undefined
      }
    >
      {reason}
      {s ? <span className="ml-1 text-muted-foreground">{t('retryIn', { s })}</span> : null}
    </Alert>
  );
}

// avertizarile proiectului: preturile vechi ale catalogului O SINGURA DATA (nu pe fiecare rand), apoi cele ale camerei
// si ale catalogului (cursul EUR lipsa …). Prima linie la vedere; restul cu un buton (tastatura, atingere), nu in tooltip.
// Cine nu poate edita catalogul (angajatul) e trimis la proprietar / manager, nu la „Verifică catalogul”.
export function ProjectWarnings({
  warnings,
  stale,
  stalePriceDays,
  canEditCatalog = true,
}: {
  warnings: string[];
  stale: StalePrice[];
  stalePriceDays: number | undefined;
  canEditCatalog?: boolean;
}) {
  const t = useTranslations('Quoting.warnings');
  const [open, setOpen] = useState(false);
  const lines: string[] = [];
  if (stale.length) {
    const days = stalePriceDays ?? Math.min(...stale.map((s) => s.days));
    const names = stale.slice(0, 3).map((s) => s.name).join(', ') + (stale.length > 3 ? '…' : '');
    lines.push(t(canEditCatalog ? 'stale' : 'staleAskOwner', { n: stale.length, days, names }));
  }
  lines.push(...warnings.map(plainWarning));
  if (!lines.length) return null;
  const shown = open ? lines : lines.slice(0, 1);
  return (
    <div role="status" className="flex shrink-0 items-start gap-2 rounded-md border border-amber/40 bg-amber-soft/50 px-3 py-1.5 text-meta" data-testid="project-warnings">
      <TriangleAlert className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber" aria-hidden />
      <span className="sr-only">{t('title')}</span>
      <ul className="min-w-0 flex-1 space-y-0.5">
        {shown.map((l, i) => (
          <li key={i} data-testid="project-warning">
            {l}
          </li>
        ))}
      </ul>
      {lines.length > 1 && (
        <button type="button" className="shrink-0 font-medium text-walnut hover:underline" aria-expanded={open} onClick={() => setOpen((v) => !v)} data-testid="project-warnings-toggle">
          {open ? t('less') : t('more', { n: lines.length - 1 })}
        </button>
      )}
    </div>
  );
}

// contul nu mai e membru al unei firme (scos din firma / firma inchisa): /quoting/access raspunde 404 — „Reincearca”
// nu poate reusi niciodata (access-404-unwinnable-retry)
function NoCompany() {
  const t = useTranslations('Quoting.load');
  // EmptyState nu transmite atributele data-*: marcajul sta pe invelis
  return (
    <div data-testid="quoting-no-company">
      <EmptyState
        variant="card"
        className="mx-auto max-w-lg"
        icon={UserX}
        title={t('noCompanyTitle')}
        hint={t('noCompanyBody')}
        action={
          <Button asChild variant="walnut">
            <Link href="/">{t('backHome')}</Link>
          </Button>
        }
      />
    </div>
  );
}

function ProjectNotFound() {
  const t = useTranslations('Quoting.load');
  return (
    <div data-testid="project-not-found">
      <EmptyState
        variant="card"
        className="mx-auto max-w-lg"
        icon={FileQuestion}
        title={t('notFoundTitle')}
        hint={t('notFoundBody')}
        action={
          <Button asChild variant="walnut">
            <Link href="/quoting">{t('backToProjects')}</Link>
          </Button>
        }
      />
    </div>
  );
}

// ecranul unei erori de incarcare: firma neaprobata / suspendata / fara abonament → ecranul comun de blocaj (cu linkul
// potrivit); proiect inexistent / al altei firme / id invalid → „proiectul nu exista” cu linkul la proiecte; accesul
// (nu proiectul) cu 404 = contul nu mai e intr-o firma; altfel undefined = eroarea generica cu „Reincearca”
export function loadErrorFallback(error: unknown, onRetry: () => void, project = false): ReactNode | undefined {
  if (isAccessBlocked(error)) return <AccessBlocked error={error} onRetry={onRetry} />;
  if (project && error instanceof ApiError && (error.code === 'QUOTING_PROJECT_NOT_FOUND' || error.code === 'NOT_FOUND' || error.code === 'VALIDATION_ERROR')) return <ProjectNotFound />;
  if (!project && error instanceof ApiError && error.status === 404 && error.code === 'NOT_FOUND') return <NoCompany />;
  return undefined;
}
