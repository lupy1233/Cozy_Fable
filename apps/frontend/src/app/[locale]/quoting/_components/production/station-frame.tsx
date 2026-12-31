'use client';

import type { SceneVisuals } from '@marketplace/pricing';
import { ArrowLeft, Printer, Snowflake, TriangleAlert } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { forwardRef, type ReactNode } from 'react';
import { decisionsOf, stationsOf } from '@/lib/quoting/production-flow';
import type { ProductionIndex } from '@/lib/quoting/production-model';
import { cn } from '@/lib/utils';
import { Btn } from '../../../admin/_ui';
import { FreezeButton } from './calc-sheet';
import { StationPicture } from './flow-pictures';
import type { StationProps } from './station-props';
import './stations.css';

// docs/23 — cadrul comun al statiilor care se deschid din „Flux” (materiale, cant, livrare): drumul inapoi, desenul si numarul
// statiei (aceleasi ca pe randul ei), ce e de facut inainte (hotararile, inghetarea) si butoanele. Un singur buton principal:
// intai hotararile, apoi inghetarea; abia pe o versiune fara hotarari, treaba statiei. Nimic nu e blocat.

/** fara culorile din catalog, desenele sunt pe alb */
export const NO_VISUALS: SceneVisuals = {};

/** ce mai e de facut inainte de lucrul statiei; null = nimic */
export function pending(index: ProductionIndex): 'DECIDE' | 'FREEZE' | null {
  if (decisionsOf(index).list.length) return 'DECIDE';
  return index.dto.versionNo === null ? 'FREEZE' : null;
}

/** de ce nu iese nimic pe hartie din ce e pe ecran (calcul vechi, conflict, fara internet); null = se poate */
export function useWhyNot({ stale, filesOff }: Pick<StationProps, 'stale' | 'filesOff'>): string | null {
  const t = useTranslations('Quoting.production.print');
  return filesOff ?? (stale ? t('stale') : null);
}

export const StationFrame = forwardRef<HTMLDivElement, { station: 'order' | 'edge' | 'deliver'; index: ProductionIndex; facts: readonly (string | null | false)[]; actions?: ReactNode; tools?: ReactNode; children: ReactNode } & Pick<StationProps, 'onBack' | 'stale' | 'filesOff' | 'onOpenTab' | 'visuals' | 'freeze'>>(function StationFrame(
  { station, index, facts, actions, tools, children, onBack, stale, filesOff, onOpenTab, visuals = NO_VISUALS, freeze },
  ref,
) {
  const t = useTranslations('Quoting.production');
  const name = t(`flow.station.${station}`);
  const why = useWhyNot({ stale, filesOff });
  return (
    <div className="adm-pr-st" ref={ref} data-station={station} data-stale={stale || undefined}>
      <div className="adm-pr-st-inner">
        <header className="adm-pr-st-head">
          <button type="button" className="adm-pr-st-back" onClick={onBack} aria-label={t('flow.back')} title={t('flow.back')} data-testid="station-back">
            <ArrowLeft size={19} aria-hidden />
          </button>
          <span className="adm-pr-st-pic" aria-hidden>
            <StationPicture station={station} index={index} visuals={visuals} />
            <span className="adm-pr-st-no">{stationsOf(index).find((s) => s.id === station)?.no}</span>
          </span>
          <div className="adm-pr-st-title">
            <h2>{name}</h2>
            <p>{facts.filter(Boolean).join(' · ')}</p>
          </div>
          <div className="adm-pr-st-actions">{actions}</div>
        </header>
        <StationNotice index={index} why={why} onOpenTab={onOpenTab} freeze={freeze} />
        {tools}
        {children}
      </div>
    </div>
  );
});

