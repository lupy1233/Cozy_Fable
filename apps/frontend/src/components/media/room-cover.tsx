import type { RoomType } from '@marketplace/shared';
import Image from 'next/image';
import type { HTMLAttributes, ReactNode } from 'react';
import { CART_ART, CartVisual } from '@/components/configurator/cart-visual';
import { cn } from '@/lib/utils';
import { Photo } from './photo';
import { firstRender, RenderPicture, type RenderName } from './render-picture';

// RoomCover — fata unei cereri, aceeasi peste tot (acasa, in lista, pe pagina ei, la oferte).
// Ordinea surselor: poza clientului / a firmei → imaginea redata a camerei → poza din formular (CART_ART, are toate
// cele 28 de tipuri). Imaginile noastre sunt decorative: `alt` gol, iar pagina le numeste „Imagine de exemplu” (PictureChip).
// E facuta doar din <span>, deci poate sta si intr-un <button> sau <p>.
//
// Mai multe camere intr-o cerere: prima din COVER_ORDER e poza mare, iar celelalte stau ca doua fotografii mici, cu margine
// alba, peste coltul din dreapta jos: cel mult trei, iar peste patru camere doua si un patrat de hartie „+3”.
// La `thumb` ramane doar poza mare (numele camerelor stau in text).

/** care camera da poza mare, cand cererea are mai multe */
export const COVER_ORDER = ['KITCHEN', 'DRESSING', 'LIVING', 'BEDROOM', 'BATHROOM', 'OFFICE', 'HALLWAY'] as const satisfies readonly RoomType[];

/** fara dubluri (doua dormitoare = o poza), camerele in ordinea de mai sus, apoi restul in ordinea primita */
export function coverRooms(roomTypes: readonly RoomType[]): RoomType[] {
  const known = [...new Set(roomTypes)].filter((r) => Object.hasOwn(CART_ART, r));
  const rank = (r: RoomType) => {
    const i = (COVER_ORDER as readonly RoomType[]).indexOf(r);
    return i < 0 ? COVER_ORDER.length : i;
  };
  return known.sort((a, b) => rank(a) - rank(b));
}

// numele imaginilor redate, in ordinea preferintei
const ROOM_RENDERS: Partial<Record<RoomType, readonly string[]>> = {
  KITCHEN: ['room-kitchen', 'kitchen-finished'],
  DRESSING: ['room-dressing'],
  LIVING: ['room-living'],
  BEDROOM: ['room-bedroom'],
  BATHROOM: ['room-bathroom'],
  OFFICE: ['room-office'],
  HALLWAY: ['room-hallway'],
};

/** imaginea redata a unei camere, daca e publicata */
export const roomRender = (roomType: RoomType): RenderName | null => firstRender(ROOM_RENDERS[roomType] ?? []);

/**
 * Pentru un grup de placi (filtre, alegerea camerei): 'auto' doar daca TOATE au imagine redata, altfel 'form'.
 * O bucatarie reala langa un pat decupat pe alb arata gresit.
 */
export const roomSource = (roomTypes: readonly RoomType[]): 'auto' | 'form' => (roomTypes.every((r) => roomRender(r)) ? 'auto' : 'form');

// „Altă piesă” are in formular tablita cu creion (ne spui tu ce e); pe o coperta se vede o piesa de mobila, ca la celelalte
const artRoom = (roomType: RoomType): RoomType => (roomType === 'PIECES' ? 'PIECE_SIDEBOARD' : roomType);

export type CoverSize = 'thumb' | 'card' | 'hero';
export type CoverRatio = '1/1' | '4/3' | '3/2' | '16/9' | 'fill';

const RATIO: Record<CoverRatio, string> = {
  '1/1': 'aspect-square w-full',
  '4/3': 'aspect-[4/3] w-full',
  '3/2': 'aspect-[3/2] w-full',
  '16/9': 'aspect-video w-full',
  // umple coloana de langa text (parintele are inaltime)
  fill: 'h-full w-full',
};
// `thumb` are marime fixa (size-16; alta marime: className="size-20"), ca sa nu se intinda intr-un rand flex cu text inalt
const shape = (size: CoverSize, ratio?: CoverRatio) => (ratio ? RATIO[ratio] : size === 'thumb' ? 'size-16' : RATIO[size === 'card' ? '4/3' : '3/2']);
const SIZES: Record<CoverSize, string> = {
  thumb: '96px',
  card: '(max-width: 639px) 100vw, 354px',
  hero: '(min-width: 1152px) 1104px, 100vw',
};

