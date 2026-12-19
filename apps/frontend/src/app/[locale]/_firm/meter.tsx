import { cn } from '@/lib/utils';
import type { Tone } from '../admin/_ui';

// Bara de proportie a consolei firmei (stadii, puncte, pasi). Decorativa implicit: cifra sta mereu in
// text langa ea; cu `label` devine citita de cititoarele de ecran.
export function Meter({
  value,
  max,
  tone = '',
  label,
  role = 'img',
}: {
  value: number;
  max: number;
  tone?: Tone | 'action';
  label?: string;
  role?: 'img' | 'progressbar';
}) {
  const percent = max > 0 ? Math.min(100, Math.round((value / max) * 100)) : 0;
  const range = role === 'progressbar' ? { 'aria-valuemin': 0, 'aria-valuemax': max, 'aria-valuenow': value } : null;
  return (
    <span {...(label ? { role, 'aria-label': label, ...range } : { 'aria-hidden': true })} className={cn('adm-meter', tone && `adm-meter-${tone}`)}>
      <span style={{ width: `${percent}%` }} />
    </span>
  );
}
