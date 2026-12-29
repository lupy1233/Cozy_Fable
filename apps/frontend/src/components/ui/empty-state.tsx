import type { LucideIcon } from 'lucide-react';
import { pictureSlot } from '@/components/media/picture-slot';
import { cn } from '@/lib/utils';
import { Card } from './card';

// EmptyState — gol / eroare / blocaj, acelasi tipar peste tot.
export interface EmptyStateProps {
  title: React.ReactNode;
  hint?: React.ReactNode;
  icon?: LucideIcon;
  /** poza in locul iconitei (RoomCover, SafeRender): 3:2, cel mult 320px; cardul se strange la 576px */
  picture?: React.ReactNode;
  /** alta marime a pozei, ex. mai mica pe telefon */
  pictureClassName?: string;
  action?: React.ReactNode;
  tone?: 'neutral' | 'warning' | 'error';
  /** card = chenar; dashed = chenar punctat; plain = fara chenar (in TD / in alt card) */
  variant?: 'card' | 'dashed' | 'plain';
  size?: 'sm' | 'md';
  role?: 'status' | 'alert';
  className?: string;
}

const CIRCLE: Record<NonNullable<EmptyStateProps['tone']>, string> = {
  neutral: 'bg-walnut-soft text-walnut',
  warning: 'bg-amber-soft text-brass-ink',
  error: 'bg-crimson-soft text-crimson',
};

export function EmptyState({
  title,
  hint,
  icon: Icon,
  picture,
  pictureClassName,
  action,
  tone = 'neutral',
  variant = 'plain',
  size = 'md',
  role,
  className,
}: EmptyStateProps) {
  const small = size === 'sm';
  const framed = variant !== 'plain';
  const content = (
    <div
      role={role}
      className={cn(
        'flex flex-col items-center gap-3 text-center',
        picture ? 'pb-9 pt-6 sm:pb-10 sm:pt-8' : small ? 'py-6' : 'py-12',
        // textul nu atinge marginea cardului pe telefon (in consola firmelor ramane 0, ca inainte)
        framed ? 'px-[var(--empty-x)]' : className,
      )}
    >
      {picture && (
        <div className={cn(pictureSlot, 'mb-2 aspect-[3/2] w-full max-w-[320px] rounded-lg', pictureClassName)}>{picture}</div>
      )}
      {Icon && !picture && (
        <span className={cn('grid place-items-center rounded-full', small ? 'h-9 w-9' : 'h-12 w-12', CIRCLE[tone])}>
          <Icon className={small ? 'size-4' : 'size-5'} aria-hidden />
        </span>
      )}
      <div className={small ? 'text-sm text-muted-foreground' : 'heading-section'}>{title}</div>
      {hint && <p className={cn('text-sm text-muted-foreground', small ? 'max-w-prose' : 'max-w-sm')}>{hint}</p>}
      {action && <div className="mt-1 flex flex-wrap items-center justify-center gap-2">{action}</div>}
    </div>
  );
  if (!framed) return content;
  return (
    <Card
      tone={variant === 'dashed' ? 'dashed' : 'default'}
      padding="none"
      // 1.100px de alb in jurul unei singure poze arata gol
      className={cn(picture && 'mx-auto w-full max-w-xl', className)}
    >
      {content}
    </Card>
  );
}
