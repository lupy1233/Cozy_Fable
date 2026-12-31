import { PER_METER_MAX_METRES, PER_METER_MIN_METRES, PER_METER_ROOM_TYPES, composePerMeter, estimatePerMeterV2, type PerMeterComposed, type PerMeterRoomType } from '@marketplace/pricing';
import type { QuotingDraft } from '@marketplace/shared';
import { isCatalogWideWarning, isStalePriceWarning, pricingFromResponse, type LocalEngine } from './price-local';
import { applyTemplate } from './series-templates';
import type { CalculateResponse, StalePrice } from './types';
import type { OwnRules } from './workspace-model';

// OR-4 etapa 2a — estimarea pe metru liniar (docs/20 OR-4, livrabilul 3; aplicatia veche: estimarePeMetru) in spatiul de
// lucru. Compozitia si pretul sunt ale pachetului (@marketplace/pricing: composePerMeter / estimatePerMeterV2, reluate de
// OR-8 pe server). Aici: cele doua drumuri ale pretului, ca la ciorna — cine vede costurile calculeaza in browser, ceilalti
// primesc de la server doar pretul de vanzare (runda 1: POST /quoting/projects/:id/estimate cu ciorna estimarii, fara
// liniile extra si montajul proiectului) — si adaugarea in proiect.

export const ESTIMATE_ROOM_TYPES = PER_METER_ROOM_TYPES;
export { PER_METER_MAX_METRES, PER_METER_MIN_METRES };

// lungimea scrisa de om: zecimale cu virgula sau punct; altfel null (refuzul il da pachetul, cu INVALID_LENGTH)
export function parseMetres(text: string): number | null {
  const t = String(text ?? '').trim().replace(',', '.');
  if (!/^\d+(\.\d+)?$/.test(t)) return null;
  const n = Number(t);
  return Number.isFinite(n) ? n : null;
}

// avertizarile estimarii, fiecare o data. Textul preturilor vechi se repeta pe fiecare corp: in locul lui sta lista lor
// (stalePrices), o data. Cursul EUR lipsa (acelasi text pe fiecare corp care foloseste EUR) ramane o singura data pentru cine
// vede costurile (runda 1 2a: articolele estimarii pot lipsi din proiect). Celorlalti serverul nu-l trimite deloc: textul se
// termina in „0 lei”, deci e scos ca suma (hasMoneyAmount); oricum nu apare in practica, cursul are o valoare implicita
// (DEFAULT_EUR_RON_RATE) — runda 2 2a, estimate-server-path-drops-cabinet-and-eur-warnings
function ownWarnings(list: string[]): string[] {
  const out: string[] = [];
  let eur = false;
  for (const w of new Set(list)) {
    if (isStalePriceWarning(w)) continue;
    if (isCatalogWideWarning(w)) {
      if (eur) continue;
      eur = true;
    }
    out.push(w);
  }
  return out;
}
// preturile vechi ale estimarii, o data fiecare (dupa id)
const uniqueStale = (list: StalePrice[]) => [...new Map(list.map((x) => [x.id, x])).values()];

// serverul a raspuns cu pretul proiectului salvat, nu al estimarii (doar citire): nu e o estimare
export class EstimateReadOnlyError extends Error {
  constructor() {
    super('QUOTING_ESTIMATE_READ_ONLY');
    this.name = 'EstimateReadOnlyError';
  }
}

// ce arata dialogul: preturi de vanzare pentru toti; costul doar pentru cine il vede (drumul local)
export interface PerMeterView {
  roomType: PerMeterRoomType;
  requestedMetres: number;
  builtMetres: number;
  coverageDiffers: boolean;
  cabinets: number;
  sale: { products: number; vat: number; final: number; perMetreNet: number; perMetreFinal: number };
  // orele de manopera (D-OR-18: si angajatul le vede, fara lei)
  hours: number | null;
  warnings: string[];
  // articolele cu pret neactualizat folosite de estimare (o data fiecare, fara sume)
  stalePrices: StalePrice[];
  costs: { cost: number; materialsRatio: number; targetRatio: number; warnings: string[] } | null;
}

export type EstimateFailure = { ok: false; error: 'UNKNOWN_ROOM_TYPE' | 'INVALID_LENGTH' };

export function composeEstimate(roomType: string, metres: number, own?: OwnRules): PerMeterComposed | EstimateFailure {
  const c = composePerMeter(roomType, metres, own);
  return c.ok ? c : { ok: false, error: c.error };
}

