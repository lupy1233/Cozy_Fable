'use client';

import type { SceneVisuals } from '@marketplace/pricing';
import { ArrowLeft, Search } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { CabinetViewer } from '@/components/production3d/cabinet-viewer';
import { Button } from '@/components/ui/button';
import { cabinetRooms, holeCounts, type Cabinet, type Part, type ProductionIndex } from '@/lib/quoting/production-model';
import { cn } from '@/lib/utils';
import { Chip, EdgeIcon, StateIcon, moveFocus, partState, useProductionText, type Highlight } from './bits';
import { PartDetail } from './part-detail';

// docs/23 — fila „Corpuri”: lista pe camere, corpul in 3D (cat mai mare) si piesele lui cu desenul de gaurire. Piesa aleasa
// in 3D e aleasa si in tabel si pe desen, si invers. Pe telefon: lista, apoi corpul, cu buton de intoarcere.

export interface CabinetsTabProps {
  index: ProductionIndex;
  // rezultatul e al altei ciorne (se recalculeaza): tabelul si desenul se estompeaza
  stale: boolean;
  visuals: SceneVisuals;
  cabinet: Cabinet;
  part: Part | null;
  side: 1 | 2;
  onSide: (side: 1 | 2) => void;
  onCabinet: (id: string) => void;
  onPart: (id: string | null) => void;
  highlight: Highlight | null;
  onHighlight: (h: Highlight | null) => void;
  onOpenDrilling: (partId: string) => void;
  /** „Alegeri pentru găurire”, sub corp */
  choices: ReactNode;
  narrow: boolean;
  detail: boolean;
  onDetail: (open: boolean) => void;
}

const DIM = 'opacity-50 transition-opacity delay-300 duration-200';

