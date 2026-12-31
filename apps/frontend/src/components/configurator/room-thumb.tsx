import type { RoomType } from '@marketplace/shared';
import { RoomCover } from '@/components/media/room-cover';
import { cn } from '@/lib/utils';
import { CartVisual } from './cart-visual';

// Poza unei camere in formular, aceeasi in cos, in intrebari, in fisa si in sumar. Vine din RoomCover, unde mobila umple
// caseta (pozele au margini albe late). „Altă piesă” are tablita cu creion (ne spui tu ce e): alta mobila in loc ar minti.
function CustomPiece({ size, className }: { size: 'tile' | 'thumb'; className: string }) {
  return (
    <span aria-hidden className={cn('picture-ground relative block shrink-0 overflow-hidden', className)}>
      <span className={cn('absolute', size === 'tile' ? 'inset-x-[14%] bottom-[calc(var(--cover-b,0px)+12%)] top-[12%]' : 'inset-[14%]')}>
        <CartVisual roomType="PIECES" size={size} />
      </span>
    </span>
  );
}

/** patratul mic de langa numele camerei; marimea si coltul vin din className */
export function RoomThumb({ roomType, className }: { roomType: RoomType; className?: string }) {
  const box = cn('size-14 rounded-lg', className);
  if (roomType === 'PIECES') return <CustomPiece size="thumb" className={box} />;
  return <RoomCover roomTypes={[roomType]} size="thumb" source="form" sizes="64px" className={box} />;
}

/** poza din catalogul cosului; `--cover-b` = cat acopera jos comanda „+”, ca mobila sa se aseze deasupra ei */
export function RoomTilePicture({ roomType, className }: { roomType: RoomType; className: string }) {
  if (roomType === 'PIECES') return <CustomPiece size="tile" className={className} />;
  return <RoomCover roomTypes={[roomType]} size="card" source="form" single sizes="(max-width: 639px) 50vw, 256px" className={className} />;
}
