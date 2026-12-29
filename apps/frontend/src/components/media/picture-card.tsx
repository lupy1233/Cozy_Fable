import { useId, type ReactNode } from 'react';
import { Link } from '@/i18n/routing';
import { cn } from '@/lib/utils';
import { pictureSlot } from './picture-slot';

// PictureCard — cardul cu poza al paginilor clientului (cereri, idei, colectii, camere): poza sus, titlu, un rand, cel mult
// o pastila. TOT cardul e o singura legatura (numele ei = titlul); meniul „⋯” si butonul stau deasupra ei.
export interface PictureCardProps {
  as?: 'article' | 'li' | 'div';
  /** RoomCover, PhotoCollage, SafeRender: umple singura caseta */
  picture: ReactNode;
  title: ReactNode;
  titleAs?: 'h2' | 'h3';
  /** adresa cardului; sau `onOpen`, cand deschide ceva pe loc (ex. IdeaViewer) */
  href?: string;
  onOpen?: () => void;
  pill?: ReactNode;
  /** un singur rand gri sub titlu */
  line?: ReactNode;
  /** coltul din dreapta sus al pozei: meniul „⋯”, butonul de salvare (44px) */
  menu?: ReactNode;
  /** un buton pe toata latimea, la baza cardului */
  action?: ReactNode;
  children?: ReactNode;
  className?: string;
  /** alt raport decat 4:3, ex. `aspect-[3/2]` */
  pictureClassName?: string;
}

const STRETCHED =
  'text-left outline-none after:absolute after:inset-0 after:z-[1] after:rounded-xl focus-visible:after:ring-2 focus-visible:after:ring-inset focus-visible:after:ring-ring';

export function PictureCard({
  as: Root = 'article',
  picture,
  title,
  titleAs: Title = 'h3',
  href,
  onOpen,
  pill,
  line,
  menu,
  action,
  children,
  className,
  pictureClassName,
}: PictureCardProps) {
  const titleId = useId();
  return (
    <Root
      {...(Root === 'article' ? { 'aria-labelledby': titleId } : {})}
      className={cn(
        'relative flex min-w-0 flex-col overflow-hidden rounded-xl bg-surface shadow',
        (href || onOpen) && 'lift-card',
        className,
      )}
    >
      <div className={cn(pictureSlot, 'aspect-[4/3]', pictureClassName)}>{picture}</div>
      <div className="flex min-w-0 flex-1 flex-col p-3.5 sm:p-4">
        {pill && <div className="mb-2 flex">{pill}</div>}
        <Title id={titleId} className="heading-card line-clamp-2 break-words">
          {href ? (
            <Link href={href} className={STRETCHED}>
              {title}
            </Link>
          ) : onOpen ? (
            // un buton nu se taie singur la doua randuri: taierea sta pe text
            <button type="button" onClick={onOpen} className={cn(STRETCHED, 'block w-full')}>
              <span className="line-clamp-2">{title}</span>
            </button>
          ) : (
            title
          )}
        </Title>
        {line && <p className="mt-1 line-clamp-2 text-ui text-muted-foreground">{line}</p>}
        {children}
        {action && <div className="relative z-[2] mt-auto pt-3.5">{action}</div>}
      </div>
      {menu && <div className="absolute right-2.5 top-2.5 z-[2]">{menu}</div>}
    </Root>
  );
}
