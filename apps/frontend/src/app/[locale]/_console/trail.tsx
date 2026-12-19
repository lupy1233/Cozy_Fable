'use client';

import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';

// Ultima treapta din firul paginii (tema din Setari, numele firmei, titlul cererii). Pagina o anunta
// cu <Trail>, antetul consolei o arata; dispare singura cand pagina se inchide.
const ReadTrail = createContext<string | null>(null);
const WriteTrail = createContext<(label: string | null) => void>(() => undefined);

export function TrailProvider({ children }: { children: ReactNode }) {
  const [trail, setTrail] = useState<string | null>(null);
  return (
    <WriteTrail.Provider value={setTrail}>
      <ReadTrail.Provider value={trail}>{children}</ReadTrail.Provider>
    </WriteTrail.Provider>
  );
}

export const useTrail = () => useContext(ReadTrail);

export function Trail({ children }: { children: string | null | undefined }) {
  const set = useContext(WriteTrail);
  const label = children || null;
  useEffect(() => {
    set(label);
    return () => set(null);
  }, [set, label]);
  return null;
}
