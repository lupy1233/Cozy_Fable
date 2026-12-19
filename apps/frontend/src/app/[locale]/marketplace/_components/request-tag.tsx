import type { ReactNode } from 'react';
import { Badge, type Tone } from '../../admin/_ui';

// Eticheta de pe cardul unei cereri (loc, distanta, marime, buget). Culoarea ramane doar pentru
// ce schimba hotararea firmei: bugetul, cererea fara credite, proiectul platit / propriu.
export type RequestTagTone = 'neutral' | 'walnut' | 'sage' | 'info' | 'amber';

const TONE: Record<RequestTagTone, Tone> = { neutral: '', walnut: 'purple', sage: 'green', info: 'blue', amber: 'orange' };

export function RequestTag({ tone = 'neutral', title, children }: { tone?: RequestTagTone; title?: string; children: ReactNode }) {
  return (
    <Badge tone={TONE[tone]} title={title}>
      {children}
    </Badge>
  );
}
