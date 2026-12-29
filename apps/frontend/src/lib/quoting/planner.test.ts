import { describe, expect, it } from 'vitest';
import { ENGINE_VERSION, buildScene, sampleKitchenL, type SceneCabinetInput, type SceneRoomInput } from '@marketplace/pricing';
import type { QuotingDraft } from '@marketplace/shared';
import baseCatalog from '../../../../../packages/pricing/test/fixtures/catalog.snapshot.json';
import {
  PLANNER_SNAP_MM, dropStalePairs, withPlacements, applyPlannerChange, commitAdd, commitMove, commitSettle, countPairs, deriveSides, nudge, overlappingKeys,
  plannerState, resolveMove, wallOfItem, type PlannerScene,
} from './planner';
import { pricingFromTotals, priceDraftLocal, type LocalEngine } from './price-local';
import { workspaceSceneInput } from './scene-3d';

/* OR-7b (docs/20 §OR-7b) — geometria planificatorului: peretii, magnetul, fara suprapuneri, laturile (capat / umplere) si
   perechile alaturate, editarea ciornei intr-un singur pas. Date inventate; catalogul anonimizat (D-OR-5). */

type AnyRec = Record<string, unknown>;
const ROOM = 'k';
/** un corp ca o singura cutie (carcasa) + un panou de capat in afara ei (care NU intra in amprenta) */
const box = (id: string, w: number, opts: { perete?: string; ordine?: number; row?: 'base' | 'wall' | 'tall'; h?: number; d?: number; mount?: number; end?: boolean } = {}): SceneCabinetInput => {
  const h = opts.h ?? 820, d = opts.d ?? 560;
  return {
    id, name: id, roomId: ROOM, quantity: 1, row: opts.row ?? 'base',
    layout: {
      width: w, height: h, depth: d,
      panels: [
        { role: 'SIDE', mat: 'pal', materialId: null, x: 0, y: h / 2, z: 0, w, h, d },
        ...(opts.end ? [{ role: 'END_PANEL', mat: 'pal', materialId: null, x: w / 2 + 9, y: h / 2, z: 0, w: 18, h, d: d + 20 }] : []),
      ],
    },
    pozitie: { perete: opts.perete ?? 'A', ordine: opts.ordine ?? 0, ...(opts.mount ? { inaltimeMontajMm: opts.mount } : {}) },
  };
};
const corp = (id: string, tip = 'buc_baza', over: AnyRec = {}) => ({ id, tip, cameraId: ROOM, latime: 600, inaltime: 720, adancime: 560, cantitate: 1, optiuni: {}, ...over });

/** bucataria de test: peretele A = a1 a2 a3 (600 fiecare), peretele B (lipit la dreapta) = b1 b2 */
function kitchen(extra: SceneCabinetInput[] = []) {
  const cabinets = [
    box('a1', 600, { ordine: 0 }), box('a2', 600, { ordine: 1, end: true }), box('a3', 600, { ordine: 2 }),
    box('b1', 600, { perete: 'B', ordine: 0 }), box('b2', 600, { perete: 'B', ordine: 1 }),
    ...extra,
  ];
  const rooms: SceneRoomInput[] = [{ id: ROOM, name: 'Bucătărie' }];
  const draft = {
    camere: [{ id: ROOM, tip: 'bucatarie', nume: 'Bucătărie' }],
    corpuri: cabinets.map((c) => corp(c.id, c.row === 'wall' ? 'buc_suspendat' : 'buc_baza', { latime: c.layout.width })),
  } as unknown as QuotingDraft;
  const scene: PlannerScene = { rooms: buildScene(rooms, cabinets), cabinets };
  return { draft, scene, cabinets, rooms };
}
/** scena dupa o editare (locurile din ciorna), ca in spatiul de lucru */
const rescene = (draft: QuotingDraft, cabinets: SceneCabinetInput[]): PlannerScene => {
  const byId = new Map(draft.corpuri.map((c) => [c.id, c as AnyRec]));
  const cabs = cabinets.map((c) => ({ ...c, amplasare: (byId.get(c.id)?.amplasare as never) ?? null }));
  const rooms: SceneRoomInput[] = draft.camere.map((c) => ({ id: c.id, name: 'Bucătărie', pereti: (c as AnyRec).pereti as never }));
  return { rooms: buildScene(rooms, cabs), cabinets: cabs };
};
const st0 = () => {
  const k = kitchen();
  return { ...k, st: plannerState(k.scene, k.draft, ROOM)! };
};
const itemOf = (st: ReturnType<typeof st0>['st'], id: string) => st.pr.items.find((i) => i.cabinetId === id)!;
const cabOf = (d: QuotingDraft, id: string) => d.corpuri.find((c) => c.id === id) as unknown as AnyRec & { optiuni: AnyRec };

