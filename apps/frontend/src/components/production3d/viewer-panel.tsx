'use client';

import { production } from '@marketplace/pricing';
import {
  Box as BoxIcon, Check, DoorClosed, DoorOpen, EllipsisVertical, Eye, Hammer, Hash, ImageDown, Layers, Maximize2, Minimize2, Palette, Ruler, ScanSearch, Scissors, SquareDashed, SwatchBook, X, type LucideIcon,
} from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { toast } from '@/components/ui/toaster';
import { useMediaQuery } from '@/components/ui/use-media-query';
import { saveBlob } from '@/lib/download';
import { cn } from '@/lib/utils';
import { stepViews } from './assembly-view';
import type { SceneLook } from './cabinet-scene';
import type { ViewPreset } from './camera';
import type { CabinetViewerProps } from './cabinet-viewer';
import { chip } from './chip';
import { legendFor, type GroupId, type LegendEntry } from './legend';
import { LegendIcon } from './legend-icon';
import type { ColorMode } from './materials';
import { StepBar } from './step-bar';
import { ViewerBoundary, ViewerFailed, ViewerMessage } from './viewer-boundary';
import ViewerCanvas, { type HoverInfo, type SectionState, type ViewerApi, type ViewState } from './viewer-canvas';
import { usePartName } from './part-name';
import { buildViewerModel, type ViewerModel } from './viewer-model';
import './production3d.css';

/* Productie — vizualizatorul: bara de sus, scena, legenda si bara de jos. Marimea o hotaraste latimea cutiei, nu a
   ecranului: aceeasi componenta sta si langa lista de piese, si pe telefon (butoanele rare trec in „Mai mult”). */

const MODES: { id: ColorMode; Icon: LucideIcon }[] = [{ id: 'MATERIAL', Icon: SwatchBook }, { id: 'MACHINING', Icon: ScanSearch }, { id: 'PARTS', Icon: Palette }];
const VIEWS: ViewPreset[] = ['front', 'corner', 'back', 'inside'];
/* sub 600 px: butoane mari si meniul „Mai mult”; peste 960 px legenda are loc langa corp, altfel sta sub scena */
const COMPACT = 600;
const WIDE = 960;
const NOTHING: ReadonlySet<GroupId> = new Set();

type LegendPlace = 'over' | 'below' | 'strip';
function Legend({ entries, hidden, onToggle, onAll, place }: { entries: LegendEntry[]; hidden: ReadonlySet<GroupId>; onToggle: (id: GroupId) => void; onAll: () => void; place: LegendPlace }) {
  const t = useTranslations('Production3d.legend');
  const indicative = entries.some((e) => e.indicative > 0), over = place === 'over', strip = place === 'strip';
  return (
    <section aria-label={t('title')} data-testid="production3d-legend"
      className={!over ? 'border-t border-border bg-surface px-2 py-1.5' : 'absolute bottom-3 left-3 max-h-[calc(100%-1.5rem)] w-64 overflow-y-auto rounded-lg border border-border bg-surface/95 p-2 shadow-sm'}>
      {over && (
        <div className="mb-1 flex min-h-7 items-center justify-between gap-2 px-1">
          <h3 className="text-xs font-semibold">{t('title')}</h3>
          {hidden.size > 0 && <button type="button" className="rounded text-meta font-medium text-walnut underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-walnut" onClick={onAll}>{t('all')}</button>}
        </div>
      )}
      <ul className={strip ? 'flex gap-1.5 overflow-x-auto pb-1' : over ? 'space-y-0.5' : 'flex flex-wrap gap-1'}>
        {entries.map((e) => {
          const on = !hidden.has(e.id);
          const counts = [e.bores ? t('bores', { count: e.bores }) : null, e.pieces ? t('pieces', { count: e.pieces }) : null].filter(Boolean).join(' · ');
          return (
            <li key={e.id} className={strip ? 'shrink-0' : undefined}>
              <button type="button" aria-pressed={on} onClick={() => onToggle(e.id)} title={t(on ? 'hide' : 'show')} data-testid={`production3d-legend-${e.id}`}
                className={cn('flex w-full items-center gap-2 rounded-md px-1.5 text-left transition-colors hover:bg-walnut-soft focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-walnut',
                  strip ? 'min-h-11 border border-border-2 pr-3' : over ? 'min-h-9 py-1' : 'min-h-9 border border-border-2 pr-2.5 pointer-coarse:min-h-11', !on && 'opacity-50')}>
                <LegendIcon group={e.id} color={e.color} />
                <span className="min-w-0">
                  <span className={cn('block text-xs font-medium leading-tight', !on && 'line-through')}>{t(`groups.${e.id}`)}</span>
                  <span className="block text-meta leading-tight text-muted-foreground">{counts}{e.indicative > 0 && <> · <span className="italic">{t('indicative')}</span></>}</span>
                </span>
              </button>
            </li>
          );
        })}
      </ul>
      {indicative && !strip && <p className={cn('px-1 text-meta leading-snug text-muted-foreground', over ? 'mt-1.5 border-t border-border pt-1.5' : 'pt-1')}>{t('indicativeNote')}</p>}
    </section>
  );
}

