'use client';

import { useState, type ReactNode } from 'react';
import { cn } from '@/lib/utils';
import { Photo, photoFile } from './photo';

// PhotoCollage — pana la trei poze reale (lucrarile unei firme, coperta unei colectii) intr-o caseta 3:2:
// una = toata caseta, doua = 2/3 + 1/3, trei = una mare si doua mici. Fara locuri goale si fara „+3”.
// O poza care nu se incarca iese din colaj, iar celelalte ii iau locul.
export interface CollagePhoto {
  url: string | null;
  title: string;
}

export function PhotoCollage({
  photos,
  fallback = null,
  className,
}: {
  photos: readonly CollagePhoto[];
  /** cand nu e nicio poza buna (ex. placa cu initiala firmei) */
  fallback?: ReactNode;
  className?: string;
}) {
  const [failed, setFailed] = useState<readonly string[]>([]);
  const shown = photos.filter((p): p is { url: string; title: string } => !!p.url && !failed.includes(p.url)).slice(0, 3);
  if (shown.length === 0) return <>{fallback}</>;
  return (
    <span
      data-collage={shown.length}
      className={cn(
        'photo-frame relative grid aspect-[3/2] w-full gap-0.5 overflow-hidden rounded-lg bg-surface',
        shown.length > 1 && 'grid-cols-[2fr_1fr]',
        shown.length > 2 ? 'grid-rows-2' : 'grid-rows-1',
        className,
      )}
    >
      {shown.map((p, i) => (
        <span key={`${i}-${photoFile(p.url)}`} className={cn('relative block min-h-0 min-w-0 overflow-hidden bg-surface-3', shown.length > 2 && i === 0 && 'row-span-2')}>
          <Photo
            src={p.url}
            alt={p.title}
            loading="lazy"
            onFail={(url) => setFailed((f) => (f.includes(url) ? f : [...f, url]))}
            className="lift-photo absolute inset-0 h-full w-full object-cover"
          />
        </span>
      ))}
    </span>
  );
}
