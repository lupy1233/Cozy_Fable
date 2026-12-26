'use client';

import { production } from '@marketplace/pricing';
import { CircleCheck, CircleX, Package, Scissors, Snowflake, TriangleAlert, type LucideIcon } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { useEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from 'react';
import { Button } from '@/components/ui/button';
import { doorPlace, nameTellsPlace, rulesAreStuck, secondWallWidth, shownName, type Cabinet, type CabinetState, type Issue, type Part, type Program, type ProductionIndex } from '@/lib/quoting/production-model';
import { isKnownType, typeDef } from '@/lib/quoting/workspace-model';
import { cn } from '@/lib/utils';
import { useCabinetTypeName } from '../type-names';

// docs/23 — bucatile comune ale paginii Productie: textele (numele pieselor, avertizarile), starea corpului, cantul mic si
// desenul de gaurire (SVG-ul din @marketplace/pricing, acelasi ca pe fisa tiparita).

/* ce e de aratat in 3D si pe desen: o imbinare sau un fel de gauri al piesei alese */
export interface Highlight {
  partId: string;
  jointId?: string;
  purpose?: production.HolePurpose;
}

/* ------------------------------ textele ------------------------------ */
const NAMED_BY_ENGINE = new Set<string>(['FURNITURE']);
const PART_NAMES = new Set(['a', 'b', 'board', 'name']);

export interface ProductionText {
  /** limba desenelor din pachetul de productie: aceeasi cu a paginii */
  locale: production.DrawingLocale;
  num: (n: number, digits?: number) => string;
  /** 0,91 → „91 %” (in engleza „91%”) */
  percent: (fraction: number) => string;
  size: (l: number, w: number) => string;
  /** numele piesei: cel din motor in romana, dupa felul placii in engleza */
  partName: (p: Pick<Part, 'name' | 'kind'>) => string;
  /** care din doua: „stânga”, „balamale dreapta”; gol cand piesa nu are parte */
  partSide: (p: Pick<Part, 'name' | 'kind' | 'position' | 'hinge'>) => string;
  cabinetName: (c: Pick<Cabinet, 'name' | 'type'>) => string;
  /** „600 × 720 × 560”; la corpul de colt, amandoi peretii: „1.000 / 900 × 742 × 560” */
  cabinetSize: (index: ProductionIndex, c: Cabinet, tight?: boolean) => string;
  /** „ușa de sus (C20-13)”: usa dupa locul si codul ei, nu dupa un numar pe care omul nu il vede nicaieri */
  doorName: (c: Cabinet, door: number) => string;
  issue: (i: Issue, index: ProductionIndex) => string;
  edges: (e: production.EdgeBands) => string;
  /** „10× suport poliță, 4× bolț excentric” */
  holes: (ops: readonly production.MachiningOp[]) => string;
}

export function useProductionText(): ProductionText {
  const t = useTranslations('Quoting.production');
  const locale = useLocale() === 'en' ? 'en' : 'ro';
  const typeName = useCabinetTypeName();
  return useMemo(() => {
    const tag = locale === 'en' ? 'en-GB' : 'ro-RO';
    const formats = [0, 1, 2].map((d) => new Intl.NumberFormat(tag, { maximumFractionDigits: d }));
    const num = (n: number, digits = 1) => formats[digits].format(n);
    const whole = new Intl.NumberFormat(tag, { style: 'percent', maximumFractionDigits: 0 });
    const local = (v: string | number | undefined) => (typeof v === 'number' ? num(v, 2) : v === undefined ? '…' : locale === 'en' ? v : v.replace(/(\d)\.(\d)/g, '$1,$2'));
    const partName: ProductionText['partName'] = (p) => (locale === 'en' && !NAMED_BY_ENGINE.has(p.kind) && t.has(`kinds.${p.kind}`) ? t(`kinds.${p.kind}`) : shownName(p.name));
    const placeOfDoor = (c: Cabinet, door: number) => {
      const { code, row, column } = doorPlace(c, door);
      const side = !column ? '' : column.n === 1 ? t('door.left') : column.n === column.of ? t('door.right') : column.of === 3 ? t('door.middle') : t('door.nth', { n: column.n });
      return { code: code ?? '', place: [row ? t(`door.${row}`) : '', side].filter(Boolean).join(' ') };
    };
    return {
      locale,
      num,
      percent: (f) => whole.format(f),
      size: (l, w) => `${num(l)} × ${num(w)}`,
      partName,
      partSide: (p) => {
        if (p.hinge === 'LEFT' || p.hinge === 'RIGHT') return t(`hingeSide.${p.hinge}`);
        const place = p.position ? t(`position.${p.position}`) : '';
        return place && nameTellsPlace(partName(p), place) ? '' : place;
      },
      cabinetName: (c) => (c.name && !(isKnownType(c.type) && c.name === typeDef(c.type).nume) ? c.name : typeName(c.type)),
      cabinetSize: (index, c, tight = false) => {
        const second = secondWallWidth(index, c);
        return [`${num(c.W)}${second === null ? '' : ` / ${num(second)}`}`, num(c.H), num(c.D)].join(tight ? '×' : ' × ');
      },
      doorName: (c, door) => {
        const { code, place } = placeOfDoor(c, door);
        return place ? (code ? t('door.at', { place, code }) : t('door.noCode', { place })) : code ? t('door.only', { code }) : t('door.number', { n: door + 1 });
      },
      // textul avertizarii in limba paginii; parametrii lipsa nu strica fraza, un cod nou primeste textul motorului
      issue: (i, index) => {
        const key = `issues.${i.code}`;
        if (!t.has(key)) return local(i.message);
        const value = (name: string): string => {
          const v = i.params?.[name];
          if (name === 'free') return t(v === 'TOP' ? 'free.TOP' : 'free.BOTTOM');
          // „Ușa 1” nu spune nimic pe ecran: usa se numeste dupa locul si codul ei
          const owner = name === 'door' && i.cabinetId ? index.cabinets.get(i.cabinetId) : undefined;
          if (owner) {
            const { code, place } = placeOfDoor(owner, Number(v) - 1);
            if (code) return place ? t('door.shortAt', { place, code }) : t('door.shortOnly', { code });
          }
          // numele de piesa vin din motor, in romana: in engleza se spune felul placii
          const kind = locale === 'en' && typeof v === 'string' && PART_NAMES.has(name) ? index.kindOfName(v) : undefined;
          return kind && t.has(`kinds.${kind}`) ? t(`kinds.${kind}`) : local(v);
        };
        return String(t.raw(key)).replace(/\{(\w+)\}/g, (_, name: string) => value(name));
      },
      edges: (e) => {
        const list = (['L1', 'L2', 'W1', 'W2'] as const).filter((k) => e[k] !== '').map((k) => t('parts.edge', { edge: k, mm: num(Number(e[k])) }));
        return list.length ? list.join(', ') : t('parts.noEdges');
      },
      holes: (ops) => {
        const n = new Map<string, number>();
        for (const o of ops) {
          const key = o.kind === 'GROOVE' ? 'GROOVE' : o.purpose;
          n.set(key, (n.get(key) ?? 0) + 1);
        }
        return [...n.entries()].sort((a, b) => b[1] - a[1]).map(([k, v]) => `${v}× ${t(`purposes.${k}`)}`).join(', ');
      },
    };
  }, [locale, t, typeName]);
}

/* ------------------------------ starea ------------------------------ */
const STATE_LOOK: Record<CabinetState, { icon: LucideIcon; color: string }> = {
  READY: { icon: CircleCheck, color: 'text-sage' },
  WARN: { icon: TriangleAlert, color: 'text-amber' },
  ERROR: { icon: CircleX, color: 'text-crimson' },
  CUT_ONLY: { icon: Scissors, color: 'text-muted-foreground' },
  BOUGHT: { icon: Package, color: 'text-muted-foreground' },
};
export function StateIcon({ state, label, className }: { state: CabinetState; label: string; className?: string }) {
  const { icon: Icon, color } = STATE_LOOK[state];
  return (
    <span className={cn('inline-flex shrink-0', color, className)} title={label} data-state={state}>
      <Icon className="h-4 w-4" aria-hidden />
      <span className="sr-only">{label}</span>
    </span>
  );
}

// starea unei piese: oprita de o eroare, cu avertizari, sau nimic de spus
export function partState(index: ProductionIndex, part: Part): 'ERROR' | 'WARN' | null {
  if (index.blockers(part.id).length) return 'ERROR';
  return index.issuesOfPart(part.id).some((i) => i.severity === 'WARN') ? 'WARN' : null;
}

/* ------------------------------ regulile inghetate ------------------------------ */
// textele erorilor trimit la „Reguli”, dar o versiune inghetata nu mai asculta de ele: ce e de facut, cu butonul spre ciorna
export function FrozenRules({ index, onDraft, className }: { index: ProductionIndex; onDraft: () => void; className?: string }) {
  const t = useTranslations('Quoting.production.frozenRules');
  if (!rulesAreStuck(index)) return null;
  return (
    <div className={cn('flex w-fit max-w-full flex-wrap items-center gap-x-4 gap-y-2 rounded-md border border-border bg-surface-2 px-3 py-2 text-ui', className)} data-testid="production-frozen-rules">
      <p className="flex min-w-0 items-start gap-1.5">
        <Snowflake className="mt-0.5 h-4 w-4 shrink-0 text-info" aria-hidden />
        <span className="min-w-0">{t('text')}</span>
      </p>
      <Button type="button" size="sm" variant="outline" className="shrink-0" onClick={onDraft} data-testid="frozen-rules-draft">
        {t('action')}
      </Button>
    </div>
  );
}

/* ------------------------------ cantul, ca desen mic ------------------------------ */
// aceeasi asezare ca pe desenul mare: L1 jos, L2 sus, W1 stanga, W2 dreapta; gros = 2 mm, subtire = 0,4 mm
export function EdgeIcon({ edges, label }: { edges: production.EdgeBands; label: string }) {
  const side = (k: production.EdgeId, x1: number, y1: number, x2: number, y2: number) =>
    edges[k] === '' ? null : <line key={k} x1={x1} y1={y1} x2={x2} y2={y2} stroke="hsl(var(--walnut))" strokeWidth={edges[k] === '2' ? 3 : 1.5} />;
  return (
    <span title={label} className="inline-flex">
      <svg viewBox="0 0 28 18" className="h-[18px] w-7" aria-hidden>
        <rect x="4" y="4" width="20" height="10" fill="none" stroke="hsl(var(--border-2))" strokeWidth="1" />
        {side('L1', 4, 14, 24, 14)}
        {side('L2', 4, 4, 24, 4)}
        {side('W1', 4, 4, 4, 14)}
        {side('W2', 24, 4, 24, 14)}
      </svg>
      <span className="sr-only">{label}</span>
    </span>
  );
}

/* ------------------------------ latimea unui element (desenele au litere de marime fixa) ------------------------------ */
export function useWidth<T extends HTMLElement>(fallback: number): [RefObject<T | null>, number] {
  const ref = useRef<T>(null);
  const [width, setWidth] = useState(fallback);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const read = () => {
      const w = Math.floor(el.clientWidth);
      // ascuns (fila inchisa) = 0: ramane ultima latime. Pasul de 20 px: fara un desen nou la fiecare pixel
      if (w > 0) setWidth((old) => (Math.abs(old - w) < 20 ? old : w));
    };
    read();
    const seen = new ResizeObserver(read);
    seen.observe(el);
    return () => seen.disconnect();
  }, []);
  return [ref, width];
}

