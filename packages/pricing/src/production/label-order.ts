/* Productie: in ce ordine ies etichetele de la imprimanta (docs/23). Implicit pe corpuri, ca lista de piese; la cerere in
   ordinea in care cad piesele de la fierastrau sau in ordinea listei trimise la furnizor. Ordinea schimba doar locul
   etichetelor: aceleasi bucati, fiecare o data. */
import { cutLines } from './export/cut-files';
import { sawOrder } from './saw-steps';
import type { ProductionResult } from './types';
import { blockedParts } from './validate';

export const LABEL_ORDERS = ['CABINETS', 'SAW', 'SUPPLIER'] as const;
export type LabelOrder = (typeof LABEL_ORDERS)[number];

export interface LabelPlace {
  partId: string;
  copy: number;                // „bucata 2 din 6”, numarata in ordinea etichetelor
  /* SAW: placa pe care sta (numerotata ca pe hartie, cu cele repetate) si a cata piesa cade de pe ea; lipsa = nu se taie acum */
  sheet?: { no: number; of: number; piece: number; pieces: number };
  line?: string;               // SUPPLIER: codul randului din lista furnizorului („P036”)
}

export function labelSequence({ model, plan }: Pick<ProductionResult, 'model' | 'plan'>, order: LabelOrder = 'CABINETS'): LabelPlace[] {
  const out: LabelPlace[] = [], copies = new Map<string, number>();
  const push = (partId: string, more: Pick<LabelPlace, 'sheet' | 'line'> = {}): void => {
    const copy = (copies.get(partId) ?? 0) + 1;
    copies.set(partId, copy);
    out.push({ partId, copy, ...more });
  };
  if (order === 'SUPPLIER') for (const l of cutLines(model)) for (const p of l.parts) for (let i = 0; i < p.quantity; i++) push(p.id, { line: l.code });
  if (order === 'SAW') {
    /* piesele cu erori nu se taie inca: eticheta lor vine la urma, iar numaratoarea placii nu are goluri */
    const wrong = blockedParts(model);
    for (const m of plan.materials) {
      let no = 0;
      for (const s of m.sheets) {
        const own = sawOrder(s, plan.settings).map((i) => s.pieces[i].partId).filter((id) => !wrong.has(id));
        for (let r = 0; r < s.repeat; r++) { no += 1; own.forEach((id, i) => push(id, { sheet: { no, of: m.sheetCount, piece: i + 1, pieces: own.length } })); }
      }
    }
  }
  /* ordinea pe corpuri; la celelalte, ce a ramas: comandate gata, care nu incap pe placa, cu erori */
  for (const p of model.parts) for (let i = copies.get(p.id) ?? 0; i < p.quantity; i++) push(p.id);
  return out;
}
