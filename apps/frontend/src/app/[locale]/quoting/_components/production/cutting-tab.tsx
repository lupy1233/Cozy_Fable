'use client';

import { production } from '@marketplace/pricing';
import { Box, CircleX, Scissors, TriangleAlert } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useEffect, useId, useMemo, useState } from 'react';
import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/empty-state';
import { Link } from '@/i18n/routing';
import type { CutMark, Part, ProductionIndex } from '@/lib/quoting/production-model';
import { cn } from '@/lib/utils';
import { CheckField, SelectField } from '../fields';
import { EdgeIcon, useProductionText, useWidth } from './bits';
import { markPieces } from './cut-marks';

// docs/23 — fila „Debitare”: pe fiecare material, cate placi si cum se taie. Placile la fel sunt desenate o data („× 3”).
// Apasarea unei piese (pe desen sau in lista de sub placa) ii arata datele; de acolo se vede in 3D. Piesele care nu se taie
// asa cum sunt desenate (o eroare, alta cota) sunt hasurate, numarate deasupra planului, iar motivul sta pe fisa piesei.

// desenele puse din prima pentru un material; restul la cerere
const PAGE = 12;

type MaterialPlan = production.CutMaterialPlan;
type Sheet = production.CutSheet;
const MARK_LOOK = { ERROR: { icon: CircleX, color: 'text-crimson' }, WARN: { icon: TriangleAlert, color: 'text-amber' } } as const;
/** bucatile hasurate de pe placile unui material (o placa taiata de trei ori la fel = de trei ori piesele ei) */
const markedPieces = (index: ProductionIndex, m: MaterialPlan): number => m.sheets.reduce((s, sheet) => s + sheet.repeat * sheet.pieces.filter((p) => index.cutMark(p.partId)).length, 0);

export interface CuttingTabProps {
  index: ProductionIndex;
  stale: boolean;
  part: Part | null;
  onPart: (id: string | null) => void;
  onShow3d: (partId: string) => void;
  onOpenFiles: () => void;
  onOpenChecks: () => void;
  canEditRules: boolean;
  narrow: boolean;
}

