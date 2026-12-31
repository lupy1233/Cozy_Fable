/* La ce inaltime sta pe perete corpul facut dupa regulile firmei (docs/23 §11): desenul camerei, gaurile si versiunea trimisa citesc aceeasi
   cota. Cand difereau, oferta trimisa se gaurea altfel decat ciorna ei. */
import { describe, expect, it } from 'vitest';
import { buildScene, CABINET_TYPES, hungLevel, newCabinetFromType, ownCabinet, planner3d, priceOfferV2, sceneInputFromPriced, scenePlacements, sceneView, typeMountMm, wallMountMm } from '../src/index';
import { productionResult } from '../src/production/model';
import type { ProductionResult } from '../src/production/types';
import { resolveConstruction } from '../src/v2/construction';
import { ANSWERS, SEEN } from './own-bodies';
import { AZI, clona } from './harness.mjs';
import { catalog, ownResolved } from './own-construction';
import { made } from './own-frozen';
import { corp } from './production-fixtures';

type AnyRec = Record<string, any>;
const ROOMS: Record<string, string> = { buc: 'bucatarie', dor: 'dormitor', dre: 'dressing', liv: 'living', hol: 'hol', bai: 'baie' };
const roomOf = (type: string): string => ROOMS[type.slice(0, 3)] ?? 'birou';
const draftOf = (corpuri: AnyRec[], room: string): { camere: AnyRec[]; corpuri: AnyRec[] } => ({ camere: [{ id: 'cam', nume: 'Camera', tip: room }], corpuri: corpuri.map((c, i) => ({ ...c, id: `k${i + 1}`, cameraId: 'cam' })) });
const options = (section: AnyRec) => ({ azi: AZI, today: AZI, resolved: ownResolved(section) });
const produce = (draft: AnyRec, section: AnyRec): ProductionResult => productionResult(clona(draft) as never, clona(catalog) as never, options(section), section as never);
const sceneOf = (draft: AnyRec, section: AnyRec) => {
  const totals = priceOfferV2(clona(draft) as never, clona(catalog) as never, options(section) as never) as unknown as AnyRec, { rooms, cabinets } = sceneInputFromPriced(draft as never, totals as never, (c) => String((c as AnyRec).nume ?? (c as AnyRec).tip));
  return { scene: buildScene(rooms, cabinets), cabinets };
};
/* ca pe server, la trimitere: locurile si peretii din scena se scriu in versiune */
function frozenOf(draft: AnyRec, section: AnyRec): AnyRec {
  const { cabinets, walls } = scenePlacements(sceneOf(draft, section).scene);
  return { ...draft, corpuri: draft.corpuri.map((c: AnyRec) => (cabinets.get(c.id)?.length ? { ...c, amplasare: cabinets.get(c.id) } : c)), camere: draft.camere.map((c: AnyRec) => (walls.get(c.id)?.length ? { ...c, pereti: walls.get(c.id) } : c)) };
}

describe('camera cu alt tavan decat cel obisnuit', () => {
  const inRoom = (heightMm: number | null, inaltime: number, typed?: number): AnyRec => ({
    camere: [{ id: 'cam', nume: 'Bucatarie', tip: 'bucatarie', ...(heightMm ? { pereti: [{ id: 'A', x0: 0, z0: 0, x1: 4000, z1: 0, heightMm }] } : {}) }],
    corpuri: [{ ...corp('buc_suspendat', { latime: 600, inaltime, adancime: 320, usi: 1, polite: 3 }), id: 'k1', cameraId: 'cam', ...(typed === undefined ? {} : { sursa: { cheie: 'x', pozitie: { perete: 'A', ordine: 1, inaltimeMontajMm: typed } } }) }],
  });
  const bars = { ...ANSWERS, handles: { holes: 'BAR', spacingMm: 160 } };
  /* de la podea pana la gaurile manerului */
  const handle = (draft: AnyRec, mountMm: number) => { const door = produce(draft, bars).model.parts.find((p) => p.kind === 'DOOR')!; return door.ops.flatMap((o) => (o.kind === 'HOLE' && o.purpose === 'HANDLE' ? [Math.round(mountMm + 1.5 + o.p)] : [])).sort((a, b) => a - b); };
  it('corpul inalt coboara sub tavanul camerei desenate, iar manerul lui se gaureste pentru locul acela', () => {
    for (const [wall, height, mount] of [[2400, 1660, 740], [2760, 2000, 760], [null, 1900, 700]] as const) {
      expect([wall, handle(inRoom(wall, height), mount)]).toEqual([wall, [920, 1080]]);
      expect([wall, handle(inRoom(wall, height, mount), mount)]).toEqual([wall, [920, 1080]]);
    }
    /* pereti de inaltimi diferite: conteaza cel pe care sta corpul; fara un perete ales, cel mai scund */
    const two = (perete?: string): AnyRec => {
      const d = inRoom(2760, 2000);
      d.camere[0].pereti.push({ id: 'B', x0: 4000, z0: 0, x1: 4000, z1: 3000, heightMm: 2700 });
      if (perete) d.corpuri[0].sursa = { cheie: 'x', pozitie: { perete, ordine: 1 } };
      return d;
    };
    expect([handle(two('A'), 760), handle(two('B'), 700), handle(two(), 700)]).toEqual([[920, 1080], [920, 1080], [920, 1080]]);
    /* 3D-ul il arata tot acolo, deci inghetarea (care scrie locul din scena in versiune) nu muta gaurile */
    const at = (draft: AnyRec) => (scenePlacements(sceneOf(draft, bars).scene).cabinets.get('k1') as AnyRec[])[0].y;
    expect([at(inRoom(2400, 1660)), at(two('A')), at(two('B')), at(two())]).toEqual([740, 760, 700, 700]);
    for (const d of [inRoom(2400, 1800), inRoom(2400, 1660), two(), two('B')]) expect(produce(frozenOf(d, bars), bars).model.parts.map((p) => p.ops)).toEqual(produce(d, bars).model.parts.map((p) => p.ops));
  });
});

