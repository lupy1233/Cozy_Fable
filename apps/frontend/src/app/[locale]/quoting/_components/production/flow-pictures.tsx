'use client';

import { production, type SceneVisuals } from '@marketplace/pricing';
import { memo, useMemo } from 'react';
import { decisionsOf, programsOnce } from '@/lib/quoting/production-flow';
import type { Cabinet, Part, ProductionIndex } from '@/lib/quoting/production-model';
import type { ProductionStation } from '@/stores/quoting-workspace-store';

// docs/23 — desenele mici ale statiilor. Fiecare iese din datele proiectului (placile planului, o piesa cu gaurile ei,
// corpurile primei camere), in culorile placilor din catalog. Sunt decorative: ce spun e scris langa ele.

const W = 104;
const H = 68;
const INK = 'var(--adm-deep)';
const SOFT = 'color-mix(in srgb, var(--adm-deep) 45%, transparent)';
const PAPER = 'var(--adm-sheet)';
const SHADE = 'color-mix(in srgb, var(--adm-deep) 16%, var(--adm-sheet))';
const BAND = 'var(--adm-warning)';
const HELD = 'color-mix(in srgb, var(--adm-warning) 34%, var(--adm-cream))';
const n1 = (v: number) => Math.round(v * 10) / 10;

/** culoarea placii din catalog; fara ea, hartie */
export const decorOf = (visuals: SceneVisuals, materialId: string | null | undefined): string => (materialId && visuals[materialId]?.color) || PAPER;
const grained = (visuals: SceneVisuals, materialId: string | null | undefined): boolean => !!materialId && !!visuals[materialId]?.grain;

const Frame = ({ children }: { children: React.ReactNode }) => (
  <svg viewBox={`0 0 ${W} ${H}`} fill="none" strokeLinejoin="round" strokeLinecap="round" aria-hidden focusable="false">
    {children}
  </svg>
);

/* ------------------------------ corpul, in perspectiva ------------------------------ */
/** desenul din pachetul de productie (acelasi ca pe fise), fara numere; piesele din `held` sunt colorate */
export const IsoPicture = memo(function IsoPicture({ index, cabinetId, held, explode, width = 240, height = 170 }: { index: ProductionIndex; cabinetId: string; held?: ReadonlySet<string>; explode?: number; width?: number; height?: number }) {
  const svg = useMemo(() => {
    try {
      const raw = production.cabinetIsometricSvg(index.dto.model, cabinetId, { labels: false, widthPx: width, maxHeightPx: height, explode });
      return held?.size ? raw.replace(/<g data-part="([^"]+)"/g, (all, id: string) => (held.has(id) ? `${all} class="adm-pr-fl-held"` : all)) : raw;
    } catch {
      return null;
    }
  }, [index, cabinetId, held, explode, width, height]);
  // SVG-ul vine din pachetul nostru, care curata textele
  return svg ? <span className="adm-pr-fl-iso" aria-hidden dangerouslySetInnerHTML={{ __html: svg }} /> : null;
});