export function CuttingTab({ index, stale, part, onPart, onShow3d, onOpenFiles, onOpenChecks, canEditRules, narrow }: CuttingTabProps) {
  const t = useTranslations('Quoting.production.cutting');
  const tFiles = useTranslations('Quoting.production');
  const x = useProductionText();
  const { model, plan } = index.dto;
  const [materialId, setMaterialId] = useState('');
  const [showCuts, setShowCuts] = useState(false);
  const [limit, setLimit] = useState(PAGE);
  const names = useMemo(() => new Map(model.materials.map((m) => [m.id, m])), [model]);
  const materials = plan.materials;
  // piesa aleasa in alta fila deschide materialul ei; altfel materialul ales, altfel primul
  const wanted = part && !materials.some((m) => m.materialId === materialId) ? part.materialId : materialId;
  const selected = materials.find((m) => m.materialId === wanted) ?? materials[0] ?? null;
  useEffect(() => setLimit(PAGE), [selected?.materialId]);
  // materialele care nu se taie din placa: se cer gata taiate, la cotele finite
  const readyMade = useMemo(() => model.parts.filter((p) => p.materialId !== null && names.get(p.materialId)?.sheet === null), [model, names]);
  const marked = useMemo(() => new Map(plan.materials.map((m) => [m.materialId, markedPieces(index, m)])), [index, plan]);

  if (!materials.length) {
    return (
      <div className="h-full overflow-y-auto">
        <EmptyState icon={Scissors} title={t('none')} hint={t('noneHint')} action={<Button type="button" size="sm" variant="outline" onClick={onOpenFiles}>{tFiles('tabs.files')}</Button>} />
        {readyMade.length > 0 && <div className="mx-auto max-w-xl px-4 pb-6"><ReadyMade index={index} parts={readyMade} /></div>}
      </div>
    );
  }
  const nameOf = (id: string) => names.get(id)?.name ?? id;
  const stats = (m: MaterialPlan) => [
    t('boards', { n: m.sheetCount }),
    t('usage', { pct: x.percent(m.usage) }),
    t('cutLength', { m: x.num(m.cutLengthM) }),
    t('offcuts', { n: m.sheets.reduce((s, sheet) => s + sheet.offcuts.length * sheet.repeat, 0) }),
  ];
  const chosen = part && selected?.sheets.some((s) => s.pieces.some((p) => p.partId === part.id)) ? part : null;
  const info = chosen && selected && <PieceInfo index={index} plan={selected} part={chosen} onShow3d={onShow3d} />;
  const markedHere = selected ? (marked.get(selected.materialId) ?? 0) : 0;
  const markedLine = markedHere > 0 && (
    <p className="flex items-start gap-1.5 text-ui" data-testid="cutting-marked">
      <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0 text-amber" aria-hidden />
      <span className="min-w-0">
        {t.rich('marked', {
          n: markedHere,
          link: (text) => (
            <button type="button" onClick={onOpenChecks} className="rounded text-walnut underline underline-offset-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-walnut">
              {text}
            </button>
          ),
        })}
      </span>
    </p>
  );

  const side = (
    <div className="flex flex-col gap-4">
      {selected && selected.unplaced.length > 0 && (
        <section className="rounded-md border border-crimson/25 bg-crimson-soft p-3 text-ui text-crimson" role="alert" data-testid="cutting-unplaced">
          <h3 className="font-semibold">{t('unplaced')}</h3>
          <p className="text-meta">{t('unplacedHint')}</p>
          <ul className="mt-1 text-meta">
            {selected.unplaced.map((u) => {
              const p = index.parts.get(u.partId);
              return (
                <li key={u.partId}>
                  <button type="button" className="font-mono font-semibold underline-offset-2 hover:underline max-lg:min-h-11" onClick={() => onShow3d(u.partId)}>{u.partId}</button>
                  {p ? ` ${x.partName(p)}, ${x.size(p.cutLength, p.cutWidth)} mm` : ''} × {u.count}
                </li>
              );
            })}
          </ul>
        </section>
      )}
      <section aria-label={t('settings')} data-testid="cutting-settings">
        <h3 className="mb-1 text-ui font-semibold">{t('settings')}</h3>
        <dl className="grid grid-cols-[1fr_auto] gap-x-3 gap-y-0.5 text-meta [&_dd]:text-right">
          <dt className="text-muted-foreground">{t('kerf')}</dt>
          <dd className="font-mono tabular-nums">{x.num(plan.settings.kerfMm)} mm</dd>
          <dt className="text-muted-foreground">{t('margin')}</dt>
          <dd className="font-mono tabular-nums">{x.num(plan.settings.marginMm)} mm</dd>
          <dt className="text-muted-foreground">{t('minOffcut')}</dt>
          <dd className="font-mono tabular-nums">{x.num(plan.settings.minOffcutMm)} mm</dd>
        </dl>
        <p className="mt-1.5 text-meta text-muted-foreground">
          {t('settingsWhere')}{' '}
          {canEditRules && (
            <Link href="/quoting/rules?tab=advanced" className="text-walnut underline underline-offset-2">
              {t('settingsLink')}
            </Link>
          )}
        </p>
      </section>
      {readyMade.length > 0 && <ReadyMade index={index} parts={readyMade} />}
    </div>
  );

  const sheets = selected && (
    <div className={cn('flex flex-col gap-5', stale && 'opacity-50')} data-testid="cutting-sheets">
      {selected.sheets.slice(0, limit).map((s) => (
        <SheetView key={`${selected.materialId}-${s.index}`} index={index} plan={selected} sheet={s} selectedPart={chosen?.id ?? null} showCuts={showCuts} onPart={onPart} info={narrow ? info : null} material={nameOf(selected.materialId)} />
      ))}
      {selected.sheets.length > limit && (
        <Button type="button" size="sm" variant="outline" className="self-center" onClick={() => setLimit((n) => n + PAGE)}>
          {t('more', { n: Math.min(PAGE, selected.sheets.length - limit) })}
        </Button>
      )}
      {!selected.sheets.length && <p className="text-ui text-muted-foreground">{t('noSheets')}</p>}
    </div>
  );

  if (narrow) {
    return (
      <div className="flex h-full flex-col gap-3 overflow-y-auto px-3 py-3 [&>*]:shrink-0" data-testid="production-cutting">
        <SelectField value={selected?.materialId ?? ''} onChange={(v) => { setMaterialId(v); onPart(null); }} ariaLabel={t('materials')} testId="cutting-material">
          {materials.map((m) => (
            <option key={m.materialId} value={m.materialId}>{nameOf(m.materialId)}</option>
          ))}
        </SelectField>
        {selected && <p className="text-ui text-muted-foreground" data-testid="cutting-stats">{stats(selected).join(' · ')}</p>}
        {markedLine}
        <CheckField checked={showCuts} onChange={setShowCuts} label={t('cuts')} testId="cutting-show-cuts" />
        {sheets}
        <p className="text-meta text-muted-foreground">{t('sizes')}</p>
        {side}
      </div>
    );
  }
  return (
    <div className="grid h-full min-h-0 grid-cols-[264px_minmax(0,1fr)_272px]" data-testid="production-cutting">
      <div className="flex min-h-0 flex-col gap-4 overflow-y-auto border-r border-border py-2">
        <div role="radiogroup" aria-label={t('materials')}>
          <h2 className="px-3 pb-1 font-sans text-micro font-medium uppercase tracking-[0.06em] text-muted-foreground">{t('materials')}</h2>
          {materials.map((m, i) => {
            const on = m.materialId === selected?.materialId;
            const pick = (to: MaterialPlan) => {
              setMaterialId(to.materialId);
              onPart(null);
            };
            return (
              <button
                key={m.materialId}
                type="button"
                role="radio"
                aria-checked={on}
                tabIndex={on ? 0 : -1}
                onClick={() => pick(m)}
                onKeyDown={(e) => {
                  const step = e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : 0;
                  const next = step ? materials[(i + step + materials.length) % materials.length] : null;
                  if (!next) return;
                  e.preventDefault();
                  pick(next);
                  e.currentTarget.parentElement?.querySelectorAll<HTMLElement>('[role="radio"]')[(i + step + materials.length) % materials.length]?.focus();
                }}
                data-testid="cutting-material"
                className={cn(
                  'flex w-full flex-col border-l-2 px-3 py-1.5 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-walnut',
                  on ? 'border-l-walnut bg-walnut-soft' : 'border-l-transparent hover:bg-secondary',
                )}
              >
                <span className="flex items-baseline justify-between gap-2">
                  <span className="min-w-0 truncate text-ui font-medium" title={nameOf(m.materialId)}>{nameOf(m.materialId)}</span>
                  <span className="shrink-0 font-mono text-meta tabular-nums">{x.percent(m.usage)}</span>
                </span>
                <span className="text-meta text-muted-foreground">
                  {t('boards', { n: m.sheetCount })} · {t('pieces', { n: m.pieceCount })}
                </span>
                {m.unplaced.length > 0 && <span className="text-meta text-crimson">{t('unplaced')}</span>}
                {!!marked.get(m.materialId) && (
                  <span className="inline-flex items-center gap-1 text-meta" data-testid="cutting-material-marked">
                    <TriangleAlert className="h-3.5 w-3.5 shrink-0 text-amber" aria-hidden />
                    {t('toCheck', { n: marked.get(m.materialId) ?? 0 })}
                  </span>
                )}
              </button>
            );
          })}
        </div>
        <div className="px-3">{side}</div>
      </div>
      {/* alt material = alt plan: de la inceputul lui, nu de unde ramasese derulat cel dinainte */}
      <div key={selected?.materialId} className="min-h-0 overflow-y-auto px-4 py-3" data-testid="cutting-plan">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
          {selected && <p className="text-ui" data-testid="cutting-stats">{stats(selected).join(' · ')}</p>}
          <CheckField checked={showCuts} onChange={setShowCuts} label={t('cuts')} testId="cutting-show-cuts" />
        </div>
        {markedLine && <div className="mb-3">{markedLine}</div>}
        {sheets}
        <p className="mt-4 text-meta text-muted-foreground">{t('sizes')}</p>
      </div>
      <div className="min-h-0 overflow-y-auto border-l border-border px-3 py-3" data-testid="cutting-piece">
        {info ?? <p className="text-ui text-muted-foreground">{t('choose')}</p>}
      </div>
    </div>
  );
}

