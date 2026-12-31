'use client';

import { useSyncExternalStore } from 'react';
import { IN_APP } from '@/lib/ar/live/way';

const never = () => () => {};

/** In paginile deschise din Facebook, Instagram si altele camera telefonului nu porneste (acolo Studioul nu are nici butonul):
 *  langa promisiune se spune ce e de facut. In celelalte browsere nu apare nimic. */
export function InAppNote({ text }: { text: string }) {
  const inApp = useSyncExternalStore(never, () => IN_APP.test(navigator.userAgent), () => false);
  return inApp ? <> {text}</> : null;
}
