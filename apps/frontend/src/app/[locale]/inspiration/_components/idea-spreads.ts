// Asezarea ca o revista: paginile de cate cinci idei, una mare si patru mici langa ea (pe ecranul lat, cand in stanga,
// cand in dreapta). O pagina depinde doar de ideile ei, deci ce e deja pe ecran nu se misca atunci cand vin altele de la
// server. 40 de idei pe raspuns = opt pagini intregi; doar ultima poate ramane mai scurta, cu asezarea ei.
export const SPREAD = 5;

export interface Spread<T> {
  key: number;
  /** ideea mare; lipseste cand ideile ramase arata mai bine toate la fel */
  lead: T | null;
  /** coloanele de langa ea, de sus in jos */
  columns: T[][];
  /** de la 768px ideea mare sta in dreapta */
  flip: boolean;
}

export function toSpreads<T>(items: readonly T[]): Spread<T>[] {
  const out: Spread<T>[] = [];
  for (let at = 0; at < items.length; at += SPREAD) {
    const page = items.slice(at, at + SPREAD);
    const key = at / SPREAD;
    const flip = key % 2 === 1;
    if (page.length === 5) out.push({ key, lead: page[0], columns: [[page[1], page[3]], [page[2], page[4]]], flip });
    else if (page.length === 3) out.push({ key, lead: page[0], columns: [[page[1]], [page[2]]], flip });
    else if (page.length === 1) out.push({ key, lead: page[0], columns: [], flip: false });
    else out.push({ key, lead: null, columns: page.map((item) => [item]), flip: false });
  }
  return out;
}
