'use client';

import { ArrowLeft, PanelsTopLeft, SlidersHorizontal } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { findInProduction } from '@/lib/quoting/production-find';
import { holeCounts, type Part, type ProductionIndex } from '@/lib/quoting/production-model';
import { cn } from '@/lib/utils';
import { Btn, SearchInput, SelectInput } from '../../../admin/_ui';
import { StateIcon, moveFocus, partState, useProductionText, type Highlight } from './bits';
import { DrillPlayer, drillGroups } from './drill-player';
import { PartDetail } from './part-detail';
import { ViewSwitch, usePlace } from './player-parts';

// docs/23 — fila „Găurire”: piesele cu programe, intr-o lista scurta care se cauta si se filtreaza. Piesa aleasa se vede in
// doua feluri: „Tot desenul” (desenul mare, programul 1 / 2 si tabelul gaurilor) sau „Pe rând” (drill-player.tsx: cum se
// pune placa, apoi cate o grupa de gauri). Pe telefon: lista, apoi piesa.

// randurile puse din prima: la 1.000 de piese lista intreaga ar ingheta pagina
const PAGE = 150;

type View = 'plan' | 'step';

export interface DrillingTabProps {
  index: ProductionIndex;
  stale: boolean;
  part: Part | null;
  side: 1 | 2;
  onSide: (side: 1 | 2) => void;
  onPart: (id: string | null) => void;
  highlight: Highlight | null;
  onHighlight: (h: Highlight | null) => void;
  onShow3d: (partId: string) => void;
  narrow: boolean;
  detail: boolean;
  onDetail: (open: boolean) => void;
}

