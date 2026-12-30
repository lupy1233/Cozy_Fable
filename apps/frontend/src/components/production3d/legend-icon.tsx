import type { GroupId } from './legend';

/* Semnul fiecarei grupe din legenda: se deosebeste si fara culoare. Desen pe 16 × 16. */
export function LegendIcon({ group, color }: { group: GroupId; color: string }) {
  const line = { stroke: color, strokeWidth: 1.6, fill: 'none', strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const };
  const body = () => {
    switch (group) {
      case 'CAM': return <><circle cx="8" cy="8" r="6" {...line} /><path d="M5 8h6M8 5v6" {...line} /></>;
      case 'CONFIRMAT': return <><path d="M4 3h8l-2 3H6z" fill={color} /><path d="M8 6v8M6 8.5h4M6 11h4" {...line} /></>;
      case 'SEEN_JOINT': return <><circle cx="8" cy="10.6" r="3.9" {...line} /><path d="M8 6.7V1.8M6 2.6h4M6 4.7h4M6.2 10.6h3.6" {...line} /></>;
      case 'RAFIX': return <><path d="M11.6 4.3A5.2 5.2 0 1 0 11.6 11.7" {...line} /><path d="M7.4 8h7.2" {...line} strokeWidth={2.4} /></>;
      case 'DOWEL': return <rect x="5" y="1.8" width="6" height="12.4" rx="2" fill={color} />;
      case 'SHELF_PIN': return <><circle cx="8" cy="3.4" r="1.8" fill={color} /><circle cx="8" cy="8" r="1.8" fill={color} /><circle cx="8" cy="12.6" r="1.8" fill={color} /></>;
      case 'HINGE': return <><circle cx="5.4" cy="8" r="4" {...line} /><path d="M9.4 8H14M14 5v6" {...line} /></>;
      case 'RUNNER': return <path d="M1.8 6h12.4M1.8 10h12.4M4 8h8" {...line} />;
      case 'DRAWER_SIDE': return <><path d="M2 12.5V5.2c0-1 .8-1.7 1.7-1.7h8.6c.9 0 1.7.7 1.7 1.7v7.3z" {...line} /><path d="M2 9.5h12" {...line} /></>;
      case 'HANDLE': return <path d="M3 12V7.5A2.5 2.5 0 0 1 5.5 5h5A2.5 2.5 0 0 1 13 7.5V12" {...line} />;
      case 'RAIL': return <><path d="M2 5h12" {...line} strokeWidth={2.4} /><path d="M8 5v2.5l4.5 4H3.5L8 7.5" {...line} /></>;
      case 'LEG': return <path d="M4 2.5h8M8 2.5v8.5M4.5 13.5h7M5.5 11h5" {...line} />;
      case 'LIFT': return <path d="M3 13L10 5M8 3l5 4M3 13h4" {...line} />;
      case 'HANGER': return <path d="M3 3h10v5H8v5" {...line} />;
      case 'MARK': return <><path d="M8 1.8v3.4M8 10.8v3.4M1.8 8h3.4M10.8 8h3.4" {...line} /><circle cx="8" cy="8" r="1.5" fill={color} /></>;
      case 'GROOVE': return <path d="M1.8 4h4v6h4.4V4h4" {...line} />;
      default: return <path d="M8 2.5l5.5 5.5L8 13.5 2.5 8z" {...line} />;
    }
  };
  return <svg viewBox="0 0 16 16" className="h-4 w-4 shrink-0" aria-hidden>{body()}</svg>;
}
