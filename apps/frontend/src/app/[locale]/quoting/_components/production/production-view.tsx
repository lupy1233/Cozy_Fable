'use client';

import { ArrowLeft, CircleCheck, CircleX, Factory, Fingerprint, RefreshCw, TriangleAlert, WifiOff } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { forwardRef, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { QuotingDraft } from '@marketplace/shared';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/empty-state';
import { LoadingRegion, Skeleton } from '@/components/ui/skeleton';
import { Tabs } from '@/components/ui/tabs';
import { BELOW_LG, useMediaQuery } from '@/components/ui/use-media-query';
import { useProjectVersions } from '@/hooks/use-quoting-documents';
import { useQuotingProduction, type ProductionSource } from '@/hooks/use-quoting-production';
import { EstimateWaitError } from '@/hooks/use-quoting';
import { productionIndex, type ProductionIndex } from '@/lib/quoting/production-model';
import { workspaceVisuals } from '@/lib/quoting/scene-3d';
import type { QuotingCatalogItem } from '@/lib/quoting/types';
import { cn } from '@/lib/utils';
import { useQuotingWorkspace, type ProductionTab } from '@/stores/quoting-workspace-store';
import { useQuotingErrorText } from '../error-text';
import { SelectField } from '../fields';
import { useQuotingFormat } from '../format';
import { useCountdown } from '../notices';
import type { Highlight } from './bits';
import { CabinetsTab } from './cabinets-tab';
import { ChecksTab } from './checks-tab';
import { DrillingChoices } from './choices';
import { CuttingTab } from './cutting-tab';
import { DrillingTab } from './drilling-tab';
import { FilesTab } from './files-tab';

// docs/23 — pagina „Producție”, in locul spatiului de lucru (ca prezentarea): corpurile exacte in 3D, gaurirea, debitarea,
// fisierele si verificarile. Tot ce se vede vine dintr-un singur raspuns (ciorna de acum sau o versiune inghetata), deci
// poarta aceeasi amprenta. Fara preturi. Alegerea (corp, piesa, fata) e comuna tuturor filelor; o fila vizitata ramane
// montata, ascunsa, ca sa-si pastreze camera, filtrele si derularea. Sursa, fila si corpul se tin minte pe proiect (in
// memorie): iesirea la spatiul de lucru si intoarcerea nu o iau de la capat.

const TABS = ['cabinets', 'drilling', 'cutting', 'files', 'checks'] as const satisfies readonly ProductionTab[];
type Tab = ProductionTab;
const PANEL_ID = 'production-panel';
// ecran scund (telefon culcat, zoom 200 %): bara, totalurile si subsolul ar lasa corpului o banda; pagina se deruleaza normal
const LOW_SCREEN = '(max-height: 599.98px)';

export const ProductionButton = forwardRef<HTMLButtonElement, { onClick: () => void }>(function ProductionButton({ onClick }, ref) {
  const t = useTranslations('Quoting.production');
  return (
    <Button ref={ref} type="button" size="sm" variant="outline" onClick={onClick} aria-label={t('open')} title={t('openHint')} data-testid="production-open">
      <Factory className="h-4 w-4" aria-hidden />
      <span className="hidden min-[1440px]:inline">{t('open')}</span>
    </Button>
  );
});

export interface ProductionViewProps {
  projectId: string;
  userId: string;
  projectNumber: string;
  projectTitle: string;
  draft: QuotingDraft;
  readOnly: boolean;
  draftSaved: boolean;
  catalog: readonly QuotingCatalogItem[];
  /** amprenta regulilor si a catalogului (/quoting/access): alta amprenta = alt calcul */
  catalogStamp: string | null;
  /** ciorna de pe ecran nu e cea de pe server: din ea nu se fac fisiere pana nu se reincarca */
  conflict: boolean;
  /** corpul deschis in spatiul de lucru: de la el se porneste */
  activeCabinetId: string | null;
  canEditRules: boolean;
  edit: (fn: (d: QuotingDraft) => QuotingDraft, group?: string | null) => void;
  // conflictul de salvare, doar citire, erorile: aceleasi ca in lista
  notices?: ReactNode;
  onExit: () => void;
}

export function ProductionView({ projectId, userId, projectNumber, projectTitle, draft, readOnly, draftSaved, catalog, catalogStamp, conflict, activeCabinetId, canEditRules, edit, notices, onExit }: ProductionViewProps) {
  const t = useTranslations('Quoting.production');
  const f = useQuotingFormat();
  const errText = useQuotingErrorText();
  const narrow = useMediaQuery(BELOW_LG);
  const low = useMediaQuery(LOW_SCREEN);
  const { source, tab, cabinetId: rememberedId } = useQuotingWorkspace((s) => s.productionPlace);
  const setPlace = useQuotingWorkspace((s) => s.setProductionPlace);
  const setSource = useCallback((next: ProductionSource) => setPlace({ source: next }), [setPlace]);
  const setCabinetId = useCallback((id: string) => setPlace({ cabinetId: id }), [setPlace]);
  const versions = useProjectVersions(projectId, true);
  const { dto, current, busy, offline, error, recalculate } = useQuotingProduction({ projectId, userId, source, draft, readOnly, catalogStamp });
  const index = useMemo(() => (dto ? productionIndex(dto) : null), [dto]);
  const visuals = useMemo(() => workspaceVisuals(catalog), [catalog]);

  const [visited, setVisited] = useState<ReadonlySet<Tab>>(() => new Set<Tab>(['cabinets', tab]));
  const openTab = useCallback(
    (next: Tab) => {
      setPlace({ tab: next });
      setVisited((v) => (v.has(next) ? v : new Set([...v, next])));
    },
    [setPlace],
  );
  // telefon: lista sau corpul / piesa (pe PC se vad amandoua)
  const [cabinetDetail, setCabinetDetail] = useState(false);
  const [drillingDetail, setDrillingDetail] = useState(false);

  /* alegerea comuna */
  const [partId, setPartId] = useState<string | null>(null);
  const [side, setSide] = useState<1 | 2>(1);
  const [highlight, setHighlight] = useState<Highlight | null>(null);
  // dupa o recalculare, corpul sau piesa pot sa nu mai existe
  const cabinet = index ? (index.cabinets.get(rememberedId ?? '') ?? index.cabinets.get(activeCabinetId ?? '') ?? index.dto.model.cabinets[0] ?? null) : null;
  const part = (index && partId && index.parts.get(partId)) || null;
  const choosePart = useCallback(
    (id: string | null) => {
      setPartId(id);
      setSide(1);
      setHighlight(null);
      const owner = id ? index?.parts.get(id)?.cabinetId : null;
      if (owner) setCabinetId(owner);
    },
    [index, setCabinetId],
  );
  const chooseCabinet = useCallback(
    (id: string) => {
      setCabinetId(id);
      setPartId(null);
      setSide(1);
      setHighlight(null);
    },
    [setCabinetId],
  );
  const showPart = useCallback(
    (id: string) => {
      choosePart(id);
      setCabinetDetail(true);
      openTab('cabinets');
    },
    [choosePart, openTab],
  );
  const showPlace = useCallback(
    (cabinet: string | undefined, part: string | undefined) => {
      if (part && index?.parts.has(part)) return showPart(part);
      if (!cabinet || !index?.cabinets.has(cabinet)) return;
      chooseCabinet(cabinet);
      setCabinetDetail(true);
      openTab('cabinets');
    },
    [index, showPart, chooseCabinet, openTab],
  );

  const exitRef = useRef<HTMLButtonElement>(null);
  // intrarea muta focusul pe iesire: tastatura nu ramane pe un buton ascuns al spatiului de lucru
  useEffect(() => exitRef.current?.focus(), []);

  // primul Esc inchide desenul piesei, al doilea pagina. Spatiul de lucru hotaraste inchiderea la capatul evenimentului, daca
  // nu l-a consumat nimeni; 3D-ul intins peste pagina isi ia Esc-ul lui
  const partShown = !!part && (tab === 'cabinets' || tab === 'drilling' || tab === 'cutting');
  useEffect(() => {
    if (!partShown) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented || e.isComposing || document.fullscreenElement) return;
      if (e.target instanceof Element && e.target.closest('[role="dialog"], [role="menu"]')) return;
      if (document.querySelector('[data-testid="production3d"][data-full="page"]')) return;
      e.preventDefault();
      choosePart(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [partShown, choosePart]);
  const [codeExplained, setCodeExplained] = useState(false);

  const stale = !!dto && !current;
  // fisierele se fac doar din calculul de acum si, din ciorna, doar cat ea e si cea de pe server
  const conflicted = conflict && source === 'draft';
  const filesOff = conflicted ? t('files.conflict') : current ? null : offline ? t('offline') : error ? t('stale') : t('files.stale');
  // un proiect doar cu produse cumparate (canapele, lavoare) nu are ce taia si ce gauri
  const onlyBought = !!index && index.dto.model.cabinets.length > 0 && index.dto.model.cabinets.every((c) => index.stateOf(c.id) === 'BOUGHT');
  const narrowDetail = narrow && ((tab === 'cabinets' && cabinetDetail) || (tab === 'drilling' && drillingDetail && !!part));
  const waitUntil = error instanceof EstimateWaitError ? error.until : null;
  const waitS = useCountdown(waitUntil);
  const errorText = !error ? null : error instanceof EstimateWaitError ? (waitS ? t('error.wait', { s: waitS }) : t('error.waitOver')) : errText(error);
  const retry = (
    <Button type="button" size="sm" variant="outline" onClick={recalculate} disabled={busy || offline || waitS !== null} data-testid="production-retry">
      <RefreshCw className={cn('h-4 w-4', busy && 'animate-spin')} aria-hidden />
      {t('recalculate')}
    </Button>
  );

  return (
    <section
      className={cn('flex min-w-0 flex-col overflow-clip rounded-md border border-border bg-surface', low ? 'flex-none' : 'min-h-0 flex-1')}
      aria-label={t('title')}
      aria-busy={busy || undefined}
      data-testid="production-view"
      data-stale={stale || undefined}
      data-low={low || undefined}
    >
      <header className="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-1 border-b border-border px-2 py-1.5 lg:flex-nowrap">
        <Button ref={exitRef} type="button" size="sm" variant="ghost" className="shrink-0 px-2" onClick={onExit} title={t('exitHint')} aria-label={t('exit')} data-testid="production-exit">
          <ArrowLeft className="h-4 w-4" aria-hidden />
          <span className="max-lg:hidden">{t('exit')}</span>
        </Button>
        <h1 className="flex min-w-0 flex-1 items-baseline gap-2" title={`${projectNumber} · ${projectTitle}`}>
          <span className="shrink-0 font-mono text-meta text-muted-foreground">{projectNumber}</span>
          <span className="truncate font-serif text-lg">{projectTitle}</span>
          <span className="sr-only">{t('title')}</span>
        </h1>
        {index && cabinet && !onlyBought && <HealthBadge index={index} onOpen={() => openTab('checks')} />}
        <div className="flex min-w-0 items-center gap-2 max-lg:basis-full">
          <SelectField
            value={String(source)}
            onChange={(v) => setSource(v === 'draft' ? 'draft' : Number(v))}
            ariaLabel={t('source')}
            className="w-52 max-lg:w-auto max-lg:flex-1"
            testId="production-source"
          >
            <option value="draft">{t('sourceDraft')}</option>
            {(versions.data ?? []).map((v) => (
              <option key={v.versionNo} value={v.versionNo}>
                {t('sourceVersion', { n: v.versionNo, date: f.date(v.createdAt) })}
              </option>
            ))}
          </SelectField>
          <Button type="button" size="sm" variant="outline" className="shrink-0 px-2.5" onClick={recalculate} disabled={busy || offline || waitS !== null} title={t('recalculateHint')} aria-label={t('recalculate')} data-testid="production-recalculate">
            <RefreshCw className={cn('h-4 w-4', busy && 'animate-spin')} aria-hidden />
            <span className="max-lg:hidden">{t('recalculate')}</span>
          </Button>
        </div>
      </header>

      {notices}

      {dto && errorText && (
        <Alert tone="crimson" className="m-2 py-2" role="alert" title={t('error.title')} action={retry} data-testid="production-error">
          {errorText} {t('stale')}
        </Alert>
      )}

      {!index ? (
        errorText ? (
          <div className="flex flex-1 items-center justify-center overflow-y-auto" data-testid="production-error">
            <EmptyState icon={CircleX} tone="error" role="alert" title={t('error.title')} hint={errorText} action={retry} />
          </div>
        ) : (
          <ProductionSkeleton label={offline ? t('offline') : t('calculating')} />
        )
      ) : !cabinet || onlyBought ? (
        <div className="flex flex-1 items-center justify-center overflow-y-auto" data-testid="production-empty">
          <EmptyState
            icon={Factory}
            title={t(onlyBought ? 'empty.boughtTitle' : 'empty.title')}
            hint={t(onlyBought ? 'empty.boughtHint' : 'empty.hint')}
            action={
              <Button type="button" size="sm" variant="outline" onClick={onExit}>
                {t('exit')}
              </Button>
            }
          />
        </div>
      ) : (
        <>
          <div className="flex shrink-0 items-center gap-4 border-b border-border max-lg:flex-col max-lg:items-stretch max-lg:gap-0">
            <Tabs
              tabs={TABS.map((v) => ({ value: v, label: t(`tabs.${v}`) }))}
              current={tab}
              onChange={(v) => openTab(v as Tab)}
              panelId={PANEL_ID}
              label={t('tabs.label')}
              // telefon ingust: filele mai stranse, ca din a cincea sa se vada macar inceputul
              className="mb-0 shrink-0 border-b-0 px-1 max-[440px]:[&>[role=tab]]:px-2.5"
              scrollable
              compact={!narrow}
            />
            {/* telefon, corpul sau piesa deschisa: randul cu numere face loc corpului */}
            <div className={cn('ml-auto flex min-w-0 items-center gap-3 overflow-hidden whitespace-nowrap px-3 text-meta text-muted-foreground max-lg:ml-0 max-lg:flex-wrap max-lg:gap-y-0 max-lg:border-t max-lg:border-border max-lg:py-1', narrowDetail && !busy && !offline && 'hidden')} data-testid="production-totals">
              {offline ? (
                <span role="status" className="inline-flex items-start gap-1 whitespace-normal text-foreground" data-testid="production-offline">
                  <WifiOff className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber" aria-hidden />
                  {t('offline')}
                </span>
              ) : (
                busy && (
                  <span role="status" className="inline-flex items-center gap-1 text-foreground" data-testid="production-recalculating">
                    <RefreshCw className="h-3.5 w-3.5 animate-spin text-amber" aria-hidden />
                    {stale ? t('recalculating') : t('calculating')}
                  </span>
                )
              )}
              <span className={cn('truncate', stale && 'opacity-50')}>
                {[
                  t('counts.cabinets', { n: index.totals.cabinets }),
                  t('counts.pieces', { n: index.totals.pieces }),
                  t('counts.holes', { n: index.totals.holes }),
                  index.totals.boards === null ? t('counts.noBoards') : t('counts.boards', { n: index.totals.boards }),
                ].join(' · ')}
              </span>
              {/* buton, nu doar un text cu explicatia la trecerea cu mausul: pe telefon explicatia se deschide la atingere */}
              <button
                type="button"
                onClick={() => setCodeExplained((v) => !v)}
                aria-expanded={codeExplained}
                aria-controls="production-code-hint"
                className={cn('inline-flex shrink-0 items-center gap-1 rounded underline decoration-dotted underline-offset-2 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-walnut', stale && 'opacity-50')}
                title={t('fingerprintHint')}
                data-testid="production-fingerprint"
              >
                <Fingerprint className="h-3.5 w-3.5" aria-hidden />
                {t('fingerprint', { code: index.dto.fingerprint })}
              </button>
            </div>
          </div>
          <p id="production-code-hint" hidden={!codeExplained} className="shrink-0 border-b border-border bg-surface-2 px-3 py-1.5 text-meta" data-testid="production-code-hint">
            {t('fingerprintHint')}
          </p>

          {/* ecran scund: pe telefon fila are inaltimea ei si se deruleaza toata pagina; pe un ecran lat, trei coloane de 560 px */}
          <div role="tabpanel" id={PANEL_ID} aria-labelledby={`${PANEL_ID}-tab-${tab}`} className={cn('relative', !low ? 'min-h-0 flex-1' : narrow ? 'flex-none' : 'h-[560px] flex-none')}>
            <TabBody flow={low && narrow} active={tab === 'cabinets'} mounted>
              <CabinetsTab
                index={index}
                stale={stale}
                visuals={visuals}
                cabinet={cabinet}
                part={part && part.cabinetId === cabinet.id ? part : null}
                side={side}
                onSide={setSide}
                onCabinet={chooseCabinet}
                onPart={choosePart}
                highlight={highlight}
                onHighlight={setHighlight}
                onOpenDrilling={(id) => {
                  choosePart(id);
                  setDrillingDetail(true);
                  openTab('drilling');
                }}
                choices={
                  source === 'draft' ? (
                    !readOnly && <DrillingChoices cabinet={cabinet} draft={draft} edit={edit} stale={stale} />
                  ) : !readOnly && cabinet.doors.some((d) => d.hinge === 'LEFT' || d.hinge === 'RIGHT') ? (
                    <p className="shrink-0 border-t border-border px-3 py-1.5 text-meta text-muted-foreground" data-testid="production-choices-frozen">
                      {t('choices.frozen')}
                    </p>
                  ) : null
                }
                narrow={narrow}
                detail={cabinetDetail}
                onDetail={setCabinetDetail}
              />
            </TabBody>
            <TabBody flow={low && narrow} active={tab === 'drilling'} mounted={visited.has('drilling')}>
              <DrillingTab index={index} stale={stale} part={part} side={side} onSide={setSide} onPart={choosePart} highlight={highlight} onHighlight={setHighlight} onShow3d={showPart} narrow={narrow} detail={drillingDetail} onDetail={setDrillingDetail} />
            </TabBody>
            <TabBody flow={low && narrow} active={tab === 'cutting'} mounted={visited.has('cutting')}>
              <CuttingTab index={index} stale={stale} part={part} onPart={choosePart} onShow3d={showPart} onOpenFiles={() => openTab('files')} onOpenChecks={() => openTab('checks')} canEditRules={canEditRules} narrow={narrow} />
            </TabBody>
            <TabBody flow={low && narrow} active={tab === 'files'} mounted={visited.has('files')}>
              <FilesTab index={index} current={filesOff === null} why={filesOff} projectId={projectId} source={source} onSource={setSource} readOnly={readOnly} draftSaved={draftSaved} visuals={visuals} cabinetId={cabinet.id} onShow={showPlace} onOpenChecks={() => openTab('checks')} />
            </TabBody>
            <TabBody flow={low && narrow} active={tab === 'checks'} mounted={visited.has('checks')}>
              <ChecksTab index={index} onShow={showPlace} onDraft={() => setSource('draft')} />
            </TabBody>
          </div>
          <footer className="flex shrink-0 flex-wrap items-center gap-x-4 border-t border-border px-3 py-1 text-meta text-muted-foreground">
            <span data-testid="production-test-panel">{t('testPanel')}</span>
            <span className="ml-auto max-lg:hidden" data-testid="production-rules-source">
              {t(`rulesSource.${index.dto.rulesSource}`)}
            </span>
          </footer>
        </>
      )}
      <span className="sr-only" aria-live="polite">
        {index && !stale ? t('fingerprint', { code: index.dto.fingerprint }) : ''}
      </span>
    </section>
  );
}

// o fila deschisa o data ramane montata: `hidden` pastreaza derularea, filtrele si camera 3D
function TabBody({ active, mounted, flow, children }: { active: boolean; mounted: boolean; flow: boolean; children: ReactNode }) {
  if (!mounted) return null;
  return (
    <div className={flow ? undefined : 'absolute inset-0'} hidden={!active} data-active={active || undefined}>
      {children}
    </div>
  );
}

// erorile si avertizarile, la vedere in orice fila; apasarea deschide verificarile. Pe telefon doar semnele si numerele
// (cuvintele raman pentru cititorul de ecran): altfel din titlul proiectului nu mai ramane nimic
function HealthBadge({ index, onOpen }: { index: ProductionIndex; onOpen: () => void }) {
  const t = useTranslations('Quoting.production.badge');
  const { errors, warnings } = index.totals;
  const Icon = errors ? CircleX : warnings ? TriangleAlert : CircleCheck;
  const count = (Sign: typeof CircleX, n: number, color?: string) =>
    n > 0 && (
      <span className="inline-flex items-center gap-1 tabular-nums">
        <Sign className={cn('h-4 w-4', color)} />
        {n}
      </span>
    );
  return (
    <button
      type="button"
      onClick={onOpen}
      title={t('hint')}
      data-testid="production-health"
      data-errors={errors}
      data-warnings={warnings}
      className={cn(
        'inline-flex min-h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-3 text-xs font-medium transition-opacity max-sm:px-2.5 hover:opacity-80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-walnut',
        errors ? 'bg-crimson-soft text-crimson' : warnings ? 'bg-amber-soft text-foreground' : 'bg-sage-soft text-sage',
      )}
    >
      {errors || warnings ? (
        <span className="inline-flex items-center gap-2 sm:hidden" aria-hidden data-testid="production-health-short">
          {count(CircleX, errors)}
          {count(TriangleAlert, warnings, 'text-amber')}
        </span>
      ) : null}
      <Icon className={cn('h-4 w-4', (errors || warnings) && 'max-sm:hidden', !errors && warnings > 0 && 'text-amber')} aria-hidden />
      <span className={cn((errors || warnings) && 'max-sm:sr-only')} data-testid="production-health-text">
        {!errors && !warnings ? t('ok') : [errors ? t('errors', { n: errors }) : '', warnings ? t('warnings', { n: warnings }) : ''].filter(Boolean).join(' · ')}
      </span>
    </button>
  );
}

function ProductionSkeleton({ label }: { label: string }) {
  return (
    <LoadingRegion label={label} className="flex min-h-0 flex-1 flex-col gap-3 p-3">
      <div className="flex items-center gap-3">
        <Skeleton className="h-8 w-80 max-w-full" />
        <p className="text-ui text-muted-foreground" aria-hidden>
          {label}
        </p>
      </div>
      <div className="grid min-h-0 flex-1 grid-cols-1 gap-3 lg:grid-cols-[224px_minmax(0,1fr)_372px]">
        <Skeleton className="h-full max-lg:hidden" />
        <Skeleton className="h-full" />
        <Skeleton className="h-full max-lg:hidden" />
      </div>
    </LoadingRegion>
  );
}
