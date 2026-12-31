import type { RoomType } from '@marketplace/shared';
import Image from 'next/image';
import { cn } from '@/lib/utils';
import { SHOWROOM_ATLASES, showroomCropStyle, type ShowroomConcept } from './illustrations/showroom-atlas';

// Imaginea unei camere / piese in cosul cererii. Refoloseste redarile 3D pe care
// clientul le vede apoi in intrebari (pozele de optiuni si atlasele "showroom"),
// ca pasul de cos si chestionarul sa arate la fel. Piesele tapitate (canapea,
// fotoliu, taburet) nu existau in atlase: au redari proprii, in acelasi stil,
// generate cu tools/make-cart-renders.py. "Alta piesa" = tablita cu creion, ca raspunsul „Altul”: ne spui tu ce e.

type CartArt = { kind: 'photo'; src: string; width: number; height: number } | { kind: 'atlas'; concept: ShowroomConcept };

const option = (concept: string): CartArt => ({
  kind: 'photo',
  src: `/illustrations/options/${concept}.png`,
  width: 768,
  height: 768,
});
// latime / inaltime = fisierul scris de tools/make-cart-renders.py
const piece = (name: string, width: number, height: number): CartArt => ({
  kind: 'photo',
  src: `/illustrations/pieces/${name}.png`,
  width,
  height,
});
const atlas = (concept: ShowroomConcept): CartArt => ({ kind: 'atlas', concept });

export const CART_ART: Record<RoomType, CartArt> = {
  KITCHEN: option('kitchen-layout-l'),
  DRESSING: option('dressing-layout-u'),
  LIVING: option('tv-complex'),
  BEDROOM: option('bed-side-drawers'),
  OFFICE: option('desk-l'),
  BATHROOM: atlas('vanity-sink'),
  HALLWAY: atlas('coat-unit'),
  LAUNDRY: option('laundry-appliance-housing'),
  PANTRY: option('pantry-layout-l'),
  BALCONY: option('balcony-enclosed'),
  PIECE_WARDROBE: atlas('wardrobe'),
  PIECE_TV_UNIT: atlas('tv-unit'),
  PIECE_BOOKCASE: atlas('bookcase'),
  PIECE_DESK: atlas('desk'),
  PIECE_BED: atlas('bed'),
  PIECE_DRESSER: atlas('dresser'),
  PIECE_TABLE: atlas('dining-table'),
  PIECE_SHOE_CABINET: atlas('shoe-cabinet'),
  PIECE_NIGHTSTAND: atlas('nightstand'),
  PIECE_BENCH: atlas('bench'),
  PIECE_SIDEBOARD: atlas('mixed-storage'),
  PIECE_WALL_CABINET: atlas('wall-cabinet'),
  PIECE_BATHROOM_VANITY: atlas('vanity-sink'),
  PIECE_ENTRYWAY: atlas('coat-unit'),
  PIECE_SOFA: piece('sofa', 1200, 800),
  PIECE_ARMCHAIR: piece('armchair', 960, 960),
  PIECE_OTTOMAN: piece('ottoman', 1080, 900),
  PIECES: { kind: 'photo', src: '/illustrations/altul.png', width: 480, height: 414 },
};

type AtlasName = keyof typeof SHOWROOM_ATLASES;

function atlasCell(concept: ShowroomConcept): { name: AtlasName; index: number } {
  for (const name of Object.keys(SHOWROOM_ATLASES) as AtlasName[]) {
    const index = (SHOWROOM_ATLASES[name] as readonly string[]).indexOf(concept);
    if (index >= 0) return { name, index };
  }
  throw new Error(`Unknown showroom concept ${concept}`);
}

export function CartVisual({
  roomType,
  size,
  className,
}: {
  roomType: RoomType;
  // 'tile' = cartonasul din catalog; 'thumb' = miniatura din cos
  size: 'tile' | 'thumb';
  className?: string;
}) {
  const art = CART_ART[roomType];

  if (art.kind === 'photo') {
    return (
      <Image
        src={art.src}
        width={art.width}
        height={art.height}
        sizes={size === 'tile' ? '(max-width: 639px) 45vw, 256px' : '48px'}
        alt=""
        aria-hidden="true"
        className={cn('h-full w-full object-contain mix-blend-multiply', className)}
      />
    );
  }

  const { name, index } = atlasCell(art.concept);
  return (
    <span className={cn('flex h-full w-full items-center justify-center', className)} aria-hidden="true">
      <span className="flex aspect-square h-full max-w-full items-center justify-center overflow-hidden mix-blend-multiply">
        <span className="block shrink-0" style={showroomCropStyle(name, index)} />
      </span>
    </span>
  );
}
