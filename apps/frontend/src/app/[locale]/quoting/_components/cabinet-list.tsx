'use client';

import { Plus, Trash2, TriangleAlert, X } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { QuotingDraft } from '@marketplace/shared';
import { Button } from '@/components/ui/button';
import { MAX_DRAFT_CABINETS, MAX_DRAFT_ROOMS } from '@/lib/quoting/series-templates';
import type { QuotingCatalogItem, QuotingTemplateDto, WorkspaceCabinetView } from '@/lib/quoting/types';
import {
  cabinetNeedsRoomOverLimit,
  carcassOf,
  frontOf,
  groupByFront,
  groupByZone,
  isKnownType,
  mainHardware,
  otherLinesSale,
  preferredRoom,
  typeDef,
  type CabinetGroup,
  type CabinetPatch,
  type DraftCabinet,
} from '@/lib/quoting/workspace-model';
import { affectsPrice, sortWarnings } from '@/lib/quoting/warnings';
import { zonesAllowed, zonesOf, zonesSummary } from '@/lib/quoting/zones';
import { cn } from '@/lib/utils';
import { useQuotingWorkspace } from '@/stores/quoting-workspace-store';
import { ActionConfirmDialog } from '../../_components/action-confirm-dialog';
import { MM_MAX, MM_MIN, NumField, STALE_VALUE, SelectField } from './fields';
import { useQuotingFormat } from './format';
import { MaterialOptions, useCatalogName } from './material-options';
import { FRONT_EDGE, MaterialTag } from './material-tag';
import { DRAWING_WAIT_MS, OPTION_VALUES, typeGroupLabel, typeGroups, useDelayedFlag } from './side-panel';
import { SeriesInput, TemplatesMenu } from './quick-add';
import { useCabinetTypeName } from './type-names';
import { RowImportMarks } from './import-marks';

// OR-4 — lista corpurilor (docs/20 OR-4, livrabilul 1): grupe (Jos / Sus / Coloane / Panouri sau pe front, cu subtotal),
// eticheta de material colorata (si marginea randului pe categoria frontului), materialul carcasei, feroneria principala,
// orele si avertizarile; editare pe loc (latime, cantitate, front), selectie multipla si editare in bloc DOAR pe corpurile
// selectate. Numele corpului e un buton: deschide corpul in panou si de la tastatura.

function GroupCheckbox({ ids, disabled, label }: { ids: string[]; disabled: boolean; label: string }) {
  const selected = useQuotingWorkspace((s) => s.selected);
  const selectMany = useQuotingWorkspace((s) => s.selectMany);
  const ref = useRef<HTMLInputElement>(null);
  const n = ids.filter((id) => selected.has(id)).length;
  useEffect(() => {
    if (ref.current) ref.current.indeterminate = n > 0 && n < ids.length;
  }, [n, ids.length]);
  return (
    <input
      ref={ref}
      type="checkbox"
      className="h-4 w-4 accent-walnut"
      aria-label={label}
      checked={ids.length > 0 && n === ids.length}
      disabled={disabled}
      onChange={(e) => selectMany(ids, e.target.checked)}
      data-testid="group-checkbox"
    />
  );
}

// typeName: numele tipului in limba interfetei (useCabinetTypeName)
export function cabinetName(c: DraftCabinet, unknown: (tip: string) => string, typeName: (tip: string) => string = (tip) => typeDef(tip).nume): string {
  return isKnownType(c.tip) ? typeName(c.tip) : unknown(c.tip);
}

