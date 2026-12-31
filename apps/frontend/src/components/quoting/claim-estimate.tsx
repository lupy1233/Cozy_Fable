'use client';

import type { ClaimEstimateDto, EstimateRoomCoverageDto } from '@marketplace/shared';
import { Calculator } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { ApiError } from '@/lib/api';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { SkeletonList } from '@/components/ui/skeleton';
import { useMoney } from '@/hooks/use-money';
import { useQuotingAccess } from '@/hooks/use-quoting';
import { useClaimEstimate } from '@/hooks/use-claim-estimate';
import { useQuotingErrorText } from '@/app/[locale]/quoting/_components/error-text';

// OR-8a (docs/20 §OR-8, livrabilul 4) — „Estimare cu prețurile tale” pe fisa de lucru, cu „Pe ce se bazează”.
// Doar pe cererea vazuta intreg, cu locul ocupat (ACTIVE / OFFER_SENT) si unealta folosibila (WRITE); altfel nimic:
// butonul importului de alaturi arata deja „Disponibil cu Gold” / motivul. Costurile si orele firmei vin doar pentru
// cine le vede (serverul le scoate pentru ceilalti). Clientul nu vede nimic din asta (D-OR-21 → sprintul 16).

const OCCUPYING = new Set(['ACTIVE', 'OFFER_SENT']);
const CONFIDENCE_TONE = { HIGH: 'sage', MEDIUM: 'info', LOW: 'amber' } as const;

export function ClaimEstimateCard({ claimSlotId, claimStatus, visible = true }: { claimSlotId: string; claimStatus: string; visible?: boolean }) {
  const t = useTranslations('Quoting.estimate');
  const errorText = useQuotingErrorText();
  const access = useQuotingAccess(visible);
  const usable = !!access.data && access.data.mode === 'FULL' && OCCUPYING.has(claimStatus);
  const q = useClaimEstimate(claimSlotId, access.data?.catalogStamp ?? null, visible && usable);
  if (!usable) return null;
  // 403 (locul pierdut intre timp, permisiune) → nimic; restul → mesajul, cu reincercare la piscina ocupata
  if (q.isError && q.error instanceof ApiError && q.error.status === 403) return null;
  return (
    <section className="flex flex-col gap-3 rounded-lg border border-border bg-surface p-4" aria-labelledby="claim-estimate-title" data-testid="claim-estimate">
      <div className="flex flex-wrap items-center gap-2">
        <Calculator className="h-4 w-4 text-muted-foreground" aria-hidden />
        <h2 id="claim-estimate-title" className="font-medium">
          {t('title')}
        </h2>
        {q.data && q.data.sale && (
          <Badge tone={CONFIDENCE_TONE[q.data.confidence]} title={t(`confidenceHint.${q.data.confidence}`)} data-testid="claim-estimate-confidence">
            {t(`confidence.${q.data.confidence}`)}
          </Badge>
        )}
      </div>
      <p className="text-sm text-muted-foreground">{t('intro')}</p>
      {q.isPending ? (
        <SkeletonList rows={1} />
      ) : q.isError ? (
        // doar piscina ocupata (BUSY) si limita membrului (429) se pot relua; timpul depasit nu (PR-1); textul dupa cod
        q.error instanceof ApiError && (q.error.code === 'QUOTING_ENGINE_BUSY' || q.error.status === 429) ? (
          <Alert tone="amber" title={t('busy')} data-testid="claim-estimate-busy">
            <Button type="button" variant="outline" size="sm" className="mt-2" disabled={q.isFetching} onClick={() => void q.refetch({ cancelRefetch: false })}>
              {q.isFetching ? t('loading') : t('retry')}
            </Button>
          </Alert>
        ) : (
          <Alert tone="crimson" title={t('error')} data-testid="claim-estimate-error">
            {errorText(q.error)}
          </Alert>
        )
      ) : q.data ? (
        <EstimateBody e={q.data} />
      ) : null}
    </section>
  );
}

