import type { production, SceneRoom, SceneView, SceneViewRoom } from '@marketplace/pricing';
import { InstancedMesh, Matrix4, PerspectiveCamera, Vector3, type Material } from 'three';
import { describe, expect, it } from 'vitest';
import { boardBox, boxSize, crossDir, joinBoxes, SPREAD, spreadOrigin, spreadRoom, type Box, type RoomBoard, type RoomLook, type RoomModel, type Vec3 } from './room-boards';
import { placeRoomLabels } from './room-labels';
import { fromOffer, settleRoom } from './room-offer';
import { fromProduction } from './room-production';
import { PLAIN_LOOK, roomPose, RoomScene } from './room-scene';
import { SAMPLE_VISUALS, sampleModel, sampleScene, sampleUnits } from './sample-model';
import { buildViewerModel, isFront } from './viewer-model';

/* Camera intreaga: bucataria in L si dormitorul de proba, pe amandoua drumurile (productie si oferta). Fara WebGL: se verifica
   placile, matricele si atributele care ajung la placa video. */
const model = sampleModel(), { rooms, view } = sampleScene(), [kitchen, bedroom] = rooms;
const look = (m: { color: string; grain: boolean }): RoomLook => ({ color: m.color, roughness: 0.5, grain: m.grain, glass: false, metal: false });
const seen = (v: SceneView, i = 0): RoomModel => fromOffer(settleRoom(v.rooms[i], v.materials), v.materials, look), offer = (i: number): RoomModel => seen(view, i);
const made = (r: SceneRoom): RoomModel => fromProduction(model, r, SAMPLE_VISUALS);
const meshes = (s: RoomScene) => s.root.children.filter((o): o is InstancedMesh => o instanceof InstancedMesh);
const near = (a: readonly number[], b: readonly number[], d = 1.01) => a.every((x, i) => Math.abs(x - b[i]) <= d);
const sorted = (s: readonly number[]) => [...s].sort((a, b) => a - b).join();
const own = (m: RoomModel, cabinet: number) => m.boards.filter((b) => b.cabinet === cabinet);
const M = 0.001;

