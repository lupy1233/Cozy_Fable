'use client';

import { production } from '@marketplace/pricing';
import {
  Box as BoxIcon, Check, ChevronDown, DoorClosed, DoorOpen, EllipsisVertical, Eye, Hammer, Hash, ImageDown, Maximize2, Minimize2, Ruler, Scissors, SquareDashed, X, type LucideIcon,
} from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react';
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
import { underBox } from './drawer-sides';
import { legendFor, type GroupId, type LegendEntry } from './legend';
import { LegendIcon } from './legend-icon';
import type { ColorMode } from './materials';
import { StepBar } from './step-bar';
import { useFullBox } from './use-full-box';
import { ViewerBoundary, ViewerFailed, ViewerMessage } from './viewer-boundary';
import ViewerCanvas, { type HoverInfo, type SectionState, type ViewerApi, type ViewState } from './viewer-canvas';
import { usePartName } from './part-name';
import { buildViewerModel, type ViewerModel } from './viewer-model';
import { probeWebGl } from './webgl';
import './production3d.css';
import './range.css';

/* Productie — vizualizatorul: bara de sus, scena, legenda si bara de jos. Marimea o hotaraste latimea cutiei, nu a
   ecranului: aceeasi componenta sta si langa lista de piese, si pe telefon. */

const MODES: ColorMode[] = ['MATERIAL', 'MACHINING', 'PARTS'];
const VIEWS: ViewPreset[] = ['front', 'corner', 'back', 'inside'];
/* sub 600 px: butoane mari si un singur meniu; pana la 960 px: un rand, cu vederile si uneltele rare in doua meniuri; mai lat: toate la
   vedere, tot pe un rand (cat nu incap cu text, uneltele raman cu semnul lor, din production3d.css) */
const COMPACT = 600;
const WIDE = 960;
const NOTHING: ReadonlySet<GroupId> = new Set();
/* „Arata singur”: cat sta un pas pe ecran, mai mult cand sunt mai multe placi de pus */
const stepTime = (boards: number) => Math.min(4000, 1200 + 250 * boards);

/** `onClose` = legenda se poate strange (cand nu are loc mereu langa corp); `own` = corp facut dupa regulile firmei, cu numele ei; `under` =
    sertarele lui stau pe glisiere ascunse */