/** hotararile ramase sau ciorna, cu butonul care le rezolva: acela e butonul principal al paginii (statii si „Fișiere”) */
export function StationNotice({ index, why, onOpenTab, freeze }: { why?: string | null } & Pick<StationProps, 'index' | 'onOpenTab' | 'freeze'>) {
  const t = useTranslations('Quoting.production');
  if (why)
    return (
      <p role="status" className="adm-pr-st-strip" data-testid="station-stale">
        <TriangleAlert size={18} aria-hidden />
        <span>{why}</span>
      </p>
    );
  const what = pending(index);
  if (!what) return null;
  if (what === 'DECIDE')
    return (
      <div className="adm-pr-st-strip" data-tone="warn" data-testid="station-open">
        <TriangleAlert size={18} aria-hidden />
        <span>{t('flow.open', { n: decisionsOf(index).list.length })}</span>
        {onOpenTab && (
          <Btn variant="primary" onClick={() => onOpenTab('checks')} data-testid="station-main">
            {t('flow.do.decide')}
          </Btn>
        )}
      </div>
    );
  return (
    <div className="adm-pr-st-strip" data-testid="station-draft">
      <Snowflake size={18} aria-hidden />
      <span>
        {t('flow.draft')}
        {freeze?.why && <small>{freeze.why}</small>}
      </span>
      {freeze?.latest != null && (
        <Btn variant={freeze.why && !freeze.pending ? 'primary' : 'plain'} onClick={freeze.toLatest} data-testid="station-use-version">
          {t('files.print.useVersion', { n: freeze.latest })}
        </Btn>
      )}
      {freeze ? (
        !(freeze.why && freeze.latest !== null) && <FreezeButton freeze={freeze} variant="primary" testId="station-main" />
      ) : (
        onOpenTab && (
          <Btn variant="primary" onClick={() => onOpenTab('files')} data-testid="station-main">
            <Snowflake size={17} aria-hidden />
            {t('files.print.freeze')}
          </Btn>
        )
      )}
    </div>
  );
}

/** foaia de hartie a statiei; din ciorna iese cu „CIORNĂ” pe fiecare pagina */
export function PrintButton({ main = false, disabled, onPrint, label, className }: { /** versiune inghetata: tiparirea e treaba paginii */ main?: boolean; disabled?: boolean; onPrint?: () => void; label?: string; className?: string }) {
  const t = useTranslations('Quoting.production.print');
  return (
    <Btn variant={main ? 'primary' : 'plain'} disabled={disabled} className={className} onClick={() => (onPrint ? onPrint() : window.print())} data-testid="station-print">
      <Printer size={17} aria-hidden />
      <span>{label ?? t('action')}</span>
    </Btn>
  );
}

/* ------------------------------ codurile pieselor ------------------------------ */
/** codurile unui rand, fiecare cu drumul spre piesa lui; cate bucati are se scrie langa el, iar piesa care nu se taie ca in plan e
    marcata si cu semn, nu doar cu culoarea */
export function CodeChips({ index, parts, onOpenPart, className }: { index: ProductionIndex; parts: readonly { id: string; quantity?: number }[]; onOpenPart: StationProps['onOpenPart']; className?: string }) {
  const t = useTranslations('Quoting.production.part');
  return (
    <span className={cn('adm-pr-st-codes', className)}>
      {parts.map(({ id, quantity = 1 }) => {
        const mark = index.cutMark(id);
        const cabinetId = index.parts.get(id)?.cabinetId;
        const text = quantity > 1 ? `${id} × ${quantity}` : id;
        const why = mark === 'ERROR' ? t('stop') : mark === 'WARN' ? t('otherwise') : undefined;
        const inside = (
          <>
            {mark && <TriangleAlert size={13} aria-hidden />}
            {text}
            {why && <span className="sr-only">. {why}</span>}
          </>
        );
        // fasia de cornisa a camerei nu are corp, deci nu are unde sa se deschida
        return cabinetId ? (
          <button key={id} type="button" className="adm-pr-st-code" data-mark={mark ?? undefined} title={why} onClick={() => onOpenPart(cabinetId, id)}>
            {inside}
          </button>
        ) : (
          <span key={id} className="adm-pr-st-code" data-mark={mark ?? undefined} title={why}>
            {inside}
          </span>
        );
      })}
    </span>
  );
}