describe('camera intreaga — din productie', () => {
  it('fiecare exemplar al fiecarui corp, cu toate placile lui, la locul din oferta', () => {
    for (const room of rooms) {
      const m = made(room);
      expect(m.cabinets.map((c) => `${c.id}:${c.copy}`)).toEqual(room.items.map((it) => `${it.cabinetId}:${it.copy}`));
      expect(m.boards.length).toBe(room.items.reduce((n, it) => n + buildViewerModel(model, it.cabinetId)!.boards.length, 0));
      m.cabinets.forEach((c, i) => {
        const it = room.items[i], made0 = model.cabinets.find((x) => x.id === c.id)!;
        expect(c.no).toBe(made0.no);
        if (made0.shape === 'front') return;
        expect(c.placement).toEqual(it.placement);
        /* aceeasi cutie ca in oferta: placile de corp, fara blat */
        const shell = joinBoxes(room.panels.filter((p) => p.item === i && p.role !== 'WORKTOP' && p.role !== 'DOOR').map((p) => ({ min: [p.x - p.w / 2, p.y - p.h / 2, p.z - p.d / 2] as Vec3, max: [p.x + p.w / 2, p.y + p.h / 2, p.z + p.d / 2] as Vec3 })));
        if (made0.shape === 'standard') expect(near(boxSize(joinBoxes(own(m, i).filter((b) => !isFront(partOf(b).kind)).map(boardBox))), boxSize(shell), 25)).toBe(true);
      });
    }
    expect(rooms.flatMap((r) => r.items).length).toBe(model.cabinets.reduce((n, c) => n + c.quantity, 0));
  });

  it('coltul oglindit: aceleasi marimi, repere drepte (nimic intors pe dos) si semnul pentru firma', () => {
    const m = made(kitchen), i = m.cabinets.findIndex((c) => c.placement?.mirror), c = m.cabinets[i];
    expect(c.flags).toContain('CORNER_HAND');
    expect(m.cabinets.filter((x) => x.flags.includes('CORNER_HAND')).length).toBe(1);
    const viewer = buildViewerModel(model, c.id)!;
    expect(own(m, i).map((b) => b.size)).toEqual(viewer.boards.map((b) => [b.part.length, b.part.width, b.part.thickness]));
    for (const b of m.boards) expect(crossDir(b.u, b.v)).toBe(b.n);
    /* in reperul corpului, latimea isi schimba semnul: ce era in dreapta ajunge in stanga */
    const { x, z, rot } = c.placement!, a = (-rot * Math.PI) / 180;
    own(m, i).forEach((b, k) => {
      const at = viewer.boards[k].box, dx = b.at[0] - x, dz = b.at[2] - z, local = dx * Math.cos(a) + dz * Math.sin(a);
      expect(local).toBeCloseTo(-(at.min[0] + at.max[0]) / 2, 3);
    });
  });

  it('manerele stau pe fronturi, picioarele sub corp; blatul e decor, nu se alege', () => {
    const m = made(kitchen), legs = m.fittings.filter((f) => f.kind === 'LEG'), handles = m.fittings.filter((f) => f.kind !== 'LEG');
    expect(legs.length).toBeGreaterThan(20);
    expect(handles.length).toBeGreaterThan(8);
    for (const f of legs) expect([f.z, f.at[1] - f.size]).toEqual(['+Y', 0]);
    for (const f of handles) {
      const b = m.boards[f.board!], box = boardBox(b), n = f.x[1] === 'X' ? 0 : 2;
      expect(isFront(partOf(b).kind)).toBe(true);
      expect(Math.min(Math.abs(f.at[n] - box.min[n]), Math.abs(f.at[n] - box.max[n]))).toBeLessThan(1);
    }
    expect(m.context.filter((b) => b.lift > 0).length).toBe(kitchen.panels.filter((p) => p.role === 'WORKTOP').length);
  });

  it('masa si taburetul stau pe picioarele lor, oglinda e argintie in rama ei: nu se debiteaza, dar in camera se vad ca in oferta', () => {
    const { model: own, rooms: [room], view: sent } = sampleUnits([{ id: 'masa', tip: 'mob_masa', latime: 1400, inaltime: 750, adancime: 800 }, { id: 'taburet', tip: 'mob_taburet' }, { id: 'oglinda', tip: 'mob_oglinda' }]);
    const m = fromProduction(own, room, SAMPLE_VISUALS), client = seen(sent), all = (r: RoomModel, i: number) => [...r.boards, ...r.context].filter((b) => b.cabinet === i);
    expect(m.cabinets.map((c) => c.name)).toEqual(['masa', 'taburet', 'oglinda']);
    m.cabinets.forEach((c, i) => {
      const [box, wanted] = [m, client].map((r) => joinBoxes(all(r, i).map(boardBox)));
      expect([all(m, i).length, near(box.min, wanted.min), near(box.max, wanted.max)], c.name).toEqual([all(client, i).length, true, true]);
      expect(wanted.min[1], c.name).toBeLessThan(1);
    });
    const drawn = m.context.filter((b) => b.cabinet >= 0);
    const is = (what: 'glass' | 'mirror') => drawn.filter((b) => m.looks[b.look][what]).length;
    expect([drawn.length, is('glass'), is('mirror'), drawn.filter((b) => b.lift).length]).toEqual([9, 0, 1, 0]);
  });
});
const partOf = (b: RoomBoard): production.ProductionPart => model.parts.find((p) => p.id === b.partId)!;

describe('usile glisante', () => {
  /* usile stau una in fata celeilalte: linia dintre ele o are numai marginea celei din fata, altfel dulapul pare o placa goala. Setul
     obisnuit le lasa alaturate; ÄDOOR le suprapune cu o grosime */
  it.each([[2, 1800, false], [3, 2700, false], [2, 1800, true], [3, 2700, true]])('%i usi pe %i mm (suprapuse: %s): intre oricare doua vecine se vede o linie, la client si in Productie', (doors, latime, lapped) => {
    const { model: own, rooms: [room], view: sent } = sampleUnits([{ id: 'dulap', tip: 'dor_dulap_glisant', latime, usi: doors }], { hardware: lapped ? ['adoor_role', 'adoor_sina_sus', 'adoor_sina_jos'] : [] });
    for (const m of [seen(sent), fromProduction(own, room, SAMPLE_VISUALS)]) {
      const fronts = m.boards.filter((b) => b.front), n = fronts[0].front!, i = n[1] === 'X' ? 0 : 2, across = i === 0 ? 2 : 0, sign = n[0] === '+' ? 1 : -1;
      const list = fronts.map((b) => ({ b, box: boardBox(b), deep: b.at[i] * sign })).sort((a, b) => a.box.min[across] - b.box.min[across]);
      expect(list).toHaveLength(doors);
      list.slice(1).forEach((right, k) => {
        const left = list[k], over = left.box.max[across] - right.box.min[across], near = left.deep > right.deep ? left : right, far = near === left ? right : left;
        expect(over > 1).toBe(lapped);
        const edge = (x: typeof left, max: boolean) => { const flat = x.b.u[1] === (across === 0 ? 'X' : 'Z') ? x.b.u : x.b.v; return x.b.gap[(flat === x.b.u ? 0 : 2) + (max === (flat[0] === '+') ? 1 : 0)]; };
        expect(edge(near, near === left)).toBeGreaterThan(2);
        expect(edge(far, far === left)).toBe(0);
      });
    }
  });
});

