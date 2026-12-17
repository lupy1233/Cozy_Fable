import type { QuotingDraft } from '@marketplace/shared';
import type { WorkspaceCabinetView, WorkspaceTotals } from './types';
import { otherLinesSale, saleOf, type DraftCabinet } from './workspace-model';

// OR-4 etapa 2a — modul de prezentare (aplicatia veche: „Mod prezentare”, app.js setPrezentare / randeazaOferta): oferta
// aratata clientului, pe camere, doar cu preturile de vanzare. Fara cost, manopera, ore, avertizari, materiale interne sau
// datele de contact ale clientului (D-OR-13: doar numele). Functie pura; componenta o deseneaza.

export interface PresentationLine {
  id: string;
  cabinet: DraftCabinet;
  quantity: number;
  // vanzarea randului (pe bucata × cantitate); null cat timp corpul nu are pret
  sale: number | null;
  // OR-P: produsul cumparat fara pret in catalog: in loc de „0 lei” clientul vede „preț de completat”
  toComplete: boolean;
}

export interface PresentationRoom {
  key: string;
  room: QuotingDraft['camere'][number] | null;
  lines: PresentationLine[];
  subtotal: number | null;
}

export interface PresentationTotalRow {
  key: 'products' | 'discount' | 'installation' | 'transport' | 'vat' | 'final';
  value: number;
}

export interface PresentationModel {
  rooms: PresentationRoom[];
  // blatul, elementele camerei, placile intregi si liniile extra (ca in lista: subtotalurile se aduna la „Produse”)
  other: number | null;
  totals: PresentationTotalRow[] | null;
  // OR-P: cel putin un produs fara pret: totalurile nu il cuprind (nota sub totaluri)
  toComplete: boolean;
}

const round2 = (n: number) => Math.round(n * 100) / 100;
// cantitatea ciornei, normalizata ca in motor (Math.max(1, Math.round(cantitate || 1)))
export const draftQuantity = (c: DraftCabinet) => Math.max(1, Math.round(Number(c.cantitate) || 1));

export function presentationModel(draft: QuotingDraft, views: Map<string, WorkspaceCabinetView>, totals: WorkspaceTotals | undefined): PresentationModel {
  const cabinets = draft.corpuri as DraftCabinet[];
  const roomIds = new Set(draft.camere.map((r) => r.id));
  const line = (c: DraftCabinet): PresentationLine => {
    const v = views.get(c.id);
    // runda 1 2a (presentation-quantity-from-stale-pricing): cantitatea aratata e a ciornei; un pret calculat pe alta
    // cantitate (calculul e in zbor) nu e al randului: „…”, iar subtotalul camerei asteapta
    const quantity = draftQuantity(c);
    const sale = v && v.quantity && v.quantity !== quantity ? null : saleOf(c, v);
    return { id: c.id, cabinet: c, quantity, sale, toComplete: v?.toComplete === true };
  };
  const group = (key: string, room: PresentationRoom['room'], items: DraftCabinet[]): PresentationRoom => {
    const lines = items.map(line);
    const subtotal = lines.reduce<number | null>((s, l) => (s === null || l.sale === null ? null : round2(s + l.sale)), 0);
    return { key, room, lines, subtotal };
  };
  const rooms = draft.camere
    .map((r) => group(r.id, r, cabinets.filter((c) => c.cameraId === r.id)))
    .filter((g) => g.lines.length > 0);
  // corpurile fara camera (ciorne mai vechi) intr-un grup al lor, la sfarsit
  const orphans = cabinets.filter((c) => !c.cameraId || !roomIds.has(c.cameraId));
  if (orphans.length) rooms.push(group('none', null, orphans));

  const other = otherLinesSale(totals?.products ?? null, rooms.map((g) => ({ key: g.key, ids: g.lines.map((l) => l.id), subtotal: g.subtotal, units: g.lines.reduce((n, l) => n + l.quantity, 0) })));
  const rows: PresentationTotalRow[] | null = totals
    ? ([
        { key: 'products', value: totals.products },
        { key: 'discount', value: totals.discount },
        { key: 'installation', value: totals.installation },
        { key: 'transport', value: totals.transport },
        { key: 'vat', value: totals.vat },
        { key: 'final', value: totals.final },
      ] satisfies PresentationTotalRow[]).filter((r) => !['discount', 'installation', 'transport'].includes(r.key) || Math.abs(r.value) >= 0.005)
    : null;
  return { rooms, other, totals: rows, toComplete: rooms.some((g) => g.lines.some((l) => l.toComplete)) };
}