export function DrillingTab({ index, stale, part, side, onSide, onPart, highlight, onHighlight, onShow3d, narrow, detail, onDetail }: DrillingTabProps) {
  const t = useTranslations('Quoting.production');
  const x = useProductionText();
  const [search, setSearch] = useState('');
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [cabinetId, setCabinetId] = useState('');
  const [materialId, setMaterialId] = useState('');
  const [onlyHoles, setOnlyHoles] = useState(true);
  const [onlyProblems, setOnlyProblems] = useState(false);
  const [limit, setLimit] = useState(PAGE);
  const place = usePlace('drill', index.dto.fingerprint);
  // alegerea vederii prin apasare muta focusul pe „Înainte”; cu sagetile, focusul ramane pe alegere
  const [byClick, setByClick] = useState(false);
  const view: View = place.open ? 'step' : 'plan';
  const back = useRef<HTMLButtonElement>(null);
  const body = useRef<HTMLUListElement>(null);
  const ids = useId();
  const model = index.dto.model;
  // corpul filtrat poate disparea la recalculare
  const cabinetOk = cabinetId && index.cabinets.has(cabinetId) ? cabinetId : '';
  const materials = useMemo(() => [...new Map(model.parts.flatMap((p) => (p.materialId ? [[p.materialId, p.materialName] as const] : [])))].sort((a, b) => a[1].localeCompare(b[1])), [model]);
  const materialOk = materials.some(([id]) => id === materialId) ? materialId : '';
  const nameOf = (p: Part): string => [x.partName(p), x.partSide(p)].filter(Boolean).join(', ');
  // aceeasi cautare ca in toata pagina: codul exact, codul inceput sau cuvinte din nume
  const found = useMemo(() => {
    if (!search.trim()) return null;
    const r = findInProduction(index, search, (p) => `${x.partName(p)} ${x.partSide(p)}`);
    return new Set([r.exact, ...r.more].flatMap((f) => (f?.kind === 'part' ? [f.partId] : [])));
  }, [index, search, x]);
  const rows = useMemo(
    () =>
      model.parts.filter((p) => {
        if (cabinetOk && p.cabinetId !== cabinetOk) return false;
        if (materialOk && p.materialId !== materialOk) return false;
        if (onlyHoles && !p.ops.length) return false;
        if (found && !found.has(p.id)) return false;
        return !onlyProblems || partState(index, p) !== null;
      }),
    [index, model, cabinetOk, materialOk, onlyHoles, onlyProblems, found],
  );
  useEffect(() => setLimit(PAGE), [cabinetOk, materialOk, onlyHoles, onlyProblems, found]);
  useEffect(() => {
    if (narrow && detail) back.current?.focus();
  }, [narrow, detail]);
  // piesa aleasa din alta fila ajunge la vedere in lista (si peste primele randuri)
  const partId = part?.id;
  useEffect(() => {
    if (!partId) return;
    const at = rows.findIndex((p) => p.id === partId);
    if (at >= limit) return setLimit(at + 20);
    if (at >= 0) body.current?.querySelector(`[data-part="${CSS.escape(partId)}"]`)?.scrollIntoView?.({ block: 'nearest' });
  }, [partId, rows, limit]);
  // locul cerut din alta parte a paginii (fluxul de lucru): piesa lui devine piesa aleasa, o singura data
  const handled = useRef<object | null>(null);
  useEffect(() => {
    if (!place.outside || handled.current === place.outside) return;
    handled.current = place.outside;
    if (place.outside.partId && index.parts.has(place.outside.partId)) onPart(place.outside.partId);
    onDetail(true);
  });

  // pe ecran mare partea dreapta nu sta goala: pana la o alegere se vede prima piesa din lista. Ce se apasa pe ea o si alege,
  // ca 3D-ul sa arate aceeasi piesa
  // In „Pe rând”, Esc lasa pagina fara piesa aleasa, dar placa din fata omului ramane aceeasi
  const held = (place.at?.partId && index.parts.get(place.at.partId)) || null;
  const seen = part ?? held ?? (narrow ? null : (rows[0] ?? null));
  const onSeen = <T,>(set: (value: T) => void) => (value: T) => {
    if (!part && seen) onPart(seen.id);
    set(value);
  };

  const clear = () => {
    setSearch('');
    setCabinetId('');
    setMaterialId('');
    setOnlyHoles(false);
    setOnlyProblems(false);
  };
  const choose = (id: string) => {
    onPart(id);
    onDetail(true);
  };
  const setView = (to: View, click: boolean) => {
    setByClick(click);
    if (to === 'plan') return place.close();
    if (!part && seen) onPart(seen.id);
    // pe ecran lat piesa e deja in fata omului: ramane si dupa ce intoarce tableta in picioare
    if (!narrow) onDetail(true);
    place.go({ ...(seen ? { partId: seen.id } : {}), n: 0 });
  };
  const viewSwitch = (
    <ViewSwitch<View>
      label={t('drill.view.label')}
      value={view}
      options={[
        { value: 'plan', label: t('drill.view.plan') },
        { value: 'step', label: t('drill.view.step') },
      ]}
      onChange={setView}
      testId="drilling-view"
    />
  );

  const filtered = [cabinetOk, materialOk, onlyProblems, !onlyHoles].filter(Boolean).length;
  const filters = (
    <div className="adm-pr-pl-filters" data-testid="drilling-filters">
      <div className="adm-pr-pl-searchrow">
        <SearchInput className="adm-pr-pl-search" label={t('drill.search')} value={search} onChange={(e) => setSearch(e.target.value)} autoComplete="off" spellCheck={false} data-testid="drilling-search" />
        {narrow && (
          <button type="button" className="adm-pr-pl-filterbtn" aria-expanded={filtersOpen} onClick={() => setFiltersOpen((v) => !v)} data-testid="drilling-filters-toggle">
            <SlidersHorizontal aria-hidden />
            {t('drill.filters')}
            {filtered > 0 && <b>{filtered}</b>}
          </button>
        )}
      </div>
      <div className="adm-pr-pl-filterset" hidden={narrow && !filtersOpen}>
        <SelectInput value={cabinetOk} onChange={(e) => setCabinetId(e.target.value)} aria-label={t('drilling.cabinet')} data-testid="drilling-cabinet">
          <option value="">{t('drilling.allCabinets')}</option>
          {model.cabinets.map((c) => (
            <option key={c.id} value={c.id}>
              {c.no} {x.cabinetName(c)}
            </option>
          ))}
        </SelectInput>
        <SelectInput value={materialOk} onChange={(e) => setMaterialId(e.target.value)} aria-label={t('parts.material')} data-testid="drilling-material">
          <option value="">{t('drilling.allMaterials')}</option>
          {materials.map(([id, name]) => (
            <option key={id} value={id}>
              {name}
            </option>
          ))}
        </SelectInput>
        <button type="button" aria-pressed={onlyHoles} className={cn('adm-tag', onlyHoles && 'adm-selected')} onClick={() => setOnlyHoles((v) => !v)} data-testid="drilling-only-holes">
          {t('drilling.onlyHoles')}
        </button>
        <button type="button" aria-pressed={onlyProblems} className={cn('adm-tag', onlyProblems && 'adm-selected')} onClick={() => setOnlyProblems((v) => !v)} data-testid="drilling-only-problems">
          {t('drilling.onlyProblems')}
        </button>
      </div>
      <span className="adm-pr-pl-shown" role="status" data-testid="drilling-shown">
        {t('drilling.shown', { shown: rows.length, total: model.parts.length })}
      </span>
    </div>
  );

  const list = (
    <div className="adm-pr-pl-list" data-stale={stale || undefined}>
      {narrow && <div className="adm-pr-pl-listtop">{viewSwitch}</div>}
      {filters}
      <div className="adm-pr-pl-rows" onKeyDown={(e) => moveFocus(e, '[data-testid="drilling-open"]')}>
        {rows.length === 0 ? (
          <div className="adm-pr-pl-none" data-testid="drilling-none">
            <p>{t('drilling.none')}</p>
            <Btn onClick={clear}>{t('drilling.clear')}</Btn>
          </div>
        ) : (
          <ul ref={body} aria-label={t('drilling.label')} data-testid="drilling-list">
            {rows.slice(0, limit).map((p) => {
              const on = p.id === seen?.id;
              const state = partState(index, p);
              const about = `${ids}${p.id}`;
              const holes = holeCounts(p);
              const facts = [
                t('drill.groups', { n: drillGroups(index, p.id) }),
                holes.total ? t('drill.count', { n: holes.total }) : '',
                index.programsOf(p.id).length > 1 ? t('drill.turned') : '',
              ];
              return (
                <li key={p.id} className="adm-pr-pl-row" data-testid="drilling-row" data-part={p.id} data-on={on || undefined}>
                  {/* butonul e doar codul; atingerea merge pe tot randul (players.css) */}
                  <button type="button" className="adm-pr-pl-code" aria-current={on || undefined} aria-describedby={about} onClick={() => choose(p.id)} data-testid="drilling-open">
                    {p.id}
                  </button>
                  <span id={about} className="adm-pr-pl-about">
                    <span className="adm-pr-pl-rowname" title={nameOf(p)}>
                      {nameOf(p)}
                      {p.quantity > 1 && <b> ×{p.quantity}</b>}
                    </span>
                    <span className="adm-pr-pl-rowsub">{p.ops.length ? facts.filter(Boolean).join(' · ') : t('drill.noHoles')}</span>
                  </span>
                  {state && <StateIcon state={state} label={t(state === 'ERROR' ? 'parts.blocked' : 'parts.warned')} />}
                </li>
              );
            })}
          </ul>
        )}
        {rows.length > limit && (
          <div className="adm-pr-pl-more">
            <Btn onClick={() => setLimit((n) => n + PAGE)} data-testid="drilling-more">
              {t('drilling.more', { n: Math.min(PAGE, rows.length - limit) })}
            </Btn>
          </div>
        )}
      </div>
    </div>
  );

  const queue = useMemo(() => rows.filter((p) => p.ops.length > 0), [rows]);
  const player = seen && view === 'step' && (
    <DrillPlayer
      index={index}
      queue={queue}
      part={seen}
      stale={stale}
      place={place.at}
      onPlace={place.go}
      onPart={onPart}
      onSide={onSide}
      onShow3d={onShow3d}
      focusNext={byClick || narrow}
      onList={narrow ? () => onDetail(false) : undefined}
      onMachine={() => {
        // piesa aleasa ramane cu fata la care s-a ajuns: alegerea ei din nou ar intoarce-o la prima
        if (!part) onPart(seen.id);
        onDetail(true);
      }}
      lead={
        narrow ? (
          <button type="button" className="adm-pr-pl-icon" onClick={() => setView('plan', true)} aria-label={t('drill.view.plan')} title={t('drill.view.plan')} data-testid="player-whole">
            <PanelsTopLeft aria-hidden />
          </button>
        ) : (
          viewSwitch
        )
      }
    />
  );
  const whole = seen ? (
    <PartDetail index={index} part={seen} side={side} onSide={onSeen(onSide)} highlight={highlight} onHighlight={onSeen(onHighlight)} large lead={narrow ? undefined : viewSwitch} onShow3d={() => onShow3d(seen.id)} />
  ) : (
    <p className="adm-pr-pl-none">{t('drilling.choose')}</p>
  );

  // un singur arbore pe orice latime: tableta intoarsa in maini nu inchide playerul si nici „Modul la mașină”
  const open = !narrow || (detail && !!part);
  return (
    <div className={narrow ? 'contents' : 'adm-pr-pl-split'} data-view={narrow ? undefined : view}>
      {(!narrow || !open) && list}
      {open && (
        <div className={cn('adm-pr-pl-fill', !player && 'adm-pr-pl-scroll', !player && !narrow && 'adm-pr-pl-whole')} data-testid="drilling-detail" data-stale={(!player && stale) || undefined}>
          {narrow && !player && (
            <div className="adm-pr-pl-listtop adm-pr-pl-sticky">
              <button ref={back} type="button" className="adm-pr-pl-icon" onClick={() => onDetail(false)} aria-label={t('drilling.back')} title={t('drilling.back')} data-testid="drilling-back">
                <ArrowLeft aria-hidden />
              </button>
              {viewSwitch}
            </div>
          )}
          {player || (narrow ? <div className="adm-pr-pl-whole">{whole}</div> : whole)}
        </div>
      )}
    </div>
  );
}