/* ------------------------------ desenul de gaurire ------------------------------ */
export function PartDrawing({
  index,
  part,
  program,
  highlight,
  onPick,
  maxBoardPx,
  className,
}: {
  index: ProductionIndex;
  part: Part;
  program: Program | null;
  highlight?: Highlight | null;
  onPick?: (h: Highlight | null) => void;
  maxBoardPx?: number;
  className?: string;
}) {
  const t = useTranslations('Quoting.production.drawing');
  const { locale, partName } = useProductionText();
  const [box, width] = useWidth<HTMLDivElement>(640);
  const own = highlight && highlight.partId === part.id ? highlight : null;
  const jointId = own?.jointId;
  const purpose = own?.purpose;
  const svg = useMemo(() => {
    try {
      return production.partDrawingSvg(part, program, {
        widthPx: Math.max(360, width),
        theme: 'screen',
        showHoleTable: false,
        maxBoardPx,
        // in romana ramane numele intreg din motor, ca pe fisa tiparita
        locale,
        ...(locale === 'ro' ? {} : { partName: partName(part) }),
        pairId: production.mirrorPairOf(index.dto.model, part)?.id,
        ...(jointId || purpose ? { highlight: { ...(jointId ? { jointId } : {}), ...(purpose ? { purpose } : {}) } } : {}),
      });
    } catch {
      return null;
    }
  }, [index, part, program, width, maxBoardPx, jointId, purpose, locale, partName]);
  return (
    <div
      ref={box}
      className={cn('w-full [&>svg]:h-auto [&>svg]:w-full', onPick && '[&_[data-hole]]:cursor-pointer', className)}
      data-testid="part-drawing"
      data-part={part.id}
      onClick={
        onPick
          ? (e) => {
              const hole = (e.target as Element).closest<SVGElement>('[data-hole]');
              if (!hole) return onPick(null);
              const joint = hole.dataset.joint;
              onPick({ partId: part.id, ...(joint ? { jointId: joint } : { purpose: hole.dataset.purpose as production.HolePurpose }) });
            }
          : undefined
      }
      // SVG-ul vine din pachetul nostru, care curata textele (svgText)
      {...(svg ? { dangerouslySetInnerHTML: { __html: svg } } : { children: <p className="p-3 text-ui text-muted-foreground">{t('missing')}</p> })}
    />
  );
}