function EstimateBody({ e }: { e: ClaimEstimateDto }) {
  const t = useTranslations('Quoting.estimate');
  const money = useMoney();
  const locale = useLocale();
  return (
    <>
      {e.sale ? (
        <div className="flex flex-col gap-0.5" data-testid="claim-estimate-range">
          <p className="font-serif text-2xl leading-tight tabular-nums">{t('net', { low: money(e.sale.net.low), high: money(e.sale.net.high) })}</p>
          <p className="text-sm tabular-nums text-muted-foreground">{t('final', { low: money(e.sale.final.low), high: money(e.sale.final.high) })}</p>
          {e.toComplete > 0 && <p className="text-sm text-brass-ink">{t('toComplete', { count: e.toComplete })}</p>}
          {e.costs && (
            <p className="text-sm tabular-nums" data-testid="claim-estimate-costs">
              {t('costs', {
                low: money(e.costs.low.cost),
                high: money(e.costs.high.cost),
                labourLow: money(e.costs.low.labour),
                labourHigh: money(e.costs.high.labour),
                hours: new Intl.NumberFormat(locale, { maximumFractionDigits: 1 }).format(e.costs.hours),
                n: e.costs.hours,
              })}
            </p>
          )}
        </div>
      ) : (
        <p className="text-sm" data-testid="claim-estimate-nothing">
          {e.rangeUnavailable ? t('rangeUnavailable') : t('nothing')}
        </p>
      )}
      <EstimateBasis e={e} />
    </>
  );
}

function EstimateBasis({ e }: { e: ClaimEstimateDto }) {
  const t = useTranslations('Quoting.estimate');
  const tRoom = useTranslations('Requests.roomType');
  const locale = useLocale();
  const m = (n: number) => new Intl.NumberFormat(locale, { maximumFractionDigits: 2 }).format(n);
  const v = e.volume;
  const roomName = (r: EstimateRoomCoverageDto) => (tRoom.has(r.roomType) ? tRoom(r.roomType) : r.roomType);
  const covered = v.rooms.filter((r) => r.covered);
  const excluded = v.rooms.filter((r) => !r.covered);
  return (
    <details className="text-sm" data-testid="claim-estimate-basis">
      <summary className="cursor-pointer font-medium">{t('basis')}</summary>
      <div className="mt-2 flex flex-col gap-2 text-muted-foreground">
        {v.cabinets > 0 && (
          <p className="tabular-nums">
            {t('volume', { cabinets: v.cabinets, lower: m(v.linearM.lower), upper: m(v.linearM.upper), tall: m(v.linearM.tall), fronts: v.fronts })}
          </p>
        )}
        {v.referenceHours != null && <p>{t('referenceHours', { hours: m(v.referenceHours), n: v.referenceHours })}</p>}
        {e.sale && <p>{t('fronts')}</p>}
        {covered.length > 0 && (
          <div>
            <p className="font-medium text-foreground">{t('covered')}</p>
            <ul className="list-disc pl-5" data-testid="claim-estimate-covered">
              {covered.map((r) => (
                <li key={r.roomId}>{t('roomLine', { room: roomName(r), how: r.method ? t(`method.${r.method}`) : '' })}</li>
              ))}
            </ul>
          </div>
        )}
        {excluded.length > 0 && (
          <div>
            <p className="font-medium text-foreground">{t('excluded')}</p>
            <ul className="list-disc pl-5" data-testid="claim-estimate-excluded">
              {excluded.map((r) => (
                <li key={r.roomId}>{t('roomLine', { room: roomName(r), how: r.reason ? t(`reason.${r.reason}`) : '' })}</li>
              ))}
            </ul>
          </div>
        )}
        {v.flags.length > 0 && (
          <div>
            <p className="font-medium text-foreground">{t('assumptions')}</p>
            <ul className="list-disc pl-5" data-testid="claim-estimate-flags">
              {v.flags.map((f) => (
                <li key={f}>{t(`flags.${f}`)}</li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </details>
  );
}
