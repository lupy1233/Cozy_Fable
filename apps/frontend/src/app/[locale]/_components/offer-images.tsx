'use client';

import type { QuoteVersionDto } from '@marketplace/shared';
import dynamic from 'next/dynamic';
import { useState, type ReactNode } from 'react';

// Pozele trimise de firma cu oferta (nu PDF, nu fara adresa) si vizorul in care se vad mari.
const IdeaViewer = dynamic(() => import('@/components/media/idea-viewer').then((m) => m.IdeaViewer), { ssr: false, loading: () => null });

type OfferFile = QuoteVersionDto['attachments'][number];

export const imagesOf = (v: QuoteVersionDto | undefined): (OfferFile & { downloadUrl: string })[] =>
  (v?.attachments ?? []).filter((a): a is OfferFile & { downloadUrl: string } => a.mimeType.startsWith('image/') && !!a.downloadUrl);

export const firstImage = (v: QuoteVersionDto | undefined): (OfferFile & { downloadUrl: string }) | null => imagesOf(v)[0] ?? null;

/** `viewer` se pune in pagina; `open(i)` arata mare a i-a poza a variantei */
export function useImagesLarge(v: QuoteVersionDto | undefined): { open: (index: number) => void; viewer: ReactNode } {
  const [at, setAt] = useState<number | null>(null);
  const photos = imagesOf(v).map((a) => ({ id: a.id, title: a.filename, imageUrl: a.downloadUrl }));
  return {
    open: setAt,
    viewer: at !== null && <IdeaViewer photos={photos} index={at} onNavigate={setAt} onClose={() => setAt(null)} />,
  };
}