/* ------------------------------ placile de adus ------------------------------ */
function Piles({ index, visuals }: { index: ProductionIndex; visuals: SceneVisuals }) {
  const piles = index.dto.plan.materials.filter((m) => m.sheetCount > 0).slice(0, 3);
  const wide = piles.length < 2 ? 58 : piles.length < 3 ? 36 : 24;
  const lean = piles.length < 2 ? 18 : 9;
  const gap = 4;
  const total = piles.length * (wide + lean) + (piles.length - 1) * gap;
  const base = 60;
  return (
    <Frame>
      {piles.map((m, i) => {
        const layers = Math.min(12, m.sheetCount);
        const x = (W - total) / 2 + i * (wide + lean + gap);
        const h = layers * 3;
        const y = base - h;
        const color = decorOf(visuals, m.materialId);
        return (
          <g key={m.materialId} stroke={INK} strokeWidth={0.8}>
            <path d={`M${x} ${y}l${lean} -9h${wide}l${-lean} 9z`} fill={color} />
            <path d={`M${x + wide} ${y}l${lean} -9v${h}l${-lean} 9z`} fill={color} />
            <path d={`M${x + wide} ${y}l${lean} -9v${h}l${-lean} 9z`} fill="var(--adm-deep)" fillOpacity={0.22} stroke="none" />
            <rect x={x} y={y} width={wide} height={h} fill={color} />
            <rect x={x} y={y} width={wide} height={h} fill="var(--adm-deep)" fillOpacity={0.08} stroke="none" />
            <path d={Array.from({ length: layers - 1 }, (_, k) => `M${x} ${y + 3 * (k + 1)}h${wide}l${lean} -9`).join('')} strokeWidth={0.5} stroke={SOFT} />
            {grained(visuals, m.materialId) && <path d={`M${x + lean * 0.7} ${y - 6}h${wide - 4}M${x + lean * 0.35} ${y - 3}h${wide - 4}`} strokeWidth={0.5} stroke={SOFT} />}
          </g>
        );
      })}
    </Frame>
  );
}

/* ------------------------------ prima placa din plan ------------------------------ */
function FirstSheet({ index, visuals }: { index: ProductionIndex; visuals: SceneVisuals }) {
  const plan = index.dto.plan.materials.find((m) => m.sheets.length);
  const sheet = plan?.sheets[0];
  if (!plan || !sheet) return <Frame>{null}</Frame>;
  const held = decisionsOf(index).held;
  const k = Math.min(94 / sheet.length, 62 / sheet.width);
  const x0 = (W - sheet.length * k) / 2;
  const y0 = (H - sheet.width * k) / 2;
  const box = (p: { x: number; y: number; l: number; w: number }) => ({ x: n1(x0 + p.x * k), y: n1(y0 + (sheet.width - p.y - p.w) * k), width: n1(p.l * k), height: n1(p.w * k) });
  // prima taietura adevarata din plan (nu dreptarea marginii): pe unde intra panza
  const cut = sheet.cuts.find((c) => c.stage > 0);
  const at = cut && (cut.axis === 'X' ? { x1: x0, x2: x0 + sheet.length * k, y1: y0 + (sheet.width - cut.at) * k, y2: y0 + (sheet.width - cut.at) * k } : { x1: x0 + cut.at * k, x2: x0 + cut.at * k, y1: y0, y2: y0 + sheet.width * k });
  return (
    <Frame>
      <rect {...box({ x: 0, y: 0, l: sheet.length, w: sheet.width })} rx={1} fill={SHADE} />
      {sheet.pieces.map((p, i) => (
        <rect key={i} {...box(p)} fill={held.has(p.partId) ? HELD : decorOf(visuals, plan.materialId)} stroke={INK} strokeWidth={0.6} />
      ))}
      <rect {...box({ x: 0, y: 0, l: sheet.length, w: sheet.width })} rx={1} stroke={INK} strokeWidth={1} />
      {at && <line {...at} stroke="var(--adm-action)" strokeWidth={2} strokeDasharray="5 3" />}
    </Frame>
  );
}

