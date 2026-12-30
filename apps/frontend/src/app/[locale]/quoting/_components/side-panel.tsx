'use client';

import { ArrowLeft, Copy, Trash2, TriangleAlert } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useEffect, useRef, useState } from 'react';
import { isFurnitureShape } from '@marketplace/pricing';
import { MAX_CABINET_COUNT, type QuotingDraft } from '@marketplace/shared';
import { Button } from '@/components/ui/button';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Tabs } from '@/components/ui/tabs';
import type { QuotingCatalogItem, WorkspaceCabinetLayout, WorkspaceCabinetView } from '@/lib/quoting/types';
import { OPTION_VALUES as TEMPLATE_OPTION_VALUES } from '@/lib/quoting/series-templates';
import { affectsPrice, plainWarning, sortWarnings } from '@/lib/quoting/warnings';
import { cn } from '@/lib/utils';
import {
  CABINET_TYPE_DEFS,
  MAX_DRAFT_CABINETS,
  POSITION_OPTIONS,
  ROOM_TYPE_DEFS,
  allowedOptions,
  carcassOf,
  frontOf,
  isKnownType,
  layoutForDraft,
  typeDef,
  type CabinetPatch,
  type DraftCabinet,
  type OwnRules,
} from '@/lib/quoting/workspace-model';
import { zonesAllowed, zonesOf, type ZoneSel } from '@/lib/quoting/zones';
import { useQuotingWorkspace, type PanelTab } from '@/stores/quoting-workspace-store';
import { CheckField, CompactFields, FieldBox, MM_MAX, MM_MIN, NumField, STALE_VALUE, SelectField } from './fields';
import { useQuotingFormat } from './format';
import { FrontDrawing } from './front-drawing';
import { FurnitureFields } from './furniture-fields';
import { MaterialOptions, useCatalogName } from './material-options';
import { MaterialTag } from './material-tag';
import { useCabinetTypeName, useRoomName } from './type-names';
import { ZoneCanvas, ZoneControls } from './zone-editor';
import { PanelImportBlock } from './import-marks';

// OR-4 — panoul lateral al corpului deschis (docs/20 OR-4, livrabilul 2): desenul frontului, campurile in ordinea de
// lucru, filele „Pozitie” si „Avansat”. Pretul, orele, avertizarile si „ce intra” stau FIXE sub zona care se deruleaza
// (panel-summary-scrolls-out-1366-laptop): pe un ecran jos se deruleaza desenul si campurile, nu rezumatul.
// Doar citire: campurile stau intr-un <fieldset disabled> (dezactivate si de la tastatura), gri ca in lista; filele si
// „Ce intra” raman (doar se citesc). Avertizarile (R9): numarul mereu la vedere, cele care schimba pretul primele, prima
// intreaga, restul dupa „+N”. Desenul urmeaza cotele ciornei cat pretul asteapta (layoutForDraft).

// valorile optiunilor cu lista: aceleasi la aplicarea unui sablon (series-templates.ts)
export const OPTION_VALUES = TEMPLATE_OPTION_VALUES;
const MAIN_OPTIONS = ['deschidere', 'soclu', 'tipSertar'];
const BOOL_OPTIONS = new Set(['subBlat', 'contrablat', 'led', 'sticla', 'spateVazut', 'flacon', 'politaRotativa', 'lateralaVazutaSt', 'lateralaVazutaDr', 'usiStivuite']);
const MM_OPTIONS = new Set(['umplereSt', 'umplereDr', 'nisa']);
const COUNT_LIMIT = MAX_CABINET_COUNT;
// cuierul: numarul de agatatori (stocat in `polite`, ca in motor)
const HOOKS_MIN = 1;
const HOOKS_MAX = 12;

// etapa 2a, punctul 1: aceeasi intarziere ca estomparea pretului (STALE_VALUE, delay-300)
export const DRAWING_WAIT_MS = 300;
// runda 1 2a (drawing-placeholder-blink-on-rapid-edits): in timpul editarilor repetate asteptarea reporneste la fiecare
// editare (un calcul local de ~120 ms nu mai apuca sa schimbe desenul intre doua taste), dar cel mult atat de la prima
export const DRAWING_WAIT_MAX_MS = 1_200;

// adevarat doar dupa ce flag a stat adevarat ms milisecunde neintrerupt; fals imediat ce flag cade (ms 0 = fara intarziere).
// resetKey (optional): la fiecare schimbare asteptarea reporneste, dar nu trece de maxMs de la inceputul seriei; odata
// trecuta, ramane trecuta pana cade flag
export function useDelayedFlag(flag: boolean, ms: number, resetKey?: unknown, maxMs = ms): boolean {
  const [late, setLate] = useState(false);
  const burstStart = useRef<number | null>(null);
  useEffect(() => {
    if (!flag || ms <= 0) {
      burstStart.current = null;
      setLate(false);
      return;
    }
    const now = Date.now();
    if (burstStart.current === null) burstStart.current = now;
    const left = Math.min(ms, Math.max(0, burstStart.current + Math.max(ms, maxMs) - now));
    const t = setTimeout(() => setLate(true), left);
    return () => clearTimeout(t);
  }, [flag, ms, resetKey, maxMs]);
  return flag && (ms <= 0 || late);
}

