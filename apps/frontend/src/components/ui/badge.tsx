import * as React from 'react';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from '@/lib/utils';

// Badge — portat din prototip (.badge). Font mono, uppercase, pill.
const badgeVariants = cva(
  'inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 font-mono text-micro uppercase tracking-[0.05em] leading-5 whitespace-nowrap',
  {
    variants: {
      tone: {
        muted: 'bg-secondary text-muted-foreground border border-border-2',
        outline: 'bg-transparent text-muted-foreground border border-border-2',
        // cuvintele pe salvie / chihlimbar folosesc treapta inchisa (`-ink`): 5.3:1 si 4.6:1
        sage: 'bg-sage-soft text-sage-ink',
        amber: 'bg-amber-soft text-brass-ink',
        crimson: 'bg-crimson-soft text-crimson',
        info: 'bg-info-soft text-info',
        walnut: 'bg-walnut-soft text-walnut',
        ink: 'bg-foreground text-background',
      },
    },
    defaultVariants: { tone: 'muted' },
  },
);

export interface BadgeProps
  extends React.HTMLAttributes<HTMLSpanElement>,
    VariantProps<typeof badgeVariants> {
  dot?: boolean;
}

export function Badge({ className, tone, dot, children, ...props }: BadgeProps) {
  return (
    <span className={cn(badgeVariants({ tone }), className)} {...props}>
      {dot && <span className="h-1.5 w-1.5 rounded-full bg-current opacity-70" />}
      {children}
    </span>
  );
}

// StatusBadge — mapeaza statusurile pe tone + label key (i18n in pagina apelanta).
type Tone = NonNullable<VariantProps<typeof badgeVariants>['tone']>;
// Regula (design 2026-11): culoarea spune cine are mutarea — info = asteapta altcineva,
// amber = e randul tau, sage = in regula, crimson = problema, muted = inactiv, ink = incheiat.
export const STATUS_TONE: Record<string, Tone> = {
  DRAFT: 'muted',
  PUBLISHED: 'info',
  CLAIMED: 'walnut',
  NEGOTIATION: 'amber',
  OFFER_SENT: 'info',
  ACCEPTED: 'sage',
  REJECTED: 'crimson',
  EXPIRED: 'muted',
  IN_PROGRESS: 'walnut',
  COMPLETED: 'ink',
  // starile reale ale cererii (REQUEST_STATUSES din shared) — inainte cadeau pe gri
  IN_MARKETPLACE: 'info',
  CLAIMED_PARTIAL: 'walnut',
  CLAIMED_FULL: 'walnut',
  OFFERS_RECEIVED: 'amber',
  IN_EXECUTION: 'sage',
  DELIVERED_BY_COMPANY: 'amber',
  DISPUTED: 'crimson',
  CANCELLED: 'muted',
  // starile preluarii (CLAIM_SLOT_STATUSES): ACTIVE = firma lucreaza la oferta
  ACTIVE: 'walnut',
  SLA_EXPIRED: 'crimson',
  WITHDRAWN: 'muted',
  WITHDRAWN_VOLUNTARY: 'muted',
  CANCELLED_UNASSIGNED: 'muted',
  CANCELLED_BY_CLIENT: 'muted',
  CANCELLED_REQUEST_ACCEPTED: 'muted',
  CANCELLED_PROJECT: 'muted',
  CANCELLED_OFFER_EXPIRED: 'muted',
  // a4: clientul a refuzat oferta (locul OFFER_DECLINED, oferta DECLINED) — inchis, inactiv
  OFFER_DECLINED: 'muted',
  DECLINED: 'muted',
  SMALL: 'muted',
  MEDIUM: 'walnut',
  LARGE: 'ink',
};

export function StatusBadge({
  status,
  label,
  className,
}: {
  status: string;
  label?: string;
  className?: string;
}) {
  return (
    <Badge tone={STATUS_TONE[status] ?? 'muted'} dot className={className}>
      {label ?? status}
    </Badge>
  );
}

// TierBadge — ribbon cu gradient pentru planuri.
// E-admin-platform-58: planurile sunt date — codurile necunoscute (planuri noi) primesc un stil
// neutru, iar textul afisat e numele planului (label) sau codul.
const TIER_CLASS: Record<string, string> = {
  PLATINUM: 'bg-gradient-to-br from-tier-platinum-from to-tier-platinum-to text-tier-platinum-fg',
  GOLD: 'bg-gradient-to-br from-tier-gold-from to-tier-gold-to text-tier-gold-fg',
  SILVER: 'bg-gradient-to-br from-tier-silver-from to-tier-silver-to text-tier-silver-fg',
};
const TIER_NEUTRAL = 'bg-secondary text-foreground border border-border-2';

export function TierBadge({ tier, label, className }: { tier: string; label?: string; className?: string }) {
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 font-mono text-micro uppercase tracking-[0.05em] leading-5',
        TIER_CLASS[tier] ?? TIER_NEUTRAL,
        className,
      )}
    >
      <span className="h-1.5 w-1.5 rounded-full bg-current" />
      {label || tier}
    </span>
  );
}