describe('camera intreaga — din oferta clientului', () => {
  const settled = settleRoom(view.rooms[0], view.materials);
  /* oferta trimisa inainte de docs/23 isi pastreaza desenul, cu coltul de atunci */
  const sent = sampleScene(true).view;
  const corrected = (v: SceneView) => {
    const raw = v.rooms[0], done = settleRoom(raw, v.materials);
    expect(done.room.panels.length).toBe(raw.panels.length);
    const changed = raw.panels.flatMap((p, k) => (p === done.room.panels[k] ? [] : [k]));
    raw.panels.forEach((p, k) => {
      const q = done.room.panels[k];
      expect([q.i, q.m, q.f, sorted(q.b.slice(3))]).toEqual([p.i, p.m, p.f, sorted(p.b.slice(3))]);
    });
    expect(settleRoom(done.room, v.materials).room).toBe(done.room);
    expect(settleRoom(v.rooms[1], v.materials).room).toBe(v.rooms[1]);
    return { changed, names: [...new Set(changed.map((k) => raw.items[raw.panels[k].i].name))] };
  };
  it('asezarea se corecteaza fara sa schimbe vreo marime, si doar unde trebuie', () => {
    /* coltul (doua usi si o laterala) si fronturile fara corp */
    const { changed, names } = corrected(sent);
    expect(changed.length).toBeGreaterThan(3);
    expect(names.every((n) => /colț|front/i.test(n))).toBe(true);
    expect(names.some((n) => /colț/i.test(n))).toBe(true);
    /* desenul de acum are deja coltul la locul lui: raman doar fronturile fara corp */
    const now = corrected(view).names;
    expect(now.length).toBeGreaterThan(0);
    expect(now.every((n) => /front/i.test(n) && !/colț/i.test(n))).toBe(true);
  });

  it('coltul trimis inainte ajunge exact unde il pune desenul de acum, si cu umpleri sau laturi vazute, la oricare capat al peretelui', { timeout: 30_000 }, () => {
    const at = (perete: string, ordine: number) => ({ sursa: { pozitie: { perete, ordine } } });
    const OPTIONS: Record<string, unknown>[] = [{}, { umplereSt: 30 }, { umplereSt: 50 }, { umplereDr: 30 }, { umplereDr: 50 }, { umplereSt: 50, umplereDr: 50 }, { lateralaVazutaSt: true }, { lateralaVazutaDr: true }, { lateralaVazutaSt: true, umplereSt: 40 }];
    for (const order of [0, 5]) for (const optiuni of OPTIONS) {
      const units = [{ id: 'colt', tip: 'buc_colt', latime: 1000, latime2: 900, optiuni, ...at('A', order) }, { id: 'baza', tip: 'buc_baza', ...at('A', 2) }, { id: 'vecin', tip: 'buc_baza', ...at('B', 0) }];
      const was = sampleUnits(units, { camera: 'bucatarie', old: true }), now = sampleUnits(units, { camera: 'bucatarie' }), why = `${order} ${JSON.stringify(optiuni)}`;
      expect(now.rooms[0].items[0].placement.mirror, why).toBe(order === 0 ? true : undefined);
      const from = was.view.rooms[0].panels, to = settleRoom(was.view.rooms[0], was.view.materials).room.panels, right = now.view.rooms[0].panels;
      now.rooms[0].panels.forEach(({ role, item }, k) => {
        if (item !== 0) return;
        /* panoul de la capatul bratului tine locul laturii: atunci doar usile sunt la locul lor */
        if (role === 'DOOR' || (role === 'SIDE' && !optiuni.lateralaVazutaDr)) expect(near(to[k].b, right[k].b), `${why} ${role} ${to[k].b} in loc de ${right[k].b}`).toBe(true);
        else if (role !== 'SIDE' && role !== 'END_PANEL') expect(to[k], why).toBe(from[k]);
      });
      /* desenul de acum nu are nimic de corectat la colt */
      expect(settleRoom(now.view.rooms[0], now.view.materials).room, why).toBe(now.view.rooms[0]);
    }
  });

  it('dupa asezare fronturile nu se suprapun si niciunul nu sta pe podea', () => {
    const fronts = settled.room.panels.filter((p) => p.f).map((p) => ({ item: p.i, min: [p.b[0] - p.b[3] / 2, p.b[1] - p.b[4] / 2, p.b[2] - p.b[5] / 2] as Vec3, max: [p.b[0] + p.b[3] / 2, p.b[1] + p.b[4] / 2, p.b[2] + p.b[5] / 2] as Vec3 }));
    const inside = (a: Box, b: Box) => Math.min(...[0, 1, 2].map((i) => Math.min(a.max[i], b.max[i]) - Math.max(a.min[i], b.min[i])));
    /* cele doua usi ale coltului se intalnesc in unghi: marimile din oferta le lasa sa se calce cel mult cu grosimea lor */
    fronts.forEach((a, i) => { expect(a.min[1]).toBeGreaterThan(100); fronts.forEach((b, j) => { if (j > i) expect(inside(a, b)).toBeLessThan(a.item === b.item ? 18 : 2); }); });
  });

  it('la firma cu regulile ei plinta e o placa de pe podea: frontul fara corp sta tot la nivelul fundului, iar plinta merge pe sub el', () => {
    const at = (ordine: number) => ({ sursa: { pozitie: { perete: 'A', ordine } } });
    const units = [{ id: 'stanga', tip: 'buc_baza', ...at(0) }, { id: 'masina', tip: 'buc_front_masina_vase', ...at(1) }, { id: 'dreapta', tip: 'buc_baza', ...at(2) }, { id: 'coloana', tip: 'buc_coloana', ...at(3) }, { id: 'frigider', tip: 'buc_front_frigider', ...at(4) }];
    const { model: mine, rooms: [room], view: sent } = sampleUnits(units, { camera: 'bucatarie', own: true });
    const drawn = { client: seen(sent), productie: fromProduction(mine, room, SAMPLE_VISUALS) }, i = (m: RoomModel, id: string) => m.cabinets.findIndex((c) => (m === drawn.client ? c.name === id : c.id === id));
    for (const [where, m] of Object.entries(drawn)) {
      const front = (id: string) => m.boards.filter((b) => b.cabinet === i(m, id) && b.front).map(boardBox), low = (id: string) => Math.min(...front(id).map((b) => b.min[1])), face = (id: string) => Math.max(...front(id).map((b) => b.max[2]));
      /* fundul vecinului e la 100: usile lui si frontul masinii incep de acolo, nu de pe podea, si sunt in acelasi plan */
      expect([where, low('stanga') > 100, Math.abs(low('masina') - low('stanga')) <= 2, Math.abs(low('frigider') - low('coloana')) <= 2, Math.abs(face('masina') - face('stanga')) < 1]).toEqual([where, true, true, true, true]);
    }
    /* la client, plinta vecinului se vede si sub masina: aceeasi placa, pana la corpul din dreapta */
    const under = drawn.client.context.filter((b) => b.cabinet === i(drawn.client, 'masina')).map((b) => ({ look: b.look, box: boardBox(b) })), left = drawn.client.boards.filter((b) => b.cabinet === i(drawn.client, 'stanga') && !b.front).map((b) => ({ look: b.look, box: boardBox(b) })).filter((b) => b.box.min[1] < 5)[0];
    expect(under).toHaveLength(1);
    expect([under[0].look, near([under[0].box.min[1], under[0].box.max[1], under[0].box.max[2]], [left.box.min[1], left.box.max[1], left.box.max[2]])]).toEqual([left.look, true]);
  });

  it('marimile spuse clientului sunt cele din productie; unde nu se pot spune sigur, lipsesc', () => {
    let told = 0;
    for (const [r, room] of rooms.entries()) {
      const m = offer(r);
      m.cabinets.forEach((c) => {
        const made0 = model.cabinets.find((x) => x.id === room.items[Number(c.id)].cabinetId)!;
        if (made0.shape === 'colt' || made0.shape === 'front') expect(c.size).toBeNull();
        else if (c.size && made0.shape === 'standard') { told++; expect(near(c.size, [made0.W, made0.H, made0.D], 1.5), `${c.name} ${c.size} ${[made0.W, made0.H, made0.D]}`).toBe(true); }
      });
    }
    expect(told).toBeGreaterThan(10);
  });

  it('marimea e cea din oferta si fara fronturi, si la corpul mai ingust decat adanc, si cu laturi vazute sau umplere', () => {
    const units = [
      { id: 'pat', tip: 'mob_pat', latime: 1730, inaltime: 1000, adancime: 2200 },
      { id: 'pat cu sertare', tip: 'mob_pat', latime: 1730, inaltime: 1000, adancime: 2200, piesa: { depozitare: 'DRAWERS', tablie: true, baza: 'LAMELE', tapitat: false } },
      { id: 'polite inguste', tip: 'dre_modul_polite', latime: 400, inaltime: 2300, adancime: 600, usi: 0 },
      { id: 'baza deschisa', tip: 'buc_baza', latime: 300, inaltime: 742, adancime: 560, optiuni: { deschidere: 'fara' } },
      { id: 'coloana', tip: 'buc_coloana', latime: 600, inaltime: 2140, adancime: 560, optiuni: { lateralaVazutaSt: true, lateralaVazutaDr: true } },
      { id: 'baza cu umplere', tip: 'buc_baza', latime: 600, inaltime: 742, adancime: 560, optiuni: { umplereDr: 50 } },
    ];
    for (const old of [false, true]) expect(seen(sampleUnits(units, { old }).view).cabinets.map((c) => [c.name, c.size])).toEqual(units.map((u) => [u.id, [u.latime, u.inaltime, u.adancime]]));
  });

  it('corpul prins pe perete nu primeste soclu, nici la 200 mm de podea', () => {
    const at = (ordine: number) => ({ perete: 'A', ordine }), m = seen(sampleUnits([
      { id: 'prinsa', tip: 'bai_masca_suspendata', sursa: { pozitie: { ...at(0), inaltimeMontajMm: 200 } } }, { id: 'pe podea', tip: 'buc_baza', sursa: { pozitie: at(1) } },
    ], { camera: 'bucatarie' }).view), under = (i: number) => m.context.filter((b) => b.cabinet === i && b.look === 'BASE').length;
    expect(m.cabinets[0].box.min[1]).toBe(200);
    expect([under(0), under(1) > 0]).toEqual([0, true]);
  });

  it('nimic din productie nu ajunge la client: fara piese, manere sau picioare', () => {
    const m = offer(0);
    expect(m.fittings).toEqual([]);
    expect(m.boards.some((b) => 'partId' in b)).toBe(false);
    expect(m.cabinets.every((c) => c.placement === null)).toBe(true);
  });

  it('corpurile de jos primesc un soclu neutru, retras sub fronturi si in interiorul corpului', () => {
    const m = offer(0), bases = m.context.filter((b) => b.look === 'BASE');
    expect(bases.length).toBeGreaterThan(5);
    for (const b of bases) {
      const box = boardBox(b);
      expect(box.min[1]).toBeCloseTo(2, 6);
      for (const f of m.boards.filter((x) => m.looks[x.look].grain)) { const q = boardBox(f); if (q.min[1] < 200) expect([0, 1, 2].every((i) => Math.min(box.max[i], q.max[i]) - Math.max(box.min[i], q.min[i]) > 1)).toBe(false); }
    }
  });
});

