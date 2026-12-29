import type { ReactNode } from 'react';
import { Link } from '@/i18n/routing';
import { Button } from '@/components/ui/button';
import { pictureSlot } from '@/components/media/picture-slot';
import { cn } from '@/lib/utils';

// CtaBand — banda de nuc de la capatul unei pagini publice, cu un singur indemn; una pe pagina.
// Cu `picture`: poza deasupra, banda ii acopera 40px din marginea de jos; de la 1024px sta in coltul din stanga jos al pozei.
export interface CtaBandProps {
  title: ReactNode;
  body?: ReactNode;
  href?: string;
  label?: ReactNode;
  /** in locul butonului obisnuit (ex. butonul care depinde de rol) */
  action?: ReactNode;
  /** RoomCover, SafeRender: umple singura caseta; decorativa */
  picture?: ReactNode;
  className?: string;
}

export function CtaBand({ title, body, href, label, action, picture, className }: CtaBandProps) {
  const button =
    action ??
    (href && (
      <Button asChild variant="onWalnut" size="xl" className="w-full sm:w-auto">
        <Link href={href}>{label}</Link>
      </Button>
    ));
  const words = (
    <div className="min-w-0">
      <h2 className="text-balance break-words font-serif text-2xl leading-[1.2] sm:text-3xl sm:leading-[1.2]">{title}</h2>
      {body && <p className="mt-2 max-w-[56ch] text-pretty text-lead text-on-walnut/90">{body}</p>}
    </div>
  );

  if (!picture) {
    return (
      <section
        className={cn(
          'walnut-ground flex flex-col gap-6 rounded-xl px-6 py-9 text-on-walnut shadow sm:flex-row sm:items-center sm:justify-between sm:gap-10 sm:px-10',
          className,
        )}
      >
        {words}
        {button && <div className="shrink-0">{button}</div>}
      </section>
    );
  }
  return (
    <section className={cn('relative', className)}>
      <div className={cn(pictureSlot, 'photo-frame aspect-[3/2] rounded-xl sm:aspect-auto sm:h-[320px] lg:h-[420px]')}>{picture}</div>
      <div className="walnut-ground relative -mt-10 flex flex-col gap-6 rounded-xl px-6 py-8 text-on-walnut shadow-lg max-sm:mx-3 sm:mx-6 sm:px-9 lg:absolute lg:bottom-10 lg:left-10 lg:m-0 lg:w-[560px]">
        {words}
        {button && <div>{button}</div>}
      </div>
    </section>
  );
}