describe('oglinda cat peretele', () => {
  it('de la 2000 in sus incepe de la podea, la fel in scena si in productie, nu la inaltimea suspendatelor', () => {
    for (const inaltime of [1900, 2000, 2300]) {
      const draft = draftOf([corp('bai_oglinda', { latime: 600, inaltime, adancime: 150 })], 'baie'), at = Math.max(0, 2000 - inaltime);
      const placed = scenePlacements(sceneOf(draft, ANSWERS).scene).cabinets.get('k1') as AnyRec[];
      expect([inaltime, placed.map((p) => Math.round(p.y))]).toEqual([inaltime, [at]]);
    }
  });
});

describe('corpul prins pe perete', () => {
  const k = resolveConstruction();
  it('masca de lavoar incepe la 250, oglinda se termina la 2000, celelalte la 650 peste blat', () => {
    expect([typeMountMm('bai_masca_suspendata', 510, k), typeMountMm('bai_oglinda', 700, k), typeMountMm('bai_oglinda', 2100, k), typeMountMm('buc_suspendat', 720, k)]).toEqual([250, 1300, 0, wallMountMm(k)]);
    /* randul in care sta decide ce e langa el pe perete: masca intre corpurile de jos, oglinda deasupra lor */
    expect([hungLevel(250, 510), hungLevel(250, 1200), hungLevel(1300, 700), hungLevel(0, 2100)]).toEqual(['base', 'tall', 'wall', 'tall']);
  });
  it('baia: masca intre dulapioare, fara sa se suprapuna, iar oglinda deasupra ei', () => {
    const draft = draftOf([corp('bai_masca', { latime: 400, inaltime: 700, adancime: 460 }), corp('bai_masca_suspendata', { latime: 800, inaltime: 510, adancime: 460 }), corp('bai_oglinda', { latime: 800, inaltime: 700, adancime: 150 })], 'baie');
    const { scene, cabinets } = sceneOf(draft, ANSWERS), [room] = sceneView(scene, {}).rooms, at = (id: string) => scene[0].items.find((it) => it.cabinetId === id)!.placement;
    expect([at('k1').y, at('k2').y, at('k3').y]).toEqual([0, 250, 1300]);
    /* x = mijlocul corpului: 0–400, 400–1200 si, pe randul de sus, 0–800 */
    expect([at('k1').x, at('k2').x, at('k3').x]).toEqual([200, 800, 400]);
    expect(room.items.filter((it) => it.hung).length).toBe(2);
    /* un corp nou, pus din planificator, ajunge la aceeasi inaltime, nu pe podea si nici la nivelul bucatariei */
    const pr = planner3d.plannerRoom(scene[0], cabinets, draft as never), added = (tip: string, inaltime: number) => {
      const c = corp(tip, { latime: 600, inaltime, adancime: 200 }), row = planner3d.placedRow(tip);
      return planner3d.placeNew(pr, planner3d.draftBox(c, row), row, null, null, tip)?.y;
    };
    expect([added('bai_masca_suspendata', 510), added('bai_oglinda', 700), added('bai_masca', 700)]).toEqual([250, 1300, 0]);
  });
  it('piesele fara corp mai inalte decat randul de jos (fronturile frigiderului, masca de capat, umplerea) tin si locul de sus; cele scunde nu', () => {
    const hung = corp('buc_suspendat', { latime: 600, inaltime: 720, adancime: 320, usi: 1, polite: 1 }), base = corp('buc_baza', { latime: 600, inaltime: 750, adancime: 530, usi: 1, polite: 1 });
    const left = (room: { items: { cabinetId: string; placement: { x: number } }[] }, id: string, width: number) => Math.round(room.items.find((it) => it.cabinetId === id)!.placement.x - width / 2);
    for (const [tip, latime, inaltime, next] of [['buc_front_frigider', 597, 1777, 1197], ['panou_capat', 18, 2200, 618], ['panou_capat', 18, 880, 600], ['buc_front_masina_vase', 597, 716, 600]] as const) {
      const draft = draftOf([base, hung, corp(tip, { latime, inaltime, adancime: tip === 'panou_capat' ? 580 : 18 }), base, hung], 'bucatarie'), [room] = sceneOf(draft, ANSWERS).scene;
      expect([tip, inaltime, left(room, 'k3', latime), left(room, 'k4', 600), left(room, 'k5', 600)]).toEqual([tip, inaltime, 600, 600 + latime, next]);
    }
  });
  it('ciorna si versiunea trimisa din ea au aceleasi piese, gauri si feronerie, la toate felurile de corp', () => {
    const differ: string[] = [];
    let hung = 0;
    for (const section of [ANSWERS, { ...SEEN, handles: { holes: 'BAR' } }]) for (const type of Object.keys(CABINET_TYPES)) {
      const draft = draftOf([{ ...(ownCabinet(newCabinetFromType(type, 'k1', 'cam') as never, type, k) as AnyRec), palId: catalog.pal[0].id }], roomOf(type));
      const before = produce(draft, section), after = produce(frozenOf(draft, section), section);
      if (before.model.cabinets[0]?.suspended) hung += 1;
      if (JSON.stringify(made(before)) !== JSON.stringify(made(after)) || JSON.stringify(before.model.parts) !== JSON.stringify(after.model.parts)) differ.push(type);
    }
    expect(differ).toEqual([]);
    expect(hung).toBeGreaterThan(6);
  });
});
