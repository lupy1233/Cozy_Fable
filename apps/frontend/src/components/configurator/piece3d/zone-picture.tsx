import type { Piece3dZoneFill, Piece3dZoneType } from '@marketplace/shared';
import { useId, type ReactNode } from 'react';
import type { FinishSpec } from './finishes';

// Desenele mici ale editorului 3D: ce se vede din fata intr-un compartiment. Aceleasi forme in
// desenul piesei si pe butoanele de alegere, in culorile piesei clientului.

const BRASS = '#b08d57';
// manerele si sagetile se vad si pe stejar, si pe negru
const mark = (spec: FinishSpec) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(spec.front.slice(i, i + 2), 16));
  return 0.3 * r + 0.59 * g + 0.11 * b > 95 ? '#3f2d1c' : '#ecd6a4';
};
const CLOTHES = ['#8a9c88', '#d8c7a6', '#7a5b46', '#b9785a', '#e6dfd1', '#55687a'];

const channel = (hex: string, i: number) => parseInt(hex.slice(1 + i * 2, 3 + i * 2), 16);
// amestec simplu intre doua culori #rrggbb
export function mixHex(a: string, b: string, t: number): string {
  return `#${[0, 1, 2].map((i) => Math.round(channel(a, i) + (channel(b, i) - channel(a, i)) * t).toString(16).padStart(2, '0')).join('')}`;
}
export const insideColor = (spec: FinishSpec) => mixHex(spec.body, '#2a1d13', 0.42);
const edge = (spec: FinishSpec) => mixHex(spec.body, '#2a1d13', 0.55);

interface Box { x: number; y: number; w: number; h: number }

function Shelves({ x, y, w, h, count, spec }: Box & { count: number; spec: FinishSpec }) {
  const step = h / (count + 1);
  const t = Math.min(3, Math.max(1.5, step * 0.22));
  return (
    <>
      {Array.from({ length: count }, (_, i) => (
        <rect key={i} x={x} y={y + step * (i + 1) - t / 2} width={w} height={t} fill={mixHex(spec.body, '#ffffff', 0.12)} />
      ))}
    </>
  );
}

// bara de haine cu haine pe umerase; hainele ocupa cat e locul
function Rods({ x, y, w, h, count }: Box & { count: number }) {
  const part = h / count;
  return (
    <>
      {Array.from({ length: count }, (_, r) => {
        const top = y + part * r + Math.min(7, part * 0.12);
        const each = Math.max(6, Math.min(10, w / 5));
        const n = Math.max(1, Math.floor((w - 6) / (each + 1.5)));
        const from = x + (w - n * (each + 1.5) + 1.5) / 2;
        const long = part * 0.62;
        return (
          <g key={r}>
            {Array.from({ length: n }, (_, i) => {
              const cx = from + i * (each + 1.5);
              const len = long * (0.72 + 0.28 * (((i * 7 + r * 3) % 5) / 4));
              return (
                <path
                  key={i}
                  d={`M${cx + each / 2} ${top + 1} l${each / 2} 3.2 v${len} h${-each} v${-len} z`}
                  fill={CLOTHES[(i + r * 2) % CLOTHES.length]}
                />
              );
            })}
            <rect x={x} y={top - 1} width={w} height={2} fill={BRASS} />
          </g>
        );
      })}
    </>
  );
}

function Drawers({ x, y, w, h, count, spec, handles }: Box & { count: number; spec: FinishSpec; handles: boolean }) {
  const step = h / count;
  return (
    <>
      {Array.from({ length: count }, (_, i) => (
        <g key={i}>
          <rect x={x + 0.75} y={y + step * i + 0.75} width={Math.max(1, w - 1.5)} height={Math.max(1, step - 1.5)} rx={1} fill={spec.front} stroke={edge(spec)} strokeWidth={0.75} />
          {handles && <rect x={x + w / 2 - Math.min(9, w / 5)} y={y + step * i + Math.min(5, step * 0.25)} width={Math.min(18, w / 2.5)} height={1.8} rx={0.9} fill={mark(spec)} />}
        </g>
      ))}
    </>
  );
}

