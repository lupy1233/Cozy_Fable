/* PR-1 (docs/20 §PR-1, docs/19 „Probleme cunoscute dupa OR-3” punctul 3) — calculele unei ciorne, intr-un singur loc.
   Compozitia de dinainte din backend (quoting-projects.service.ts / ofertare-rapida-import.ts), mutata aici neschimbata ca
   sa ruleze in workerul piscinei (engine-worker.ts) si, in teste, in proces: aceeasi functie, deci aceleasi cifre.
   Nu e exportat din index.ts (index → compute ar fi circular, iar pachetul se foloseste si in browser); backendul il
   incarca prin `@marketplace/pricing/dist/compute/draft-compute`. Fara Node aici: doar calcul. */
import { cutList, cutListV2, priceOffer, priceOfferV2, supplyNeedsV2, type CutListV2 } from '../index';
import { productionLabelsHtml, productionSheetsHtml, type ProductionDocumentInfo, type ProductionDocumentOptions } from '../production/export/documents';
import { buildProduction, productionResult } from '../production/model';
import { runnersApart } from '../production/order-list';
import { resolveProductionRules, type ProductionRulesInput } from '../production/rules';
import type { ProductionResult } from '../production/types';
import type { LegacyCatalog, ResolvedCatalog } from '../v2/types';

type AnyRec = Record<string, unknown>;

/** ciorna asa cum o citeste motorul (QuotingDraft din @marketplace/shared, fara dependenta de el) */
export interface DraftInput {
  camere: unknown[];
  corpuri: unknown[];
  extra?: unknown[];
  ajustari?: unknown;
  materiale?: unknown;
}
/** datele motorului care pleaca la worker: doar ce citeste calculul (fara randurile catalogului: Decimal / Date) */
export interface EngineData {
  catalog: LegacyCatalog;
  resolved: ResolvedCatalog;
  warnings?: string[];
}

export type DraftJob =
  | { kind: 'price'; draft: DraftInput; eng: EngineData; today: string }
  | { kind: 'geometry'; draft: DraftInput; eng: EngineData; today: string }
  | { kind: 'cutList'; draft: DraftInput; eng: EngineData; today: string }
  | { kind: 'supplyNeeds'; draft: DraftInput; eng: EngineData; today: string; rules?: ProductionRulesInput }
  | { kind: 'production'; draft: DraftInput; eng: EngineData; today: string; rules: ProductionRulesInput }
  | { kind: 'productionDocument'; document: 'sheets' | 'labels'; draft: DraftInput; eng: EngineData; today: string; rules: ProductionRulesInput; info: ProductionDocumentInfo; options?: ProductionDocumentOptions }
  | { kind: 'legacyTotals'; draft: DraftInput; catalog: AnyRec; today: string };
export type DraftJobKind = DraftJob['kind'];

const cloneJson = <T>(x: T): T => JSON.parse(JSON.stringify(x));

// Intrarea motorului pentru o ciorna, aceeasi pentru pret, lista de debitare si necesar (OR-4 2b: documentele refac lista
// si necesarul unei versiuni inghetate cu exact optiunile pretului ei — materialele proiectului, catalogul, ziua).
function engineCall(draft: DraftInput, eng: Pick<EngineData, 'catalog' | 'resolved'>, today: string) {
  const offer = { camere: draft.camere, corpuri: draft.corpuri, extra: draft.extra ?? [], ajustari: draft.ajustari ?? {} };
  return { offer: () => cloneJson(offer) as never, catalog: eng.catalog as never, opts: { today, resolved: eng.resolved, projectMaterials: draft.materiale as never } };
}
export const nestedSheetsOf = (cut: unknown): Record<string, { nrPlaci: number }> => {
  const out: Record<string, { nrPlaci: number }> = {};
  const groups = (cut as { peMaterial?: Record<string, { id: string; nesting?: { nrPlaci: number } }> }).peMaterial ?? {};
  for (const g of Object.values(groups)) if (g.nesting) out[g.id] = { nrPlaci: g.nesting.nrPlaci };
  return out;
};

/** lista de debitare a unei ciorne (cu nesting) */
export function cutListForDraft(draft: DraftInput, eng: Pick<EngineData, 'catalog' | 'resolved'>, today: string): CutListV2 {
  const c = engineCall(draft, eng, today);
  return cutListV2(c.offer(), c.catalog, c.opts);
}

/** necesarul pe furnizor, cu placile din nesting (ca pretul cu taxarea pe placi intregi); `rules` = regulile de productie ale firmei, din
    care se stie codul glisierelor */
