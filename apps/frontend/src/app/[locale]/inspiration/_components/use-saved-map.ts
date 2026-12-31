'use client';

import { useMemo } from 'react';
import { useSavedRefs } from '@/hooks/use-inspiration-boards';

/** ideea → colectiile in care e salvata (poate fi in mai multe) */
export function useSavedMap(): ReadonlyMap<string, string[]> {
  const { data } = useSavedRefs();
  return useMemo(() => {
    const map = new Map<string, string[]>();
    for (const s of data ?? []) map.set(s.photoId, [...(map.get(s.photoId) ?? []), s.boardId]);
    return map;
  }, [data]);
}