// tipurile, grupate pe camera (registrul motorului); OR-P: piesele fara corp intr-o grupa a lor, „Mobilier”, la final
export const FURNITURE_GROUP = 'furniture';
export function typeGroups() {
  const byRoom = new Map<string, string[]>();
  for (const [key, def] of Object.entries(CABINET_TYPE_DEFS)) {
    const room = isFurnitureShape(def.forma) ? FURNITURE_GROUP : def.camera && def.camera !== '*' ? def.camera : '*';
    byRoom.set(room, [...(byRoom.get(room) ?? []), key]);
  }
  return [...ROOM_TYPE_DEFS.map((r) => r.tip), '*', FURNITURE_GROUP].filter((r) => byRoom.has(r)).map((room) => ({ room, keys: byRoom.get(room)! }));
}

// eticheta grupei din selectul de tipuri: camera, „Toate”, sau „Mobilier” (OR-P)
export function typeGroupLabel(t: { (key: never): string; has: (key: never) => boolean }, room: string): string {
  if (room === FURNITURE_GROUP) return t('zones.furniture' as never);
  return t.has(`rooms.${room}` as never) ? t(`rooms.${room}` as never) : room;
}

export function SidePanel({
  cabinet,
  draft,
  view,
  catalog,
  catalogItems,
  viewCosts,
  readOnly,
  pricingPending,
  pricingCurrent = true,
  localPricing = false,
  own,
  pricedCabinet,
  onPatch,
  onDuplicate,
  onAddAnother,
  canDuplicate = true,
  autoFocusWidth = false,
  drawingWaitedLong,
  sourceLayout = null,
  onRemove,
  onClose,
  compact = true,
  importChanged = false,
}: {
  // regulile de constructie ale firmei (docs/23 §11); fara ele, corpul ca pana acum
  own?: OwnRules;
  cabinet: DraftCabinet | undefined;
  // corpul asa cum era in ciorna calculata (pentru desenul cat asteapta pretul); lipsa = ciorna salvata / necunoscut
  pricedCabinet?: DraftCabinet;
  draft: QuotingDraft;
  view: WorkspaceCabinetView | undefined;
  catalog: Map<string, QuotingCatalogItem>;
  catalogItems: QuotingCatalogItem[];
  viewCosts: boolean;
  readOnly: boolean;
  pricingPending: boolean;
  // rezultatul de pret e al ciornei afisate; altfel pretul si orele de aici sunt ale unei ciorne mai vechi (R3-7)
  pricingCurrent?: boolean;
  // pretul se calculeaza in browser (proprietar / manager): rezultatul vine in ~120 ms, deci desenul nu se schimba decat
  // daca asteptarea trece de DRAWING_WAIT_MS (etapa 2a, punctul 1)
  localPricing?: boolean;
  onPatch: (patch: CabinetPatch) => void;
  onDuplicate: () => void;
  // etapa 2a, Ctrl+Enter (aplicatia veche: „adauga si inca unul”): copia corpului deschis, deschisa in panou
  onAddAnother?: () => void;
  // ciorna are deja cele 1.000 de corpuri pe care le poate salva
  canDuplicate?: boolean;
  // panoul deschis de Ctrl+Enter: latimea primeste focusul (ca in configuratorul vechi), gata de scris
  autoFocusWidth?: boolean;
  // runda 1 2a (drawing-hold-resets-on-panel-remount): asteptarea desenului, tinuta de spatiul de lucru (ramane montat cand
  // panoul se remonteaza pe alt corp sau dupa prezentare); fara ea, panoul o tine singur
  drawingWaitedLong?: boolean;
  // runda 1 2a (new-cabinet-drawing-placeholder-on-ctrl-enter): copia proaspata (Dublează / Ctrl+Enter), inca fara pret, e
  // identica cu corpul din care s-a facut: cat tine asteptarea se deseneaza din el, nu „Se calculează desenul…”
  sourceLayout?: WorkspaceCabinetLayout | null;
  onRemove: () => void;
  // OR-4 2d: pe telefon panoul acopera ecranul; butonul „Înapoi la listă” il inchide (pe PC lipseste)
  onClose?: () => void;
  // campurile compacte (28 px) doar pe PC, unde panoul trebuie sa incapa la 1366 × 650; pe telefon campurile sunt mari
  compact?: boolean;
  // OR-5a: piesa din cerere s-a schimbat dupa import
  importChanged?: boolean;
}) {
  const t = useTranslations('Quoting');
  const f = useQuotingFormat();
  const name = useCatalogName(catalog);
  const typeName = useCabinetTypeName();
  const roomName = useRoomName();
  const tab = useQuotingWorkspace((s) => s.panelTab);
  const setTab = useQuotingWorkspace((s) => s.setPanelTab);
  // lista intreaga a avertizarilor (panoul se remonteaza pe fiecare corp: se inchide la schimbarea corpului)
  const [warningsOpen, setWarningsOpen] = useState(false);
  // OR-Z: compartimentul ales in editorul de zone (panoul se remonteaza pe fiecare corp: porneste de la primul)
  const [zoneSel, setZoneSel] = useState<ZoneSel>({ col: 0, cell: 0 });
  // etapa 2a, punctul 1 (local-path-drawing-flicker-on-count-option-edit): pe calea locala desenul exact ramane cat
  // asteptarea e scurta; daca pretul nu vine in DRAWING_WAIT_MS (calcul lent sau esuat), desenul urmeaza regula R3-7
  const ownWait = useDelayedFlag(!pricingCurrent, localPricing ? DRAWING_WAIT_MS : 0);
  const waitedLong = drawingWaitedLong ?? ownWait;
  // runda 2 2a (panel-contents-warnings-dim-instantly-on-mount): estomparea e o tranzitie (STALE_VALUE), deci un bloc montat
  // cat pretul e vechi (alt corp deschis in timpul calculului) pornea direct la 40% si clipea pana la pretul nou. Ca in lista:
  // clasa doar daca acest corp a fost vazut cu pretul curent sau dupa DRAWING_WAIT_MS, pe orice cale; data-stale ramane imediat
  const staleLong = useDelayedFlag(!pricingCurrent, DRAWING_WAIT_MS);
  const sawCurrentFor = useRef<string | null>(pricingCurrent ? (cabinet?.id ?? null) : null);
  if (pricingCurrent && cabinet) sawCurrentFor.current = cabinet.id;
  const dimNow = (!!cabinet && sawCurrentFor.current === cabinet.id) || staleLong;
  const root = useRef<HTMLElement>(null);
  useEffect(() => {
    if (!autoFocusWidth) return;
    const el = root.current?.querySelector<HTMLInputElement>('[data-testid="panel-width"]');
    el?.focus();
    el?.select();
    // doar la deschiderea panoului (panoul se remonteaza pe fiecare corp)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (!cabinet) {
    return (
      <aside className="flex h-full items-center justify-center rounded-xl border border-dashed border-border-2 p-6 text-center text-ui text-muted-foreground" data-testid="side-panel-empty">
        {t('panel.empty')}
      </aside>
    );
  }

  const def = typeDef(cabinet.tip);
  const allowed = allowedOptions(cabinet.tip);
  const opt = cabinet.optiuni ?? {};
  const setOpt = (k: string, v: unknown) => onPatch({ optiuni: { [k]: v } });
  const front = frontOf(cabinet, draft, view, catalog);
  const carcass = carcassOf(cabinet, draft, view, catalog);
  const qty = cabinet.cantitate ?? 1;
  const mm = (label: string) => t('units.withMm', { label });
  const colorOf = (id: string) => catalog.get(id)?.colorHex ?? null;
  // OR-Z: zonele doar pe carcasa standard; cu zone, usile / sertarele / politele / bara vin din zone (campurile se ascund)
  const canZones = zonesAllowed(cabinet.tip);
  const zones = canZones ? zonesOf(cabinet) : null;
  const curTab: PanelTab = tab === 'zones' && !canZones ? 'main' : tab;
  const zoneDrawers = !!zones?.columns.some((c) => c.cells.some((z) => z.type === 'DRAWERS'));
  const carcassThickness = (carcass.id ? catalog.get(carcass.id)?.thicknessMm : null) ?? null;
  const ZONE_HIDDEN = new Set(['usiStivuite', 'nisa']);
  const showCount = (k: 'usi' | 'sertare' | 'polite') => def.campuri.includes(k) && !zones;
  const optionLabel = (k: string) => (t.has(`options.${k}`) ? t(`options.${k}`) : k);
  const valueLabel = (k: string, v: string) => (t.has(`optionValues.${k}.${v || 'none'}`) ? t(`optionValues.${k}.${v || 'none'}`) : v);

  const renderOption = (k: string) => {
    if (OPTION_VALUES[k]) {
      return (
        <FieldBox key={k} label={optionLabel(k)}>
          <SelectField ariaLabel={optionLabel(k)} value={String(opt[k] ?? '')} onChange={(v) => setOpt(k, v)} disabled={readOnly} testId={`opt-${k}`}>
            {OPTION_VALUES[k].map((v) => (
              <option key={v} value={v}>
                {valueLabel(k, v)}
              </option>
            ))}
          </SelectField>
        </FieldBox>
      );
    }
    if (BOOL_OPTIONS.has(k)) return <CheckField key={k} label={optionLabel(k)} checked={Boolean(opt[k])} onChange={(v) => setOpt(k, v)} disabled={readOnly} testId={`opt-${k}`} />;
    return (
      <FieldBox key={k} label={MM_OPTIONS.has(k) ? mm(optionLabel(k)) : optionLabel(k)}>
        <NumField ariaLabel={optionLabel(k)} value={Number(opt[k] ?? 0)} onCommit={(v) => setOpt(k, v)} max={MM_OPTIONS.has(k) ? 3_000 : 20} disabled={readOnly} testId={`opt-${k}`} />
      </FieldBox>
    );
  };

  // docs/23 §11: masca sau chiar laterala se intreaba doar cand o latura e bifata ca vazuta (la colt ramane masca)
  const asksSeenSide = !!own && def.forma !== 'colt' && (Boolean(opt.lateralaVazutaSt) || Boolean(opt.lateralaVazutaDr));

  const tabs: { value: PanelTab; label: string }[] = [
    { value: 'main', label: t('panel.tabMain') },
    { value: 'position', label: t('panel.tabPosition') },
    { value: 'advanced', label: t('panel.tabAdvanced') },
    ...(canZones ? [{ value: 'zones' as const, label: t('panel.tabZones') }] : []),
  ];
  const advanced = allowed.filter((k) => !MAIN_OPTIONS.includes(k) && !(POSITION_OPTIONS as readonly string[]).includes(k) && !(zones && ZONE_HIDDEN.has(k)));
  const hardware = view?.contents.hardware ?? [];
  const warnings = sortWarnings(view?.warnings ?? []);
  const stalePrice = !pricingCurrent && view?.sale != null;
  // runda 1 2a (contents-popover-not-marked-stale): avertizarile, piesele si feroneria sunt ale corpului calculat, nu ale
  // celui afisat: se estompeaza ca pretul, iar lista „Ce intră” spune ca se recalculeaza
  const staleContents = !pricingCurrent && !!view;
  const drawing = waitedLong || pricingCurrent ? layoutForDraft(view?.layout, cabinet, pricedCabinet) : { layout: view?.layout ?? sourceLayout ?? null, stale: false };

  const typeKnown = isKnownType(cabinet.tip);
  // OR-P: piesele fara corp — produsul cumparat nu are materiale; din placi doar corpul (patul si frontul sertarelor)
  const furniture = isFurnitureShape(def.forma);
  const product = def.forma === 'produs';
  const hooks = def.campuri.includes('agatatori');

  return (
    <CompactFields.Provider value={compact}>
      <aside
        ref={root}
        className="flex h-full min-h-0 flex-col overflow-hidden rounded-xl border border-border bg-surface"
        data-testid="side-panel"
        aria-label={t('panel.title')}
        onKeyDown={(e) => {
          // Ctrl+Enter (Cmd+Enter): campul din care vine s-a salvat deja la Enter (NumField); apoi copia corpului
          if (e.key !== 'Enter' || !(e.ctrlKey || e.metaKey) || e.nativeEvent.isComposing) return;
          e.preventDefault();
          // tasta tinuta apasata: o singura copie (repetarile se inghit)
          if (e.repeat) return;
          if (!readOnly && canDuplicate) onAddAnother?.();
        }}
      >
        {onClose && (
          <div className="flex shrink-0 items-center gap-2 border-b border-border px-1 py-1" data-testid="panel-close-bar">
            <Button type="button" variant="ghost" className="h-11 gap-2 px-3 text-ui" onClick={onClose} data-testid="panel-close">
              <ArrowLeft className="h-5 w-5" aria-hidden />
              {t('panel.backToList')}
            </Button>
          </div>
        )}
        {/* antetul: tipul, cantitatea, actiuni */}
        <fieldset disabled={readOnly} className="m-0 flex min-w-0 shrink-0 items-end gap-2 border-0 px-3 pt-1.5" data-testid="panel-head">
          <FieldBox label={t('panel.type')} className="flex-1">
            <SelectField ariaLabel={t('panel.type')} value={cabinet.tip} onChange={(v) => onPatch({ tip: v })} disabled={readOnly} testId="panel-type">
              {/* tip necunoscut (proiect vechi / API): se arata ca atare, nu ca primul tip din lista */}
              {!typeKnown && <option value={cabinet.tip}>{t('list.unknownType', { tip: cabinet.tip })}</option>}
              {typeGroups().map((g) => (
                <optgroup key={g.room} label={typeGroupLabel(t, g.room)}>
                  {g.keys.map((k) => (
                    <option key={k} value={k}>
                      {typeName(k)}
                    </option>
                  ))}
                </optgroup>
              ))}
            </SelectField>
          </FieldBox>
          <FieldBox label={t('panel.quantity')} className="w-16">
            <NumField ariaLabel={t('panel.quantity')} value={qty} min={1} max={1_000} onCommit={(v) => onPatch({ cantitate: v })} disabled={readOnly} testId="panel-qty" />
          </FieldBox>
          <Button type="button" size="icon-sm" variant="ghost" onClick={onDuplicate} disabled={readOnly || !canDuplicate} aria-label={t('panel.duplicate')} title={canDuplicate ? t('panel.duplicateHint') : t('quickAdd.draftFullTitle', { max: MAX_DRAFT_CABINETS })}>
            <Copy className="h-4 w-4" />
          </Button>
          <Button type="button" size="icon-sm" variant="ghost" onClick={onRemove} disabled={readOnly} aria-label={t('panel.remove')} title={t('panel.remove')}>
            <Trash2 className="h-4 w-4" />
          </Button>
        </fieldset>

        {/* zona care se deruleaza doar daca tot nu incape: desenul ia spatiul ramas (minim 110 px; campurile compacte fac loc
            ca la 1366 × 650 corpul de baza cu usi sa incapa fara derulare), apoi filele si campurile */}
        <div className="flex min-h-0 flex-1 flex-col gap-1 overflow-y-auto px-3 py-1" data-testid="panel-scroll">
          {curTab === 'zones' && zones ? (
            <ZoneCanvas
              cabinet={cabinet}
              thicknessMm={carcassThickness}
              sel={zoneSel}
              onSelect={setZoneSel}
              onZones={(z) => onPatch({ zones: z })}
              readOnly={readOnly}
              carcassColor={carcass.colorHex}
              frontColor={front.colorHex}
              own={own}
              className={cn('flex-1', warningsOpen ? 'min-h-12' : 'min-h-[110px]')}
            />
          ) : (
          <FrontDrawing
            view={view ? { ...view, layout: drawing.layout } : drawing.layout ? ({ layout: drawing.layout } as WorkspaceCabinetView) : undefined}
            carcassColor={carcass.colorHex}
            frontColor={front.colorHex}
            colorOf={colorOf}
            // cu lista de avertizari deschisa (la cererea omului) desenul se strange, ca sa ramana campurile la vedere
            className={cn('flex-1', warningsOpen ? 'min-h-12' : 'min-h-[110px]')}
            labels={{
              width: t('panel.width'),
              height: t('panel.height'),
              none: pricingPending || drawing.stale ? t('panel.drawingPending') : t('panel.drawingNone'),
              approximate: t('panel.drawingApprox'),
              base: (mmValue: number) => t('panel.plinth', { mm: mmValue }),
            }}
          />
          )}

          <Tabs tabs={tabs} current={curTab} onChange={(v) => setTab(v as PanelTab)} panelId="quoting-panel-tab" label={t('panel.title')} className="mb-0" compact />

          <div id="quoting-panel-tab" role="tabpanel" className="min-w-0 shrink-0">
          <fieldset disabled={readOnly} className="m-0 min-w-0 border-0 p-0" data-testid="panel-fields">
            {curTab === 'main' && (
              <div className="grid grid-cols-6 gap-x-2 gap-y-1" data-testid="panel-main">
                <FieldBox label={mm(t('panel.width'))} className="col-span-2">
                  <NumField ariaLabel={t('panel.width')} value={cabinet.latime} min={MM_MIN} max={MM_MAX} onCommit={(v) => onPatch({ latime: v })} disabled={readOnly} testId="panel-width" />
                </FieldBox>
                <FieldBox label={mm(t('panel.height'))} className="col-span-2">
                  <NumField ariaLabel={t('panel.height')} value={cabinet.inaltime} min={MM_MIN} max={MM_MAX} onCommit={(v) => onPatch({ inaltime: v })} disabled={readOnly} testId="panel-height" />
                </FieldBox>
                <FieldBox label={mm(t('panel.depth'))} className="col-span-2">
                  <NumField ariaLabel={t('panel.depth')} value={cabinet.adancime} min={MM_MIN} max={MM_MAX} onCommit={(v) => onPatch({ adancime: v })} disabled={readOnly} testId="panel-depth" />
                </FieldBox>
                {/* coltul in L: a doua latime (peretele 2), ca in aplicatia veche */}
                {def.dims.latime2 ? (
                  <FieldBox label={mm(t('panel.latime2'))} className="col-span-2">
                    <NumField ariaLabel={t('panel.latime2')} value={cabinet.latime2 ?? def.dims.latime2} min={MM_MIN} max={MM_MAX} onCommit={(v) => onPatch({ latime2: v })} disabled={readOnly} testId="panel-latime2" />
                  </FieldBox>
                ) : null}
                {(['usi', 'sertare', 'polite'] as const).map((k) =>
                  showCount(k) ? (
                    <FieldBox key={k} label={t(`panel.${k}`)} className="col-span-2">
                      <NumField ariaLabel={t(`panel.${k}`)} value={Number(cabinet[k] ?? 0)} max={COUNT_LIMIT} onCommit={(v) => onPatch({ [k]: v })} disabled={readOnly} testId={`panel-${k}`} />
                    </FieldBox>
                  ) : null,
                )}
                {hooks && (
                  <FieldBox label={t('panel.agatatori')} className="col-span-2">
                    <NumField ariaLabel={t('panel.agatatori')} value={Number(cabinet.polite ?? def.implicite?.polite ?? HOOKS_MIN)} min={HOOKS_MIN} max={HOOKS_MAX} onCommit={(v) => onPatch({ polite: v })} disabled={readOnly} testId="panel-agatatori" />
                  </FieldBox>
                )}
                {furniture && <FurnitureFields cabinet={cabinet} def={def} catalog={catalog} catalogItems={catalogItems} onPatch={onPatch} readOnly={readOnly} toComplete={view?.toComplete === true} />}
                {!product && (
                <FieldBox label={t('panel.carcass')} className="col-span-3">
                  <SelectField ariaLabel={t('panel.carcass')} value={cabinet.palId ?? ''} onChange={(v) => onPatch({ palId: v })} disabled={readOnly} testId="panel-carcass">
                    <option value="">{t('panel.projectDefault')}</option>
                    <MaterialOptions items={catalogItems} current={cabinet.palId} catalog={catalog} groups={['SHEET']} />
                  </SelectField>
                </FieldBox>
                )}
                {(!furniture || def.forma === 'pat') && (
                <FieldBox label={t('panel.front')} className="col-span-3">
                  <SelectField ariaLabel={t('panel.front')} value={cabinet.palFrontId ?? ''} onChange={(v) => onPatch({ palFrontId: v })} disabled={readOnly} testId="panel-front">
                    <option value="">{t('panel.projectDefault')}</option>
                    <MaterialOptions items={catalogItems} current={cabinet.palFrontId} catalog={catalog} groups={['SHEET', 'MDF_FINISHED']} />
                  </SelectField>
                </FieldBox>
                )}
                {MAIN_OPTIONS.filter((k) => (allowed.includes(k) || (k === 'tipSertar' && zoneDrawers)) && (k !== 'tipSertar' || Number(cabinet.sertare ?? 0) > 0 || zoneDrawers)).map((k) => (
                  <div key={k} className="col-span-2">
                    {renderOption(k)}
                  </div>
                ))}
              </div>
            )}
            {curTab === 'position' && (
              <div className="grid grid-cols-2 gap-x-3 gap-y-1.5" data-testid="panel-position">
                {allowed.filter((k) => (POSITION_OPTIONS as readonly string[]).includes(k) && (k !== 'vazutaCa' || asksSeenSide)).map(renderOption)}
                {!allowed.some((k) => (POSITION_OPTIONS as readonly string[]).includes(k)) && <p className="col-span-2 text-meta text-muted-foreground">{t('panel.noPosition')}</p>}
              </div>
            )}
            {curTab === 'advanced' && (
              <div className="grid grid-cols-2 gap-x-3 gap-y-1.5" data-testid="panel-advanced">
                {def.campuri.includes('bara') && !zones && <CheckField label={t('panel.bara')} checked={Boolean(cabinet.bara)} onChange={(v) => onPatch({ bara: v })} disabled={readOnly} />}
                {def.campuri.includes('inaltimeUsi') && !zones && (
                  <FieldBox label={mm(t('panel.doorHeight'))}>
                    {/* 0 / gol = toata inaltimea (implicitul motorului): golirea campului revine la ea */}
                    <NumField
                      ariaLabel={t('panel.doorHeight')}
                      value={cabinet.inaltimeUsi || undefined}
                      placeholder={t('panel.doorHeightFull')}
                      min={0}
                      max={MM_MAX}
                      onCommit={(v) => onPatch({ inaltimeUsi: v })}
                      onClear={() => onPatch({ inaltimeUsi: 0 })}
                      disabled={readOnly}
                      testId="panel-door-height"
                    />
                  </FieldBox>
                )}
                {advanced.map(renderOption)}
                <FieldBox label={t('panel.room')} className="col-span-2">
                  <SelectField ariaLabel={t('panel.room')} value={cabinet.cameraId ?? ''} onChange={(v) => onPatch({ cameraId: v || undefined })} disabled={readOnly} testId="panel-room">
                    {/* fara camera: motorul nu pune corpul la blatul si plinta niciunei camere */}
                    <option value="">{t('panel.noRoom')}</option>
                    {draft.camere.map((r) => (
                      <option key={r.id} value={r.id}>
                        {roomName(r)}
                      </option>
                    ))}
                  </SelectField>
                </FieldBox>
              </div>
            )}
            {curTab === 'zones' && (
              <ZoneControls
                cabinet={cabinet}
                thicknessMm={carcassThickness}
                sel={zoneSel}
                onSelect={setZoneSel}
                onZones={(z) => onPatch({ zones: z })}
                onPatch={onPatch}
                readOnly={readOnly}
                catalog={catalog}
                catalogItems={catalogItems}
                own={own}
              />
            )}
          </fieldset>
          </div>
        </div>

        {/* FIX, sub zona derulata: pretul, orele, toate avertizarile, ce intra */}
        <div className="shrink-0 space-y-0.5 border-t border-border px-3 pb-1.5 pt-1" data-testid="panel-summary">
          <div className="flex items-baseline justify-between gap-2">
            <div className="text-meta text-muted-foreground">
              {t('panel.price')}
              {qty > 1 && <span className="ml-1 font-mono">× {qty}</span>}
              {/* pe acelasi rand: la 1366 × 650 rezumatul nu are loc de inca un rand */}
              {stalePrice && (
                <span className="ml-1.5 animate-in fade-in fill-mode-both delay-300 duration-200 text-micro italic" data-testid="panel-price-stale">
                  {t('panel.recalculating')}
                </span>
              )}
            </div>
            <div className={cn('font-mono text-lead font-semibold tabular-nums', stalePrice && dimNow && STALE_VALUE)} data-testid="panel-price" data-sale={view?.sale ?? ''} data-stale={stalePrice || undefined}>
              {view?.sale != null ? f.money(view.sale * qty) : pricingPending ? '…' : '—'}
            </div>
          </div>
          <div className={cn('flex items-center justify-between gap-2 text-ui', stalePrice && dimNow && STALE_VALUE)} data-testid="panel-hours-row" data-stale={stalePrice || undefined}>
            <span className="text-meta text-muted-foreground">{t('panel.hours')}</span>
            {viewCosts && view?.hours ? (
              <span className="font-mono text-meta tabular-nums" data-testid="panel-hours">
                {t('panel.modelA')} {f.hours(view.hours.a * qty)} · {f.money(view.hours.aValue * qty)} <span className="text-muted-foreground">|</span> {t('panel.modelB')} {f.money(view.hours.bValue * qty)}
                <span className="ml-1 text-micro uppercase text-muted-foreground">{t('panel.pricedBy', { model: view.hours.pricedBy })}</span>
              </span>
            ) : view ? (
              // D-OR-18: angajatul vede orele de manopera, niciodata leii manoperei
              <span className="font-mono tabular-nums" data-testid="panel-work-hours" title={t('panel.hoursNoLei')}>
                {f.hours(view.workHours * qty)}
                <span className="ml-1 font-sans text-micro text-muted-foreground">{t('panel.hoursNoLeiShort')}</span>
              </span>
            ) : (
              <span className="text-meta text-muted-foreground">—</span>
            )}
          </div>
          {/* OR-5a: corpul venit din cerere — ce e de verificat, „Am verificat”, schimbarea din cerere */}
          {cabinet && <PanelImportBlock cabinet={cabinet} changed={importChanged} readOnly={readOnly} onPatch={onPatch} />}
          {warnings.length ? (
            // numarul mereu la vedere; prima avertizare intreaga (cele care schimba pretul primele); restul dupa „+N”
            <div
              className={cn('text-meta', staleContents && dimNow && STALE_VALUE)}
              data-testid="panel-warnings"
              data-count={warnings.length}
              data-stale={staleContents || undefined}
              role="group"
              aria-label={t('panel.warningsLabel', { n: warnings.length })}
            >
              <div className="flex items-start gap-1.5">
                <p className="min-w-0 flex-1">
                  <span className="mr-1 font-semibold text-brass-ink" data-testid="panel-warnings-count">
                    <TriangleAlert className="-mt-0.5 mr-0.5 inline h-3 w-3" aria-hidden />
                    {t('panel.warningsCount', { n: warnings.length })}
                  </span>
                  <WarningText text={warnings[0]} priceLabel={t('panel.warningPrice')} />
                </p>
                {warnings.length > 1 && (
                  <button
                    type="button"
                    className="shrink-0 font-medium text-walnut hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-walnut/40"
                    aria-expanded={warningsOpen}
                    aria-label={warningsOpen ? t('warnings.less') : t('warnings.more', { n: warnings.length - 1 })}
                    onClick={() => setWarningsOpen((v) => !v)}
                    data-testid="panel-warnings-toggle"
                  >
                    {warningsOpen ? t('warnings.less') : t('panel.warningsMore', { n: warnings.length - 1 })}
                  </button>
                )}
              </div>
              {warningsOpen && (
                <ul className="mt-0.5 max-h-28 space-y-0.5 overflow-y-auto focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber/40" tabIndex={0} data-testid="panel-warnings-rest">
                  {warnings.slice(1).map((w, i) => (
                    <li key={i}>
                      <WarningText text={w} priceLabel={t('panel.warningPrice')} />
                    </li>
                  ))}
                </ul>
              )}
            </div>
          ) : (
            <div className="text-meta text-muted-foreground" data-testid="panel-warnings">
              {view ? t('panel.noWarnings') : '\u00a0'}
            </div>
          )}
          <div className="flex items-center justify-between gap-2 text-meta">
            {front.kind !== 'NONE' ? <MaterialTag kind={front.kind} color={front.colorHex} /> : <span className="text-muted-foreground">{t('material.NONE')}</span>}
            <span className={cn('min-w-0 flex-1 truncate text-muted-foreground', staleContents && dimNow && STALE_VALUE)} data-testid="panel-contents" data-stale={staleContents || undefined}>
              {view ? `${name(front.id, front.name) ?? ''}${front.name ? ' · ' : ''}${t('panel.contentsShort', { pieces: view.contents.pieces.reduce((s, p) => s + p.count, 0), hardware: hardware.reduce((s, h) => s + h.count, 0) })}` : '—'}
            </span>
            <Popover>
              <PopoverTrigger asChild>
                <Button type="button" variant="link" size="sm" className="h-6 px-0 text-meta" disabled={!view} data-testid="contents-open">
                  {t('panel.contentsOpen')}
                </Button>
              </PopoverTrigger>
              <PopoverContent align="end" className="max-h-[60vh] w-96 overflow-y-auto p-3 text-meta">
                {view && <ContentsList view={view} qty={qty} viewCosts={viewCosts} stale={staleContents} />}
              </PopoverContent>
            </Popover>
          </div>
        </div>
      </aside>
    </CompactFields.Provider>
  );
}

// o avertizare; cele care schimba pretul se vad altfel (rosu) si se spun cititorului de ecran
function WarningText({ text, priceLabel }: { text: string; priceLabel: string }) {
  const price = affectsPrice(text);
  return (
    <span className={cn(price ? 'text-crimson' : 'text-brass-ink')} data-testid="panel-warning" data-price={price ? 'true' : undefined} title={price ? priceLabel : undefined}>
      {price && <span className="sr-only">{priceLabel} </span>}
      {text}
    </span>
  );
}

function ContentsList({ view, qty, viewCosts, stale = false }: { view: WorkspaceCabinetView; qty: number; viewCosts: boolean; stale?: boolean }) {
  const t = useTranslations('Quoting.panel');
  const f = useQuotingFormat();
  const section = (title: string, rows: { name: string; detail: string; value?: string }[]) =>
    rows.length ? (
      <div className="mb-2">
        <div className="kicker mb-1">{title}</div>
        <ul className="space-y-0.5">
          {rows.map((r, i) => (
            <li key={`${r.name}-${i}`} className="flex justify-between gap-2">
              <span className="min-w-0 truncate">{r.name}</span>
              <span className="shrink-0 font-mono text-muted-foreground">
                {r.detail}
                {r.value ? ` · ${r.value}` : ''}
              </span>
            </li>
          ))}
        </ul>
      </div>
    ) : null;
  return (
    <div data-testid="contents-list" data-stale={stale || undefined}>
      {stale && (
        <p role="status" className="mb-2 italic text-muted-foreground" data-testid="contents-stale">
          {t('recalculating')}
        </p>
      )}
      <div className={cn(stale && 'opacity-40')}>
        <div className="mb-2 text-muted-foreground">{t('contentsPerPiece', { qty })}</div>
        {view.warnings.length > 0 && (
          <div className="mb-2">
            <div className="kicker mb-1">{t('contentsWarnings')}</div>
            <ul className="space-y-0.5 text-brass-ink">
              {view.warnings.map((w, i) => (
                <li key={i}>{plainWarning(w)}</li>
              ))}
            </ul>
          </div>
        )}
        {section(
          t('contentsPieces'),
          view.contents.pieces.map((p) => ({ name: p.name, detail: `${p.count} × ${Math.round(p.length)}×${Math.round(p.width)}` })),
        )}
        {section(
          t('contentsHardware'),
          view.contents.hardware.map((h) => ({ name: h.name, detail: `${h.count} ${h.unit ?? ''}`.trim(), value: viewCosts && h.value != null ? f.money2(h.value) : undefined })),
        )}
        {section(
          t('contentsConsumables'),
          view.contents.consumables.map((h) => ({ name: h.name, detail: `${h.count} ${h.unit ?? ''}`.trim(), value: viewCosts && h.value != null ? f.money2(h.value) : undefined })),
        )}
      </div>
    </div>
  );
}

// OR-4 2d: panoul pe tot ecranul (telefon) ia focusul pe „Înapoi la listă”; lista acoperita devine inerta (iese din
// ordinea tabularii si din cititorul de ecran) cat panoul e deschis
export function useFullscreenPanel(open: boolean): void {
  useEffect(() => {
    if (!open) return;
    const list = document.querySelector<HTMLElement>('[data-testid="cabinet-list"]');
    list?.setAttribute('inert', '');
    const raf = requestAnimationFrame(() => document.querySelector<HTMLElement>('[data-testid="panel-close"]')?.focus());
    return () => {
      cancelAnimationFrame(raf);
      list?.removeAttribute('inert');
    };
  }, [open]);
}