export function CabinetsTab(props: CabinetsTabProps) {
  const { index, stale, visuals, cabinet, part, side, onSide, onCabinet, onPart, highlight, onHighlight, onOpenDrilling, choices, narrow, detail, onDetail } = props;
  const t = useTranslations('Quoting.production');
  const x = useProductionText();
  const back = useRef<HTMLButtonElement>(null);
  const wasDetail = useRef(detail);
  // telefon: intrarea in corp duce focusul pe „Înapoi”, iesirea il intoarce pe randul corpului
  useEffect(() => {
    if (!narrow || wasDetail.current === detail) return;
    wasDetail.current = detail;
    if (detail) back.current?.focus();
    else document.querySelector<HTMLElement>('[data-testid="production-cabinet"][aria-current="true"]')?.focus();
  }, [detail, narrow]);

  const list = <CabinetNavigator index={index} current={cabinet.id} onChoose={(id) => { onCabinet(id); onDetail(true); }} />;
  const heading = (
    <div className="flex min-w-0 flex-1 flex-wrap items-baseline gap-x-2">
      <h2 className="min-w-0 truncate text-sm font-semibold">
        <span className="font-mono">{cabinet.no}</span> {x.cabinetName(cabinet)}
      </h2>
      <span className="whitespace-nowrap font-mono text-meta tabular-nums text-muted-foreground">
        {x.cabinetSize(index, cabinet)} mm{cabinet.quantity > 1 ? ` · ${t('list.quantity', { n: cabinet.quantity })}` : ''}
      </span>
    </div>
  );
  const viewer = <CabinetViewer model={index.dto.model} cabinetId={cabinet.id} visuals={visuals} selectedPartId={part?.id ?? null} onSelectPart={onPart} highlight={highlight} className="h-full min-h-0 w-full rounded-none border-0" />;
  const partDetail = part && (
    <PartDetail index={index} part={part} side={side} onSide={onSide} highlight={highlight} onHighlight={onHighlight} onOpenLarge={() => onOpenDrilling(part.id)} />
  );
  const state = index.stateOf(cabinet.id);

  if (narrow) {
    if (!detail) return <div className="h-full min-h-0">{list}</div>;
    return (
      <div className="flex h-full min-h-0 flex-col overflow-y-auto" data-testid="production-cabinet-detail">
        <div className="sticky top-0 z-10 flex items-center gap-2 border-b border-border bg-surface px-2 py-1">
          {/* pe un ecran scund se deruleaza toata pagina: focusul de la intrarea in corp o aduce la capul lui, sub antet */}
          <Button ref={back} type="button" size="sm" variant="ghost" className="scroll-mt-20 px-2" onClick={() => onDetail(false)} aria-label={t('list.back')} data-testid="production-list-back">
            <ArrowLeft className="h-4 w-4" aria-hidden />
          </Button>
          {heading}
          <StateIcon state={state} label={`${t(`state.${state}`)}. ${t(`stateHint.${state}`)}`} />
        </div>
        <div className="h-[48dvh] min-h-[300px] shrink-0 border-b border-border">{viewer}</div>
        {choices}
        <ul className={cn('flex flex-col', stale && DIM)} aria-label={t('parts.label', { no: cabinet.no })} data-testid="production-parts">
          {index.partsOf(cabinet.id).map((p) => (
            <li key={p.id} className="border-t border-border first:border-t-0">
              <PartRowNarrow index={index} part={p} selected={p.id === part?.id} onSelect={() => onPart(p.id === part?.id ? null : p.id)} />
              {p.id === part?.id && <div className="border-t border-border/60 bg-surface-2/40 px-3 py-2">{partDetail}</div>}
            </li>
          ))}
        </ul>
      </div>
    );
  }

  return (
    <div className="grid h-full min-h-0 grid-cols-[224px_minmax(0,1fr)_minmax(320px,372px)] min-[1440px]:grid-cols-[256px_minmax(0,1fr)_424px]">
      <div className="min-h-0 border-r border-border">{list}</div>
      <div className="flex min-h-0 min-w-0 flex-col">
        <div className="flex h-9 shrink-0 items-center gap-2 border-b border-border px-3">
          <StateIcon state={state} label={`${t(`state.${state}`)}. ${t(`stateHint.${state}`)}`} />
          {heading}
        </div>
        <div className="min-h-0 flex-1">{viewer}</div>
        {choices}
      </div>
      <div className={cn('flex min-h-0 flex-col border-l border-border', stale && DIM)} data-stale={stale || undefined}>
        <PartsTable index={index} cabinet={cabinet} selected={part?.id ?? null} onSelect={onPart} />
        <div className={cn('shrink-0 overflow-y-auto border-t border-border px-3 py-2', part ? 'max-h-[58%]' : '')}>
          {partDetail ?? <p className="text-meta text-muted-foreground">{t('parts.choose')}</p>}
        </div>
      </div>
    </div>
  );
}