export function CabinetList({
  draft,
  views,
  catalog,
  catalogItems,
  viewCosts,
  readOnly,
  onPatch,
  onBulk,
  onRemove,
  onAdd,
  onAddSeries,
  onApplyTemplate,
  canSaveTemplate = false,
  quickActions,
  productsTotal,
  pricingCurrent,
  notices,
  changedIds,
}: {
  productsTotal: number | null;
  // rezultatul de pret e al ciornei afisate (altfel randul de final ar amesteca doua stari: closing-row-mixes-snapshots)
  pricingCurrent: boolean;
  draft: QuotingDraft;
  views: Map<string, WorkspaceCabinetView>;
  catalog: Map<string, QuotingCatalogItem>;
  catalogItems: QuotingCatalogItem[];
  viewCosts: boolean;
  readOnly: boolean;
  onPatch: (id: string, patch: CabinetPatch) => void;
  onBulk: (patch: CabinetPatch) => void;
  onRemove: (ids: ReadonlySet<string>) => void;
  onAdd: (tip: string) => void;
  // etapa 2a: seria de latimi (tipul ales) si sablonul de camera; fara ele, campurile nu apar
  onAddSeries?: (tip: string, widths: number[]) => void;
  onApplyTemplate?: (template: QuotingTemplateDto) => void;
  // OR-4 2c: „Salveaza camera ca sablon” in meniul sabloanelor (QUOTING_CATALOG_MANAGE)
  canSaveTemplate?: boolean;
  // alte actiuni de adaugare (estimarea pe metru), puse de spatiul de lucru langa sabloane
  quickActions?: ReactNode;
  notices?: ReactNode;
  // OR-5a: corpurile a caror piesa s-a schimbat in cerere dupa import
  changedIds?: ReadonlySet<string>;
}) {
  const t = useTranslations('Quoting');
  const tz = useTranslations('Quoting.cabinetZones');
  const f = useQuotingFormat();
  const name = useCatalogName(catalog);
  const groupBy = useQuotingWorkspace((s) => s.groupBy);
  const setGroupBy = useQuotingWorkspace((s) => s.setGroupBy);
  const selected = useQuotingWorkspace((s) => s.selected);
  const toggle = useQuotingWorkspace((s) => s.toggle);
  const clearSelection = useQuotingWorkspace((s) => s.clearSelection);
  const activeId = useQuotingWorkspace((s) => s.activeId);
  const setActive = useQuotingWorkspace((s) => s.setActive);
  const setPanelOpen = useQuotingWorkspace((s) => s.setPanelOpen);
  // OR-4 2d: corpul ales se deschide in panou; pe telefon panoul acopera ecranul (pe PC e oricum la vedere)
  const openRow = (id: string) => {
    setActive(id);
    setPanelOpen(true);
  };
  const [newType, setNewType] = useState('buc_baza');
  const [confirmRemove, setConfirmRemove] = useState(false);

  const byId = new Map((draft.corpuri as DraftCabinet[]).map((c) => [c.id, c]));
  const index = new Map(draft.corpuri.map((c, i) => [c.id, i + 1]));
  const groups: CabinetGroup[] = groupBy === 'zone' ? groupByZone(draft, views) : groupByFront(draft, views, catalog);
  // runda 1 2a (new-zone-group-subtotal-dims-instantly): estomparea STALE_VALUE e o tranzitie, deci un grup montat cat pretul
  // e vechi (corpul trecut in alta zona) pornea direct la 40% si clipea pana la calculul local (~120 ms). Grupurile aparute
  // dupa ultimul pret curent se estompeaza doar dupa DRAWING_WAIT_MS, ca restul
  const knownGroups = useRef<Set<string> | null>(null);
  if (knownGroups.current === null || pricingCurrent) knownGroups.current = new Set(groups.map((g) => g.key));
  const staleLong = useDelayedFlag(!pricingCurrent, DRAWING_WAIT_MS);
  const dimGroup = (key: string) => staleLong || !!knownGroups.current?.has(key);
  const other = otherLinesSale(productsTotal, groups);
  const unknownType = (tip: string) => t('list.unknownType', { tip });
  // etapa 2a: ciorna plina (limita schemei) — un corp in plus n-ar mai putea fi salvat
  const full = draft.corpuri.length >= MAX_DRAFT_CABINETS;
  // runda 2 2a: camera in care ar intra corpul nou (ca in workspace.onAdd); fara camera a tipului si cu toate cele 50 de
  // camere ocupate, adaugarea se refuza (acelasi mesaj ca la sablon)
  const addRoom = preferredRoom(draft, newType, activeId);
  const roomsFull = cabinetNeedsRoomOverLimit(draft, newType, addRoom);
  const typeName = useCabinetTypeName();
  // „Nr. Nume” in etichetele de pe rand: cititorul de ecran deosebeste randurile
  const rowName = (c: DraftCabinet) => `${index.get(c.id)}. ${cabinetName(c, unknownType, typeName)}`;

  const groupName = (g: CabinetGroup): string =>
    g.zone ? t(`zones.${g.zone}`) : g.front!.kind === 'NONE' ? t('list.noFrontGroup') : (name(g.front!.id, g.front!.name) ?? t('panel.projectDefault'));
  const groupTitle = (g: CabinetGroup) =>
    g.zone ? (
      groupName(g)
    ) : (
      <span className="inline-flex min-w-0 items-center gap-2">
        {g.front!.kind !== 'NONE' && <MaterialTag kind={g.front!.kind} color={g.front!.colorHex} />}
        <span className="truncate">{groupName(g)}</span>
      </span>
    );

  const removeSelected = () => {
    if (selected.size > 1) setConfirmRemove(true);
    else onRemove(selected);
  };

  return (
    <section className="flex h-full min-h-0 flex-col rounded-xl border border-border bg-surface" aria-label={t('list.title')} data-testid="cabinet-list">
      {/* bara de sus: adaugare, grupare */}
      <div className="flex flex-wrap items-center gap-2 border-b border-border px-3 py-2">
        {/* OR-4 2d: pe telefon controalele trec pe randul urmator, nu ies din cadru */}
        <div className="flex min-w-0 items-center gap-1.5 max-lg:flex-wrap">
          <SelectField ariaLabel={t('list.newType')} value={newType} onChange={setNewType} disabled={readOnly} className="w-56" testId="new-type">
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
          <Button
            type="button"
            size="sm"
            variant="walnut"
            onClick={() => onAdd(newType)}
            disabled={readOnly || full || roomsFull}
            title={full ? t('quickAdd.draftFullTitle', { max: MAX_DRAFT_CABINETS }) : roomsFull ? t('quickAdd.errors.ROOMS_FULL', { max: MAX_DRAFT_ROOMS }) : undefined}
            data-testid="add-cabinet"
          >
            <Plus className="h-4 w-4" />
            {t('list.add')}
          </Button>
          {onAddSeries && <SeriesInput draft={draft} tip={newType} roomId={addRoom} disabled={readOnly} onAdd={(widths) => onAddSeries(newType, widths)} />}
          {onApplyTemplate && <TemplatesMenu draft={draft} disabled={readOnly} onApply={onApplyTemplate} canSave={canSaveTemplate} />}
          {quickActions}
        </div>
        <div className="ml-auto flex items-center gap-1 text-meta" role="group" aria-label={t('list.groupBy')}>
          <span className="text-muted-foreground">{t('list.groupBy')}</span>
          {(['zone', 'front'] as const).map((g) => (
            <Button key={g} type="button" size="sm" variant={groupBy === g ? 'secondary' : 'ghost'} className="h-7 px-2" aria-pressed={groupBy === g} onClick={() => setGroupBy(g)} data-testid={`group-by-${g}`}>
              {t(`list.groupBy_${g}`)}
            </Button>
          ))}
        </div>
      </div>

      {/* editarea in bloc: doar cand exista selectie */}
      {selected.size > 0 && (
        <div className="flex flex-wrap items-center gap-2 border-b border-border bg-walnut-soft/40 px-3 py-2" data-testid="bulk-bar">
          <div className="text-ui font-medium">{t('bulk.selected', { n: selected.size })}</div>
          <SelectField ariaLabel={t('bulk.front')} value="" onChange={(v) => v && onBulk({ palFrontId: v === '-' ? '' : v })} disabled={readOnly} className="w-44" testId="bulk-front">
            <option value="">{t('bulk.front')}</option>
            <option value="-">{t('panel.projectDefault')}</option>
            <MaterialOptions items={catalogItems} current={undefined} catalog={catalog} groups={['SHEET', 'MDF_FINISHED']} />
          </SelectField>
          <SelectField ariaLabel={t('bulk.carcass')} value="" onChange={(v) => v && onBulk({ palId: v === '-' ? '' : v })} disabled={readOnly} className="w-40" testId="bulk-carcass">
            <option value="">{t('bulk.carcass')}</option>
            <option value="-">{t('panel.projectDefault')}</option>
            <MaterialOptions items={catalogItems} current={undefined} catalog={catalog} groups={['SHEET']} />
          </SelectField>
          <SelectField ariaLabel={t('bulk.opening')} value="" onChange={(v) => v && onBulk({ optiuni: { deschidere: v } })} disabled={readOnly} className="w-36" testId="bulk-opening">
            <option value="">{t('bulk.opening')}</option>
            {OPTION_VALUES.deschidere.map((v) => (
              <option key={v} value={v}>
                {t(`optionValues.deschidere.${v}`)}
              </option>
            ))}
          </SelectField>
          <NumField bulk ariaLabel={t('bulk.depth')} placeholder={t('bulk.depth')} value={undefined} min={MM_MIN} max={MM_MAX} onCommit={(v) => onBulk({ adancime: v })} disabled={readOnly} className="w-32" testId="bulk-depth" />
          {/* stergerea, departe de „Goleste selectia” si cu text; peste un corp cere confirmare */}
          <Button type="button" size="sm" variant="outline" className="border-crimson/40 text-crimson hover:bg-crimson-soft" onClick={removeSelected} disabled={readOnly} data-testid="bulk-remove">
            <Trash2 className="h-4 w-4" />
            {t('bulk.removeN', { n: selected.size })}
          </Button>
          <div className="ml-auto">
            <Button type="button" size="sm" variant="ghost" onClick={clearSelection} data-testid="bulk-clear">
              <X className="h-4 w-4" />
              {t('bulk.clear')}
            </Button>
          </div>
        </div>
      )}
      <ActionConfirmDialog
        open={confirmRemove}
        onOpenChange={setConfirmRemove}
        title={t('bulk.removeConfirmTitle', { n: selected.size })}
        confirmLabel={t('bulk.removeConfirm', { n: selected.size })}
        cancelLabel={t('bulk.removeCancel')}
        pendingLabel={t('bulk.removeConfirm', { n: selected.size })}
        pending={false}
        error={null}
        tone="danger"
        onConfirm={() => {
          onRemove(selected);
          setConfirmRemove(false);
        }}
      >
        {t('bulk.removeConfirmBody')}
      </ActionConfirmDialog>

      {notices}

      <div className="min-h-0 flex-1 overflow-y-auto" data-testid="cabinet-rows">
        {draft.corpuri.length === 0 && <p className="p-6 text-center text-ui text-muted-foreground">{t('list.empty')}</p>}
        {groups.map((g) => (
          <div key={g.key} data-testid="cabinet-group" data-group={g.key}>
            <div className="sticky top-0 z-10 flex items-center gap-2 border-b border-border bg-surface-2/95 px-3 py-1.5 text-ui font-medium backdrop-blur">
              <GroupCheckbox ids={g.ids} disabled={readOnly} label={t('list.selectGroupNamed', { name: groupName(g) })} />
              <div className="min-w-0 flex-1 truncate">{groupTitle(g)}</div>
              <span className="text-meta text-muted-foreground">{t('list.count', { n: g.ids.length })}</span>
              {/* etapa 2a, punctul 0: suma grupei calculata pentru alta ciorna se estompeaza ca preturile randurilor */}
              <span
                className={cn('relative w-32 text-right font-mono tabular-nums', !pricingCurrent && g.subtotal !== null && dimGroup(g.key) && STALE_VALUE)}
                data-testid="group-subtotal"
                data-stale={(!pricingCurrent && g.subtotal !== null) || undefined}
                title={!pricingCurrent && g.subtotal !== null ? t('panel.recalculating') : undefined}
              >
                {g.subtotal === null ? '…' : f.money(g.subtotal)}
                {!pricingCurrent && g.subtotal !== null && <span className="sr-only"> ({t('panel.recalculating')})</span>}
              </span>
            </div>
            {g.ids.map((id) => {
              const c = byId.get(id)!;
              const v = views.get(id);
              const front = frontOf(c, draft, v, catalog);
              const carcass = carcassOf(c, draft, v, catalog);
              const hw = mainHardware(v);
              const qty = c.cantitate ?? 1;
              const label = rowName(c);
              // OR-Z: zonele pe scurt („3 coloane: haine · polițe · 4 sertare”)
              // doar unde motorul citeste zonele (carcasa standard); pe celelalte tipuri le ignora
              const zonesText = zonesAllowed(c.tip) ? zonesSummary(zonesOf(c), (k, v) => tz(k, v)) : null;
              // etapa 2a (list-row-first-warning-unsorted): aceeasi ordine ca in panou — cele care schimba pretul primele
              const warnings = sortWarnings(v?.warnings ?? []);
              const firstChangesPrice = warnings.length > 0 && affectsPrice(warnings[0]);
              return (
                <div
                  key={id}
                  data-testid="cabinet-row"
                  data-id={id}
                  data-front-kind={front.kind}
                  data-active={activeId === id || undefined}
                  onClick={(e) => {
                    if ((e.target as HTMLElement).closest('input,select,button,label')) return;
                    openRow(id);
                  }}
                  className={cn(
                    // OR-4 2d: sub 1024 px randul are trei coloane (bifa, corpul, pretul) si se atinge usor cu degetul (cel putin 56 px);
                    // latimea, cantitatea, frontul si orele se schimba in panoul pe tot ecranul
                    'grid min-h-14 cursor-pointer grid-cols-[44px_minmax(0,1fr)_auto] items-center gap-2 border-b border-l-4 border-b-border/70 py-2 pl-1 pr-3 hover:bg-surface-2 lg:min-h-0 lg:grid-cols-[28px_minmax(0,1fr)_72px_52px_168px_60px_112px] lg:py-1.5 lg:pl-2',
                    FRONT_EDGE[front.kind],
                    activeId === id && 'bg-walnut-soft/50 hover:bg-walnut-soft/60',
                    selected.has(id) && 'ring-1 ring-inset ring-walnut/40',
                  )}
                >
                  {/* pe telefon bifa are o zona de atingere de 44 px (eticheta), pe PC ramane cat caseta */}
                  <label className="flex h-11 w-11 items-center justify-center lg:h-auto lg:w-auto">
                    <input type="checkbox" className="h-5 w-5 accent-walnut lg:h-4 lg:w-4" aria-label={t('list.selectRow', { name: label })} checked={selected.has(id)} disabled={readOnly} onChange={() => toggle(id)} data-testid="row-checkbox" />
                  </label>
                  <div className="min-w-0">
                    <div className="flex min-w-0 items-center gap-2">
                      <button
                        type="button"
                        className="min-w-0 truncate rounded-sm text-left text-ui font-medium hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-walnut/40"
                        onClick={() => openRow(id)}
                        aria-current={activeId === id ? 'true' : undefined}
                        aria-label={t('list.openRow', { name: label })}
                        data-testid="row-open"
                      >
                        {cabinetName(c, unknownType, typeName)}
                      </button>
                      {front.kind !== 'NONE' && <MaterialTag kind={front.kind} color={front.colorHex} />}
                      {/* OR-P: produsul fara pret — oferta nu se trimite clientului pana la completare */}
                      <RowImportMarks cabinet={c} changed={!!changedIds?.has(id)} />
                      {v?.toComplete && (
                        <span className="shrink-0 rounded bg-amber-soft px-1 text-micro font-semibold text-brass-ink" title={t('furniture.toCompleteHint')} data-testid="row-to-complete">
                          {t('furniture.toComplete')}
                        </span>
                      )}
                    </div>
                    <div className="flex min-w-0 items-center gap-1 truncate text-meta text-muted-foreground">
                      <span className="font-mono">{f.dims(c.latime, c.inaltime, c.adancime)}</span>
                      {zonesText && (
                        <>
                          <span aria-hidden>·</span>
                          <span className="truncate" data-testid="row-zones" title={zonesText}>
                            {zonesText}
                          </span>
                        </>
                      )}
                      <span aria-hidden>·</span>
                      <span className="truncate" data-testid="row-carcass">
                        {front.kind === 'PRODUCT' ? `${t('list.product')}: ${name(front.id, front.name) ?? t('furniture.productMissing')}` : `${t('list.carcass')}: ${name(carcass.id, carcass.name) ?? t('panel.projectDefault')}`}
                      </span>
                      {hw && (
                        <>
                          <span aria-hidden>·</span>
                          <span className="truncate" data-testid="row-hardware">
                            {hw.count}× {hw.name}
                          </span>
                        </>
                      )}
                    </div>
                    {warnings.length > 0 && (
                      <div className={cn('flex min-w-0 items-center gap-1 text-meta', firstChangesPrice ? 'text-crimson' : 'text-brass-ink')} data-testid="row-warning" data-price={firstChangesPrice || undefined}>
                        <TriangleAlert className="h-3 w-3 shrink-0" aria-hidden />
                        {/* relative: textul ascuns ramane in lista derulata (nu lungeste pagina) */}
                        <span className="relative truncate" title={firstChangesPrice ? t('panel.warningPrice') : undefined}>
                          {firstChangesPrice && <span className="sr-only">{t('panel.warningPrice')} </span>}
                          {warnings[0]}
                        </span>
                        {warnings.length > 1 && (
                          // lista intreaga e in panou (deschis cu un clic sau cu Enter pe nume)
                          <span className="shrink-0 font-mono" aria-label={t('list.moreWarnings', { n: warnings.length - 1 })}>
                            +{warnings.length - 1}
                          </span>
                        )}
                      </div>
                    )}
                  </div>
                  <NumField ariaLabel={t('list.widthOf', { name: label })} value={c.latime} min={MM_MIN} max={MM_MAX} onCommit={(n) => onPatch(id, { latime: n })} disabled={readOnly} wrapperClassName="max-lg:hidden" testId="row-width" />
                  <NumField ariaLabel={t('list.qtyOf', { name: label })} value={qty} min={1} max={1_000} onCommit={(n) => onPatch(id, { cantitate: n })} disabled={readOnly} wrapperClassName="max-lg:hidden" testId="row-qty" />
                  <SelectField ariaLabel={t('list.frontOf', { name: label })} value={c.palFrontId ?? ''} onChange={(val) => onPatch(id, { palFrontId: val })} disabled={readOnly} className="max-lg:hidden" testId="row-front">
                    <option value="">{t('panel.projectDefault')}</option>
                    <MaterialOptions items={catalogItems} current={c.palFrontId} catalog={catalog} groups={['SHEET', 'MDF_FINISHED']} />
                  </SelectField>
                  {/* D-OR-18: orele de manopera le vad toti membrii (fara lei pentru cine nu vede costurile) */}
                  <span
                    className={cn('text-right font-mono text-meta tabular-nums text-muted-foreground max-lg:hidden', !pricingCurrent && v && STALE_VALUE)}
                    data-testid="row-hours"
                    data-stale={(!pricingCurrent && !!v) || undefined}
                    title={!pricingCurrent && v ? t('panel.recalculating') : viewCosts ? undefined : t('panel.hoursNoLei')}
                  >
                    {v ? f.hours(v.workHours * qty) : '—'}
                  </span>
                  {/* runda 3 (R3-7): pretul calculat pentru alta ciorna decat cea afisata se estompeaza, ca randul de final;
                      relative: textul ascuns (sr-only, pozitionat absolut) ramane in lista derulata, nu lungeste pagina */}
                  <span
                    className={cn('relative text-right font-mono text-ui tabular-nums', !pricingCurrent && v?.sale != null && STALE_VALUE)}
                    data-testid="row-sale"
                    data-stale={(!pricingCurrent && v?.sale != null) || undefined}
                    title={!pricingCurrent && v?.sale != null ? t('panel.recalculating') : undefined}
                  >
                    {v?.sale != null ? f.money(v.sale * qty) : '…'}
                    {!pricingCurrent && v?.sale != null && <span className="sr-only"> ({t('panel.recalculating')})</span>}
                  </span>
                </div>
              );
            })}
          </div>
        ))}
        {other ? (
          <div className="flex items-center justify-between gap-2 border-t border-border bg-surface-2/60 px-3 py-2 text-ui" data-testid="other-lines" data-other={pricingCurrent ? other : ''}>
            <span className="text-muted-foreground">{t('list.otherLines')}</span>
            <span className="font-mono font-semibold tabular-nums">{pricingCurrent ? f.money(other) : '…'}</span>
          </div>
        ) : null}
      </div>
    </section>
  );
}
