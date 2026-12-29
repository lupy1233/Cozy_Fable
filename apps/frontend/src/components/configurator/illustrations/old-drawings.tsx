// Desenele din linii care au ramas: raspunsuri din formularele vechi (inghetate), care nu se mai pun azi si nu au o redare a
// lor. Formularele de azi au numai imagini (coverage.test.tsx). viewBox 120x90, currentColor.
import { IllustrationSvg as Svg, type IllustrationProps } from './common';

// Paralel (galley) — pastrat pentru cererile v1 deja publicate
export function IlluLayoutParallel({ className }: IllustrationProps) {
  return (
    <Svg className={className}>
      <rect x="14" y="12" width="92" height="66" rx="2" strokeWidth={1.75} opacity={0.4} />
      <rect x="18" y="16" width="84" height="15" rx="2" />
      <rect x="18" y="59" width="84" height="15" rx="2" />
      <path d="M40 16v15M62 16v15M84 16v15M40 59v15M62 59v15M84 59v15" strokeWidth={1.75} opacity={0.55} />
    </Svg>
  );
}

// Pana in tavan: dulap care atinge linia tavanului
export function IlluToCeiling({ className }: IllustrationProps) {
  return (
    <Svg className={className}>
      <path d="M14 12h92" strokeWidth={3} />
      <path d="M20 12v6M40 12v6M60 12v6M80 12v6M100 12v6" strokeWidth={1.75} opacity={0.5} />
      <rect x="36" y="12" width="48" height="66" rx="2" />
      <path d="M60 12v66" strokeWidth={2.25} />
      <path d="M53 42v10M67 42v10" strokeWidth={2.75} />
    </Svg>
  );
}

// Comoda joasa simpla
export function IlluTvLowUnit({ className }: IllustrationProps) {
  return (
    <Svg className={className}>
      <rect x="18" y="44" width="84" height="24" rx="3" />
      <path d="M46 44v24M74 44v24" strokeWidth={2.25} opacity={0.7} />
      <path d="M28 54h8M88 54h8" strokeWidth={2.5} />
      <path d="M26 68l-3 8M94 68l3 8" strokeWidth={2.25} />
    </Svg>
  );
}

// Perete media: compozitie completa in jurul TV-ului
export function IlluTvMediaWall({ className }: IllustrationProps) {
  return (
    <Svg className={className}>
      <rect x="16" y="10" width="88" height="68" rx="3" />
      <rect x="40" y="24" width="40" height="24" rx="2" strokeWidth={2.5} />
      <path d="M16 62h88" strokeWidth={2.25} />
      <path d="M40 10v52M80 10v52" strokeWidth={2.25} opacity={0.6} />
    </Svg>
  );
}

// Rafturi deschise
export function IlluBookcaseOpen({ className }: IllustrationProps) {
  return (
    <Svg className={className}>
      <path d="M32 14v62M88 14v62" strokeWidth={2.75} />
      <path d="M32 14h56M32 34h56M32 55h56M32 76h56" strokeWidth={2.5} />
      <path d="M42 34v-11M50 34v-11M58 34l5-10" strokeWidth={2} opacity={0.7} />
      <path d="M64 55v-12M72 55v-12" strokeWidth={2} opacity={0.7} />
    </Svg>
  );
}

// Cu dulapuri jos
export function IlluBookcaseBase({ className }: IllustrationProps) {
  return (
    <Svg className={className}>
      <path d="M32 12v64M88 12v64" strokeWidth={2.75} />
      <path d="M32 12h56M32 30h56M32 48h56" strokeWidth={2.5} />
      <path d="M42 30v-10M50 30v-10" strokeWidth={2} opacity={0.7} />
      <rect x="32" y="48" width="56" height="28" />
      <path d="M60 48v28" strokeWidth={2.25} />
      <path d="M53 60h4M67 60h-4" strokeWidth={2.5} />
    </Svg>
  );
}

// Cu usi de sticla
export function IlluBookcaseGlass({ className }: IllustrationProps) {
  return (
    <Svg className={className}>
      <rect x="32" y="12" width="56" height="64" rx="3" />
      <path d="M60 12v64" strokeWidth={2.25} />
      <path d="M38 40l14-20M42 56l18-26M68 40l14-20M72 56l14-20" strokeWidth={1.75} opacity={0.5} />
      <path d="M54 42h4M66 42h-4" strokeWidth={2.5} />
    </Svg>
  );
}

