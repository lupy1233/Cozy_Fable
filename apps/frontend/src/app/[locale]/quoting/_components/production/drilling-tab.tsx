'use client';

import { ArrowLeft } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { holeCounts, type Part, type ProductionIndex } from '@/lib/quoting/production-model';
import { cn } from '@/lib/utils';
import { SelectField } from '../fields';
import { Chip, StateIcon, moveFocus, partState, useProductionText, type Highlight } from './bits';
import { PartDetail } from './part-detail';

// docs/23 — fila „Găurire”: toate piesele diferite, cu programele lor. Lista se filtreaza (corp, material, cu gauri, cu
// probleme); piesa aleasa are desenul mare, programul 1 / 2 si tabelul gaurilor. Pe telefon: lista, apoi piesa.

// randurile puse din prima: la 1.000 de piese tabelul intreg ar ingheta pagina
const PAGE = 150;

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
  const [cabinetId, setCabinetId] = useState('');
  const [materialId, setMaterialId] = useState('');
  const [onlyHoles, setOnlyHoles] = useState(true);
  const [onlyProblems, setOnlyProblems] = useState(false);
  const [limit, setLimit] = useState(PAGE);
  const back = useRef<HTMLButtonElement>(null);
  const body = useRef<HTMLTableSectionElement>(null);
  const model = index.dto.model;
  // corpul filtrat poate disparea la recalculare
  const cabinetOk = cabinetId && index.cabinets.has(cabinetId) ? cabinetId : '';
  const materials = useMemo(() => [...new Map(model.parts.flatMap((p) => (p.materialId ? [[p.materialId, p.materialName] as const] : [])))].sort((a, b) => a[1].localeCompare(b[1])), [model]);
  const materialOk = materials.some(([id]) => id === materialId) ? materialId : '';
  const rows = useMemo(
    () =>
      model.parts.filter((p) => {
        if (cabinetOk && p.cabinetId !== cabinetOk) return false;
        if (materialOk && p.materialId !== materialOk) return false;
        if (onlyHoles && !p.ops.length) return false;
        return !onlyProblems || partState(index, p) !== null;
      }),
    [index, model, cabinetOk, materialOk, onlyHoles, onlyProblems],
  );
  useEffect(() => setLimit(PAGE), [cabinetOk, materialOk, onlyHoles, onlyProblems]);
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

  // pe ecran mare partea dreapta nu sta goala: pana la o alegere se vede prima piesa din lista. Ce se apasa pe ea o si alege,
  // ca 3D-ul sa arate aceeasi piesa
  const seen = part ?? (narrow ? null : (rows[0] ?? null));
  const onSeen = <T,>(set: (value: T) => void) => (value: T) => {
    if (!part && seen) onPart(seen.id);
    set(value);
  };

  const clear = () => {
    setCabinetId('');
    setMaterialId('');
    setOnlyHoles(false);
    setOnlyProblems(false);
  };
  const choose = (id: string) => {
    onPart(id);
    onDetail(true);
  };

  const filters = (
    <div className="flex shrink-0 flex-wrap items-center gap-2 border-b border-border px-3 py-2" data-testid="drilling-filters">
      <SelectField value={cabinetOk} onChange={setCabinetId} ariaLabel={t('drilling.cabinet')} className="w-36 min-[1440px]:w-44 max-lg:w-[calc(50%-4px)]" testId="drilling-cabinet">
        <option value="">{t('drilling.allCabinets')}</option>
        {model.cabinets.map((c) => (
          <option key={c.id} value={c.id}>
            {c.no} {x.cabinetName(c)}
          </option>
        ))}
      </SelectField>
      <SelectField value={materialOk} onChange={setMaterialId} ariaLabel={t('parts.material')} className="w-36 min-[1440px]:w-44 max-lg:w-[calc(50%-4px)]" testId="drilling-material">
        <option value="">{t('drilling.allMaterials')}</option>
        {materials.map(([id, name]) => (
          <option key={id} value={id}>
            {name}
          </option>
        ))}
      </SelectField>
      <Chip active={onlyHoles} onClick={() => setOnlyHoles((v) => !v)} testId="drilling-only-holes">
        {t('drilling.onlyHoles')}
      </Chip>
      <Chip active={onlyProblems} onClick={() => setOnlyProblems((v) => !v)} testId="drilling-only-problems">
        {t('drilling.onlyProblems')}
      </Chip>
      <span className="ml-auto text-meta text-muted-foreground" role="status" data-testid="drilling-shown">
        {t('drilling.shown', { shown: rows.length, total: model.parts.length })}
      </span>
    </div>
  );
  const shown = rows.slice(0, limit);
  const th = 'border-b border-border bg-surface px-2 py-1.5 text-micro font-medium uppercase tracking-[0.04em] text-muted-foreground';
  const list = (
    <div className="flex h-full min-h-0 flex-col">
      {filters}
      <div className={cn('min-h-0 flex-1 overflow-auto', stale && 'opacity-50')} onKeyDown={(e) => moveFocus(e, '[data-testid="drilling-open"]')}>
        {rows.length === 0 ? (
          <div className="flex flex-col items-start gap-2 p-4 text-ui text-muted-foreground" data-testid="drilling-none">
            <p>{t('drilling.none')}</p>
            <Button type="button" size="sm" variant="outline" onClick={clear}>
              {t('drilling.clear')}
            </Button>
          </div>
        ) : narrow ? (
          <ul data-testid="drilling-list">
            {shown.map((p) => {
              const n = holeCounts(p);
              const partSide = x.partSide(p);
              const state = partState(index, p);
              return (
                <li key={p.id} className="border-b border-border">
                  <button type="button" onClick={() => choose(p.id)} aria-current={p.id === partId || undefined} data-testid="drilling-open" className="flex w-full items-start gap-2.5 px-3 py-2 text-left">
                    <span className="w-14 shrink-0 font-mono text-xs font-semibold tabular-nums">{p.id}</span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-ui">
                        {x.partName(p)}
                        {partSide && <span className="text-muted-foreground">, {partSide}</span>}
                      </span>
                      <span className="block text-meta text-muted-foreground">{p.ops.length ? x.holes(p.ops) : t('drawing.noProgram')}</span>
                    </span>
                    <span className="flex shrink-0 flex-col items-end gap-1 font-mono text-xs tabular-nums">
                      {n.total || '—'}
                      {state && <StateIcon state={state} label={t(state === 'ERROR' ? 'parts.blocked' : 'parts.warned')} />}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        ) : (
          <table className="w-full border-separate border-spacing-0 text-xs" aria-label={t('drilling.label')} data-testid="drilling-list">
            <thead className="sticky top-0 z-[1]">
              <tr className="text-left">
                <th className={cn(th, 'pl-3')}>{t('parts.code')}</th>
                <th className={th}>{t('parts.name')}</th>
                <th className={th}>{t('drilling.cabinet')}</th>
                <th className={cn(th, 'text-right')}>{t('parts.pieces')}</th>
                <th className={cn(th, 'text-right')}>{t('parts.holes')}</th>
                <th className={th}>{t('drilling.kinds')}</th>
                <th className={cn(th, 'text-right')}>{t('drilling.sides')}</th>
                <th className={cn(th, 'pr-3')}>{t('drilling.state')}</th>
              </tr>
            </thead>
            <tbody ref={body}>
              {shown.map((p) => {
                const n = holeCounts(p);
                const on = p.id === seen?.id;
                const partSide = x.partSide(p);
                const state = partState(index, p);
                const programs = p.ops.length ? index.programsOf(p.id).length : 0;
                const td = cn('border-b border-border/60 px-2 py-1 align-top', on && 'bg-walnut-soft');
                return (
                  <tr key={p.id} data-testid="drilling-row" data-part={p.id} className="cursor-pointer [&:hover>td]:bg-secondary" onClick={() => choose(p.id)}>
                    <td className={cn(td, 'whitespace-nowrap pl-3')}>
                      <button
                        type="button"
                        aria-current={on || undefined}
                        onClick={(e) => {
                          e.stopPropagation();
                          choose(p.id);
                        }}
                        className="rounded font-mono font-semibold tabular-nums focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-walnut"
                        data-testid="drilling-open"
                      >
                        {p.id}
                      </button>
                    </td>
                    <td className={cn(td, 'w-[30%] max-w-0')}>
                      <span className="block truncate" title={partSide ? `${x.partName(p)}, ${partSide}` : x.partName(p)}>
                        {x.partName(p)}
                        {partSide && <span className="text-muted-foreground">, {partSide}</span>}
                      </span>
                      <span className="block truncate text-meta text-muted-foreground" title={p.materialName}>
                        {p.materialName}
                      </span>
                    </td>
                    <td className={cn(td, 'font-mono tabular-nums')}>{p.cabinetNo}</td>
                    <td className={cn(td, 'text-right font-mono tabular-nums')}>{p.quantity}</td>
                    <td className={cn(td, 'text-right font-mono tabular-nums')}>{n.total || '—'}</td>
                    <td className={cn(td, 'text-meta leading-snug text-muted-foreground')}>{x.holes(p.ops)}</td>
                    <td className={cn(td, 'text-right font-mono tabular-nums')}>{programs || '—'}</td>
                    <td className={cn(td, 'pr-3')}>
                      {state ? <StateIcon state={state} label={t(state === 'ERROR' ? 'parts.blocked' : 'parts.warned')} /> : p.ops.length ? <span className="whitespace-nowrap text-sage">{t('drilling.ok')}</span> : '—'}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
        {rows.length > limit && (
          <div className="p-3 text-center">
            <Button type="button" size="sm" variant="outline" onClick={() => setLimit((n) => n + PAGE)} data-testid="drilling-more">
              {t('drilling.more', { n: Math.min(PAGE, rows.length - limit) })}
            </Button>
          </div>
        )}
      </div>
    </div>
  );
  const view = seen ? (
    <PartDetail index={index} part={seen} side={side} onSide={onSeen(onSide)} highlight={highlight} onHighlight={onSeen(onHighlight)} large onShow3d={() => onShow3d(seen.id)} />
  ) : (
    <p className="text-ui text-muted-foreground">{t('drilling.choose')}</p>
  );

  if (narrow) {
    if (!detail || !part) return list;
    return (
      <div className="h-full min-h-0 overflow-y-auto" data-testid="drilling-detail">
        <div className="sticky top-0 z-10 flex items-center border-b border-border bg-surface px-2 py-1">
          <Button ref={back} type="button" size="sm" variant="ghost" className="px-2" onClick={() => onDetail(false)} data-testid="drilling-back">
            <ArrowLeft className="h-4 w-4" aria-hidden />
            {t('drilling.back')}
          </Button>
        </div>
        <div className={cn('px-3 py-3', stale && 'opacity-50')}>{view}</div>
      </div>
    );
  }
  return (
    <div className="grid h-full min-h-0 grid-cols-[minmax(0,1fr)_minmax(400px,46%)]">
      <div className="min-h-0 min-w-0">{list}</div>
      <div className={cn('min-h-0 overflow-y-auto border-l border-border px-4 py-3', stale && 'opacity-50')} data-testid="drilling-detail">
        {view}
      </div>
    </div>
  );
}
