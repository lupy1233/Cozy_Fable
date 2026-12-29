'use client';

import { Fingerprint, RefreshCw, Snowflake } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useId, type ReactNode } from 'react';
import { toast } from '@/components/ui/toaster';
import { useFreezeVersion, type QuotingVersionSummary } from '@/hooks/use-quoting-documents';
import type { ProductionSource } from '@/hooks/use-quoting-production';
import type { ProductionIndex } from '@/lib/quoting/production-model';
import { cn } from '@/lib/utils';
import { AdminDialog, Btn, SelectInput, type BtnVariant } from '../../../admin/_ui';
import { useQuotingErrorText } from '../error-text';
import { useQuotingFormat } from '../format';
import { useProductionText } from './bits';

// docs/23 — „Calculul”: din ce se face tot ce se vede (ciorna sau o versiune inghetata), codul lui, regulile de gaurire si
// inghetarea versiunii. Pe ecran lat bucatile stau in antet si langa filele paginii; pe telefon, toate intr-o fereastra.
// Fiecare bucata e in pagina o singura data: locul il alege pagina, nu CSS-ul.

export interface CalcSource {
  source: ProductionSource;
  onSource: (source: ProductionSource) => void;
  versions: readonly QuotingVersionSummary[];
  recalculate: () => void;
  /** se calculeaza, nu e internet sau s-au facut prea multe calcule */
  waiting: boolean;
  busy: boolean;
}

export function SourceSelect({ calc, className }: { calc: CalcSource; className?: string }) {
  const t = useTranslations('Quoting.production');
  const f = useQuotingFormat();
  return (
    <SelectInput
      value={String(calc.source)}
      onChange={(e) => calc.onSource(e.target.value === 'draft' ? 'draft' : Number(e.target.value))}
      aria-label={t('source')}
      boxClassName={cn('adm-pr-sh-source', className)}
      data-testid="production-source"
    >
      <option value="draft">{t('sourceDraft')}</option>
      {calc.versions.map((v) => (
        <option key={v.versionNo} value={v.versionNo}>
          {t('sourceVersion', { n: v.versionNo, date: f.date(v.createdAt) })}
        </option>
      ))}
    </SelectInput>
  );
}

export function RecalculateButton({ calc, withText = true }: { calc: CalcSource; withText?: boolean }) {
  const t = useTranslations('Quoting.production');
  return (
    <Btn className={cn('adm-pr-sh-tool', !withText && 'adm-pr-sh-square')} onClick={calc.recalculate} disabled={calc.waiting} title={t('recalculateHint')} aria-label={t('recalculate')} data-testid="production-recalculate">
      <RefreshCw size={17} className={cn(calc.busy && 'adm-pr-sh-spin')} aria-hidden />
      {withText && <span>{t('recalculate')}</span>}
    </Btn>
  );
}

/** codul calculului; apasat, spune la ce foloseste (pe telefon explicatia nu poate sta doar la trecerea cu mausul) */
export function CodeButton({ code, open, onOpen, hintId, stale = false }: { code: string; open: boolean; onOpen: (open: boolean) => void; hintId: string; stale?: boolean }) {
  const t = useTranslations('Quoting.production');
  return (
    <button type="button" onClick={() => onOpen(!open)} aria-expanded={open} aria-controls={hintId} className="adm-pr-sh-code" data-stale={stale || undefined} title={t('fingerprintHint')} data-testid="production-fingerprint">
      <Fingerprint size={15} aria-hidden />
      <span>
        {/* cand randul e stramt, cuvintele raman doar pentru cititorul de ecran; codul se vede mereu intreg */}
        <span className="adm-pr-sh-codeword">{t('fingerprint', { code: '' })}</span>
        {code}
      </span>
    </button>
  );
}
export const CODE_HINT_ID = 'production-code-hint';
export function CodeHint({ open }: { open: boolean }) {
  const t = useTranslations('Quoting.production');
  return (
    <p id={CODE_HINT_ID} hidden={!open} className="adm-pr-sh-codehint" data-testid="production-code-hint">
      {t('fingerprintHint')}
    </p>
  );
}