describe('OR-7b — peretii si amprentele', () => {
  it('doi pereti drepti: A in spate (rot 0), B la dreapta (rot 270); fiecare corp isi gaseste peretele', () => {
    const { st } = st0();
    expect(st.pr.walls.map((w) => [w.id, w.rot, w.axis])).toEqual([['A', 0, 'x'], ['B', 270, 'z']]);
    expect(wallOfItem(st.pr, itemOf(st, 'a2'))?.id).toBe('A');
    expect(wallOfItem(st.pr, itemOf(st, 'b1'))?.id).toBe('B');
  });

  it('amprenta = carcasa: panoul de capat din layout nu o largeste', () => {
    const { st } = st0();
    const a2 = itemOf(st, 'a2');
    expect(a2.box.maxX - a2.box.minX).toBe(600);
  });
});

describe('OR-7b — mutarea: magnetul si fara suprapuneri', () => {
  it('peste vecin: refuzata, corpul ramane in locul liber cel mai apropiat (al lui)', () => {
    const { st } = st0();
    const r = resolveMove(st.pr, 'a2:0', { x: 900 + 200, z: 280 })!;
    expect(r.placement.x).toBe(900);
    expect(overlappingKeys(st.pr).size).toBe(0);
  });

  it('capatul liber al peretelui se poate depasi; magnetul lipeste la vecin sub 60 mm', () => {
    const { st } = st0();
    const far = resolveMove(st.pr, 'a1:0', { x: -400, z: 280 })!;
    expect(far.placement.x).toBe(-400);
    expect(far.snapped).toBe(false);
    // 40 mm de vecinul a2 (muchia la 560): se lipeste (muchia dreapta la 600)
    const near = resolveMove(st.pr, 'a1:0', { x: 260 - 0, z: 280 })!;
    expect(near.placement.x).toBe(300);
    const close = resolveMove(st.pr, 'a1:0', { x: 300 - (PLANNER_SNAP_MM + 40), z: 280 })!;
    expect(close.snapped).toBe(false);
  });

  it('capatul cu colt (peretele B) e o limita: a3 nu iese spre dreapta', () => {
    const { st } = st0();
    const r = resolveMove(st.pr, 'a3:0', { x: 1500 + 300, z: 280 })!;
    expect(r.placement.x).toBe(1500);
  });

  it('tragerea spre alt perete muta corpul pe el (rotit), in primul loc liber, fara suprapuneri', () => {
    const { st, draft } = st0();
    const r = resolveMove(st.pr, 'a1:0', { x: 1700, z: 2200 })!;
    expect(r.wallId).toBe('B');
    expect(r.placement.rot).toBe(270);
    // b1 / b2 ocupa z 560…1760 pe B: a1 se pune dupa ele (z 1760…2360, mijloc 2060) sau unde a fost tras daca e liber
    expect(r.placement.z).toBeGreaterThanOrEqual(1760 + 300 - 1e-6);
    expect(commitMove(draft, st, 'a1:0', r.placement)).not.toBeNull();
  });

  it('suspendatul trece deasupra corpului de jos (verificarea pe inaltime, ca in Studio)', () => {
    const k = kitchen([box('w1', 600, { row: 'wall', h: 720, d: 320, mount: 1450, ordine: 0, perete: 'A' })]);
    const st = plannerState(k.scene, k.draft, ROOM)!;
    const w1 = st.pr.items.find((i) => i.cabinetId === 'w1')!;
    expect(w1.box.minY).toBe(1450);
    const r = resolveMove(st.pr, 'w1:0', { x: 900, z: 160 })!;
    expect(r.placement.x).toBe(900);
  });

  it('tastatura: 10 mm, fara magnet; se opreste lipit de vecin, nu sare peste el', () => {
    const { st } = st0();
    expect(nudge(st.pr, 'a1:0', -10)!.placement.x).toBe(290);
    const blocked = nudge(st.pr, 'a2:0', 100)!;
    expect(blocked.placement.x).toBe(900);
    // corpul nemutabil (piesa fara corp / panou subtire) nu se misca
    expect(nudge(st.pr, 'nu-exista:0', 10)).toBeNull();
  });
});