/* ------------------------------ butoanele rotunde de filtrare ------------------------------ */
export function Chip({ active, onClick, children, testId, className, title }: { active: boolean; onClick: () => void; children: ReactNode; testId?: string; className?: string; title?: string }) {
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      title={title}
      data-testid={testId}
      className={cn(
        'inline-flex min-h-8 shrink-0 items-center justify-center gap-1 whitespace-nowrap rounded-full border px-2.5 text-xs transition-colors max-lg:min-h-11',
        active ? 'border-walnut bg-walnut text-white' : 'border-border-2 bg-surface text-foreground hover:bg-walnut-soft',
        className,
      )}
    >
      {children}
    </button>
  );
}

/* alegerea unei fete din doua (programul 1 / 2) si alte alegeri scurte; `stack` = una sub alta pe telefoanele inguste
   (etichete lungi) */
export function Segmented<T extends string | number>({ label, value, options, onChange, testId, disabled, stack = false }: { label: string; value: T; options: { value: T; label: string }[]; onChange: (v: T) => void; testId?: string; disabled?: boolean; stack?: boolean }) {
  return (
    <div role="radiogroup" aria-label={label} className={cn('inline-flex shrink-0 overflow-hidden rounded-md border border-border-2', stack && 'max-[440px]:w-full max-[440px]:flex-col')} data-testid={testId}>
      {options.map((o, i) => (
        <button
          key={String(o.value)}
          type="button"
          role="radio"
          aria-checked={o.value === value}
          tabIndex={o.value === value || (i === 0 && !options.some((x) => x.value === value)) ? 0 : -1}
          disabled={disabled}
          onClick={() => o.value !== value && onChange(o.value)}
          onKeyDown={(e) => {
            const step = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 0;
            if (!step) return;
            e.preventDefault();
            const next = options[(i + step + options.length) % options.length];
            onChange(next.value);
            (e.currentTarget.parentElement?.children[(i + step + options.length) % options.length] as HTMLElement | undefined)?.focus();
          }}
          className={cn(
            'min-h-7 px-2.5 text-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-walnut disabled:cursor-not-allowed disabled:opacity-60',
            i > 0 && 'border-l border-border-2',
            i > 0 && stack && 'max-[440px]:border-l-0 max-[440px]:border-t',
            o.value === value ? 'bg-walnut text-white' : 'bg-surface text-foreground hover:bg-walnut-soft',
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

/* sagetile sus / jos muta focusul intre randurile unei liste (Tab trece peste ea) */
export function moveFocus(e: React.KeyboardEvent<HTMLElement>, selector: string): void {
  const step = e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : 0;
  if (!step && e.key !== 'Home' && e.key !== 'End') return;
  const rows = [...e.currentTarget.querySelectorAll<HTMLElement>(selector)];
  const at = rows.indexOf(document.activeElement as HTMLElement);
  if (at < 0) return;
  e.preventDefault();
  const next = e.key === 'Home' ? 0 : e.key === 'End' ? rows.length - 1 : Math.min(rows.length - 1, Math.max(0, at + step));
  rows[next]?.focus();
}