// Pozele din formular au margini albe late. [latime, inaltime] = cat din fisier ocupa mobila (masurat); poza se mareste
// pana cand mobila umple 86% din inaltimea casetei, fara sa treaca de 92% din latime.
const FILL: Partial<Record<RoomType, readonly [number, number]>> = {
  KITCHEN: [0.95, 0.58],
  DRESSING: [0.94, 0.81],
  LIVING: [0.92, 0.72],
  BEDROOM: [0.95, 0.52],
  OFFICE: [0.92, 0.49],
  LAUNDRY: [0.65, 0.91],
  PANTRY: [0.88, 0.85],
  BALCONY: [0.86, 0.9],
  PIECE_SOFA: [0.89, 0.69],
  PIECE_ARMCHAIR: [0.87, 0.69],
  PIECE_OTTOMAN: [0.87, 0.72],
};

function FormArt({ roomType, alt, sizes, priority }: { roomType: RoomType; alt: string; sizes: string; priority: boolean }) {
  const shown = artRoom(roomType);
  const art = CART_ART[shown];
  const [w, h] = FILL[shown] ?? [0.94, 0.8];
  return (
    <span className="picture-ground lift-photo absolute inset-0 overflow-hidden" data-cover-source="form">
      {/* mobila se aseaza pe mijlocul partii libere, nu sub foaia din PictureHeader */}
      <span className="absolute bottom-[var(--cover-b,0px)] left-[var(--cover-l,0px)] right-0 top-0">
        {art.kind === 'photo' ? (
          <Image
            src={art.src}
            width={art.width}
            height={art.height}
            sizes={sizes}
            alt={alt}
            priority={priority}
            className="absolute left-1/2 top-1/2 w-auto max-w-none -translate-x-1/2 -translate-y-1/2 object-contain mix-blend-multiply"
            style={{ height: `${Math.round(86 / h)}%`, maxWidth: `${Math.round(92 / w)}%` }}
          />
        ) : (
          // celulele de atlas au 313px: peste 200px (280 pe ecran lat) s-ar vedea neclar. Multiply sta aici, fiindca
          // `transform` opreste amestecul din interiorul lui CartVisual, iar fondul alb al celulei s-ar vedea
          <span
            {...(alt ? { role: 'img', 'aria-label': alt } : {})}
            className="absolute left-1/2 top-1/2 aspect-square h-[92%] max-h-[200px] max-w-[92%] -translate-x-1/2 -translate-y-1/2 mix-blend-multiply lg:max-h-[280px]"
          >
            <CartVisual roomType={shown} size="tile" />
          </span>
        )}
      </span>
    </span>
  );
}

function RoomArt({
  roomType,
  source,
  size,
  sizes,
  alt,
  priority = false,
}: {
  roomType: RoomType;
  source: 'auto' | 'form';
  size: CoverSize;
  sizes: string;
  alt: string;
  priority?: boolean;
}) {
  const name = source === 'auto' ? roomRender(roomType) : null;
  if (!name) return <FormArt roomType={roomType} alt={alt} sizes={size === 'hero' ? '(max-width: 639px) 100vw, 640px' : sizes} priority={priority} />;
  return (
    <RenderPicture
      name={name}
      alt={alt}
      sizes={sizes}
      priority={priority}
      // linia podelei e in treimea de jos: la casete late pastram mobila, nu tavanul
      className="lift-photo absolute inset-0 h-full object-cover object-[50%_58%]"
    />
  );
}

export interface RoomCoverProps extends Omit<HTMLAttributes<HTMLSpanElement>, 'children'> {
  /** camerele cererii, in orice ordine */
  roomTypes: readonly RoomType[];
  size: CoverSize;
  /** poza clientului sau a firmei: castiga mereu; daca nu se incarca, ramane imaginea camerei */
  photoUrl?: string | null;
  /** 'contain' = modelul 3D propriu, care nu se taie */
  photoFit?: 'cover' | 'contain';
  /** camera din poza, cand nu e cea aleasa de noi: celelalte raman in colt */
  photoRoom?: RoomType;
  /** gol = decorativa (titlul sta langa); se completeaza doar pentru o poza reala */
  alt?: string;
  /** implicit: thumb = patrat de 64px (alta marime: `size-*` in className), card 4/3, hero 3/2; `fill` = umple parintele */
  ratio?: CoverRatio;
  /** latimea ceruta browserului, cand caseta nu e cea obisnuita (ex. '(min-width: 1024px) 640px, 100vw') */
  sizes?: string;
  /** cel mult una pe pagina, cea din primul ecran */
  priority?: boolean;
  /** 'form' = numai pozele din formular (vezi roomSource) */
  source?: 'auto' | 'form';
  /** fara pozele mici ale celorlalte camere */
  single?: boolean;
  /** eticheta din stanga jos, de obicei <PictureChip>; nu se arata la `thumb` */
  children?: ReactNode;
}