describe('OR-7b — laturile si perechile, intr-o singura editare', () => {
  it('prima mutare fixeaza toata camera (locuri + pereti) si scrie perechile reale', () => {
    const { st, draft } = st0();
    expect(countPairs(st.pr)).toBe(4); // a1-a2, a2-a3, b1-b2 si a3-b1 la colt
    const r = resolveMove(st.pr, 'a1:0', { x: -400, z: 280 })!;
    const d = commitMove(draft, st, 'a1:0', r.placement)!;
    for (const c of d.corpuri) expect(Array.isArray((c as AnyRec).amplasare)).toBe(true);
    const cam = d.camere[0] as AnyRec & { optiuni: AnyRec; pereti: AnyRec[] };
    expect(cam.optiuni.perechiVecine).toBe(3);
    expect(cam.pereti.map((w) => w.id)).toEqual(['A', 'B']);
    // peretele A s-a lungit spre stanga pana la a1 (capat liber)
    expect(Math.min(Number(cam.pereti[0].x0), Number(cam.pereti[0].x1))).toBe(-700);
  });

  it('rostul de 8 mm (fara umplere) tine perechea; de la 11 mm in sus nu mai e pereche', () => {
    const { st, draft, cabinets } = st0();
    const d8 = commitMove(draft, st, 'a1:0', nudge(st.pr, 'a1:0', -8)!.placement)!;
    expect(cabOf(d8, 'a1').optiuni).not.toHaveProperty('umplereDr');
    expect((d8.camere[0] as AnyRec & { optiuni: AnyRec }).optiuni.perechiVecine).toBe(4);
    const st2 = plannerState(rescene(d8, cabinets), d8, ROOM)!;
    const d11 = commitMove(d8, st2, 'a1:0', nudge(st2.pr, 'a1:0', -3)!.placement)!;
    expect((d11.camere[0] as AnyRec & { optiuni: AnyRec }).optiuni.perechiVecine).toBe(3);
  });

  it('panoul de capat apare pe laturile care raman libere si dispare cand corpul revine lipit', () => {
    const { st, draft, cabinets } = st0();
    const away = commitMove(draft, st, 'a1:0', resolveMove(st.pr, 'a1:0', { x: -400, z: 280 })!.placement)!;
    expect(cabOf(away, 'a1').optiuni).toMatchObject({ lateralaVazutaDr: true, umplereDr: 0 });
    // latura stanga a lui a1 era libera si inainte: nu se rescrie (alegerea manuala ramane)
    expect(cabOf(away, 'a1').optiuni).not.toHaveProperty('lateralaVazutaSt');
    expect(cabOf(away, 'a2').optiuni).toMatchObject({ lateralaVazutaSt: true });
    // inapoi lipit: dispar
    const st2 = plannerState(rescene(away, cabinets), away, ROOM)!;
    const back = commitMove(away, st2, 'a1:0', resolveMove(st2.pr, 'a1:0', { x: 290, z: 280 })!.placement)!;
    expect(cabOf(back, 'a1').optiuni).toMatchObject({ lateralaVazutaDr: false, umplereDr: 0 });
    expect(cabOf(back, 'a2').optiuni).toMatchObject({ lateralaVazutaSt: false });
    expect((back.camere[0] as AnyRec & { optiuni: AnyRec }).optiuni.perechiVecine).toBe(4);
  });

  it('golul mic dintre doi corpuri primeste o singura umplere (a corpului din lista care vine primul)', () => {
    const { st, draft } = st0();
    const r = nudge(st.pr, 'a1:0', -50)!;
    const d = commitMove(draft, st, 'a1:0', r.placement)!;
    expect(cabOf(d, 'a1').optiuni).toMatchObject({ lateralaVazutaDr: false, umplereDr: 50 });
    expect(cabOf(d, 'a2').optiuni.umplereSt ?? 0).toBe(0);
    expect(cabOf(d, 'a2').optiuni.lateralaVazutaSt ?? false).toBe(false);
  });

  it('alegerea manuala ramane cand latura nu-si schimba starea', () => {
    const { st, draft } = st0();
    const manual = { ...draft, corpuri: draft.corpuri.map((c) => (c.id === 'b2' ? { ...c, optiuni: { lateralaVazutaDr: false, umplereDr: 30 } } : c)) } as QuotingDraft;
    const d = commitMove(manual, st, 'a1:0', resolveMove(st.pr, 'a1:0', { x: -400, z: 280 })!.placement)!;
    expect(cabOf(d, 'b2').optiuni).toEqual({ lateralaVazutaDr: false, umplereDr: 30 });
  });

  it('o mutare refuzata (suprapunere) nu schimba nimic', () => {
    const { st, draft } = st0();
    expect(commitMove(draft, st, 'a1:0', { x: 900, y: 0, z: 280, rot: 0 })).toBeNull();
  });
});

