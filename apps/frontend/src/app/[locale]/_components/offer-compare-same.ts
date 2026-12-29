import type { QuoteVersionDto } from '@marketplace/shared';
import type { CompareRowKey } from './offer-compare-rows';

// „Doar diferențele”: rubricile la care toate ofertele de ales spun acelasi lucru. Banii (pret, TVA, total, proiectare) si
// valabilitatea nu se ascund niciodata, iar o rubrica lipsa intr-o oferta nu e „la fel”: clientul trebuie s-o vada.
export type SameRowKey = Extract<CompareRowKey, 'term' | 'warranty' | 'transport' | 'assembly'>;

const VALUE: Record<SameRowKey, (v: QuoteVersionDto) => string | number | boolean | null> = {
  // o saptamana = 5 zile lucratoare (deliveryWorkingDays vine de la server); data, daca exista, conteaza si ea
  term: (v) => (v.deliveryWorkingDays == null ? null : `${v.deliveryWorkingDays}|${v.deliveryDate ?? ''}`),
  warranty: (v) => v.warrantyMonths,
  transport: (v) => v.includesTransport,
  assembly: (v) => v.includesAssembly,
};
const KEYS: readonly SameRowKey[] = ['term', 'warranty', 'transport', 'assembly'];

/** `live` = ofertele care mai pot fi alese; cu una singura nu exista „la fel” */
export function sameRows(live: readonly QuoteVersionDto[]): SameRowKey[] {
  if (live.length < 2) return [];
  return KEYS.filter((key) => {
    const first = VALUE[key](live[0]);
    return first != null && live.every((v) => VALUE[key](v) === first);
  });
}

export interface MissingService {
  service: 'transport' | 'assembly';
  /** indicii ofertelor (din `live`) care nu il includ */
  without: number[];
}
/** serviciul inclus intr-o oferta si lipsa in alta: totalurile nu acopera acelasi lucru */
export function missingServices(live: readonly QuoteVersionDto[]): MissingService[] {
  return (['assembly', 'transport'] as const).flatMap((service) => {
    const without = live.flatMap((v, i) => (VALUE[service](v) === false ? [i] : []));
    return without.length > 0 && live.some((v) => VALUE[service](v) === true) ? [{ service, without }] : [];
  });
}