/* ------------------------------ lista corpurilor ------------------------------ */
function CabinetNavigator({ index, current, onChoose }: { index: ProductionIndex; current: string; onChoose: (id: string) => void }) {
  const t = useTranslations('Quoting.production');
  const x = useProductionText();
  const [search, setSearch] = useState('');
  const [onlyProblems, setOnlyProblems] = useState(false);
  const rooms = useMemo(() => cabinetRooms(index, search, onlyProblems, x.cabinetName), [index, search, onlyProblems, x]);
  return (
    <nav className="flex h-full min-h-0 flex-col" aria-label={t('list.label')} data-testid="production-cabinets">
      <div className="flex shrink-0 flex-col gap-1.5 border-b border-border p-2">
        <label className="relative block">
          <Search className="pointer-events-none absolute left-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" aria-hidden />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            onKeyDown={(e) => {
              // primul Esc goleste cautarea; pe campul gol, Esc e al spatiului de lucru (inchide Producția)
              if (e.key !== 'Escape' || !search) return;
              e.preventDefault();
              setSearch('');
            }}
            placeholder={t('list.search')}
            aria-label={t('list.search')}
            className="h-8 w-full rounded-md border border-border-2 bg-surface pl-7 pr-2 text-ui focus-visible:border-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-foreground/5"
            data-testid="production-search"
          />
        </label>
        <Chip active={onlyProblems} onClick={() => setOnlyProblems((v) => !v)} testId="production-only-problems" className="self-start">
          {t('list.onlyProblems')}
        </Chip>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto" onKeyDown={(e) => moveFocus(e, '[data-testid="production-cabinet"]')}>
        {rooms.length === 0 && (
          <div className="flex flex-col items-start gap-2 p-3 text-ui text-muted-foreground" data-testid="production-no-match">
            <p>{t('list.none')}</p>
            <Button type="button" size="sm" variant="outline" onClick={() => { setSearch(''); setOnlyProblems(false); }}>{t('list.clear')}</Button>
          </div>
        )}
        {rooms.map((g) => (
          <section key={g.key || 'none'} aria-label={g.name || t('list.noRoom')}>
            <h3 className="sticky top-0 z-[1] truncate border-b border-border bg-surface-2 px-3 py-1 text-micro font-medium uppercase tracking-[0.06em] text-muted-foreground">{g.name || t('list.noRoom')}</h3>
            <ul>
              {g.cabinets.map((c) => {
                const state = index.stateOf(c.id);
                const on = c.id === current;
                return (
                  <li key={c.id}>
                    <button
                      type="button"
                      onClick={() => onChoose(c.id)}
                      aria-current={on || undefined}
                      data-testid="production-cabinet"
                      data-cabinet={c.no}
                      className={cn(
                        'flex w-full items-center gap-2 border-l-2 px-2.5 py-1.5 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-walnut',
                        on ? 'border-l-walnut bg-walnut-soft' : 'border-l-transparent hover:bg-secondary',
                      )}
                    >
                      <span className="w-7 shrink-0 font-mono text-xs font-semibold tabular-nums">{c.no}</span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-ui">{x.cabinetName(c)}</span>
                        <span className="block truncate font-mono text-meta tabular-nums text-muted-foreground">
                          {x.cabinetSize(index, c, true)}
                          {c.quantity > 1 ? ` · ${t('list.quantity', { n: c.quantity })}` : ''}
                        </span>
                      </span>
                      <StateIcon state={state} label={t(`state.${state}`)} />
                    </button>
                  </li>
                );
              })}
            </ul>
          </section>
        ))}
      </div>
    </nav>
  );
}

/* ------------------------------ piesele corpului ------------------------------ */
export function PartMark({ index, part }: { index: ProductionIndex; part: Part }) {
  const t = useTranslations('Quoting.production.parts');
  const state = partState(index, part);
  return state ? <StateIcon state={state} label={t(state === 'ERROR' ? 'blocked' : 'warned')} className="align-middle [&_svg]:h-3.5 [&_svg]:w-3.5" /> : null;
}