// Etajera deasupra biroului
export function IlluShelfAbove({ className }: IllustrationProps) {
  return (
    <Svg className={className}>
      <path d="M28 22h64" strokeWidth={3.25} />
      <path d="M38 22v-8M48 22v-8" strokeWidth={2} opacity={0.7} />
      <path d="M20 52h80" strokeWidth={3} />
      <path d="M26 52v20M94 52v20" strokeWidth={2.5} />
      <rect x="46" y="34" width="20" height="12" rx="2" strokeWidth={2} opacity={0.6} />
    </Svg>
  );
}

// Forma dreptunghiulara (vedere de sus)
export function IlluTableRect({ className }: IllustrationProps) {
  return (
    <Svg className={className}>
      <rect x="26" y="26" width="68" height="38" rx="4" />
      <circle cx="42" cy="16" r="5" strokeWidth={2} opacity={0.7} />
      <circle cx="78" cy="16" r="5" strokeWidth={2} opacity={0.7} />
      <circle cx="42" cy="74" r="5" strokeWidth={2} opacity={0.7} />
      <circle cx="78" cy="74" r="5" strokeWidth={2} opacity={0.7} />
    </Svg>
  );
}

// Slim cu fronturi rabatabile
export function IlluShoeSlim({ className }: IllustrationProps) {
  return (
    <Svg className={className}>
      <rect x="42" y="12" width="36" height="64" rx="3" />
      <path d="M42 33h36M42 54h36" strokeWidth={2.25} />
      <path d="M55 22l5 5 5-5M55 43l5 5 5-5M55 64l5 5 5-5" strokeWidth={2} opacity={0.7} />
    </Svg>
  );
}

// Standard cu rafturi
export function IlluShoeStandard({ className }: IllustrationProps) {
  return (
    <Svg className={className}>
      <rect x="30" y="20" width="60" height="56" rx="3" />
      <path d="M30 39h60M30 58h60" strokeWidth={2.25} />
      <path d="M40 33c0-3 3-5 6-4 2 1 3 2 6 2h7c0 2-2 3-6 3z" strokeWidth={1.9} opacity={0.75} />
      <path d="M62 52c0-3 3-5 6-4 2 1 3 2 6 2h7c0 2-2 3-6 3z" strokeWidth={1.9} opacity={0.75} />
    </Svg>
  );
}

// Cu bancuta (sezut deasupra)
export function IlluShoeWithSeat({ className }: IllustrationProps) {
  return (
    <Svg className={className}>
      <rect x="26" y="40" width="68" height="34" rx="3" />
      <path d="M26 57h68" strokeWidth={2.25} />
      <path d="M22 34h76" strokeWidth={4} />
      <path d="M30 34v-6c0-2 2-4 5-4h50c3 0 5 2 5 4v6" strokeWidth={2.25} opacity={0.7} />
    </Svg>
  );
}

export function IlluNightstandDrawers({ className }: IllustrationProps) {
  return (
    <Svg className={className}>
      <rect x="36" y="26" width="48" height="44" rx="3" />
      <path d="M36 48h48" strokeWidth={2.25} />
      <path d="M54 37h12M54 59h12" strokeWidth={2.75} />
      <path d="M36 70v6M84 70v6" strokeWidth={2.25} />
    </Svg>
  );
}

export function IlluNightstandOpenShelf({ className }: IllustrationProps) {
  return (
    <Svg className={className}>
      <rect x="36" y="26" width="48" height="44" rx="3" />
      <path d="M36 44h48" strokeWidth={2.25} />
      <path d="M54 33h12" strokeWidth={2.75} />
      <path d="M46 62h16v-10" strokeWidth={2.25} opacity={0.7} />
    </Svg>
  );
}

export function IlluNightstandSuspended({ className }: IllustrationProps) {
  return (
    <Svg className={className}>
      <rect x="36" y="24" width="48" height="30" rx="3" />
      <path d="M54 36h12" strokeWidth={2.75} />
      <path d="M44 64h32" strokeWidth={2} opacity={0.35} />
    </Svg>
  );
}

// Sezut tapitat (pentru boolean-ul bancutei)
export function IlluUpholsteredSeat({ className }: IllustrationProps) {
  return (
    <Svg className={className}>
      <rect x="24" y="34" width="72" height="16" rx="8" />
      <path d="M38 34v16M52 34v16M66 34v16M80 34v16" strokeWidth={2} opacity={0.5} />
      <path d="M30 58v12M90 58v12" strokeWidth={2.5} />
    </Svg>
  );
}