function MenuToggle({ on, onSelect, children, disabled }: { on: boolean; onSelect: () => void; children: ReactNode; disabled?: boolean }) {
  return (
    <DropdownMenuItem role="menuitemcheckbox" aria-checked={on} disabled={disabled} className="min-h-11" onSelect={onSelect}>
      <span className="grid h-4 w-4 place-items-center">{on && <Check aria-hidden />}</span>{children}
    </DropdownMenuItem>
  );
}

export type ViewerPanelProps = CabinetViewerProps;

export default function ViewerPanel(props: ViewerPanelProps) {
  const t = useTranslations('Production3d');
  const viewer = useMemo(() => buildViewerModel(props.model, props.cabinetId), [props.model, props.cabinetId]);
  if (!viewer) return <ViewerMessage title={t('missing')} />;
  if (!viewer.boards.length) return <ViewerMessage title={t('empty')} />;
  return <CabinetPanel {...props} viewer={viewer} />;
}

/* ce tine de un singur corp: la alt corp o ia de la inceput. Modul de culoare, cotele si numerele raman (cine verifica gaurile
   corp cu corp nu le aprinde de fiecare data), iar scena nu se reporneste */
interface OwnState { id: string; explode: number; open: Record<string, number>; section: SectionState | null; isolate: boolean; /** pasul montajului; null = oprit */ step: number | null; view: ViewState }
const freshState = (id: string): OwnState => ({ id, explode: 0, open: {}, section: null, isolate: false, step: null, view: { preset: 'corner', nonce: 0 } });

