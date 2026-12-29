// Ilustratii foto (redari 3D cu fundal transparent) pentru materiale si
// sisteme de deschidere — inlocuiesc desenele line-art pe cardurile de raspuns
// (PO 2026-07-31). PNG-urile stau in /public/illustrations, decupate pe
// conturul alpha si redimensionate la 480px; prin optimizatorul Next ajung in
// pagina la marimea cardului (ca PNG au 200-290 kB fiecare).
import Image from 'next/image';
import type { IllustrationProps } from './common';

function photo(name: string, width: number, height: number) {
  const src = `/illustrations/${name}.png`;
  function PhotoIllustration({ className }: IllustrationProps) {
    return (
      <Image
        src={src}
        width={width}
        height={height}
        sizes="(max-width: 639px) 256px, 240px"
        alt=""
        aria-hidden="true"
        data-option-art-src={src}
        className={'h-full w-full object-contain ' + (className ?? '')}
      />
    );
  }
  return PhotoIllustration;
}

// --- materiale ---
export const PhotoPal = photo('pal', 480, 415);
export const PhotoMdfVopsit = photo('mdf-vopsit', 480, 408);
export const PhotoMdfInfoliat = photo('mdf-infoliat', 480, 418);
export const PhotoMdfFurnir = photo('mdf-furnir', 480, 405);
export const PhotoLemnMasiv = photo('lemn-masiv', 480, 432);
export const PhotoAltMaterial = photo('altul', 480, 414);

// --- sisteme de deschidere ---
export const PhotoManer = photo('maner', 379, 480);
export const PhotoPush = photo('push', 417, 480);
export const PhotoGola = photo('gola', 438, 480);
export const PhotoAventos = photo('aventos', 480, 431);
export const PhotoGlisante = photo('glisante', 438, 480);
