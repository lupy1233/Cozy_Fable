import { buildEngineCatalog, newFirmRules, newFirmSections, type EngineCatalog } from '@marketplace/pricing';
import type { ImportFirmDefaults } from '@marketplace/shared';

/* OR-8a (docs/20 §OR-8, „Orele de referinta”) — catalogul sintetic cu care platforma calculeaza orele unei cereri, fara
   catalogul vreunei firme: o singura placa (motorul refuza fara placa, NO_SHEET_MATERIAL) si regulile unei firme noi
   (NEW_FIRM_DEFAULTS: ore pe tip de corp, echipa 2 × 8 h). Leii acestui catalog nu se folosesc nicaieri: doar orele.
   Ziua e fixa, ca aceeasi versiune a cererii sa dea mereu aceleasi ore. O schimbare aici = REFERENCE_VERSION nou. */
export const REFERENCE_VERSION = 'ref-1';
export const REFERENCE_TODAY = '2026-12-01';

let cached: EngineCatalog | null = null;

/** catalogul de referinta (construit o data; nu se modifica) */
export function referenceEngine(): EngineCatalog {
  if (cached) return cached;
  cached = buildEngineCatalog({
    supplierItems: [],
    selections: [],
    companyItems: [
      {
        id: 'ref-sheet',
        roleCode: 'CARCASS_SHEET',
        group: 'SHEET',
        supplierName: null,
        supplierCode: null,
        nameRo: 'Placă de referință',
        unit: 'SHEET',
        listPrice: 1,
        currency: 'RON',
        attributes: { lengthMm: 2800, widthMm: 2070, thicknessMm: 18 },
        priceStatus: 'LIST',
        priceUpdatedAt: REFERENCE_TODAY,
        isActive: true,
      },
    ],
    roleDefaults: [{ roleCode: 'CARCASS_SHEET', companyItemId: 'ref-sheet', supplierItemId: null }],
    sections: newFirmSections(),
    rates: { eurRate: 5, eurRateUpdatedAt: REFERENCE_TODAY },
    recipeSet: 'v2',
  } as never);
  return cached;
}

/** implicitele maparii pentru volumul platformei: soclul unei firme noi, fronturile si carcasa din placa */
export function referenceFirmDefaults(): ImportFirmDefaults {
  const r = newFirmRules() as unknown as { plinthHeightMm: number; plinthHeightKitchenMm?: number | null };
  return {
    plinthHeightMm: Math.round(Number(r.plinthHeightMm) || 0),
    plinthHeightKitchenMm: r.plinthHeightKitchenMm == null ? null : Math.round(Number(r.plinthHeightKitchenMm)),
    frontDefaultGroup: 'SHEET',
    carcassDefaultGroup: 'SHEET',
  };
}