function Door({ x, y, w, h, spec, handles, hinges, clear }: Box & { spec: FinishSpec; handles: boolean; hinges: readonly ('L' | 'R')[]; clear: boolean }) {
  const each = w / hinges.length;
  return (
    <>
      {hinges.map((hinge, i) => {
        const left = x + each * i;
        const hx = hinge === 'R' ? left + 4 : left + each - 5.8;
        return (
          <g key={i}>
            <rect x={left + 0.75} y={y + 0.75} width={Math.max(1, each - 1.5)} height={Math.max(1, h - 1.5)} rx={1} fill={spec.front} fillOpacity={clear ? 0.62 : 1} stroke={edge(spec)} strokeWidth={0.75} />
            {handles && <rect x={hx} y={y + h / 2 - Math.min(9, h / 5)} width={1.8} height={Math.min(18, h / 2.5)} rx={0.9} fill={mark(spec)} />}
          </g>
        );
      })}
    </>
  );
}

// Un compartiment desenat in locul lui. Usile sunt putin transparente: se vede ce e inauntru.
export function ZoneArt({ type, fill, count = 1, spec, handles = false, hinges = ['L'], ...box }: Box & {
  type: Piece3dZoneType;
  fill?: Piece3dZoneFill;
  count?: number;
  spec: FinishSpec;
  handles?: boolean;
  hinges?: readonly ('L' | 'R')[];
}) {
  return (
    <>
      <rect {...rect(box)} fill={insideColor(spec)} />
      {type === 'DRAWERS' ? (
        <Drawers {...box} count={count} spec={spec} handles={handles} />
      ) : (
        <>
          {fill === 'SHELVES' && <Shelves {...box} count={count} spec={spec} />}
          {fill === 'HANGING' && <Rods {...box} count={count} />}
          {type === 'DOOR' && <Door {...box} spec={spec} handles={handles} hinges={hinges} clear={fill !== undefined} />}
        </>
      )}
    </>
  );
}

const rect = ({ x, y, w, h }: Box) => ({ x, y, width: w, height: h });

const W = 64;
const H = 44;
const IN = { x: 9, y: 4, w: 46, h: 36 };

function Case({ spec, children }: { spec: FinishSpec; children: ReactNode }) {
  return (
    <svg viewBox={`0 0 ${W} ${H}`} focusable="false">
      <rect x={IN.x - 3.5} y={IN.y - 3.5} width={IN.w + 7} height={IN.h + 7} rx={1.5} fill={spec.body} stroke={edge(spec)} strokeWidth={0.75} />
      <rect {...rect(IN)} fill={insideColor(spec)} />
      {children}
    </svg>
  );
}

// "In fata": deschis, sertare (unul tras) sau usa (intredeschisa)
export function TypePicture({ type, spec, handles }: { type: Piece3dZoneType; spec: FinishSpec; handles: boolean }) {
  const id = useId();
  const { x, y, w, h } = IN;
  if (type === 'DRAWERS') {
    const step = h / 3;
    return (
      <Case spec={spec}>
        <Drawers {...IN} count={3} spec={spec} handles={handles} />
        <rect x={x - 1} y={y + 2 * step - 1.5} width={w + 2} height={2.5} fill="#1d130b" opacity={0.35} />
        <rect x={x - 3} y={y + step + 1} width={w + 6} height={step + 1.5} rx={1.2} fill={mixHex(spec.front, '#ffffff', 0.12)} stroke={edge(spec)} strokeWidth={0.75} />
        {handles && <rect x={x + w / 2 - 8} y={y + step + 5} width={16} height={1.8} rx={0.9} fill={mark(spec)} />}
      </Case>
    );
  }
  if (type === 'DOOR') {
    return (
      <Case spec={spec}>
        <Shelves {...IN} count={2} spec={spec} />
        <defs>
          <linearGradient id={id} x1="0" x2="1" y1="0" y2="0">
            <stop offset="0" stopColor={mixHex(spec.front, '#2a1d13', 0.22)} />
            <stop offset="1" stopColor={mixHex(spec.front, '#ffffff', 0.1)} />
          </linearGradient>
        </defs>
        <path d={`M${x} ${y} L${x + w * 0.56} ${y - 3.6} V${y + h + 3.6} L${x} ${y + h} Z`} fill={`url(#${id})`} stroke={edge(spec)} strokeWidth={0.75} strokeLinejoin="round" />
        {handles && <rect x={x + w * 0.56 - 5} y={y + h / 2 - 6} width={1.8} height={12} rx={0.9} fill={mark(spec)} />}
      </Case>
    );
  }
  // deschis: se vad lucrurile puse in el
  return (
    <Case spec={spec}>
      {[0, 1, 2, 3].map((i) => (
        <rect key={i} x={x + 5 + i * 4.4} y={y + h - 17 - (i % 2) * 3} width={3.8} height={17 + (i % 2) * 3} rx={0.5} fill={CLOTHES[[2, 4, 0, 3][i]]} />
      ))}
      <path d={`M${x + 31} ${y + h} c-4 -4 -4 -9 -0.5 -11 v-3 h7 v3 c3.5 2 3.5 7 -0.5 11 z`} fill="#e9e2d5" />
      <path d={`M${x + 34} ${y + h - 14} c-1 -5 -4 -7 -7 -8 M${x + 34} ${y + h - 14} c1 -5 3 -8 6 -9 M${x + 34} ${y + h - 14} v-9`} stroke="#8a9c88" strokeWidth={1.6} fill="none" strokeLinecap="round" />
    </Case>
  );
}