function Legend({ entries, own, under, hidden, onToggle, onAll, onClose }: { entries: LegendEntry[]; own: boolean; under: boolean; hidden: ReadonlySet<GroupId>; onToggle: (id: GroupId) => void; onAll: () => void; onClose?: () => void }) {
  const t = useTranslations('Production3d.legend');
  return (
    <section aria-label={t('title')} data-testid="production3d-legend" className="p3-legend">
      <header>
        <h3>{t('title')}</h3>
        <span>
          {hidden.size > 0 && <button type="button" onClick={onAll}>{t('all')}</button>}
          {onClose && <button type="button" onClick={onClose} aria-label={t('close')} title={t('close')} data-testid="production3d-legend-close"><X aria-hidden /></button>}
        </span>
      </header>
      <ul>
        {entries.map((e) => {
          const on = !hidden.has(e.id);
          const counts = [e.bores ? t('bores', { count: e.bores }) : null, e.pieces ? t('pieces', { count: e.pieces }) : null].filter(Boolean).join(' · ');
          return (
            <li key={e.id}>
              <button type="button" aria-pressed={on} onClick={() => onToggle(e.id)} title={t(on ? 'hide' : 'show')} data-testid={`production3d-legend-${e.id}`}>
                <LegendIcon group={e.id} color={e.color} />
                <span>
                  <b>{own && e.id === 'CONFIRMAT' ? t('own.CONFIRMAT') : under && e.id === 'RUNNER' ? t('own.RUNNER') : t(`groups.${e.id}`)}</b>
                  <small>{counts}{e.indicative > 0 && <> · <i>{t('indicative')}</i></>}</small>
                </span>
              </button>
            </li>
          );
        })}
      </ul>
      {entries.some((e) => e.indicative > 0) && <p>{t('indicativeNote')}</p>}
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
interface OwnState { id: string; explode: number; open: Record<string, number>; section: SectionState | null; isolate: boolean; /** pasul montajului; null = oprit */ step: number | null; /** pasii merg singuri */ playing: boolean; view: ViewState }
const freshState = (id: string): OwnState => ({ id, explode: 0, open: {}, section: null, isolate: false, step: null, playing: false, view: { preset: 'corner', nonce: 0 } });

function CabinetPanel({ viewer, model, rules, construction, visuals, selectedPartId, onSelectPart, highlight = null, startStep = null, onStepsClose, stepMemory, onApi }: ViewerPanelProps & { viewer: ViewerModel }) {
  const t = useTranslations('Production3d'), locale = useLocale(), partName = usePartName();
  const reducedMotion = useMediaQuery('(prefers-reduced-motion: reduce)');
  const stepsButton = useRef<HTMLButtonElement>(null);
  const root = useRef<HTMLDivElement>(null), layer = useRef<HTMLDivElement>(null), api = useRef<ViewerApi | null>(null);
  const [size, setSize] = useState<'compact' | 'medium' | 'wide'>('wide');
  const [mode, setMode] = useState<ColorMode>('MATERIAL');
  const cabinetId = viewer.cabinet.id;
  const [resumed] = useState(() => (stepMemory?.current?.cabinetId === cabinetId ? stepMemory.current.n : null));
  const [state, setState] = useState<OwnState>(() => ({ ...freshState(cabinetId), step: resumed }));
  const own = useMemo(() => (state.id === cabinetId ? state : freshState(cabinetId)), [state, cabinetId]);
  const patch = useCallback((change: (s: OwnState) => Partial<OwnState>) => setState((s) => { const now = s.id === cabinetId ? s : freshState(cabinetId); return { ...now, ...change(now) }; }), [cabinetId]);
  const { explode, open: openSet, section, isolate, view, playing } = own;
  const [dimensions, setDimensions] = useState(false);
  const [numbers, setNumbers] = useState(false);
  const [hidden, setHidden] = useState<ReadonlySet<GroupId>>(NOTHING);
  /* null = cum incape: langa corp cand e loc, stransa intr-un buton pe telefon */
  const [legendOpen, setLegendOpen] = useState<boolean | null>(null);
  const [hover, setHover] = useState<HoverInfo | null>(null);
  const [saving, setSaving] = useState(false);
  /* browserul poate lua contextul grafic (placa resetata, telefonul trecut in alta aplicatie). Il da inapoi gol: scena se face din nou */
  const [stage, setStage] = useState({ run: 0, lost: false });
  const restart = useCallback(() => setStage((s) => ({ run: s.run + 1, lost: false })), []);
  const onContext = useCallback((alive: boolean) => { if (alive) restart(); else setStage((s) => ({ ...s, lost: true })); }, [restart]);

  const compact = size === 'compact';
  /* vederile si uneltele stau in meniuri care se deschid in afara cutiei, deci in ecranul complet al browserului nu s-ar vedea:
     pe telefon si pe tableta tinuta in picioare vederea se intinde in pagina (iPhone-ul nici nu are ecranul complet). Pe un
     laptop cutia se lateste odata cu ecranul, iar butoanele ies din meniuri */
  const narrow = useMediaQuery(`(max-width: ${WIDE - 0.02}px)`);
  const { full, toggle: toggleFull, leave: leaveFull } = useFullBox(root, compact || narrow);
  const selected = selectedPartId && viewer.partById.has(selectedPartId) ? selectedPartId : null;
  /* montajul pas cu pas: usile, desfacerea, sectiunea, cotele si izolarea se opresc cat tine, dar starea lor ramane; la iesire
     corpul e cum era */
  const stepping = own.step !== null;
  const views = useMemo(() => (stepping ? stepViews(viewer, production.assemblySteps(model, cabinetId, rules, construction)) : null), [stepping, viewer, model, rules, construction, cabinetId]);
  const stepIndex = Math.min(own.step ?? 0, Math.max(0, (views?.length ?? 1) - 1));
  const steps = useMemo(() => (views?.length ? { views, index: stepIndex } : null), [views, stepIndex]);
  const closed = useMemo(() => viewer.motions.map(() => 0), [viewer]);
  const alone = isolate && !!selected && !steps;
  const legend = useMemo(() => legendFor(viewer), [viewer]);
  /* placile facute dupa regulile de constructie ale firmei isi stiu felul din lista ei */
  const made = useMemo(() => viewer.parts.some((p) => p.codeKey !== undefined), [viewer]), under = useMemo(() => viewer.hardware.some((h) => underBox(h, viewer.boards) !== null), [viewer]);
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
  const toggleIsolate = () => patch((s) => ({ isolate: !s.isolate }));
  const toggleGroup = (id: GroupId) => setHidden((s) => { const next = new Set(s); if (!next.delete(id)) next.add(id); return next; });
  const toggleSection = () => patch((s) => ({ section: s.section ? null : { axis: 'X', at: 0.5 } }));

  /* montajul */
  const closeSteps = useCallback(() => {
    patch(() => ({ step: null, playing: false }));
    if (onStepsClose) onStepsClose(); else stepsButton.current?.focus({ preventScroll: true });
  }, [patch, onStepsClose]);
  const toggleSteps = () => { if (stepping) closeSteps(); else patch(() => ({ step: 0, playing: false })); };
  /* pornit din alta pagina: o data la fiecare corp, ca omul sa il poata inchide si aici */
  const startedFor = useRef<string | null>(resumed === null ? null : cabinetId);
  useEffect(() => {
    if (startStep === null) { startedFor.current = null; return; }
    if (startedFor.current === cabinetId) return;
    startedFor.current = cabinetId;
    patch(() => ({ step: startStep, playing: false }));
  }, [startStep, cabinetId, patch]);
  useEffect(() => { if (stepMemory) stepMemory.current = stepping ? { cabinetId, n: stepIndex } : null; }, [stepMemory, stepping, cabinetId, stepIndex]);
  const play = () => patch((s) => (s.playing ? { playing: false } : { playing: true, ...(steps && steps.index >= steps.views.length - 1 ? { step: 0 } : {}) }));
  useEffect(() => {
    if (!playing || !steps) return;
    const last = steps.index >= steps.views.length - 1;
    const timer = setTimeout(() => {
      const unseen = document.hidden || !!root.current?.closest('[hidden]');
      patch(() => (last || unseen ? { playing: false } : { step: steps.index + 1 }));
    }, last ? 0 : stepTime(steps.views[steps.index].boards));
    return () => clearTimeout(timer);
  }, [playing, steps, patch]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey) return;
      const at = e.target instanceof HTMLElement ? e.target : null;
      if (full === 'page' && e.key === 'Escape') { e.preventDefault(); leaveFull(); return; }
      if (at && (at.isContentEditable || /^(TEXTAREA|SELECT)$/.test(at.tagName) || (at instanceof HTMLInputElement && at.type !== 'range'))) return;
      if (at?.closest('[role="dialog"], [role="menu"]')) return;
      /* Escape inchide pe rand: intai montajul sau sectiunea, abia apoi pagina din jur. Cand corpul nu se vede (alta fila, o fisa peste el), nu e a lui */
      if (e.key === 'Escape' && (stepping || section) && !root.current?.closest('[hidden], [data-covered], [data-finder]')) { e.preventDefault(); if (stepping) closeSteps(); else patch(() => ({ section: null })); return; }
      if (e.key === 'r' || e.key === 'R') { e.preventDefault(); reframe(); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [full, leaveFull, reframe, stepping, section, closeSteps, patch]);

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
    <button key={o.id} type="button" className={chip(!!o.pressed, compact)} onClick={onClick} aria-pressed={o.pressed} disabled={o.disabled} title={o.title ?? label} aria-label={label} data-testid={`production3d-${o.id}`}>
      <Icon aria-hidden />{o.text && <span>{label}</span>}
    </button>
  );
  /* uneltele care se aprind si se sting: butoane pe ecran lat, altfel randuri in „Mai mult” */
  const toggles: { id: string; Icon: LucideIcon; label: string; on: boolean; off: boolean; run: () => void; title?: string }[] = [
    { id: 'section', Icon: Scissors, label: t('section.toggle'), on: !!section && !steps, off: !!steps, run: toggleSection },
    { id: 'dimensions', Icon: Ruler, label: t('dimensions'), on: dimensions && !steps, off: !!steps, run: () => setDimensions((x) => !x) },
    { id: 'numbers', Icon: Hash, label: t('numbers'), on: numbers, off: false, run: () => setNumbers((x) => !x) },
    { id: 'isolate', Icon: Eye, label: t('isolate'), on: alone, off: !selected || !!steps, run: toggleIsolate, title: selected ? t('isolate') : t('isolateHint') },
  ];
  const stepsTool = (
    <button ref={stepsButton} type="button" className={chip(!!steps, compact)} onClick={toggleSteps} aria-pressed={!!steps} aria-label={t('steps.toggle')} title={t('steps.hint')} data-testid="production3d-steps">
      <Hammer aria-hidden />{!compact && <span>{t('steps.toggle')}</span>}
    </button>
  );
  /* ce e pornit se vede si peste imagine, unde uneltele stau in meniu. Cotele si numerele se vad singure, iar butoanele lor ar sta peste ele */
  const pills = toggles.filter((x) => x.on && x.id === 'isolate');
  const fullTool = tool(FullIcon, fullLabel, () => void toggleFull(), { id: 'fullscreen' });
  const viewItems = (
    <>
      {VIEWS.map((v) => <DropdownMenuItem key={v} className="min-h-11" onSelect={() => goTo(v)}><BoxIcon aria-hidden />{t(`views.${v}`)}</DropdownMenuItem>)}
      <DropdownMenuItem className="min-h-11" onSelect={reframe}><SquareDashed aria-hidden />{t('reframe')}</DropdownMenuItem>
    </>
  );
  const more = (
    <DropdownMenu>
      <DropdownMenuTrigger className={chip(false, compact)} aria-label={t('more')} title={t('more')} data-testid="production3d-more"><EllipsisVertical aria-hidden /></DropdownMenuTrigger>
      <DropdownMenuContent className="z-[80] max-h-[70dvh] overflow-y-auto">
        {compact && <><DropdownMenuLabel className="text-xs text-muted-foreground">{t('views.label')}</DropdownMenuLabel>{viewItems}<DropdownMenuSeparator /></>}
        {toggles.map((x) => <MenuToggle key={x.id} on={x.on} disabled={x.off} onSelect={x.run}>{x.label}</MenuToggle>)}
        <DropdownMenuSeparator />
        <DropdownMenuItem className="min-h-11" onSelect={() => void save()}><ImageDown aria-hidden />{t('save')}</DropdownMenuItem>
        {compact && <DropdownMenuItem className="min-h-11" onSelect={() => void toggleFull()}><FullIcon aria-hidden />{fullLabel}</DropdownMenuItem>}
      </DropdownMenuContent>
    </DropdownMenu>
  );

  const showLegend = mode === 'MACHINING' && legend.length > 0, folds = size !== 'wide';
  const legendShown = showLegend && (!folds || (legendOpen ?? !compact));
  const foldLegend = (to: boolean) => {
    setLegendOpen(to);
    requestAnimationFrame(() => root.current?.querySelector<HTMLElement>(`[data-testid="production3d-legend-${to ? 'close' : 'open'}"]`)?.focus({ preventScroll: true }));
  };
  const percent = Math.round(explode * 100);

  return (
    <div ref={root} data-testid="production3d" data-size={size} data-compact={compact || undefined} data-full={full === 'no' ? undefined : full}
      className={cn('production3d flex h-full min-h-0 w-full flex-col overflow-hidden', full === 'page' && 'fixed inset-0 z-[70] h-dvh', full === 'native' && 'h-screen')}>
      {/* bara de sus */}
      <div className="p3-bar" role="toolbar" aria-label={t('tools')}>
        <div role="group" aria-label={t('mode.label')} className="p3-seg">
          {MODES.map((id) => <button key={id} type="button" className={chip(mode === id, compact)} aria-pressed={mode === id} onClick={() => setMode(id)} data-testid={`production3d-mode-${id}`}><span>{t(`mode.${id}`)}</span></button>)}
        </div>
        {size === 'wide' && (
          <>
            <div role="group" aria-label={t('views.label')}>
              {VIEWS.map((v) => <button key={v} type="button" className={chip(false, compact)} onClick={() => goTo(v)} data-testid={`production3d-view-${v}`}>{t(`views.${v}`)}</button>)}
              {tool(SquareDashed, t('reframe'), reframe, { id: 'reframe', title: t('reframeHint') })}
            </div>
            <div className="p3-tools">
              {stepsTool}
              {toggles.map((x) => tool(x.Icon, x.label, x.run, { id: x.id, pressed: x.on, disabled: x.off, text: true, title: x.title }))}
            </div>
            <div className="p3-end">
              {tool(ImageDown, t('save'), () => void save(), { id: 'save', disabled: saving })}
              {fullTool}
            </div>
          </>
        )}
        {size === 'medium' && (
          <>
            <DropdownMenu>
              <DropdownMenuTrigger className={chip(false, compact)} aria-label={`${t('views.label')}: ${t(`views.${view.preset}`)}`} title={t('views.label')} data-testid="production3d-views"><span>{t(`views.${view.preset}`)}</span><ChevronDown aria-hidden /></DropdownMenuTrigger>
              <DropdownMenuContent align="start" className="z-[80]">{viewItems}</DropdownMenuContent>
            </DropdownMenu>
            <div className="p3-end">{stepsTool}{more}{fullTool}</div>
          </>
        )}
        {compact && <div>{stepsTool}{more}</div>}
      </div>

      {/* scena; o atingere opreste montajul care merge singur */}
      <div className="production3d-stage relative min-h-0 flex-1" onPointerDownCapture={playing ? () => patch(() => ({ playing: false })) : undefined}>
        <ViewerBoundary resetKey={cabinetId}>
        <div className="absolute inset-0" role="img" aria-label={t('canvas', { no: viewer.cabinet.no, w: formatMm(viewer.cabinet.W), h: formatMm(viewer.cabinet.H + viewer.cabinet.plinth), d: formatMm(viewer.cabinet.D) })}>
          <ViewerCanvas key={stage.run} viewer={viewer} look={look} explode={steps ? 0 : explode} open={steps ? closed : open} highlight={highlight} section={steps ? null : section} steps={steps} view={view} showNumbers={numbers} showDimensions={dimensions && !steps} reducedMotion={reducedMotion}
            labels={layer} formatMm={formatMm} onSelect={onSelectPart} onToggleMotion={steps ? nothing : toggleMotion} onHover={setHover} onReady={onReady} onContext={onContext} />
        </div>
        </ViewerBoundary>
        <div ref={layer} className="production3d-labels pointer-events-none absolute inset-0 overflow-hidden" aria-hidden />
        {stage.lost && <ViewerFailed onRetry={() => { if (probeWebGl()) restart(); }} />}
        {part && hover && (
          <div className="p3-tip" style={{ left: Math.max(4, hover.x + 14), top: Math.max(4, hover.y + 14) }} data-testid="production3d-tooltip">
            <p>{part.id} · {partName(part)}</p>
            <p>{t('size', { length: formatMm(part.length), width: formatMm(part.width), thickness: formatMm(part.thickness) })}</p>
          </div>
        )}
        {/* ce e pornit din meniu se vede si se opreste de aici; sectiunea are bara ei */}
        {folds && pills.length > 0 && (
          <div className="p3-active">
            {pills.map((x) => (
              <button key={x.id} type="button" className="p3-btn p3-pill" onClick={x.run} aria-label={t('turnOff', { tool: x.label })} title={t('turnOff', { tool: x.label })} data-testid={`production3d-active-${x.id}`}><x.Icon aria-hidden />{x.label}<X aria-hidden /></button>
            ))}
          </div>
        )}
        {showLegend && !legendShown && (
          <button type="button" className="p3-btn p3-pill p3-legend-open" onClick={() => foldLegend(true)} data-testid="production3d-legend-open">{t('fittings')} <b>{legend.length}</b></button>
        )}
        {legendShown && <Legend entries={legend} own={made} under={under} hidden={hidden} onToggle={toggleGroup} onAll={() => setHidden(NOTHING)} onClose={folds ? () => foldLegend(false) : undefined} />}
      </div>

      {section && !steps && (
        <div className="p3-foot" data-testid="production3d-section-bar">
          <div role="group" aria-label={t('section.axis')} className="flex gap-1">
            {(['X', 'Z'] as const).map((axis) => <button key={axis} type="button" className={chip(section.axis === axis, compact)} aria-pressed={section.axis === axis} onClick={() => patch(() => ({ section: { axis, at: 0.5 } }))}>{t(`section.${axis}`)}</button>)}
          </div>
          <input type="range" min={0} max={100} step={0.5} value={section.at * 100} onChange={(e) => { const at = Number(e.currentTarget.value) / 100; patch((s) => ({ section: s.section && { ...s.section, at } })); }} aria-label={t('section.position')} className="p3-range min-w-20 flex-1" />
          <button type="button" className={chip(false, compact)} onClick={() => patch(() => ({ section: null }))} aria-label={t('section.close')} title={t('section.close')}><X aria-hidden /></button>
        </div>
      )}

      {/* bara de jos: deschiderea si desfacerea sunt mereu la vedere; la montaj, in locul lor sta pasul */}
      {steps ? <StepBar no={viewer.cabinet.no} own={made} under={under} tall={viewer.cabinet.H + viewer.cabinet.plinth >= production.TALL_MM} formatMm={formatMm} views={steps.views} index={steps.index} compact={compact} playing={playing} onPlay={play} onGo={(step) => patch(() => ({ step, playing: false }))} onClose={closeSteps} /> : (
      <div className="p3-foot">
        {viewer.motions.length > 0 && (
          <button type="button" className={chip(anyOpen, compact)} aria-pressed={anyOpen} onClick={toggleAll} title={t('openHint')} data-testid="production3d-open"><OpenIcon aria-hidden /><span>{t(anyOpen ? 'closeAll' : 'openAll')}</span></button>
        )}
        <label>
          <span>{t('explode')}</span>
          <input type="range" min={0} max={100} step={1} value={percent} onChange={(e) => { const value = Number(e.currentTarget.value) / 100; patch(() => ({ explode: value })); }} className="p3-range" style={{ '--at': `${percent}%` } as CSSProperties} aria-valuetext={t('percent', { value: percent })} data-testid="production3d-explode" />
          <span>{t('percent', { value: percent })}</span>
        </label>
      </div>
      )}
    </div>
  );
}
