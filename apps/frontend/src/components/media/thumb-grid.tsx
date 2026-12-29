'use client';

import { ImageOff } from 'lucide-react';
import { Photo } from './photo';

export interface ThumbPhoto {
  key: string;
  title: string;
  imageUrl: string | null;
  onOpen: () => void;
}

// ThumbGrid — sub o poza vazuta mare (IdeaViewer `more`): alte poze, trei pe rand, fiecare un buton care o aduce in fata.
export function ThumbGrid({ title, photos }: { title: string; photos: readonly ThumbPhoto[] }) {
  if (photos.length === 0) return null;
  const missing = (
    <span className="absolute inset-0 grid place-items-center text-muted-foreground">
      <ImageOff aria-hidden className="size-5" />
    </span>
  );
  return (
    <section>
      <h3 className="heading-card">{title}</h3>
      <ul className="mt-3 grid grid-cols-3 gap-2.5">
        {photos.map((p) => (
          <li key={p.key}>
            <button
              type="button"
              aria-label={p.title}
              onClick={p.onOpen}
              className="photo-frame relative block aspect-square w-full overflow-hidden rounded-lg bg-surface-3 outline-none focus-visible:ring-2 focus-visible:ring-walnut focus-visible:ring-offset-2 focus-visible:ring-offset-surface"
            >
              {p.imageUrl ? (
                <Photo src={p.imageUrl} alt="" loading="lazy" className="absolute inset-0 h-full w-full object-cover" fallback={missing} />
              ) : (
                missing
              )}
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