describe('OR-7b — adaugarea si corpurile neasezate', () => {
  it('corpul nou se pune dupa corpul ales, in primul loc liber, cu toate laturile scrise', () => {
    const { st, draft } = st0();
    const withNew = { ...draft, corpuri: [...draft.corpuri, corp('n1')] } as QuotingDraft;
    const d = commitAdd(withNew, st, 'n1', 'a1:0')!;
    const n1 = cabOf(d, 'n1') as unknown as AnyRec & { amplasare: { x: number; z: number; rot: number }[] };
    // dupa a1, peretele A e plin pana la colt: n1 merge pe B dupa b2, sau la capatul liber al lui A
    expect(n1.amplasare).toHaveLength(1);
    expect(n1.optiuni).toHaveProperty('lateralaVazutaSt');
    expect(n1.optiuni).toHaveProperty('lateralaVazutaDr');
    const st2 = plannerState(rescene(d, [...kitchen().cabinets]), d, ROOM)!;
    expect(overlappingKeys(st2.pr).size).toBe(0);
  });

  it('corpul adaugat din lista intr-o camera planificata primeste un loc liber la prima editare', () => {
    const { st, draft, cabinets } = st0();
    const planned = commitSettle(draft, st);
    const extra = box('x1', 600, { perete: 'A', ordine: 9 });
    const d = { ...planned, corpuri: [...planned.corpuri, corp('x1')] } as QuotingDraft;
    const scene = rescene(d, [...cabinets, extra]);
    // asezarea automata a pus x1 peste a1 (camera are deja locuri date)
    const st2 = plannerState(scene, d, ROOM)!;
    expect(st2.settled.has('x1:0')).toBe(true);
    const out = commitSettle(d, st2);
    const scene3 = rescene(out, [...cabinets, extra]);
    expect(overlappingKeys(plannerState(scene3, out, ROOM)!.pr).size).toBe(0);
  });

  it('revizia OR-7b: corpul asezat in golul dintre doi vecini le sterge panourile de capat (laturile lor se rescriu)', () => {
    const { st, draft, cabinets } = st0();
    // a2 pleaca spre capatul liber din stanga: a1 (dreapta) si a3 (stanga) raman libere → panouri de capat
    const away = commitMove(draft, st, 'a2:0', resolveMove(st.pr, 'a2:0', { x: -1000, z: 280 })!.placement)!;
    expect(cabOf(away, 'a1').optiuni).toMatchObject({ lateralaVazutaDr: true });
    expect(cabOf(away, 'a3').optiuni).toMatchObject({ lateralaVazutaSt: true });
    // x1 adaugat din lista (fara loc): „Așază-le acum” il pune in golul 600…1200
    const withX = { ...away, corpuri: [...away.corpuri, corp('x1', 'buc_baza', { latime: 600 })] } as unknown as QuotingDraft;
    const cabs = [...cabinets, box('x1', 600, { ordine: 9 })];
    const st1 = plannerState(rescene(withX, cabs), withX, ROOM)!;
    expect(st1.settled.has('x1:0')).toBe(true);
    // locul ales de asezare: golul 600…1200 dintre a1 si a3 (aici fixat, ca sa verificam laturile vecinilor)
    const x1 = st1.pr.items.find((i) => i.key === 'x1:0')!;
    const p = { ...x1.placement, x: 900, z: 280, rot: 0 as const };
    const st2 = { ...st1, settled: new Map([['x1:0', p]]), pr: withPlacements(st1.pr, new Map([['x1:0', p]])) };
    const settled = commitSettle(withX, st2);
    expect(cabOf(settled, 'a1').optiuni).toMatchObject({ lateralaVazutaDr: false, umplereDr: 0 });
    expect(cabOf(settled, 'a3').optiuni).toMatchObject({ lateralaVazutaSt: false, umplereSt: 0 });
  });

  it('revizia OR-7b: un corp de colt adaugat din 3D nu primeste panouri de capat / umpleri', () => {
    const { st, draft } = st0();
    const d = { ...draft, corpuri: [...draft.corpuri, corp('c1', 'buc_colt', { latime: 900 })] } as unknown as QuotingDraft;
    const out = commitAdd(d, st, 'c1')!;
    expect(out).not.toBeNull();
    const o = cabOf(out, 'c1').optiuni;
    for (const k of ['lateralaVazutaSt', 'lateralaVazutaDr', 'umplereSt', 'umplereDr']) expect(o).not.toHaveProperty(k);
  });

  it('revizia OR-7b: golul de langa un corp care nu-si scrie laturile (cantitatea 2) primeste umplerea pe corpul de dupa el', () => {
    // a1 are 2 bucati (cantitatea 2): nu-si scrie laturile; a2 se departeaza 80 mm de a doua bucata a lui a1
    const cabinets = [{ ...box('a1', 600, { ordine: 0 }), quantity: 2 }, box('a2', 600, { ordine: 1 })];
    const k = kitchen();
    const draft = { ...k.draft, corpuri: k.draft.corpuri.filter((c) => c.id === 'a1' || c.id === 'a2') } as unknown as QuotingDraft;
    const scene: PlannerScene = { rooms: buildScene(k.rooms, cabinets), cabinets };
    const st = plannerState(scene, draft, ROOM)!;
    expect(st.pr.items.find((i) => i.key === 'a1:1')!.autoSides).toBe(false);
    const d = commitMove(draft, st, 'a2:0', nudge(st.pr, 'a2:0', 80)!.placement)!;
    expect(cabOf(d, 'a2').optiuni).toMatchObject({ umplereSt: 80, lateralaVazutaSt: false });
  });

  it('revizia OR-7b: o editare din lista a corpurilor camerei sterge perechile scrise din 3D; editarea din 3D le pastreaza', () => {
    const { st, draft } = st0();
    const moved = dropStalePairs(draft, commitMove(draft, st, 'a1:0', resolveMove(st.pr, 'a1:0', { x: -400, z: 280 })!.placement)!);
    const pairsOf = (d: QuotingDraft) => (d.camere[0] as AnyRec & { optiuni?: AnyRec }).optiuni?.perechiVecine;
    expect(pairsOf(moved)).toBe(3);
    // din lista: cantitatea lui a2 devine 4 → perechile nu mai sunt cele scrise
    const listEdit = { ...moved, corpuri: moved.corpuri.map((c) => (c.id === 'a2' ? { ...c, cantitate: 4 } : c)) } as QuotingDraft;
    expect(pairsOf(dropStalePairs(moved, listEdit))).toBeUndefined();
    // o editare care nu schimba corpurile (numele proiectului) le pastreaza
    const rename = { ...moved, titlu: 'Alt nume' } as unknown as QuotingDraft;
    expect(pairsOf(dropStalePairs(moved, rename))).toBe(3);
  });

  it('applyPlannerChange fara schimbari pastreaza optiunile', () => {
    const { st, draft } = st0();
    const d = applyPlannerChange(draft, st.pr, st.pr, { moves: new Map() }, st.room);
    for (const c of d.corpuri) expect((c as AnyRec).optiuni).toEqual({});
    expect(deriveSides(st.pr).get('a2:0')).toEqual({ left: { kind: 'touch' }, right: { kind: 'touch' } });
  });
});

