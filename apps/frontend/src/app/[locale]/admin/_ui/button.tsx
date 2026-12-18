'use client';

import { forwardRef, type ButtonHTMLAttributes, type ComponentProps, type ReactNode } from 'react';
import { Link } from '@/i18n/routing';
import { cn } from '@/lib/utils';

// Butoanele consolei (design Ivoriu, 2026-12-18). Un singur buton principal pe grup de actiuni;
// „danger” = actiunea care nu se poate intoarce. Stilurile stau in _styles/console.css.
export type BtnVariant = 'plain' | 'primary' | 'link' | 'danger' | 'dangerLink';

const VARIANT: Record<BtnVariant, string> = {
  plain: 'adm-btn',
  primary: 'adm-btn adm-primary',
  link: 'adm-link',
  danger: 'adm-btn adm-danger',
  dangerLink: 'adm-link adm-error',
};

export interface BtnProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: BtnVariant;
}

export const Btn = forwardRef<HTMLButtonElement, BtnProps>(({ variant = 'plain', className, type = 'button', ...props }, ref) => (
  <button ref={ref} type={type} className={cn(VARIANT[variant], className)} {...props} />
));
Btn.displayName = 'Btn';

export function BtnLink({ variant = 'plain', className, ...props }: ComponentProps<typeof Link> & { variant?: BtnVariant }) {
  return <Link className={cn(VARIANT[variant], className)} {...props} />;
}

// Buton doar cu pictograma (20 px): numele lui sta in aria-label si in tooltip.
export const IconBtn = forwardRef<HTMLButtonElement, ButtonHTMLAttributes<HTMLButtonElement> & { label: string; children: ReactNode }>(
  ({ label, className, type = 'button', ...props }, ref) => (
    <button ref={ref} type={type} aria-label={label} title={label} className={cn('adm-icon', className)} {...props} />
  ),
);
IconBtn.displayName = 'IconBtn';