/* ------------------------------ o placa ------------------------------ */
function SheetView({ index, plan, sheet, selectedPart, showCuts, onPart, info, material }: { index: ProductionIndex; plan: MaterialPlan; sheet: Sheet; selectedPart: string | null; showCuts: boolean; onPart: (id: string | null) => void; info: React.ReactNode; material: string }) {
  const t = useTranslations('Quoting.production.cutting');
  const x = useProductionText();
  const [box, width] = useWidth<HTMLDivElement>(720);
  const [open, setOpen] = useState(false);
  // hasurile sunt chemate dupa id, iar id-ul e al intregii pagini
  const markKey = `cut${useId().replace(/\W/g, '')}`;
  const own = selectedPart && sheet.pieces.some((p) => p.partId === selectedPart) ? selectedPart : null;
  // placa intreaga incape pe ecran: latimea se opreste cand inaltimea ar trece de ce ramane sub bara si titlu
  const shown = Math.min(width, Math.round((window.innerHeight * 0.58 * sheet.length) / sheet.width));
  const svg = useMemo(() => {
    const names = x.locale === 'ro' ? {} : { partNames: (id: string, name: string) => { const p = index.parts.get(id); return p ? x.partName(p) : name; } };
    const drawn = production.cutSheetSvg(index.dto.model, plan, sheet, { widthPx: shown, theme: 'screen', highlightPartId: own, showCuts, locale: x.locale, ...names });
    // un pixel de ecran in mm de placa, socotit ca in desen (marginile lui iau vreo 6 % din latime)
    return markPieces(drawn, index.cutMark, (sheet.length * 1.06) / Math.max(200, shown), markKey);
  }, [index, plan, sheet, shown, own, showCuts, x, markKey]);
  // aceeasi piesa de mai multe ori pe placa = un singur buton in lista
  const counted = useMemo(() => {
    const m = new Map<string, number>();
    for (const p of sheet.pieces) m.set(p.partId, (m.get(p.partId) ?? 0) + 1);
    return [...m.entries()];
  }, [sheet]);
  return (
    <figure className="min-w-0" data-testid="cutting-sheet" data-sheet={sheet.index}>
      <figcaption className="mb-1 flex flex-wrap items-baseline gap-x-3 text-ui">
        <span className="font-semibold">
          {t('sheet', { n: sheet.index })}
          {sheet.repeat > 1 && <span className="ml-1 font-mono tabular-nums text-walnut">{t('repeat', { n: sheet.repeat })}</span>}
        </span>
        <span className="text-meta text-muted-foreground">
          {t('sheetSize', { l: x.num(sheet.length), w: x.num(sheet.width) })} · {t('usage', { pct: x.percent(sheet.usage) })} · {t('pieces', { n: sheet.pieces.length })}
          {sheet.offcuts.length > 0 && ` · ${t('offcuts', { n: sheet.offcuts.length })}`}
        </span>
      </figcaption>
      <div
        ref={box}
        // desenul foloseste culoarea principala pentru piesa aleasa si pentru taieturi: aici, nucul paginii
        className="[--primary:var(--walnut)] [&>svg]:h-auto [&>svg]:w-full [&_[data-part]]:cursor-pointer"
        style={{ maxWidth: shown }}
        role="group"
        aria-label={t('sheetLabel', { n: sheet.index, material, pieces: sheet.pieces.length })}
        onClick={(e) => {
          const id = (e.target as Element).closest<SVGElement>('[data-part]')?.dataset.part ?? null;
          onPart(id && id === selectedPart ? null : id);
        }}
        // SVG-ul vine din pachetul nostru, care curata textele
        dangerouslySetInnerHTML={{ __html: svg }}
      />
      {own && info && <div className="mt-1 border border-walnut/30 px-3 py-2">{info}</div>}
      <button type="button" aria-expanded={open} onClick={() => setOpen((v) => !v)} className="text-meta text-walnut underline-offset-2 hover:underline max-lg:min-h-11" data-testid="cutting-pieces-toggle">
        {t('pieceList', { n: sheet.pieces.length })}
        {counted.length !== sheet.pieces.length && `, ${t('codes', { n: counted.length })}`}
      </button>
      {open && (
        <ul className="mt-1 flex flex-wrap gap-1" data-testid="cutting-pieces">
          {counted.map(([id, n]) => {
            const p = index.parts.get(id);
            const mark = index.cutMark(id);
            return (
              <li key={id}>
                <button
                  type="button"
                  aria-pressed={id === selectedPart}
                  onClick={() => onPart(id === selectedPart ? null : id)}
                  title={[p ? `${x.partName(p)}, ${x.size(p.cutLength, p.cutWidth)} mm` : id, mark ? t(`mark${mark}`) : ''].filter(Boolean).join(', ')}
                  className={cn(
                    'inline-flex min-h-7 items-center rounded border px-2 font-mono text-meta tabular-nums focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-walnut max-lg:min-h-11 max-lg:px-3',
                    id === selectedPart ? 'border-walnut bg-walnut text-white' : 'border-border-2 bg-surface hover:bg-walnut-soft',
                  )}
                >
                  {mark && <MarkIcon mark={mark} plain={id === selectedPart} />}
                  {id}
                  {n > 1 && <span className="ml-1 opacity-70">×{n}</span>}
                  {mark && <span className="sr-only">, {t(`mark${mark}`)}</span>}
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </figure>
  );
}

// `plain` = pe butonul ales (fond nuc): semnul ia culoarea textului
function MarkIcon({ mark, plain }: { mark: CutMark; plain: boolean }) {
  const { icon: Icon, color } = MARK_LOOK[mark];
  return <Icon className={cn('mr-1 h-3.5 w-3.5 shrink-0', !plain && color)} aria-hidden />;
}

/* ------------------------------ piesa aleasa ------------------------------ */
function PieceInfo({ index, plan, part, onShow3d }: { index: ProductionIndex; plan: MaterialPlan; part: Part; onShow3d: (partId: string) => void }) {
  const t = useTranslations('Quoting.production');
  const x = useProductionText();
  const why = index.cutIssues(part.id);
  const at = plan.sheets.filter((s) => s.pieces.some((p) => p.partId === part.id));
  const rotated = at.some((s) => s.pieces.some((p) => p.partId === part.id && p.rotated));
  const partSide = x.partSide(part);
  const row = (label: string, value: React.ReactNode) => (
    <>
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="text-right">{value}</dd>
    </>
  );
  return (
    <section aria-label={t('cutting.selected', { code: part.id })} data-testid="cutting-piece-info" data-part={part.id}>
      <h3 className="text-ui font-semibold">
        <span className="font-mono">{part.id}</span> {x.partName(part)}
        {partSide && <span className="font-normal text-muted-foreground">, {partSide}</span>}
      </h3>
      {why.length > 0 && (
        <ul className="mt-1.5 flex flex-col gap-1.5 text-ui leading-snug" data-testid="cutting-piece-why">
          {why.map((i, k) => {
            const { icon: Icon, color } = MARK_LOOK[i.severity === 'ERROR' ? 'ERROR' : 'WARN'];
            return (
              <li key={k} className={cn('flex items-start gap-1.5', i.severity === 'ERROR' && 'text-crimson')} data-code={i.code}>
                <Icon className={cn('mt-0.5 h-4 w-4 shrink-0', color)} aria-hidden />
                <span className="min-w-0">{x.issue(i, index)}</span>
              </li>
            );
          })}
        </ul>
      )}
      <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-meta">
        {row(t('parts.cut'), <span className="font-mono tabular-nums">{x.size(part.cutLength, part.cutWidth)} mm</span>)}
        {row(t('parts.finished'), <span className="font-mono tabular-nums">{x.size(part.length, part.width)} mm</span>)}
        {row(t('parts.pieces'), <span className="font-mono tabular-nums">{part.quantity}</span>)}
        {row(t('parts.edges'), <span className="inline-flex items-center gap-1.5"><EdgeIcon edges={part.edges} label={x.edges(part.edges)} /><span aria-hidden>{x.edges(part.edges)}</span></span>)}
      </dl>
      <p className="mt-2 text-meta text-muted-foreground">
        {t('cutting.onSheets', { list: at.map((s) => s.index).join(', ') })}
        {rotated ? ` · ${t('cutting.rotated')}` : ''}
      </p>
      <Button type="button" size="sm" variant="outline" className="mt-2 h-8" onClick={() => onShow3d(part.id)} data-testid="cutting-show3d">
        <Box className="h-4 w-4" aria-hidden />
        {t('drawing.show3d')}
      </Button>
    </section>
  );
}

// se cer la cotele scrise aici, deci si aici se spune care nu sunt bune asa
function ReadyMade({ index, parts }: { index: ProductionIndex; parts: Part[] }) {
  const t = useTranslations('Quoting.production.cutting');
  const x = useProductionText();
  const byMaterial = new Map<string, Part[]>();
  for (const p of parts) byMaterial.set(p.materialName, [...(byMaterial.get(p.materialName) ?? []), p]);
  return (
    <section aria-label={t('notFromSheet')} data-testid="cutting-ready-made">
      <h3 className="mb-0.5 text-ui font-semibold">{t('notFromSheet')}</h3>
      <p className="mb-1 text-meta text-muted-foreground">{t('notFromSheetHint')}</p>
      {[...byMaterial.entries()].map(([name, list]) => (
        <div key={name} className="mb-1.5">
          <p className="truncate text-meta font-medium" title={name}>{name}</p>
          <ul className="text-meta">
            {list.map((p) => {
              const mark = index.cutMark(p.id);
              return (
                <li key={p.id}>
                  <span className="flex justify-between gap-2 font-mono tabular-nums">
                    <span>{p.id}</span>
                    <span className="text-muted-foreground">{x.size(p.length, p.width)} × {p.quantity}</span>
                  </span>
                  {mark && (
                    <span className="flex items-center" data-testid="cutting-ready-mark">
                      <MarkIcon mark={mark} plain={false} />
                      {t(`mark${mark}`)}
                    </span>
                  )}
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </section>
  );
}