describe('OR-7b — pretul se schimba in acelasi pas cu mutarea (bucataria in L, calculul local)', () => {
  const eng: LocalEngine = { catalog: baseCatalog as never, resolved: undefined, warnings: [], today: '2026-07-22', engineVersion: ENGINE_VERSION };
  it('coltul: vecinul lipit de el inainte de 28 decembrie (la 4 mm de capat) nu apare suprapus si isi pastreaza locul', () => {
    const draft = sampleKitchenL() as unknown as QuotingDraft;
    const input = workspaceSceneInput(draft, pricingFromTotals(priceDraftLocal(draft, eng), 'local', ENGINE_VERSION, 'k').cabinets);
    const st = plannerState({ rooms: buildScene(input.rooms, input.cabinets), cabinets: input.cabinets }, draft, 'bucatarie-l')!;
    const onB = st.pr.items.filter((i) => i.row === 'base' && !i.corner && wallOfItem(st.pr, i)?.id === 'B');
    expect(onB.length).toBeGreaterThan(0);
    const saved = withPlacements(st.pr, new Map(onB.map((i) => [i.key, { ...i.placement, z: i.placement.z - 4 }])));
    expect([...overlappingKeys(saved)]).toEqual([]);
    // locul lui e in continuare destul de lat: tras de acolo, se poate pune la loc
    for (const i of saved.items.filter((x) => onB.some((b) => b.key === x.key))) expect(nudge(saved, i.key, 0)?.placement).toEqual(i.placement);
  });
  it('mutarea corpului cu sertare departe de vecini: panouri de capat noi → alt total, din aceeasi editare', () => {
    const draft = sampleKitchenL() as unknown as QuotingDraft;
    const views = pricingFromTotals(priceDraftLocal(draft, eng), 'local', ENGINE_VERSION, 'k').cabinets;
    const input = workspaceSceneInput(draft, views);
    const scene: PlannerScene = { rooms: buildScene(input.rooms, input.cabinets), cabinets: input.cabinets };
    const st = plannerState(scene, draft, 'bucatarie-l')!;
    const key = 'k-b3:0';
    const it = st.pr.items.find((i) => i.key === key)!;
    expect(it.movable).toBe(true);
    // b3 e ultimul pe peretele B (la stanga, rot 90: dreapta corpului = spre colt); il tragem 400 mm spre capatul liber,
    // deci latura stanga a lui b2 ramane libera
    const z = (it.box.minZ + it.box.maxZ) / 2 + 400;
    const r = resolveMove(st.pr, key, { x: (it.box.minX + it.box.maxX) / 2, z })!;
    const moved = commitMove(draft, st, key, r.placement)!;
    const total = (d: QuotingDraft) => pricingFromTotals(priceDraftLocal(d, eng), 'local', ENGINE_VERSION, 'k').totals.final;
    expect((moved.corpuri.find((c) => c.id === 'k-b2') as unknown as AnyRec & { optiuni: AnyRec }).optiuni.lateralaVazutaSt).toBe(true);
    expect(total(moved)).toBeGreaterThan(total(draft));
  });

  it('frontul frigiderului e prins de coloana lui: nu e suprapunere si se muta odata cu ea', () => {
    const draft = sampleKitchenL() as unknown as QuotingDraft;
    const views = pricingFromTotals(priceDraftLocal(draft, eng), 'local', ENGINE_VERSION, 'k').cabinets;
    const input = workspaceSceneInput(draft, views);
    const scene: PlannerScene = { rooms: buildScene(input.rooms, input.cabinets), cabinets: input.cabinets };
    const st = plannerState(scene, draft, 'bucatarie-l')!;
    const col = st.pr.items.find((i) => i.key === 'k-a5:0')!;
    const front = st.pr.items.find((i) => i.key === 'k-a6:0')!;
    expect(front.host).toBe('k-a5:0');
    expect(overlappingKeys(st.pr).size).toBe(0);
    // coloana spre capatul liber al peretelui A (+400 mm): frontul vine cu ea
    const r = resolveMove(st.pr, 'k-a5:0', { x: (col.box.minX + col.box.maxX) / 2 + 400, z: (col.box.minZ + col.box.maxZ) / 2 })!;
    expect(r.placement.x).toBe(col.placement.x + 400);
    const moved = commitMove(draft, st, 'k-a5:0', r.placement)!;
    const amp = (id: string) => ((moved.corpuri.find((c) => c.id === id) as unknown as AnyRec).amplasare as { x: number; z: number }[])[0];
    expect(amp('k-a6').x).toBe(front.placement.x + 400);
    expect(amp('k-a6').z).toBe(front.placement.z);
    // pe alt perete (rotit): frontul ramane in fata coloanei
    const r2 = resolveMove(st.pr, 'k-a5:0', { x: 300, z: 2700 });
    if (r2 && r2.placement.rot !== col.placement.rot) {
      const m2 = commitMove(draft, st, 'k-a5:0', r2.placement);
      if (m2) {
        const st2 = plannerState({ rooms: buildScene(workspaceSceneInput(m2, views).rooms, workspaceSceneInput(m2, views).cabinets), cabinets: workspaceSceneInput(m2, views).cabinets }, m2, 'bucatarie-l')!;
        expect(st2.pr.items.find((i) => i.key === 'k-a6:0')!.host).toBe('k-a5:0');
      }
    }
  });
});