/* ------------------------------ inghetarea ------------------------------ */
export interface Freeze {
  /** de ce nu se poate acum; null = se poate */
  why: string | null;
  pending: boolean;
  run: () => void;
  /** ultima versiune inghetata: se poate lucra din ea in loc de una noua */
  latest: number | null;
  toLatest: () => void;
}
export function useFreeze({ projectId, readOnly, draftSaved, calc }: { projectId: string; readOnly: boolean; draftSaved: boolean; calc: CalcSource }): Freeze {
  const t = useTranslations('Quoting.production.files');
  const tDocs = useTranslations('Quoting.documents');
  const errText = useQuotingErrorText();
  const freeze = useFreezeVersion(projectId);
  const latest = calc.versions[0]?.versionNo ?? null;
  return {
    why: readOnly ? tDocs('freezeReadOnly') : !draftSaved ? tDocs('freezeUnsaved') : null,
    pending: freeze.isPending,
    run: () =>
      freeze.mutate(undefined, {
        // pagina trece singura pe versiunea noua: din ea se lucreaza
        onSuccess: (v) => {
          calc.onSource(v.versionNo);
          toast.success(t('print.frozen', { n: v.versionNo }));
        },
        onError: (e) => toast.error(tDocs('failed', { reason: errText(e) })),
      }),
    latest,
    toLatest: () => latest !== null && calc.onSource(latest),
  };
}
export function FreezeButton({ freeze, variant = 'plain', disabled = false, className, testId }: { freeze: Freeze; variant?: BtnVariant; disabled?: boolean; className?: string; testId: string }) {
  const t = useTranslations('Quoting.production.files.print');
  return (
    <Btn variant={variant} className={className} disabled={disabled || !!freeze.why || freeze.pending} title={freeze.why ?? undefined} onClick={freeze.run} data-testid={testId}>
      <Snowflake size={17} aria-hidden />
      {freeze.pending ? t('freezing') : t('freeze')}
    </Btn>
  );
}

/* ------------------------------ numerele si regulile ------------------------------ */
/** ce e in proiect si de unde vin regulile de gaurire: in cardul din flux si in fereastra de pe telefon */
export function CalcFacts({ index, numbers = true }: { index: ProductionIndex; numbers?: boolean }) {
  const t = useTranslations('Quoting.production');
  const { totals, dto } = index;
  const row = (name: string, value: ReactNode) => (
    <>
      <dt>{name}</dt>
      <dd>{value}</dd>
    </>
  );
  return (
    <dl className="adm-pr-sh-facts">
      {row(t('calc.from'), dto.versionNo === null ? t('sourceDraft') : t('calc.version', { n: dto.versionNo }))}
      {numbers && row(t('calc.numbers'), [t('counts.cabinets', { n: totals.cabinets }), t('counts.pieces', { n: totals.pieces }), t('counts.holes', { n: totals.holes }), totals.boards === null ? null : t('counts.boards', { n: totals.boards })].filter(Boolean).join(' · '))}
      {row(t('calc.rules'), t(`rulesSource.${dto.rulesSource}`))}
    </dl>
  );
}

/** pe telefon: sursa, recalcularea, codul cu explicatia, regulile si inghetarea, intr-o singura fereastra */
export function CalcSheet({ open, onClose, index, calc, freeze, codeOpen, onCodeOpen, projectNumber, testNote }: { open: boolean; onClose: () => void; index: ProductionIndex | null; calc: CalcSource; freeze: Freeze; codeOpen: boolean; onCodeOpen: (open: boolean) => void; projectNumber: string; /** nota despre panoul de test nu e deja in pagina (in „Flux” e) */ testNote: boolean }) {
  const t = useTranslations('Quoting.production');
  const x = useProductionText();
  const label = useId();
  return (
    <AdminDialog open={open} onClose={onClose} title={t('calc.title')}>
      <div className="adm-pr-sh-sheet" data-testid="production-calc-sheet" data-locale={x.locale}>
        <div className="adm-pr-sh-sheetrow">
          <SourceSelect calc={calc} />
          <RecalculateButton calc={calc} withText={false} />
        </div>
        {index && (
          <section aria-labelledby={label} className="adm-pr-sh-codebox">
            <h3 id={label} className="sr-only">
              {t('calc.code')}
            </h3>
            <CodeButton code={index.dto.fingerprint} open={codeOpen} onOpen={onCodeOpen} hintId={CODE_HINT_ID} />
            <CodeHint open={codeOpen} />
          </section>
        )}
        {index && <CalcFacts index={index} />}
        <p className="adm-pr-sh-quiet">{projectNumber}</p>
        {testNote && (
          <p className="adm-pr-sh-quiet" data-testid="production-test-panel">
            {t('testPanel')}
          </p>
        )}
        {calc.source === 'draft' && (
          <div className="adm-pr-sh-sheetactions">
            {freeze.why && <p className="adm-pr-sh-quiet">{freeze.why}</p>}
            <FreezeButton freeze={freeze} testId="calc-freeze" />
            {freeze.latest !== null && (
              <Btn onClick={freeze.toLatest} data-testid="calc-use-version">
                {t('files.print.useVersion', { n: freeze.latest })}
              </Btn>
            )}
          </div>
        )}
      </div>
    </AdminDialog>
  );
}
