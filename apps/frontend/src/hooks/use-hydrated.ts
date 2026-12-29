import { useSyncExternalStore } from 'react';

const never = () => () => {};

// false pe server si la prima randare peste HTML-ul lui (si cand o parte a paginii se hidrateaza mai tarziu, dintr-un
// Suspense sau next/dynamic); true in rest, inclusiv din prima la o trecere intre pagini fara reincarcare.
export const useHydrated = (): boolean => useSyncExternalStore(never, () => true, () => false);
