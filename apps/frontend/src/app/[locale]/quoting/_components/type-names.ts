'use client';
import { useTranslations } from 'next-intl';
import { useCallback } from 'react';
import type { QuotingDraft } from '@marketplace/shared';
import { ROOM_TYPE_DEFS, isKnownType, typeDef } from '@/lib/quoting/workspace-model';

// etapa 2a: numele tipurilor de corpuri in limba interfetei (Quoting.cabinetTypes.<tip>, RO si EN). Registrul motorului
// are doar numele romanesti: un tip fara cheie (adaugat in motor, netradus inca) se arata cu numele din registru. Cheia se
// cauta doar pentru un tip din registru (un tip „constructor” venit din API nu ajunge la obiectul mesajelor).
export function useCabinetTypeName(): (tip: string) => string {
  const t = useTranslations('Quoting');
  return useCallback((tip: string) => (isKnownType(tip) && t.has(`cabinetTypes.${tip}`) ? t(`cabinetTypes.${tip}`) : typeDef(tip).nume), [t]);
}

// numele camerei: cel scris de om; camera creata automat poarta (in proiectele mai vechi) numele romanesc al tipului, deci
// se arata numele tradus al tipului (acelasi in panou si in prezentare)
export function useRoomName(): (r: QuotingDraft['camere'][number]) => string {
  const t = useTranslations('Quoting');
  return useCallback(
    (r: QuotingDraft['camere'][number]) => {
      const registry = ROOM_TYPE_DEFS.find((x) => x.tip === r.tip)?.nume;
      if (r.nume && r.nume !== registry) return r.nume;
      return t.has(`rooms.${r.tip}`) ? t(`rooms.${r.tip}`) : (r.nume ?? r.tip);
    },
    [t],
  );
}
