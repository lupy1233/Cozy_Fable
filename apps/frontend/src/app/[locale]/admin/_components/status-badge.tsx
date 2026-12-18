import { STATUS_TONE } from '@/components/ui/badge';
import { Badge, type Tone } from '../_ui';

// Starea unei cereri sau preluari, cu acelasi inteles al culorilor ca in restul site-ului
// (STATUS_TONE), tradus in tonurile consolei. Codul tehnic sta in tooltip si in data-code.
const ADMIN_TONE: Record<string, Tone> = { sage: 'green', amber: 'orange', crimson: 'red', info: 'blue', walnut: 'purple' };

export function StatusBadge({ status, label }: { status: string; label: string }) {
  return (
    <Badge tone={ADMIN_TONE[STATUS_TONE[status] ?? ''] ?? ''} dot title={status} data-code={status}>
      {label}
    </Badge>
  );
}