function CabinetPanel({ viewer, model, visuals, selectedPartId, onSelectPart, highlight = null, onApi }: ViewerPanelProps & { viewer: ViewerModel }) {
  const t = useTranslations('Production3d'), locale = useLocale(), partName = usePartName();
  const reducedMotion = useMediaQuery('(prefers-reduced-motion: reduce)');
  const stepsButton = useRef<HTMLButtonElement>(null);
  const root = useRef<HTMLDivElement>(null), layer = useRef<HTMLDivElement>(null), api = useRef<ViewerApi | null>(null);
  const [size, setSize] = useState<'compact' | 'medium' | 'wide'>('wide');
  const [mode, setMode] = useState<ColorMode>('MATERIAL');
  const cabinetId = viewer.cabinet.id;
  const [state, setState] = useState<OwnState>(() => freshState(cabinetId));
  const own = useMemo(() => (state.id === cabinetId ? state : freshState(cabinetId)), [state, cabinetId]);
  const patch = useCallback((change: (s: OwnState) => Partial<OwnState>) => setState((s) => { const now = s.id === cabinetId ? s : freshState(cabinetId); return { ...now, ...change(now) }; }), [cabinetId]);
  const { explode, open: openSet, section, isolate, view } = own;
  const [dimensions, setDimensions] = useState(false);
  const [numbers, setNumbers] = useState(false);
  const [hidden, setHidden] = useState<ReadonlySet<GroupId>>(NOTHING);
  const [hover, setHover] = useState<HoverInfo | null>(null);
  const [full, setFull] = useState<'no' | 'native' | 'page'>('no');
  const [saving, setSaving] = useState(false);
  /* browserul poate lua contextul grafic (placa resetata, telefonul trecut in alta aplicatie). Il da inapoi gol: scena se face din nou */
  const [stage, setStage] = useState({ run: 0, lost: false });
  const restart = useCallback(() => setStage((s) => ({ run: s.run + 1, lost: false })), []);
  const onContext = useCallback((alive: boolean) => { if (alive) restart(); else setStage((s) => ({ ...s, lost: true })); }, [restart]);

  const compact = size === 'compact';
  const selected = selectedPartId && viewer.partById.has(selectedPartId) ? selectedPartId : null;
  /* montajul pas cu pas: usile, desfacerea, sectiunea, cotele si izolarea se opresc cat tine, dar starea lor ramane; la iesire
     corpul e cum era */
  const stepping = own.step !== null;
  const views = useMemo(() => (stepping ? stepViews(viewer, production.assemblySteps(model, cabinetId)) : null), [stepping, viewer, model, cabinetId]);
  const stepIndex = Math.min(own.step ?? 0, Math.max(0, (views?.length ?? 1) - 1));
  const steps = useMemo(() => (views?.length ? { views, index: stepIndex } : null), [views, stepIndex]);
  const closed = useMemo(() => viewer.motions.map(() => 0), [viewer]);
  const alone = isolate && !!selected && !steps;
  const legend = useMemo(() => legendFor(viewer), [viewer]);
  const open = useMemo(() => viewer.motions.map((m) => openSet[m.key] ?? 0), [viewer, openSet]);
  const anyOpen = open.some((x) => x > 0);
  const look = useMemo<SceneLook>(() => ({ mode, visuals, selectedPartId: selected, hoveredPartId: hover?.partId ?? null, isolate: alone, hidden }), [mode, visuals, selected, hover?.partId, alone, hidden]);
  const formatMm = useMemo(() => { const f = new Intl.NumberFormat(locale, { maximumFractionDigits: 1, useGrouping: false }); return (v: number) => f.format(v); }, [locale]);

  useEffect(() => {
    const el = root.current;
    if (!el) return;
    const measure = () => { const w = el.clientWidth; if (w > 0) setSize(w < COMPACT ? 'compact' : w < WIDE ? 'medium' : 'wide'); };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const allOpen = () => Object.fromEntries(viewer.motions.map((m) => [m.key, m.share]));
  const goTo = (preset: ViewPreset) => patch((s) => ({ view: { preset, nonce: s.view.nonce + 1 }, ...(preset === 'inside' && s.step === null ? { open: allOpen() } : {}) }));
  const reframe = useCallback(() => patch((s) => ({ view: { ...s.view, nonce: s.view.nonce + 1 } })), [patch]);
  const toggleAll = () => patch(() => ({ open: anyOpen ? {} : allOpen() }));
  const toggleMotion = useCallback((index: number) => { const m = viewer.motions[index]; if (m) patch((s) => ({ open: { ...s.open, [m.key]: (s.open[m.key] ?? 0) > 0 ? 0 : 1 } })); }, [viewer, patch]);
  const nothing = useCallback(() => undefined, []);
  const toggleSteps = () => patch((s) => ({ step: s.step === null ? 0 : null }));
  const closeSteps = () => { patch(() => ({ step: null })); stepsButton.current?.focus({ preventScroll: true }); };
  const toggleIsolate = () => patch((s) => ({ isolate: !s.isolate }));
  const toggleGroup = (id: GroupId) => setHidden((s) => { const next = new Set(s); if (!next.delete(id)) next.add(id); return next; });
  const toggleSection = () => patch((s) => ({ section: s.section ? null : { axis: 'X', at: 0.5 } }));

  /* ecranul complet: al browserului pe ecran mare; pe telefon (fara el, sau cu meniuri in afara cutiei) peste toata pagina */
  const toggleFull = async () => {
    if (full === 'native') { await document.exitFullscreen?.().catch(() => undefined); return; }
    if (full === 'page') { setFull('no'); return; }
    if (!compact && root.current?.requestFullscreen) {
      try { await root.current.requestFullscreen(); return; } catch { /* refuzat: varianta din pagina */ }
    }
    setFull('page');
  };
  useEffect(() => {
    const onChange = () => setFull((f) => (document.fullscreenElement === root.current && root.current ? 'native' : f === 'native' ? 'no' : f));
    document.addEventListener('fullscreenchange', onChange);
    return () => document.removeEventListener('fullscreenchange', onChange);
  }, []);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey) return;
      const at = e.target instanceof HTMLElement ? e.target : null;
      if (full === 'page' && e.key === 'Escape') { e.preventDefault(); setFull('no'); return; }
      if (at && (at.isContentEditable || /^(TEXTAREA|SELECT)$/.test(at.tagName) || (at instanceof HTMLInputElement && at.type !== 'range'))) return;
      if (at?.closest('[role="dialog"], [role="menu"]')) return;
      if (e.key === 'r' || e.key === 'R') { e.preventDefault(); reframe(); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [full, reframe]);

  const save = async () => {
    setSaving(true);
    try {
      const blob = stage.lost ? null : await api.current?.snapshot();
      if (!blob) throw new Error('snapshot');
      saveBlob(blob, `${viewer.cabinet.no}-3d.png`);
    } catch { toast.error(t('saveFailed')); } finally { setSaving(false); }
  };
  const onReady = useCallback((a: ViewerApi) => { api.current = a; onApi?.(a); }, [onApi]);

  const part = hover ? viewer.partById.get(hover.partId) : null;
  const OpenIcon = anyOpen ? DoorClosed : DoorOpen, FullIcon = full === 'no' ? Maximize2 : Minimize2;
  const fullLabel = t(full === 'no' ? 'fullscreen' : 'exitFullscreen');
  const tool = (Icon: LucideIcon, label: string, onClick: () => void, o: { pressed?: boolean; disabled?: boolean; title?: string; id: string; text?: boolean }) => (
    <button type="button" className={chip(!!o.pressed, compact)} onClick={onClick} aria-pressed={o.pressed} disabled={o.disabled} title={o.title ?? label} aria-label={label} data-testid={`production3d-${o.id}`}>
      <Icon aria-hidden />{o.text && <span>{label}</span>}
    </button>
  );

  const stepsTool = (
    <button ref={stepsButton} type="button" className={chip(!!steps, compact)} onClick={toggleSteps} aria-pressed={!!steps} aria-label={t('steps.toggle')} title={t('steps.hint')} data-testid="production3d-steps">
      <Hammer aria-hidden />{!compact && <span>{t('steps.toggle')}</span>}
    </button>
  );

  return (
    <div ref={root} data-testid="production3d" data-compact={compact || undefined} data-full={full === 'no' ? undefined : full}
      className={cn('flex h-full min-h-0 w-full flex-col overflow-hidden bg-surface', full === 'page' && 'fixed inset-0 z-[70] h-dvh', full === 'native' && 'h-screen')}>
      {/* bara de sus */}
      <div className={cn('flex flex-wrap items-center gap-y-1.5 border-b border-border px-2 py-1.5', compact ? 'gap-x-1.5' : 'gap-x-3')} role="toolbar" aria-label={t('tools')}>
        <div role="group" aria-label={t('mode.label')} className={cn('flex gap-1', compact && 'min-w-0 flex-1')}>
          {MODES.map(({ id, Icon }) => (
            <button key={id} type="button" className={cn(chip(mode === id, compact), compact && 'min-w-0 flex-auto px-1.5')} aria-pressed={mode === id} onClick={() => setMode(id)} data-testid={`production3d-mode-${id}`}>
              {!compact && <Icon aria-hidden />}<span className="truncate">{t(`mode.${id}`)}</span>
            </button>
          ))}
        </div>
        {!compact && (
          <>
            <div role="group" aria-label={t('views.label')} className="flex gap-1">
              {VIEWS.map((v) => <button key={v} type="button" className={chip(false, compact)} onClick={() => goTo(v)} data-testid={`production3d-view-${v}`}>{t(`views.${v}`)}</button>)}
              {tool(SquareDashed, t('reframe'), reframe, { id: 'reframe', title: t('reframeHint') })}
            </div>
            <div className="flex gap-1">
              {stepsTool}
              {tool(Scissors, t('section.toggle'), toggleSection, { id: 'section', pressed: !!section && !steps, disabled: !!steps, text: true })}
              {tool(Ruler, t('dimensions'), () => setDimensions((x) => !x), { id: 'dimensions', pressed: dimensions && !steps, disabled: !!steps, text: true })}
              {tool(Hash, t('numbers'), () => setNumbers((x) => !x), { id: 'numbers', pressed: numbers, text: true })}
              {tool(Eye, t('isolate'), toggleIsolate, { id: 'isolate', pressed: alone, disabled: !selected || !!steps, text: true, title: selected ? t('isolate') : t('isolateHint') })}
            </div>
            <div className="ml-auto flex gap-1">
              {tool(ImageDown, t('save'), () => void save(), { id: 'save', disabled: saving })}
              {tool(FullIcon, fullLabel, () => void toggleFull(), { id: 'fullscreen' })}
            </div>
          </>
        )}
        {compact && (
          <div className="flex gap-1">
          {stepsTool}
          <DropdownMenu>
            <DropdownMenuTrigger className={chip(false, true)} aria-label={t('more')} data-testid="production3d-more"><EllipsisVertical aria-hidden /></DropdownMenuTrigger>
            <DropdownMenuContent className="z-[80] max-h-[70dvh] overflow-y-auto">
              <DropdownMenuLabel className="text-xs text-muted-foreground">{t('views.label')}</DropdownMenuLabel>
              {VIEWS.map((v) => <DropdownMenuItem key={v} className="min-h-11" onSelect={() => goTo(v)}><BoxIcon aria-hidden />{t(`views.${v}`)}</DropdownMenuItem>)}
              <DropdownMenuItem className="min-h-11" onSelect={reframe}><SquareDashed aria-hidden />{t('reframe')}</DropdownMenuItem>
              <DropdownMenuSeparator />
              <MenuToggle on={!!section && !steps} disabled={!!steps} onSelect={toggleSection}>{t('section.toggle')}</MenuToggle>
              <MenuToggle on={dimensions && !steps} disabled={!!steps} onSelect={() => setDimensions((x) => !x)}>{t('dimensions')}</MenuToggle>
              <MenuToggle on={numbers} onSelect={() => setNumbers((x) => !x)}>{t('numbers')}</MenuToggle>
              <MenuToggle on={alone} disabled={!selected || !!steps} onSelect={toggleIsolate}>{t('isolate')}</MenuToggle>
              <DropdownMenuSeparator />
              <DropdownMenuItem className="min-h-11" onSelect={() => void save()}><ImageDown aria-hidden />{t('save')}</DropdownMenuItem>
              <DropdownMenuItem className="min-h-11" onSelect={() => void toggleFull()}><FullIcon aria-hidden />{fullLabel}</DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
          </div>
        )}
      </div>

      {/* scena */}
      <div className="production3d-stage relative min-h-0 flex-1">
        <ViewerBoundary resetKey={cabinetId}>
        <div className="absolute inset-0" role="img" aria-label={t('canvas', { no: viewer.cabinet.no, w: formatMm(viewer.cabinet.W), h: formatMm(viewer.cabinet.H + viewer.cabinet.plinth), d: formatMm(viewer.cabinet.D) })}>
          <ViewerCanvas key={stage.run} viewer={viewer} look={look} explode={steps ? 0 : explode} open={steps ? closed : open} highlight={highlight} section={steps ? null : section} steps={steps} view={view} showNumbers={numbers} showDimensions={dimensions && !steps} reducedMotion={reducedMotion}
            labels={layer} formatMm={formatMm} onSelect={onSelectPart} onToggleMotion={steps ? nothing : toggleMotion} onHover={setHover} onReady={onReady} onContext={onContext} />
        </div>
        </ViewerBoundary>
        <div ref={layer} className="production3d-labels pointer-events-none absolute inset-0 overflow-hidden" aria-hidden />
        {stage.lost && <ViewerFailed onRetry={restart} />}
        {part && hover && (
          <div className="pointer-events-none absolute z-10 max-w-60 rounded-md bg-foreground/90 px-2 py-1 text-xs text-background shadow" style={{ left: Math.max(4, hover.x + 14), top: Math.max(4, hover.y + 14) }} data-testid="production3d-tooltip">
            <p className="font-medium">{part.id} · {partName(part)}</p>
            <p className="tabular-nums opacity-80">{t('size', { length: formatMm(part.length), width: formatMm(part.width), thickness: formatMm(part.thickness) })}</p>
          </div>
        )}
        {mode === 'MACHINING' && size === 'wide' && legend.length > 0 && <Legend entries={legend} hidden={hidden} onToggle={toggleGroup} onAll={() => setHidden(NOTHING)} place="over" />}
      </div>

      {mode === 'MACHINING' && size !== 'wide' && legend.length > 0 && <Legend entries={legend} hidden={hidden} onToggle={toggleGroup} onAll={() => setHidden(NOTHING)} place={compact ? 'strip' : 'below'} />}
      {section && !steps && (
        <div className="flex flex-wrap items-center gap-2 border-t border-border bg-surface px-2 py-1.5" data-testid="production3d-section-bar">
          <div role="group" aria-label={t('section.axis')} className="flex gap-1">
            {(['X', 'Z'] as const).map((axis) => <button key={axis} type="button" className={chip(section.axis === axis, compact)} aria-pressed={section.axis === axis} onClick={() => patch(() => ({ section: { axis, at: 0.5 } }))}>{t(`section.${axis}`)}</button>)}
          </div>
          <input type="range" min={0} max={100} step={0.5} value={section.at * 100} onChange={(e) => { const at = Number(e.currentTarget.value) / 100; patch((s) => ({ section: s.section && { ...s.section, at } })); }} aria-label={t('section.position')} className="min-w-20 flex-1" />
          <button type="button" className={chip(false, compact)} onClick={() => patch(() => ({ section: null }))} aria-label={t('section.close')} title={t('section.close')}><X aria-hidden /></button>
        </div>
      )}

      {/* bara de jos: deschiderea si desfacerea sunt mereu la vedere; la montaj, in locul lor sta pasul */}
      {steps ? <StepBar no={viewer.cabinet.no} views={steps.views} index={steps.index} compact={compact} onGo={(step) => patch(() => ({ step }))} onClose={closeSteps} /> : (
      <div className="flex items-center gap-3 border-t border-border px-2 py-1.5">
        {viewer.motions.length > 0 && (
          <button type="button" className={cn(chip(anyOpen, compact), 'shrink-0')} aria-pressed={anyOpen} onClick={toggleAll} title={t('openHint')} data-testid="production3d-open"><OpenIcon aria-hidden /><span>{t(anyOpen ? 'closeAll' : 'openAll')}</span></button>
        )}
        <label className="flex min-h-9 min-w-0 flex-1 items-center gap-2 text-xs">
          <Layers className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
          <span className={cn('shrink-0 font-medium', compact && 'sr-only')}>{t('explode')}</span>
          <input type="range" min={0} max={100} step={1} value={Math.round(explode * 100)} onChange={(e) => { const value = Number(e.currentTarget.value) / 100; patch(() => ({ explode: value })); }} className="min-w-0 flex-1" aria-valuetext={t('percent', { value: Math.round(explode * 100) })} data-testid="production3d-explode" />
          <span className="w-11 shrink-0 text-right tabular-nums text-muted-foreground">{t('percent', { value: Math.round(explode * 100) })}</span>
        </label>
      </div>
      )}
    </div>
  );
}
