import { ArrowLeft } from 'lucide-react';
import { useId, type ReactNode } from 'react';
import { Link } from '@/i18n/routing';
import { cn } from '@/lib/utils';
import { pictureSlot } from './picture-slot';

// PictureHeader — „hartie peste poza”: capul unei pagini (sau cardul ei principal) cu o poza calda si o foaie alba.
//   card  un singur card ridicat; telefon: poza sus, textul sub ea; de la 1024px poza la stanga (58%), textul la dreapta.
//         Pentru cardul principal de pe acasa, primul ecran gol, 404.
//   over  poza de la o margine la alta a telefonului, lipita de antet, iar foaia ii acopera 40px din marginea de jos;
//         de la 1024px poza de 1104x360 cu foaia de 560px peste coltul din stanga jos. Cere un <main> cu `px-4 py-8`.
//         `wide="card"` = de la 1024px arata ca `card` (pagina cererii).
// Un singur PictureHeader pe pagina; nu pe paginile care incep cu pozele lor (idei, firme).
export interface PictureHeaderProps {
  variant: 'card' | 'over';
  /** doar pentru `over`: cum arata de la 1024px in sus */
  wide?: 'over' | 'card';
  /** RoomCover, SafeRender / RenderPicture sau PhotoCollage; umple singura caseta */
  picture: ReactNode;
  title: ReactNode;
  /** `h2` cand pagina are deja un h1 (acasa: salutul) */
  titleAs?: 'h1' | 'h2';
  kicker?: ReactNode;
  /** de obicei <StatusPill> */
  pill?: ReactNode;
  subtitle?: ReactNode;
  /** butoanele: pe telefon unul sub altul, pe toata latimea */
  actions?: ReactNode;
  /** sub butoane, in aceeasi foaie: drumul cererii, randul cu mesaje */
  children?: ReactNode;
  /** doar `over`, de la 1024px: locul liber din dreapta foii; pe telefon vine sub ea */
  aside?: ReactNode;
  /** `over`: pe telefon o pastila pe poza, altfel deasupra */
  back?: { href: string; label: string };
  className?: string;
  /** alta inaltime a pozei, ex. `h-[203px]` pe telefon */
  pictureClassName?: string;
  titleClassName?: string;
}

const LONG_TITLE = 60;

export function PictureHeader({
  variant,
  wide = 'over',
  picture,
  title,
  titleAs: Title = 'h1',
  kicker,
  pill,
  subtitle,
  actions,
  children,
  aside,
  back,
  className,
  pictureClassName,
  titleClassName,
}: PictureHeaderProps) {
  const titleId = useId();
  const over = variant === 'over';
  const wideCard = !over || wide === 'card';
  const long = typeof title === 'string' && title.length > LONG_TITLE;
  const Root = Title === 'h1' ? 'header' : 'section';

  const paper = (
    <div
      className={cn(
        'relative min-w-0',
        over ? '-mt-10 rounded-xl bg-surface p-5 shadow-lg sm:mx-6 sm:-mt-16 sm:p-7' : 'flex flex-col justify-center p-5 sm:p-7',
        over && !wideCard && 'lg:mx-0 lg:-mt-28 lg:p-8',
        over && wideCard && 'lg:mx-0 lg:mt-0 lg:flex lg:flex-col lg:justify-center lg:rounded-none lg:shadow-none',
        wideCard && 'lg:px-9 lg:py-8',
      )}
    >
      {kicker && <div className="kicker mb-2">{kicker}</div>}
      {pill && <div className="mb-2.5 flex">{pill}</div>}
      <Title
        id={titleId}
        className={cn(
          'text-balance break-words font-serif',
          over
            ? long
              ? 'text-2xl leading-[1.2] lg:text-3xl lg:leading-[1.15]'
              : 'text-3xl leading-[1.13] lg:text-4xl lg:leading-[1.12]'
            : 'text-2xl leading-[1.2] lg:text-3xl lg:leading-[1.15]',
          titleClassName,
        )}
      >
        {title}
      </Title>
      {subtitle && <div className="mt-2 text-pretty text-lead text-muted-foreground">{subtitle}</div>}
      {actions && <div className="mt-5 flex flex-col gap-2.5 max-sm:[&>.quiet-link]:justify-center sm:flex-row sm:flex-wrap sm:items-center sm:gap-3">{actions}</div>}
      {children && <div className="mt-5">{children}</div>}
    </div>
  );

  return (
    <div className={cn('relative', over && 'max-sm:-mt-8', className)}>
      {back && (
        <Link
          href={back.href}
          className={cn(
            'quiet-link -mt-3 mb-1 text-sm',
            // pe telefon: hartie pe poza, sub antet
            over && 'max-sm:absolute max-sm:left-0 max-sm:top-3 max-sm:z-10 max-sm:m-0 max-sm:rounded-full max-sm:bg-surface/90 max-sm:px-4 max-sm:shadow',
          )}
        >
          <ArrowLeft aria-hidden className="size-4" />
          {back.label}
        </Link>
      )}
      <Root
        aria-labelledby={Title === 'h1' ? undefined : titleId}
        className={cn(
          !over && 'overflow-hidden rounded-xl bg-surface shadow lg:grid lg:grid-cols-[58fr_42fr]',
          over && wideCard && 'lg:grid lg:grid-cols-[58fr_42fr] lg:overflow-hidden lg:rounded-xl lg:bg-surface lg:shadow',
        )}
      >
        <div
          className={cn(
            pictureSlot,
            over
              ? // --cover-b / --cover-l: cat acopera foaia; RoomCover isi tine eticheta in partea libera
                'h-[232px] [--cover-b:40px] max-sm:-mx-4 max-sm:[--chip-x:16px] sm:h-[300px] sm:rounded-xl sm:[--cover-b:64px]'
              : 'h-[240px] sm:aspect-video sm:h-auto lg:aspect-auto lg:min-h-[380px]',
            over && !wideCard && 'lg:h-[360px] lg:[--cover-b:0px] lg:[--cover-l:600px]',
            over && wideCard && 'lg:h-auto lg:min-h-[400px] lg:rounded-none lg:[--cover-b:0px]',
            pictureClassName,
          )}
        >
          {picture}
        </div>
        {over && !wideCard ? (
          <div className={cn('lg:pl-10', aside ? 'lg:grid lg:grid-cols-[560px_minmax(0,1fr)] lg:gap-8' : 'lg:max-w-[600px]')}>
            {paper}
            {aside && <div className="mt-6 min-w-0">{aside}</div>}
          </div>
        ) : (
          paper
        )}
      </Root>
    </div>
  );
}
