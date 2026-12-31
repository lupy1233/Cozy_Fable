import type { ReactNode } from 'react';
import { type RenderName, renderInfo } from '@/components/media/render-picture';
import { cn } from '@/lib/utils';
import styles from './section.module.css';

// Cadrul comun al sectiunilor primei pagini: latime, titlu, distante.
export const WRAP = 'mx-auto w-full max-w-6xl px-4 sm:px-6';
// toate titlurile h2 ale paginii: 28px pe telefon, 44px de la 1024px. Fara alte clase text-* langa ea.
export const SECTION_TITLE = styles.title;
// randul de sub titlu
export const SECTION_LEAD = 'text-pretty text-base text-muted-foreground lg:text-lg lg:leading-7';
// ancorele din meniu se opresc exact sub antetul lipit (65px): sectiunea de deasupra nu se mai vede
export const ANCHOR = 'scroll-mt-16';

// Aerul dintre sectiuni difera dupa cat de mult se leaga una de alta: 48 / 64 / 88 pe telefon, 72 / 120 / 160 de la 1024px.
export type Space = 'none' | 'tight' | 'normal' | 'wide';
const TOP: Record<Space, string> = { none: 'pt-0', tight: 'pt-12 lg:pt-[72px]', normal: 'pt-16 lg:pt-[120px]', wide: 'pt-[88px] lg:pt-40' };
const BOTTOM: Record<Space, string> = { none: 'pb-0', tight: 'pb-12 lg:pb-[72px]', normal: 'pb-16 lg:pb-[120px]', wide: 'pb-[88px] lg:pb-40' };
export const space = (top: Space, bottom: Space = top) => cn(TOP[top], BOTTOM[bottom]);

export function LandingSection({
  id,
  labelledBy,
  top,
  bottom = top,
  className,
  wrapClassName,
  children,
}: {
  id?: string;
  labelledBy?: string;
  top: Space;
  bottom?: Space;
  className?: string;
  wrapClassName?: string;
  children: ReactNode;
}) {
  return (
    <section id={id} aria-labelledby={labelledBy} className={cn(ANCHOR, space(top, bottom), className)}>
      <div className={cn(WRAP, wrapClassName)}>{children}</div>
    </section>
  );
}

// Corpul desfacut e decupat (fond transparent, deci publicat fara `blur`) si are umbra lui: sta direct pe pagina, fara rama.
export const isCutout = (name: RenderName | null) => name !== null && !renderInfo(name).blur;