/* ------------------------------ o placa cu cantul ei ------------------------------ */
/** piesa cu cele mai multe laturi cantuite, asezata ca pe eticheta */
function pictureOfEdges(index: ProductionIndex) {
  let best: { part: Part; n: number } | null = null;
  for (const part of index.dto.model.parts) {
    const n = Object.values(part.edges).filter((b) => b === '2').length * 10 + Object.values(part.edges).filter(Boolean).length;
    if (n && (!best || n > best.n)) best = { part, n };
  }
  return best && { part: best.part, picture: production.edgePicture(best.part, index.dto.rules.files, !index.blockers(best.part.id).length) };
}
function EdgeBoard({ index, visuals }: { index: ProductionIndex; visuals: SceneVisuals }) {
  const found = useMemo(() => pictureOfEdges(index), [index]);
  if (!found) return <Frame>{null}</Frame>;
  const { lx, ly, bands } = found.picture;
  const k = Math.min(64 / lx, 40 / ly);
  const w = lx * k;
  const h = ly * k;
  const x = 30 + (64 - w) / 2;
  const y = 10 + (40 - h) / 2;
  const line = (on: string, x1: number, y1: number, x2: number, y2: number) => on && <line x1={x1} y1={y1} x2={x2} y2={y2} stroke={BAND} strokeWidth={on === '2' ? 4 : 2.6} strokeLinecap="butt" />;
  return (
    <Frame>
      <rect x={x} y={y} width={w} height={h} fill={decorOf(visuals, found.part.materialId)} stroke={INK} strokeWidth={0.8} />
      {line(bands.TOP, x - 1, y, x + w + 1, y)}
      {line(bands.LEFT, x, y - 1, x, y + h + 1)}
      {line(bands.RIGHT, x + w, y - 1, x + w, y + h + 1)}
      {/* cantul vine de pe rola, pe latura de jos */}
      {bands.BOTTOM ? <path d={`M${x + w} ${y + h}H${x}Q${x - 9} ${y + h} ${x - 13} ${n1((y + h + 60) / 2)}T14 61`} stroke={BAND} strokeWidth={bands.BOTTOM === '2' ? 4 : 2.6} strokeLinecap="butt" /> : null}
      <circle cx={14} cy={50} r={11} fill={PAPER} stroke={BAND} strokeWidth={2.6} />
      <circle cx={14} cy={50} r={7} stroke={BAND} strokeWidth={1.4} />
      <circle cx={14} cy={50} r={3.4} fill={SHADE} stroke={BAND} strokeWidth={1} />
    </Frame>
  );
}

/* ------------------------------ o placa cu gaurile ei ------------------------------ */
function DrilledBoard({ index, visuals }: { index: ProductionIndex; visuals: SceneVisuals }) {
  // cea cu mai multe gauri dintre primele piese: arata a lucru, nu a dreptunghi gol
  const best = useMemo(() => {
    const ready = programsOnce(index).ready.slice(0, 60);
    return ready.reduce<(typeof ready)[number] | null>((a, b) => (!a || b.programs[0].drills.length > a.programs[0].drills.length ? b : a), null);
  }, [index]);
  if (!best) return <Frame>{null}</Frame>;
  const g = best.programs[0];
  const k = Math.min(96 / g.lx, 58 / g.ly);
  const x0 = (W - g.lx * k) / 2;
  const y0 = (H - g.ly * k) / 2;
  return (
    <Frame>
      <rect x={x0} y={y0} width={g.lx * k} height={g.ly * k} rx={0.6} fill={decorOf(visuals, best.part.materialId)} stroke={INK} strokeWidth={1} />
      {g.drills.map((d, i) => (
        <circle key={i} cx={n1(x0 + d.x * k)} cy={n1(y0 + (g.ly - d.y) * k)} r={n1(Math.max(1.1, (d.d * k) / 2))} fill="var(--adm-action)" />
      ))}
      {g.sideDrills.map((d, i) => {
        const x = d.edge === 'LEFT' ? x0 : d.edge === 'RIGHT' ? x0 + g.lx * k : x0 + d.x * k;
        const y = d.edge === 'TOP' ? y0 : d.edge === 'BOTTOM' ? y0 + g.ly * k : y0 + (g.ly - d.y) * k;
        const dx = d.edge === 'LEFT' ? 4 : d.edge === 'RIGHT' ? -4 : 0;
        const dy = d.edge === 'TOP' ? 4 : d.edge === 'BOTTOM' ? -4 : 0;
        return <path key={`s${i}`} d={`M${n1(x)} ${n1(y)}l${dx} ${dy}`} stroke="var(--adm-action)" strokeWidth={1.4} />;
      })}
    </Frame>
  );
}

