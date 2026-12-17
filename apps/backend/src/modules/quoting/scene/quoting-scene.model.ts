import {
  CABINET_TYPES, buildScene, sceneView, sceneInputFromPriced, scenePlacements, sceneVisuals,
  type EngineCatalog, type SceneRoom, type SceneVisuals,
} from '@marketplace/pricing';
import { maskContactInfo, type Scene3dDto } from '@marketplace/shared';

/* OR-7a (docs/20 §OR-7a) — scena 3D a unei versiuni, pe server.
   - scena vine din datele si rezultatul versiunii inghetate (aceleasi cifre ca pretul), cu locurile scrise la inghetare;
   - culorile vin din fotografia versiunii (`visuals`, scrise la inghetare din catalog); versiunile vechi fara ele primesc
     culoarea neutra a categoriei, nu culoarea de azi a catalogului;
   - catre client pleaca doar lista alba Scene3dDto: geometria, aspectul materialelor, numele curatate. */

type AnyRec = Record<string, unknown>;
const rec = (v: unknown): AnyRec => (v && typeof v === 'object' && !Array.isArray(v) ? (v as AnyRec) : {});
const str = (v: unknown): string => (typeof v === 'string' ? v : '');
// numele scrise de firma, fara date de contact (ca in descrierea si desenele trimise, OR-6)
const clean = (v: unknown): string => maskContactInfo(str(v)).trim().slice(0, 120);

/** numele corpului pe desene: cel scris de firma, altfel numele tipului */
export function cabinetDisplayName(corp: AnyRec): string {
  return clean(corp.nume) || str(rec((CABINET_TYPES as AnyRec)[str(corp.tip)]).nume) || 'Corp';
}

/** vizualul materialelor din catalogul motorului (scris in fotografia versiunii la inghetare) */
export function catalogVisuals(eng: Pick<EngineCatalog, 'items'>): SceneVisuals {
  return sceneVisuals(eng.items.map((it) => ({ id: it.engineId, group: it.row.group, colorHex: it.row.colorHex ?? null, gloss: it.row.gloss ?? null, grain: it.row.grain ?? null })));
}

/** vizualul din fotografia unei versiuni (lipsa = versiune veche: culori neutre) */
export function snapshotVisuals(snapshot: unknown): SceneVisuals {
  const v = rec(rec(snapshot).visuals);
  const out: SceneVisuals = {};
  for (const [id, x] of Object.entries(v)) {
    const r = rec(x);
    out[id] = {
      color: typeof r.color === 'string' && /^#[0-9a-f]{6}$/i.test(r.color) ? r.color : null,
      gloss: r.gloss === 'MATTE' || r.gloss === 'SATIN' || r.gloss === 'GLOSS' ? r.gloss : null,
      grain: r.grain === true,
      kind: (['PAL', 'MDF', 'GLASS', 'WORKTOP', 'BACK', 'PRODUCT', 'METAL'] as const).find((k) => k === r.kind) ?? 'PAL',
    };
  }
  return out;
}

/** scena din datele (ciorna) si rezultatul unei versiuni */
export function sceneOf(data: unknown, result: unknown): SceneRoom[] {
  const d = rec(data);
  // numele camerelor curatate de contacte (titlurile cadrelor trimise, numele fisierelor), ca la desenele 2D (OR-6)
  const camere = Array.isArray(d.camere) ? d.camere.map((c) => ({ ...rec(c), nume: clean(rec(c).nume) || 'Cameră' })) : d.camere;
  const input = sceneInputFromPriced({ camere, corpuri: d.corpuri }, rec(result), cabinetDisplayName);
  return buildScene(input.rooms, input.cabinets);
}

/** inghetarea: locurile rezolvate (`amplasare` pe corp, `pereti` pe camera) scrise in datele versiunii, ca 3D-ul ramana acelasi */
export function withFrozenPlacements<T extends { camere?: unknown; corpuri?: unknown }>(draft: T, result: unknown): T {
  const { cabinets, walls } = scenePlacements(sceneOf(draft, result));
  const corpuri = Array.isArray(draft.corpuri)
    ? draft.corpuri.map((c) => {
        const r = rec(c);
        const list = cabinets.get(str(r.id));
        return list && list.length && !Array.isArray(r.amplasare) ? { ...r, amplasare: list.filter(Boolean) } : c;
      })
    : draft.corpuri;
  const camere = Array.isArray(draft.camere)
    ? draft.camere.map((c) => {
        const r = rec(c);
        const list = walls.get(str(r.id));
        return list && list.length && !Array.isArray(r.pereti) ? { ...r, pereti: list.slice(0, 12) } : c;
      })
    : draft.camere;
  return { ...draft, corpuri, camere };
}

/** lista alba catre client (aceeasi vedere ca la firma): geometria + aspectul, fara id-uri, preturi, surse; numele curatate */
export function clientSceneDto(scene: readonly SceneRoom[], visuals: SceneVisuals): Scene3dDto {
  return sceneView(scene, visuals, (name, fallback) => clean(name) || fallback);
}