export function supplyNeedsForDraft(draft: DraftInput, eng: Pick<EngineData, 'catalog' | 'resolved'>, today: string, rules?: ProductionRulesInput) {
  const c = engineCall(draft, eng, today);
  const list = cutListV2(c.offer(), c.catalog, c.opts);
  const needs = supplyNeedsV2(c.offer(), c.catalog, { ...c.opts, nestedSheets: nestedSheetsOf(list) });
  /* la firma cu regulile ei, glisierele care nu sunt cele obisnuite au randul lor, ca pe fisele de productie */
  const { construction } = eng.resolved.rules;
  return construction ? runnersApart(needs, buildProduction(c.offer(), c.catalog, c.opts), rules ? resolveProductionRules(rules, { construction }) : undefined) : needs;
}

/** productia unei ciorne (docs/23): modelul 3D exact cu gauri si planul de debitare; fara niciun pret */
export function productionForDraft(draft: DraftInput, eng: Pick<EngineData, 'catalog' | 'resolved'>, today: string, rules: ProductionRulesInput): ProductionResult {
  const c = engineCall(draft, eng, today);
  return productionResult(c.offer(), c.catalog, c.opts, rules);
}

/** HTML-ul unui document de productie (fise / etichete); PDF-ul il face Chrome in afara workerului */
export function productionDocumentForDraft(job: Extract<DraftJob, { kind: 'productionDocument' }>): string {
  const result = productionForDraft(job.draft, job.eng, job.today, job.rules);
  return job.document === 'sheets' ? productionSheetsHtml(result, job.info, job.options?.sheets) : productionLabelsHtml(result, job.info, job.options?.labels);
}

/** OR-7c: calculul fara lista de debitare, doar pentru geometria corpurilor (desenul nu depinde de placile din nesting) */
export function priceDraftGeometry(draft: DraftInput, eng: Pick<EngineData, 'catalog' | 'resolved'>, today: string): AnyRec {
  const c = engineCall(draft, eng, today);
  return priceOfferV2(c.offer(), c.catalog, c.opts) as unknown as AnyRec;
}

/** un calcul complet: lista de debitare (placile din nesting, pentru taxarea pe placi intregi), apoi totalurile */
export function priceDraft(draft: DraftInput, eng: EngineData, today: string): AnyRec {
  const c = engineCall(draft, eng, today);
  const cut = cutListV2(c.offer(), c.catalog, c.opts);
  const out = cloneJson(priceOfferV2(c.offer(), c.catalog, { ...c.opts, nestedSheets: nestedSheetsOf(cut) })) as AnyRec;
  // avertizarile catalogului (ex. un articol implicit pe rol ignorat — runda 3) apar langa ale motorului; lista lor separata
  // (avertizariCatalog) le lasa sa ajunga si la cine nu vede costurile: nu contin preturi (runda 4)
  if (eng.warnings?.length) {
    out.avertizari = [...eng.warnings, ...(Array.isArray(out.avertizari) ? out.avertizari : [])];
    out.avertizariCatalog = [...eng.warnings];
  }
  return out;
}

/** motorul vechi pe catalogul exportat (oracolul migrarii ofertelor din aplicatia veche) */
export function legacyTotals(draft: DraftInput, cat: AnyRec, today: string): Record<string, number> {
  const offer = { camere: draft.camere, corpuri: draft.corpuri, extra: draft.extra ?? [], ajustari: draft.ajustari ?? {} };
  const deb = cutList(cloneJson(offer) as never, cloneJson(cat) as never, { today }) as unknown as { peMaterial?: Record<string, { id: string; nesting?: { nrPlaci: number } }> };
  const nestedSheets: Record<string, { nrPlaci: number }> = {};
  for (const g of Object.values(deb.peMaterial ?? {})) if (g.nesting) nestedSheets[g.id] = { nrPlaci: g.nesting.nrPlaci };
  return cloneJson(priceOffer(cloneJson(offer) as never, cloneJson(cat) as never, { today, nestedSheets })) as unknown as Record<string, number>;
}

/** punctul unic de intrare al workerului */
export function computeDraft(job: DraftJob): unknown {
  switch (job.kind) {
    case 'price':
      return priceDraft(job.draft, job.eng, job.today);
    case 'geometry':
      return priceDraftGeometry(job.draft, job.eng, job.today);
    case 'cutList':
      return cutListForDraft(job.draft, job.eng, job.today);
    case 'supplyNeeds':
      return supplyNeedsForDraft(job.draft, job.eng, job.today, job.rules);
    case 'production':
      return productionForDraft(job.draft, job.eng, job.today, job.rules);
    case 'productionDocument':
      return productionDocumentForDraft(job);
    case 'legacyTotals':
      return legacyTotals(job.draft, job.catalog, job.today);
    default:
      throw new Error(`unknown engine job: ${String((job as { kind?: unknown }).kind)}`);
  }
}
