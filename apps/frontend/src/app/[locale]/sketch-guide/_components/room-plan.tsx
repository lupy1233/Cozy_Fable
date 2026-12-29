import type { CSSProperties } from 'react';
import { cn } from '@/lib/utils';

// Planul unei bucatarii vazut de sus, ca pe o foaie de matematica: 340 x 280 cm (in centimetri, ca in formular), o
// fereastra, o usa, o priza si mobila in L. Pe foaia mare a ghidului se traseaza singur. Ordinea din DOM e ordinea
// straturilor (peretii stau peste mobila), ordinea aparitiei vine din --d.
export type PlanLabels = { window: string; door: string; socket: string; topView: string };

// delay-ul unei linii, in ms
const d = (ms: number) => ({ '--d': ms }) as CSSProperties;
const DIM = 'stroke-brass';
// scrisul de pe foaie: cel putin 12px pe un telefon de 360px
const LABEL = 'fill-muted-foreground font-sans';

export function RoomPlan({ labels, animated = false, className }: { labels: PlanLabels; animated?: boolean; className?: string }) {
  // linia trasata si cea fara miscare arata la fel; pathLength = 1 e nevoie doar la trasare
  const draw = (ms: number) => (animated ? { pathLength: 1, 'data-draw': '', style: d(ms) } : {});
  const fade = (ms: number) => (animated ? { 'data-fade': '', style: d(ms) } : {});

  return (
    <svg viewBox="0 0 540 440" fill="none" className={cn('block h-auto w-full', animated && 'plan-draw plan-draw--slow', className)}>
      {/* masurile camerei, din colt in colt */}
      <g strokeWidth="1.6" className={DIM} strokeLinecap="round">
        <path d="M84 40V56M484 40V56" {...draw(2800)} />
        <path d="M84 48H484" {...draw(2950)} />
        <path d="M40 84H56M40 404H56" {...draw(2800)} />
        <path d="M48 84V404" {...draw(2950)} />
      </g>
      <g fontSize="21" textAnchor="middle" className="fill-brass-ink font-sans font-medium tabular-nums">
        <text x="284" y="34" {...fade(3400)}>
          340
        </text>
        <text x="34" y="244" transform="rotate(-90 34 244)" {...fade(3400)}>
          280
        </text>
      </g>

      {/* mobila in L, de-a lungul peretelui de sus si al celui din dreapta */}
      <path d="M143 86H482V347H416V152H143Z" className="fill-walnut-soft" {...fade(5100)} />
      <path d="M143 86H482V347H416V152H143Z" className="stroke-walnut" strokeWidth="2" strokeLinejoin="round" {...draw(4250)} />
      <g fontSize="21" textAnchor="middle" className="fill-walnut-deep font-sans font-medium tabular-nums">
        <text x="280" y="127" {...fade(6300)}>
          290
        </text>
        <text x="457" y="222" transform="rotate(-90 457 222)" {...fade(6550)}>
          230
        </text>
      </g>

      {/* peretii */}
      <rect x="84" y="84" width="400" height="320" className="stroke-foreground" strokeWidth="3" strokeLinejoin="round" {...draw(0)} />

      {/* fereastra: linie dubla pe perete */}
      <rect x="216" y="78" width="136" height="12" className="fill-surface stroke-foreground" strokeWidth="1.8" {...fade(1200)} />
      {/* usa: golul din perete, foaia usii si arcul de deschidere */}
      <path d="M120 404H198" className="stroke-surface" strokeWidth="7" {...fade(1450)} />
      <path d="M120 404V326" className="stroke-foreground" strokeWidth="2.2" strokeLinecap="round" {...draw(1530)} />
      <path d="M120 326A78 78 0 0 1 198 404" className="stroke-foreground" strokeWidth="1.4" strokeDasharray="5 5" {...fade(1700)} />
      {/* priza: un X pe perete */}
      <g className="stroke-foreground" strokeWidth="2.6" strokeLinecap="round">
        <path d="M475 367L493 385" {...draw(1950)} />
        <path d="M493 367L475 385" {...draw(2050)} />
      </g>
      <g fontSize="19" textAnchor="middle" className={LABEL}>
        <text x="284" y="73" {...fade(2300)}>
          {labels.window}
        </text>
        <text x="152" y="388" {...fade(2300)}>
          {labels.door}
        </text>
        <text x="442" y="383" {...fade(2300)}>
          {labels.socket}
        </text>
        <text x="262" y="262" {...fade(2300)}>
          {labels.topView}
        </text>
      </g>
    </svg>
  );
}