const coverage = (c: PerMeterComposed) => c.warnings.some((w) => w.code === 'COVERAGE_DIFFERS');
const count = (c: PerMeterComposed) => c.cabinets.reduce((n, x) => n + (Number(x.cantitate) || 1), 0);
// lei pe metru CONSTRUIT, rotunjiti la leu (ca estimarea veche si pachetul)
const perMetre = (value: number, c: PerMeterComposed) => Math.round(value / (c.builtMetres > 0 ? c.builtMetres : c.requestedMetres));

// drumul local (cine vede costurile): acelasi motor si aceleasi materiale ca ciorna proiectului (priceDraftLocal)
export function estimateLocal(roomType: string, metres: number, eng: LocalEngine, materiale: QuotingDraft['materiale']): PerMeterView | EstimateFailure {
  const r = estimatePerMeterV2(roomType, metres, eng.catalog as never, { today: eng.today, resolved: eng.resolved, projectMaterials: materiale } as never);
  if (!r.ok) return { ok: false, error: r.error };
  return {
    roomType: r.roomType,
    requestedMetres: r.requestedMetres,
    builtMetres: r.builtMetres,
    coverageDiffers: coverage(r),
    cabinets: count(r),
    sale: { products: r.totals.products, vat: r.totals.vat, final: r.totals.final, perMetreNet: r.perMetre.net, perMetreFinal: r.perMetre.final },
    hours: r.totals.hours,
    warnings: ownWarnings(r.engineWarnings),
    stalePrices: uniqueStale(r.stalePrices),
    costs: { ...r.costs },
  };
}

// drumul serverului (cine nu vede costurile): ciorna estimarii, cu materialele proiectului, calculata ca orice ciorna
export function estimateDraft(c: PerMeterComposed, materiale: QuotingDraft['materiale']): QuotingDraft {
  return { camere: [{ ...c.room }], corpuri: c.cabinets.map((x) => ({ ...x })), extra: [], ajustari: {}, ...(materiale ? { materiale } : {}) } as QuotingDraft;
}

// raspunsul serverului (aceeasi aducere la forma ca pretul ciornei: pricingFromResponse) → preturile de vanzare si orele.
// Costul nu se arata pe acest drum: cine nu vede costurile nici nu-l primeste; cine le vede ajunge aici doar cand datele
// motorului lipsesc din pagina
export function estimateFromServer(c: PerMeterComposed, res: CalculateResponse): PerMeterView {
  const p = pricingFromResponse(res, 'estimate');
  if (p.usedSavedDraft) throw new EstimateReadOnlyError();
  const t = p.totals;
  return {
    roomType: c.roomType,
    requestedMetres: c.requestedMetres,
    builtMetres: c.builtMetres,
    coverageDiffers: coverage(c),
    cabinets: count(c),
    sale: { products: t.products, vat: t.vat, final: t.final, perMetreNet: perMetre(t.net, c), perMetreFinal: perMetre(t.final, c) },
    hours: typeof t.hours === 'number' ? t.hours : p.workHours,
    // runda 2 2a: si avertizarile corpurilor (materialul neales, un pret lipsa), ca pe drumul local; serverul le-a curatat
    // deja de sume, iar textele pe tot catalogul nu ajung aici (pricingFromResponse)
    warnings: ownWarnings([...p.projectWarnings, ...p.cabinets.flatMap((x) => x.warnings)]),
    stalePrices: uniqueStale(p.stalePrices),
    costs: null,
  };
}

// „Adauga in proiect”: o camera noua a tipului ales, cu corpurile estimarii (id-uri noi, aceleasi reguli ca un sablon)
export function insertEstimate(draft: QuotingDraft, c: PerMeterComposed): { draft: QuotingDraft; ids: string[] } {
  const out = applyTemplate(draft, { id: 'estimate', name: '', roomType: c.roomType, roomOptions: c.room.optiuni, cabinets: c.cabinets, createdAt: '' }, 'estimare');
  return { draft: out.draft, ids: out.ids };
}

// OR-4 2d: asistentul de pornire deschide proiectul nou cu ?example=<camera>&m=<metri>; spatiul de lucru citeste cererea o
// data si scoate parametrii din adresa (cleanHref), ca reincarcarea sa nu mai puna camera inca o data
export function takeExampleRequest(href: string): { room: string; metres: number; cleanHref: string } | null {
  const url = new URL(href);
  const room = url.searchParams.get('example');
  if (!room) return null;
  const metres = Number(url.searchParams.get('m'));
  url.searchParams.delete('example');
  url.searchParams.delete('m');
  return { room, metres, cleanHref: url.toString() };
}