/* ------------------------------ corpurile de dus, din fata ------------------------------ */
const HANG_MM = 1400;
function Fronts({ index, visuals }: { index: ProductionIndex; visuals: SceneVisuals }) {
  const first = index.dto.model.cabinets.find((c) => index.stateOf(c.id) !== 'BOUGHT');
  const own = index.dto.model.cabinets.filter((c) => c.roomId === first?.roomId && c.D >= 200);
  const row = (list: Cabinet[]) => {
    let x = 0;
    return list.map((c) => {
      const at = { c, x };
      x += c.W;
      return at;
    });
  };
  const floor = row(own.filter((c) => !c.suspended)).slice(0, 9);
  const wall = row(own.filter((c) => c.suspended)).slice(0, 9);
  const all = [...floor.map((a) => ({ ...a, y: 0 })), ...wall.map((a) => ({ ...a, y: HANG_MM }))];
  if (!all.length) return <Frame>{null}</Frame>;
  const wide = Math.max(...all.map((a) => a.x + a.c.W));
  const tall = Math.max(...all.map((a) => a.y + a.c.H));
  const k = Math.min(96 / wide, 56 / tall);
  const x0 = (W - wide * k) / 2;
  const front = (c: Cabinet) => decorOf(visuals, index.partsOf(c.id).find((p) => p.mat === 'front')?.materialId);
  return (
    <Frame>
      {all.map(({ c, x, y }) => (
        <g key={c.id} stroke={INK} strokeWidth={0.8}>
          <rect x={n1(x0 + x * k)} y={n1(62 - (y + c.H) * k)} width={n1(c.W * k)} height={n1(c.H * k)} fill={front(c)} />
          {c.doors.length === 2 && <path d={`M${n1(x0 + (x + c.W / 2) * k)} ${n1(62 - (y + c.H) * k)}v${n1(c.H * k)}`} strokeWidth={0.5} />}
          {c.drawers.map((d, i) => <path key={i} d={`M${n1(x0 + x * k)} ${n1(62 - (y + Math.min(c.H, d.y1)) * k)}h${n1(c.W * k)}`} strokeWidth={0.5} />)}
        </g>
      ))}
      <path d="M2 62.5h100" stroke={SOFT} strokeWidth={1.2} />
    </Frame>
  );
}

/* ------------------------------ desenul unei statii ------------------------------ */
export const StationPicture = memo(function StationPicture({ station, index, visuals }: { station: ProductionStation; index: ProductionIndex; visuals: SceneVisuals }) {
  const cabinets = index.dto.model.cabinets;
  switch (station) {
    case 'check': {
      const open = decisionsOf(index);
      const cabinet = open.list.find((d) => d.cabinets.length)?.cabinets[0] ?? cabinets.find((c) => c.support === 'FULL') ?? cabinets[0];
      return cabinet ? <IsoPicture index={index} cabinetId={cabinet.id} held={open.held} /> : null;
    }
    case 'order':
      return <Piles index={index} visuals={visuals} />;
    case 'cut':
      return <FirstSheet index={index} visuals={visuals} />;
    case 'edge':
      return <EdgeBoard index={index} visuals={visuals} />;
    case 'drill':
      return <DrilledBoard index={index} visuals={visuals} />;
    case 'assemble': {
      // un corp obisnuit, cu piesele departate
      const cabinet = cabinets.find((c) => c.support === 'FULL' && c.doors.length > 0) ?? cabinets.find((c) => c.support !== 'CUT_ONLY') ?? cabinets[0];
      return cabinet ? <IsoPicture index={index} cabinetId={cabinet.id} explode={0.55} /> : null;
    }
    case 'deliver':
      return <Fronts index={index} visuals={visuals} />;
  }
});