function PartsTable({ index, cabinet, selected, onSelect }: { index: ProductionIndex; cabinet: Cabinet; selected: string | null; onSelect: (id: string | null) => void }) {
  const t = useTranslations('Quoting.production.parts');
  const x = useProductionText();
  const body = useRef<HTMLTableSectionElement>(null);
  // piesa aleasa in 3D ajunge la vedere in tabel
  useEffect(() => {
    if (selected) body.current?.querySelector(`[data-part="${CSS.escape(selected)}"]`)?.scrollIntoView?.({ block: 'nearest' });
  }, [selected]);
  const th = 'border-b border-border bg-surface px-1.5 py-1.5 text-micro font-medium uppercase tracking-[0.04em] text-muted-foreground';
  return (
    <div className="min-h-[140px] flex-1 overflow-auto" onKeyDown={(e) => moveFocus(e, '[data-testid="part-open"]')}>
      <table className="w-full border-separate border-spacing-0 text-xs" aria-label={t('label', { no: cabinet.no })} data-testid="production-parts">
        <thead className="sticky top-0 z-[1]">
          <tr className="text-left">
            <th className={cn(th, 'pl-3')}>{t('code')}</th>
            <th className={th}>{t('name')}</th>
            <th className={cn(th, 'text-right')}>{t('pieces')}</th>
            <th className={cn(th, 'whitespace-nowrap text-right')} title={t('size')}>
              <span className="block">{t('finished')}</span>
              <span className="block font-normal opacity-70">{t('cut')}</span>
            </th>
            <th className={th} title={t('edgesHint')}>{t('edges')}</th>
            <th className={cn(th, 'pr-3 text-right')}>{t('holes')}</th>
          </tr>
        </thead>
        <tbody ref={body}>
          {index.partsOf(cabinet.id).map((p) => {
            const on = p.id === selected;
            const holes = holeCounts(p);
            const side = x.partSide(p);
            const td = cn('border-b border-border/60 px-1.5 py-1 align-top', on && 'bg-walnut-soft');
            return (
              <tr key={p.id} data-testid="part-row" data-part={p.id} data-selected={on || undefined} className="cursor-pointer [&:hover>td]:bg-secondary" onClick={() => onSelect(on ? null : p.id)}>
                <td className={cn(td, 'whitespace-nowrap pl-3')}>
                  <button
                    type="button"
                    aria-current={on || undefined}
                    className="rounded font-mono font-semibold tabular-nums focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-walnut"
                    onClick={(e) => {
                      e.stopPropagation();
                      onSelect(on ? null : p.id);
                    }}
                    data-testid="part-open"
                  >
                    {p.id}
                  </button>
                </td>
                <td className={cn(td, 'w-full max-w-0')}>
                  <span className="line-clamp-2 [text-wrap:balance]" title={`${x.partName(p)}${side ? `, ${side}` : ''}`}>
                    {x.partName(p)}
                    {side && <span className="text-muted-foreground">, {side}</span>}
                  </span>
                  <span className="block truncate text-meta text-muted-foreground" title={p.materialName}>{p.materialName}</span>
                </td>
                <td className={cn(td, 'text-right font-mono tabular-nums')}>{p.quantity}</td>
                <td className={cn(td, 'whitespace-nowrap text-right font-mono tabular-nums')}>
                  <span className="block">{x.size(p.length, p.width)}</span>
                  <span className="block text-meta text-muted-foreground">{x.size(p.cutLength, p.cutWidth)}</span>
                </td>
                <td className={td}><EdgeIcon edges={p.edges} label={x.edges(p.edges)} /></td>
                <td className={cn(td, 'whitespace-nowrap pr-3 text-right font-mono tabular-nums')}>
                  <span className="inline-flex items-center gap-1">
                    <PartMark index={index} part={p} />
                    {holes.total || <span className="text-muted-foreground">—</span>}
                  </span>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function PartRowNarrow({ index, part, selected, onSelect }: { index: ProductionIndex; part: Part; selected: boolean; onSelect: () => void }) {
  const t = useTranslations('Quoting.production.parts');
  const x = useProductionText();
  const side = x.partSide(part);
  const holes = holeCounts(part);
  return (
    <button type="button" onClick={onSelect} aria-expanded={selected} data-testid="part-open" data-part={part.id} className={cn('flex w-full items-start gap-2.5 px-3 py-2 text-left', selected && 'bg-walnut-soft')}>
      <span className="w-14 shrink-0 font-mono text-xs font-semibold tabular-nums">{part.id}</span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-ui">
          {x.partName(part)}
          {side && <span className="text-muted-foreground">, {side}</span>}
        </span>
        <span className="block text-meta text-muted-foreground">
          <span className="font-mono tabular-nums">{x.size(part.length, part.width)}</span> {t('finished')} · <span className="font-mono tabular-nums">{x.size(part.cutLength, part.cutWidth)}</span> {t('cut')}
        </span>
        <span className="block truncate text-meta text-muted-foreground">{part.materialName}</span>
      </span>
      <span className="flex shrink-0 flex-col items-end gap-1">
        <span className="font-mono text-xs tabular-nums">× {part.quantity}</span>
        <EdgeIcon edges={part.edges} label={x.edges(part.edges)} />
      </span>
      <span className="flex w-8 shrink-0 flex-col items-end gap-1 font-mono text-xs tabular-nums" title={t('holes')}>
        {holes.total || '—'}
        <PartMark index={index} part={part} />
      </span>
    </button>
  );
}