describe('camera intreaga — desenul', () => {
  const scene = (m: RoomModel) => new RoomScene(m);
  it('un singur apel de desen pe decor; fiecare placa e o instanta cu marimea ei si nu e intoarsa', () => {
    const m = made(kitchen), s = scene(m), all = meshes(s), looks = new Set([...m.boards, ...m.context].map((b) => b.look)), kinds = new Set(m.fittings.map((f) => `${f.kind}|${f.size}`));
    expect(all.length).toBe(looks.size + kinds.size);
    expect(all.reduce((n, x) => n + x.count, 0)).toBe(m.boards.length + m.context.length + m.fittings.length);
    const at = new Matrix4();
    for (const mesh of all) {
      const size = mesh.geometry.getAttribute('iSize');
      for (let k = 0; k < mesh.count; k++) {
        mesh.getMatrixAt(k, at);
        expect(at.determinant()).toBeGreaterThan(0);
        if (size) expect(new Vector3().setFromMatrixScale(at).distanceTo(new Vector3().fromBufferAttribute(size, k).multiplyScalar(M))).toBeLessThan(1e-6);
      }
    }
    s.dispose();
  });

  it('bugetul: pana la 45 de apeluri si 60 de triunghiuri pe maner sau picior', () => {
    const s = scene(made(kitchen));
    expect(meshes(s).length).toBeLessThan(20);
    for (const mesh of meshes(s)) if (!mesh.geometry.getAttribute('iSize')) expect(mesh.geometry.getAttribute('position').count / 3).toBeLessThanOrEqual(60);
    s.dispose();
  });

  it('rosturile dintre fronturi se vad si intre corpuri alaturate, si dispar cand placile se desfac', () => {
    const m = made(kitchen), s = scene(m), gaps = () => meshes(s).flatMap((x) => { const a = x.geometry.getAttribute('iGap'); return a ? Array.from({ length: x.count }, (_, k) => Math.max(a.getX(k), a.getY(k), a.getZ(k), a.getW(k))) : []; }).filter(Boolean).length;
    const inside = m.boards.filter((b) => b.gap.some(Boolean)).length, beside = m.boards.filter((b) => b.seam.some(Boolean) && !b.gap.some(Boolean)).length;
    expect(inside).toBeGreaterThan(8);
    expect(beside).toBeGreaterThan(3);
    expect(gaps()).toBe(inside + beside);
    /* un rost are cel mult 8 mm; singura exceptie e foaia coltului, prelungita in spatele perechii ei */
    expect(m.boards.filter((b) => [...b.gap, ...b.seam].some((g) => g > 8)).map((b) => m.cabinets[b.cabinet].flags.includes('CORNER_HAND'))).toEqual([true]);
    s.setPose(roomPose(0.4)); expect(gaps()).toBe(inside);
    s.setPose(roomPose(1)); expect(gaps()).toBe(0);
    s.dispose();
  });

  it('usa pliata a coltului: prima foaie ajunge, inchisa la culoare, in spatele celei de-a doua, deci corpul alb nu se vede printre ele', () => {
    const m = made(kitchen), corner = m.cabinets.findIndex((c) => c.placement?.mirror), [a, b] = own(m, corner).filter((x) => x.front), [p, q] = [a, b].map(boardBox);
    expect(a.n[1]).not.toBe(b.n[1]);
    const reach = Math.max(...a.gap, ...b.gap) / 2, across = b.n[1] === 'X' ? 0 : 2, slit = Math.max(q.min[across] - p.max[across], p.min[across] - q.max[across]);
    expect(slit).toBeGreaterThan(0);
    /* exact pana la capatul grosimii ei: nici un milimetru in afara */
    expect(reach).toBeCloseTo(slit + q.max[across] - q.min[across], 6);
  });

  it('desfacerea: in prima jumatate corpurile se departeaza intregi, apoi placile lor; camera creste la fel', () => {
    const m = made(kitchen), s = scene(m), before = m.cabinets.map((_, i) => s.boxOf(i)!), [ox, oz] = spreadOrigin(m);
    expect(roomPose(0.5)).toEqual({ apart: 1, open: 0 });
    s.setPose(roomPose(0.5));
    m.cabinets.forEach((c, i) => {
      const [dx, dy, dz] = s.shiftOf(i), mid = [(c.box.min[0] + c.box.max[0]) / 2, (c.box.min[2] + c.box.max[2]) / 2];
      expect(dy).toBe(0);
      expect(dx).toBeCloseTo((mid[0] - ox) * SPREAD, 6);
      expect(dz).toBeCloseTo((mid[1] - oz) * SPREAD, 6);
      expect(near([before[i].min[0] + dx, before[i].min[2] + dz], [s.boxOf(i)!.min[0], s.boxOf(i)!.min[2]], 1e-6)).toBe(true);
    });
    /* corpurile lipite de perete raman in camera */
    const wide = spreadRoom(kitchen as unknown as SceneViewRoom, 1);
    m.cabinets.forEach((_, i) => { const b = s.boxOf(i)!; expect(b.min[0]).toBeGreaterThan(wide.bounds.min[0] - 1); expect(b.min[2]).toBeGreaterThan(wide.bounds.min[2] - 1); });
    s.setPose(roomPose(1));
    m.cabinets.forEach((_, i) => expect(s.boxOf(i)!.min[1]).toBeGreaterThan(-1));
    s.setPose(roomPose(0));
    m.cabinets.forEach((_, i) => expect(s.boxOf(i)).toEqual(before[i]));
    s.dispose();
  });

  it('ce nu e in productie (lavoarul, un corp adaugat dupa calcul) pleaca din loc intreg, cu acelasi pas ca un corp', () => {
    const bath = [{ id: 'masca', tip: 'bai_masca_suspendata' }, { id: 'lavoar', tip: 'prod_lavoar' }, { id: 'coloana', tip: 'bai_coloana' }, { id: 'nou', tip: 'bai_masca' }], { model: all, rooms: [room] } = sampleUnits(bath, { camera: 'baie' });
    const m = fromProduction({ ...all, cabinets: all.cabinets.filter((c) => c.id !== 'nou') }, room, SAMPLE_VISUALS), s = scene(m), at = new Matrix4(), [ox, oz] = spreadOrigin(m);
    /* locul fiecarei placi din decor, in mm: placile unui rand cu decorul lor, cele ale randurilor fara corp in productie */
    const places = () => meshes(s).flatMap((x) => Array.from({ length: x.count }, (_, k) => { x.getMatrixAt(k, at); return new Vector3().setFromMatrixPosition(at).divideScalar(M); }));
    const before = places();
    s.setPose(roomPose(0.5));
    const moves = places().map((p, k) => ({ from: before[k], by: p.clone().sub(before[k]) }));
    for (const id of ['lavoar', 'nou']) {
      const i = room.items.findIndex((it) => it.cabinetId === id), panels = room.panels.filter((p) => p.item === i), box = joinBoxes(panels.map((p) => ({ min: [p.x - p.w / 2, p.y - p.h / 2, p.z - p.d / 2] as Vec3, max: [p.x + p.w / 2, p.y + p.h / 2, p.z + p.d / 2] as Vec3 })));
      const wanted = new Vector3(((box.min[0] + box.max[0]) / 2 - ox) * SPREAD, 0, ((box.min[2] + box.max[2]) / 2 - oz) * SPREAD);
      expect(wanted.length(), id).toBeGreaterThan(20);
      for (const p of panels) expect(moves.some(({ from, by }) => from.distanceTo(new Vector3(p.x, p.y, p.z)) < 0.1 && by.distanceTo(wanted) < 0.1), `${id} ${p.role}`).toBe(true);
    }
    s.dispose();
  });

  it('doar corpul ales: celelalte devin transparente si nu mai fac umbra; inapoi e ca inainte', () => {
    const m = made(kitchen), s = scene(m), counts = () => meshes(s).filter((x) => x.castShadow).map((x) => x.count), full = counts();
    s.setLook({ ...PLAIN_LOOK, selected: 1, isolate: true });
    const pale = meshes(s).filter((x) => !x.castShadow && x.visible), left = own(m, 1).length + m.context.filter((b) => b.cabinet === 1).length;
    expect(pale.length).toBe(1);
    expect(pale[0].count).toBe(m.boards.length + m.context.length - left);
    expect(counts().reduce((a, b) => a + b, 0)).toBe(left + m.fittings.filter((f) => f.cabinet === 1).length);
    s.setLook(PLAIN_LOOK);
    expect(counts()).toEqual(full);
    expect(meshes(s).filter((x) => !x.castShadow && x.visible).length).toBe(0);
    s.dispose();
  });

  it('corpul ales primeste conturul, cel de sub cursor o lumina; culoarea starii inlocuieste decorul', () => {
    const m = made(kitchen), s = scene(m), states = () => meshes(s).flatMap((x) => { const a = x.geometry.getAttribute('iLook'); return a ? Array.from({ length: x.count }, (_, k) => a.getW(k)) : []; });
    s.setLook({ ...PLAIN_LOOK, selected: 2, hovered: 3, tints: m.cabinets.map((_, i) => (i === 0 ? '#c0392b' : null)) });
    expect(states().filter((x) => x === 2).length).toBe(own(m, 2).length);
    expect(states().filter((x) => x === 1).length).toBe(own(m, 3).length);
    expect(meshes(s).flatMap((x) => { const a = x.geometry.getAttribute('iTint'); return a ? Array.from({ length: x.count }, (_, k) => a.getW(k)) : []; }).filter((x) => x > 0).length).toBe(own(m, 0).length);
    s.dispose();
  });

  it('corpul deschis: cutiile lui se ascund, iar locul lui e gata pentru corpul detaliat', () => {
    const m = made(kitchen), s = scene(m), i = m.cabinets.findIndex((c) => c.placement?.mirror), total = meshes(s).reduce((n, x) => n + x.count, 0);
    s.setPose({ apart: 1, open: 0 });
    s.setDetailed(i);
    expect(total - meshes(s).reduce((n, x) => n + x.count, 0)).toBe(own(m, i).length + m.fittings.filter((f) => f.cabinet === i).length);
    const seat = s.seat(i)!, p = m.cabinets[i].placement!, d = s.shiftOf(i);
    expect(near(seat.position, [(p.x + d[0]) * M, p.y * M, (p.z + d[2]) * M], 1e-9)).toBe(true);
    expect([seat.rotation, seat.mirror]).toEqual([(p.rot * Math.PI) / 180, true]);
    /* aceleasi placi, puse prin grupul lui: ca in camera */
    const g = new Matrix4().makeTranslation(...seat.position).multiply(new Matrix4().makeRotationY(seat.rotation)).multiply(new Matrix4().makeScale(-1, 1, 1));
    buildViewerModel(model, p ? m.cabinets[i].id : '')!.boards.forEach((b, k) => {
      const c = new Vector3(...b.box.min).add(new Vector3(...b.box.max)).multiplyScalar(M / 2).applyMatrix4(g), at = own(m, i)[k].at;
      expect(c.distanceTo(new Vector3((at[0] + d[0]) * M, at[1] * M, (at[2] + d[2]) * M))).toBeLessThan(1e-6);
    });
    s.setDetailed(null);
    expect(meshes(s).reduce((n, x) => n + x.count, 0)).toBe(total);
    s.dispose();
  });

  it('apasarea gaseste corpul din fata; numerele stau pe corpul lor si nu se calca', () => {
    const m = made(kitchen), s = scene(m), b = m.cabinets[1].box, mid: Vec3 = [(b.min[0] + b.max[0]) / 2, (b.min[1] + b.max[1]) / 2, b.max[2]];
    expect(s.pick({ o: [mid[0], mid[1], mid[2] + 2000], d: [0, 0, -1] })).toBe(1);
    expect(s.pick({ o: [mid[0], 9000, 9000], d: [0, 0, 1] })).toBeNull();
    const camera = new PerspectiveCamera(35, 1.6, 0.05, 80);
    camera.position.set(6, 3.2, 6.5); camera.lookAt(1.5, 1, 1.2); camera.updateMatrixWorld();
    const labels = placeRoomLabels(s, camera, { width: 1200, height: 750 }, { w: 28, h: 28, max: 40, first: null });
    expect(labels.length).toBeGreaterThan(8);
    labels.forEach((l, i) => labels.forEach((o, j) => { if (j > i) expect(Math.abs(l.x - o.x) >= 28 || Math.abs(l.y - o.y) >= 28).toBe(true); }));
    expect(placeRoomLabels(s, camera, { width: 390, height: 400 }, { w: 28, h: 28, max: 3, first: 5 }).length).toBeLessThanOrEqual(3);
    s.dispose();
  });

  it('rostul dintre usa coloanei de frigider si frontul de sub ea se vede, si la client, si in Productie', () => {
    for (const m of [made(kitchen), offer(0)]) {
      const fronts = m.boards.filter((b) => b.front), door = fronts.filter((b) => { const box = boardBox(b); return box.min[1] > 1800 && box.max[1] < 2300 && fronts.some((o) => { const q = boardBox(o); return o !== b && Math.abs(q.max[1] - box.min[1]) <= 4 && Math.abs(q.min[0] - box.min[0]) < 4 && Math.abs(q.min[2] - box.min[2]) <= 10; }); });
      expect(door.length).toBe(1);
      expect(Math.max(...door[0].gap, ...door[0].seam)).toBeGreaterThan(0);
    }
  });

  it('dormitorul: exemplarele aceluiasi corp se numara; nimic nu ramane in memorie dupa inchidere', () => {
    const m = made(bedroom), s = scene(m), twice = s.labels().filter((l) => l.copies === 2);
    expect(twice.length).toBe(2);
    s.setLook({ ...PLAIN_LOOK, selected: 0, isolate: true });
    const gone = new Set<unknown>(), all = meshes(s), kept = new Set<InstancedMesh | InstancedMesh['geometry'] | Material>(all.flatMap((x) => [x, x.geometry, x.material as Material]));
    for (const x of kept) (x as Material).addEventListener('dispose', () => gone.add(x));
    s.dispose();
    expect(gone.size).toBe(kept.size);
  });
});