// "Inauntru": gol, polite sau bara de haine
export function FillPicture({ fill, spec }: { fill: Piece3dZoneFill | undefined; spec: FinishSpec }) {
  return (
    <Case spec={spec}>
      {fill === 'SHELVES' && <Shelves {...IN} count={3} spec={spec} />}
      {fill === 'HANGING' && <Rods {...IN} count={1} />}
    </Case>
  );
}

// deschiderea fronturilor, baza si usile: poze mici, langa cuvant
export function StylePicture({ what, spec }: { what: 'PUSH' | 'HANDLE' | 'PLINTH' | 'LEGS' | 'HINGED' | 'SLIDING' | 'LEFT' | 'RIGHT'; spec: FinishSpec }) {
  const line = { stroke: edge(spec), strokeWidth: 0.9 } as const;
  if (what === 'PUSH' || what === 'HANDLE') {
    return (
      <svg viewBox="0 0 36 32" focusable="false">
        <rect x={4} y={3} width={28} height={26} rx={1.5} fill={spec.front} {...line} />
        {what === 'HANDLE' ? (
          <rect x={9.5} y={8.5} width={17} height={4} rx={2} fill="#f0d9a6" stroke="#4a3520" strokeWidth={1.1} />
        ) : (
          <>
            <circle cx={18} cy={16} r={7} fill="#fff8ea" fillOpacity={0.55} stroke="#4a3520" strokeWidth={1.1} strokeDasharray="2.4 2" />
            <circle cx={18} cy={16} r={2.6} fill="#4a3520" />
          </>
        )}
      </svg>
    );
  }
  if (what === 'PLINTH' || what === 'LEGS') {
    return (
      <svg viewBox="0 0 36 32" focusable="false">
        <rect x={4} y={4} width={28} height={17} rx={1} fill={spec.front} {...line} />
        <path d="M4 12.5 H32" {...line} />
        {what === 'PLINTH' ? <rect x={6} y={21} width={24} height={5} fill={mixHex(spec.body, '#2a1d13', 0.35)} /> : <path d="M7 21 l-0.5 8 M29 21 l0.5 8" stroke={spec.body} strokeWidth={2.4} strokeLinecap="round" />}
      </svg>
    );
  }
  const sliding = what !== 'HINGED';
  return (
    <svg viewBox="0 0 36 32" focusable="false">
      <rect x={3} y={2} width={30} height={28} rx={1} fill={insideColor(spec)} {...line} />
      {sliding ? (
        <>
          <rect x={what === 'RIGHT' ? 16 : 4} y={3.5} width={16} height={25} fill={spec.front} {...line} />
          <path d={what === 'LEFT' ? 'M21 16 H12 M15 12.5 L11.5 16 L15 19.5' : 'M15 16 H24 M21 12.5 L24.5 16 L21 19.5'} transform={what === 'RIGHT' ? 'translate(4.5 0)' : what === 'LEFT' ? 'translate(-4.5 0)' : 'translate(-7.5 0)'} stroke={mark(spec)} strokeWidth={1.8} fill="none" strokeLinecap="round" strokeLinejoin="round" />
        </>
      ) : (
        <>
          <path d="M4 3.5 L14 1 V31 L4 28.5 Z" fill={spec.front} {...line} strokeLinejoin="round" />
          <path d="M32 3.5 L22 1 V31 L32 28.5 Z" fill={spec.front} {...line} strokeLinejoin="round" />
        </>
      )}
    </svg>
  );
}