export function RoomCover({
  roomTypes,
  size,
  photoUrl,
  photoFit = 'cover',
  photoRoom,
  alt = '',
  ratio,
  sizes,
  priority = false,
  source = 'auto',
  single = false,
  className,
  children,
  ...props
}: RoomCoverProps) {
  const rooms = coverRooms(roomTypes);
  const main = (photoUrl && photoRoom) || rooms[0] || 'PIECES';
  const others = single || size === 'thumb' ? [] : rooms.filter((r) => r !== main);
  const tiles = others.length > 3 ? others.slice(0, 2) : others;
  const art = (
    <RoomArt roomType={main} source={source} size={size} sizes={sizes ?? SIZES[size]} alt={photoUrl ? '' : alt} priority={priority} />
  );
  const photo = photoUrl && (
    <Photo
      src={photoUrl}
      alt={alt}
      fallback={art}
      loading={priority ? 'eager' : 'lazy'}
      {...(priority ? { fetchPriority: 'high' as const } : {})}
      className={
        photoFit === 'contain'
          ? 'absolute right-0 top-0 h-[calc(100%-var(--cover-b,0px))] w-[calc(100%-var(--cover-l,0px))] object-contain p-3 mix-blend-multiply'
          : 'lift-photo absolute inset-0 h-full w-full object-cover'
      }
    />
  );
  return (
    <span
      className={cn('photo-frame relative isolate block shrink-0 overflow-hidden rounded-lg bg-surface-3', shape(size, ratio), className)}
      {...props}
    >
      {photo && photoFit === 'contain' ? <span className="picture-ground lift-photo absolute inset-0">{photo}</span> : photo || art}
      {size !== 'thumb' && (children || others.length > 0) && (
        // --cover-b / --cover-l: cat din poza acopera foaia din PictureHeader; eticheta si pozele mici stau in partea libera
        // (una sub alta cand nu incap pe un rand). --chip-x: distanta lor de marginile pozei
        <span className="absolute bottom-[calc(var(--cover-b,0px)+10px)] left-[calc(var(--cover-l,0px)+var(--chip-x,10px))] right-[var(--chip-x,10px)] z-[1] flex flex-wrap items-end justify-between gap-2">
          <span className="flex min-w-0 max-w-full">{children}</span>
          {others.length > 0 && (
            <span
              aria-hidden
              data-cover-others=""
              className={cn(
                // variabilele se reiau de la zero: poza mica nu e acoperita de nicio foaie
                'ml-auto flex shrink-0 gap-1.5 [--cover-b:0px] [--cover-l:0px]',
                size === 'hero' ? '[--tile:50px] lg:[--tile:76px]' : '[--tile:46px]',
              )}
            >
              {tiles.map((r) => (
                <span key={r} className="relative isolate block size-[--tile] overflow-hidden rounded-lg bg-surface-3 shadow ring-2 ring-surface">
                  <RoomArt roomType={r} source={source} size="thumb" sizes="96px" alt="" />
                </span>
              ))}
              {others.length > tiles.length && (
                <span className="grid size-[--tile] place-items-center rounded-lg bg-surface font-serif text-lg text-walnut-deep shadow ring-2 ring-surface">
                  +{others.length - tiles.length}
                </span>
              )}
            </span>
          )}
        </span>
      )}
    </span>
  );
}

/** eticheta de pe poza („Imagine de exemplu”, „Modelul tău 3D”): scris pe hartie, niciodata direct pe poza */
export function PictureChip({ className, ...props }: HTMLAttributes<HTMLSpanElement>) {
  return (
    <span
      className={cn('inline-flex h-6 max-w-full items-center truncate rounded-full bg-surface/90 px-2.5 text-xs text-ink-2 shadow-sm', className)}
      {...props}
    />
  );
}
