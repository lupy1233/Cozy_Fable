'use client';

import { useEffect, useRef, useState } from 'react';

// Linkurile pozelor incarcate de firme tin cinci minute si sunt altele la fiecare raspuns al serverului.
const LINK_LIFE_MS = 4 * 60_000;
// o poza care lipseste cu adevarat nu trebuie sa ceara lista fara oprire
const ASK_EVERY_MS = 60_000;

/** O poza deja vazuta ramane pe linkul ei; altfel, de exemplu, o notita salvata ar descarca din nou toata colectia. */
export function useSeenUrl(url: string | null) {
  const [seen, setSeen] = useState<string | null>(null);
  const src = seen ?? url;
  return { src, onLoad: () => setSeen(src), forget: () => setSeen(null) };
}

/**
 * Linkuri noi pentru pozele unei liste: cat e deschisa fereastra mare (`viewing`), inainte sa expire cele vechi, ca pozele
 * urmatoare sa se incarce oricat ai rasfoi. Intoarce ce se cheama la o poza care nu s-a incarcat pe pagina.
 */
export function useFreshLinks({ dataUpdatedAt, refetch }: { dataUpdatedAt: number; refetch: () => unknown }, viewing: boolean) {
  useEffect(() => {
    if (!viewing) return;
    const timer = setTimeout(() => void refetch(), Math.max(0, dataUpdatedAt + LINK_LIFE_MS - Date.now()));
    return () => clearTimeout(timer);
  }, [viewing, dataUpdatedAt, refetch]);

  const askedAt = useRef(0);
  return () => {
    if (Date.now() - askedAt.current < ASK_EVERY_MS) return;
    askedAt.current = Date.now();
    void refetch();
  };
}
