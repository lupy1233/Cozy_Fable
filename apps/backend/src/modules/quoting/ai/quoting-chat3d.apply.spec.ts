import { buildScene, planner3d, priceOfferV2, sampleKitchenL, sceneInputFromPriced, SAMPLE_KITCHEN_ROOM_ID, START_CONSTRUCTION, toRoom, type ConstructionRules } from '@marketplace/pricing';
import { chat3dOpSchema, quotingDraftSchema, type Chat3dOp, type QuotingDraft } from '@marketplace/shared';
import { GOLDEN_TODAY, goldenCatalog } from '../../../test/quoting-fixtures';
import { applyChat3dOps, rightSign, type ChatApplyDeps, type ChatScene } from './quoting-chat3d.apply';

/* OR-7c — operatiile chatului AI aplicate pe server prin functiile planificatorului (bucataria in L de proba, catalogul
   anonimizat D-OR-5, date inventate). O operatie invalida = nimic aplicat (ciorna identica) si motivul. */

type AnyRec = Record<string, unknown>;
const ROOM = SAMPLE_KITCHEN_ROOM_ID;
const catalog = goldenCatalog();

function sceneOf(draft: QuotingDraft): ChatScene {
  const result = priceOfferV2(draft as never, catalog as never, { today: GOLDEN_TODAY }) as unknown as AnyRec;
  const input = sceneInputFromPriced(draft, result, (c) => String(c.nume ?? ''));
  return { rooms: buildScene(input.rooms, input.cabinets), cabinets: input.cabinets };
}
const materials = new Map<string, string>([
  ...catalog.pal.map((m) => [m.id, 'SHEET'] as [string, string]),
  ...(catalog.blaturi ?? []).map((m) => [m.id, 'WORKTOP'] as [string, string]),
  ...((catalog as AnyRec).mdf as { id: string }[]).map((m) => [m.id, 'MDF_FINISHED'] as [string, string]),
]);
const deps = (over: Partial<ChatApplyDeps> = {}): ChatApplyDeps => ({
  scene: sceneOf,
  materials,
  typeIds: new Set(['buc_baza', 'buc_suspendat', 'buc_sertare', 'buc_coloana_frigider', 'dor_dulap']),
  activeRoomId: ROOM,
  ...over,
});
const validate = (d: QuotingDraft) => quotingDraftSchema.parse(d) as QuotingDraft;
/** o operatie completa (toate campurile, ca in raspunsul cu schema stricta) */
const op = (o: Partial<Chat3dOp> & { op: Chat3dOp['op'] }): Chat3dOp =>
  chat3dOpSchema.parse({
    corpId: '', bucata: 0, deplasareMm: 0, langaCorpId: '', latura: '', pereteId: '', distantaDeLaStangaMm: -1, tip: '', cameraId: '', nume: '',
    latimeMm: 0, inaltimeMm: 0, adancimeMm: 0, rol: '', materialId: '', coloane: [],
    ...o,
  });

/** ciorna planificata: locurile scrise de planificator (ca dupa prima deschidere a 3D-ului) */
function planned(): QuotingDraft {
  const d = validate(sampleKitchenL() as unknown as QuotingDraft);
  const st = planner3d.plannerState(sceneOf(d), d, ROOM)!;
  return validate(planner3d.commitSettle(d, st) as QuotingDraft);
}
const stateOf = (d: QuotingDraft) => planner3d.plannerState(sceneOf(d), d, ROOM)!;
const itemOf = (d: QuotingDraft, id: string) => stateOf(d).pr.items.find((i) => i.cabinetId === id && i.copy === 0)!;
const wallOf = (d: QuotingDraft, id: string) => {
  const st = stateOf(d);
  return planner3d.wallOfItem(st.pr, st.pr.items.find((i) => i.cabinetId === id && i.copy === 0)!)!;
};
/** mijlocul corpului de-a lungul peretelui lui */
const centerAlong = (d: QuotingDraft, id: string, wallFrom = id) => {
  const it = itemOf(d, id);
  const w = wallOf(d, wallFrom);
  return w.axis === 'x' ? (it.box.minX + it.box.maxX) / 2 : (it.box.minZ + it.box.maxZ) / 2;
};
const ok = (r: Awaited<ReturnType<typeof applyChat3dOps>>) => {
  if (!r.ok) throw new Error(`refuzat: ${r.reason} (${r.op} #${r.index})`);
  return r;
};

describe('OR-7c — aplicarea operatiilor chatului AI', () => {
  const base = planned();
  const frozen = JSON.stringify(base);

  it('stanga / dreapta privind peretele = +X local al corpului (ca laturile din planificator), pe fiecare orientare', async () => {
    for (const rot of [0, 90, 180, 270] as const) {
      const { nx, nz } = planner3d.normalOf(rot);
      const axis: 'x' | 'z' = Math.abs(nz) > 0.5 ? 'x' : 'z';
      // independent: unde ajunge +X local al unui corp asezat cu rotatia peretelui
      const [x0, , z0] = toRoom({ x: 0, y: 0, z: 0, rot }, 0, 0, 0);
      const [x1, , z1] = toRoom({ x: 0, y: 0, z: 0, rot }, 100, 0, 0);
      const expected = Math.sign(axis === 'x' ? x1 - x0 : z1 - z0);
      const w = { id: 'w', axis, x0: 0, z0: 0, x1: axis === 'x' ? 1000 : 0, z1: axis === 'z' ? 1000 : 0, rot } as never;
      expect([rot, nx, nz, rightSign(w)]).toEqual([rot, nx, nz, expected]);
    }
  });

  it('MUTA cu deplasare: corpul de capat se muta pe peretele lui, nimic altceva', async () => {
    // b3 = ultimul corp de baza pe peretele B: spre capatul liber e loc
    const w = wallOf(base, 'k-b3');
    const before = centerAlong(base, 'k-b3');
    const free = rightSign(w) > 0 ? 1 : -1;
    const dir = (centerAlong(base, 'k-b3') - centerAlong(base, 'k-b2')) * free > 0 ? 100 : -100;
    const r = ok(await applyChat3dOps(base, [op({ op: 'MUTA', corpId: 'k-b3', deplasareMm: dir })], deps(), validate));
    expect(r.changed).toBe(true);
    expect(centerAlong(r.draft, 'k-b3') - before).toBeCloseTo(rightSign(w) * dir, 0);
    // ceilalti raman pe loc
    for (const id of ['k-a2', 'k-b1', 'k-b2']) expect([id, centerAlong(r.draft, id)]).toEqual([id, centerAlong(base, id)]);
    expect(JSON.stringify(base)).toBe(frozen);
  });

  it('MUTA coloana frigiderului: frontul prins de ea o urmeaza (ca in planificator)', async () => {
    const w = wallOf(base, 'k-a5');
    const away = Math.sign(centerAlong(base, 'k-a5') - centerAlong(base, 'k-a4')) * rightSign(w);
    const r = ok(await applyChat3dOps(base, [op({ op: 'MUTA', corpId: 'k-a5', deplasareMm: 150 * away })], deps(), validate));
    const moved = centerAlong(r.draft, 'k-a5') - centerAlong(base, 'k-a5');
    expect(Math.abs(moved)).toBeCloseTo(150, 0);
    expect(centerAlong(r.draft, 'k-a6', 'k-a5') - centerAlong(base, 'k-a6', 'k-a5')).toBeCloseTo(moved, 0);
  });

  it('MUTA spre un vecin lipit = suprapunere: refuz, ciorna primita neatinsa', async () => {
    const w = wallOf(base, 'k-b2');
    // spre b1 (vecinul de pe partea lui)
    const towardB1 = Math.sign(centerAlong(base, 'k-b1') - centerAlong(base, 'k-b2')) * rightSign(w);
    const r = await applyChat3dOps(base, [op({ op: 'MUTA', corpId: 'k-b2', deplasareMm: 200 * towardB1 })], deps(), validate);
    expect(r).toMatchObject({ ok: false, index: 0, op: 'MUTA', reason: 'OVERLAP', cabinetId: 'k-b2' });
    expect(JSON.stringify(base)).toBe(frozen);
  });

  it('MUTA langa un corp (STANGA / DREAPTA) pe alt perete: ca tragerea, cu laturile refacute', async () => {
    // b3 langa capatul liber al frigiderului de pe peretele A (a5 e ultimul pe A)
    const wA = wallOf(base, 'k-a5');
    const aEnd = centerAlong(base, 'k-a5');
    const side = aEnd > centerAlong(base, 'k-a4') === rightSign(wA) > 0 ? 'DREAPTA' : 'STANGA';
    const r = ok(await applyChat3dOps(base, [op({ op: 'MUTA', corpId: 'k-b3', langaCorpId: 'k-a5', latura: side })], deps(), validate));
    expect(wallOf(r.draft, 'k-b3').id).toBe(wA.id);
    expect(Math.abs(centerAlong(r.draft, 'k-b3') - aEnd)).toBeCloseTo(300 + 250, 0);
    // planificatorul nu lasa suprapuneri
    expect(planner3d.overlappingKeys(stateOf(r.draft).pr).size).toBe(0);
  });

  it('colțul ramane pe peretele lui, frontul masinii de vase nu se muta singur: refuz NOT_MOVABLE', async () => {
    expect(await applyChat3dOps(base, [op({ op: 'MUTA', corpId: 'k-a1', langaCorpId: 'k-b3', latura: 'DREAPTA' })], deps(), validate)).toMatchObject({ ok: false, reason: 'NOT_MOVABLE' });
    expect(await applyChat3dOps(base, [op({ op: 'MUTA', corpId: 'k-a3', deplasareMm: 100 })], deps(), validate)).toMatchObject({ ok: false, reason: 'NOT_MOVABLE' });
    // colțul impins in chiuveta: suprapunere
    expect((await applyChat3dOps(base, [op({ op: 'MUTA', corpId: 'k-a1', deplasareMm: 300 })], deps(), validate)).ok).toBe(false);
  });

  it('mesajul e atomic: a doua operatie invalida anuleaza si prima', async () => {
    const r = await applyChat3dOps(base, [op({ op: 'REDIMENSIONEAZA', corpId: 'k-b3', latimeMm: 450 }), op({ op: 'STERGE', corpId: 'nu-exista' })], deps(), validate);
    expect(r).toMatchObject({ ok: false, index: 1, op: 'STERGE', reason: 'CABINET_NOT_FOUND', cabinetId: 'nu-exista' });
    expect(JSON.stringify(base)).toBe(frozen);
  });

  it('ADAUGA: corpul nou intra in camera, pe perete, intr-un loc liber; tipul necunoscut e refuzat', async () => {
    const r = ok(await applyChat3dOps(base, [op({ op: 'ADAUGA', tip: 'buc_baza', latimeMm: 400, nume: 'Corp nou' })], deps(), validate));
    expect(r.draft.corpuri).toHaveLength(base.corpuri.length + 1);
    const nou = r.draft.corpuri.find((c) => !base.corpuri.some((b) => b.id === c.id)) as AnyRec;
    expect(nou).toMatchObject({ tip: 'buc_baza', latime: 400, cameraId: ROOM, nume: 'Corp nou' });
    expect(Array.isArray(nou.amplasare) && (nou.amplasare as unknown[]).length).toBe(1);
    expect(planner3d.overlappingKeys(stateOf(r.draft).pr).size).toBe(0);
    expect(r.applied).toEqual([{ op: 'ADAUGA', cabinetId: nou.id, label: 'Corp nou' }]);

    expect(await applyChat3dOps(base, [op({ op: 'ADAUGA', tip: 'tip_inventat' })], deps(), validate)).toMatchObject({ ok: false, reason: 'UNKNOWN_TYPE' });
    // dulapul nu intra in bucatarie (aceeasi regula ca lista: roomAccepts)
    expect(await applyChat3dOps(base, [op({ op: 'ADAUGA', tip: 'dor_dulap' })], deps(), validate)).toMatchObject({ ok: false, reason: 'ROOM_REJECTS_TYPE' });
    expect(await applyChat3dOps(base, [op({ op: 'ADAUGA', tip: 'buc_baza', cameraId: 'alta' })], deps(), validate)).toMatchObject({ ok: false, reason: 'ROOM_NOT_FOUND' });
  });

  it('ADAUGA: numele scris de AI trece prin masca de contacte', async () => {
    const r = ok(await applyChat3dOps(base, [op({ op: 'ADAUGA', tip: 'buc_baza', nume: 'Sună 0722 123 456' })], deps(), validate));
    const nou = r.draft.corpuri.find((c) => !base.corpuri.some((b) => b.id === c.id)) as AnyRec;
    expect(String(nou.nume)).not.toContain('0722');
  });

  it('STERGE: corpul iese, camera ramane planificata, fara suprapuneri', async () => {
    const r = ok(await applyChat3dOps(base, [op({ op: 'STERGE', corpId: 'k-b2' })], deps(), validate));
    expect(r.draft.corpuri.some((c) => c.id === 'k-b2')).toBe(false);
    expect(r.applied).toEqual([{ op: 'STERGE', cabinetId: 'k-b2', label: 'Corp bază cu uși' }]);
    expect(planner3d.overlappingKeys(stateOf(r.draft).pr).size).toBe(0);
  });

  it('REDIMENSIONEAZA (revizie): mai ingust pastreaza fata stanga si spatele pe perete — un singur gol, o singura umplere', async () => {
    const w = wallOf(base, 'k-b2');
    const leftOf = (d: QuotingDraft) => { const b = itemOf(d, 'k-b2').box; const [a, z] = w.axis === 'x' ? [b.minX, b.maxX] : [b.minZ, b.maxZ]; return rightSign(w) > 0 ? a : z; };
    const r = ok(await applyChat3dOps(base, [op({ op: 'REDIMENSIONEAZA', corpId: 'k-b2', latimeMm: 800 })], deps(), validate));
    expect(Math.abs(leftOf(r.draft) - leftOf(base))).toBeLessThan(1);
    expect(wallOf(r.draft, 'k-b2').id).toBe(w.id);
    expect(planner3d.sideSummary(stateOf(r.draft).pr).fillers - planner3d.sideSummary(stateOf(base).pr).fillers).toBeLessThanOrEqual(1);
  });

  it('REDIMENSIONEAZA (revizie): adancimea schimbata lasa spatele pe perete (corpul ramane pe peretele lui si se poate muta)', async () => {
    const w = wallOf(base, 'k-b2');
    const d0 = Number((base.corpuri.find((c) => c.id === 'k-b2') as AnyRec).adancime) || 560;
    for (const adancimeMm of [d0 + 40, d0 - 60]) {
      const r = ok(await applyChat3dOps(base, [op({ op: 'REDIMENSIONEAZA', corpId: 'k-b2', adancimeMm })], deps(), validate));
      const st = stateOf(r.draft);
      expect(planner3d.wallOfItem(st.pr, st.pr.items.find((i) => i.cabinetId === 'k-b2' && i.copy === 0)!)?.id).toBe(w.id);
    }
  });

  it('MUTA / ADAUGA doar cu pereteId (revizie): primul loc liber pe perete, chiar daca capatul stang e ocupat', async () => {
    const wB = wallOf(base, 'k-b2');
    const r = ok(await applyChat3dOps(base, [op({ op: 'ADAUGA', tip: 'buc_baza', pereteId: wB.id, latimeMm: 400 })], deps(), validate));
    const id = r.applied[0].cabinetId!;
    expect(wallOf(r.draft, id).id).toBe(wB.id);
    expect(planner3d.overlappingKeys(stateOf(r.draft).pr).size).toBe(0);
  });

  /** coloana k-a5 si frontul ei k-a6 (peretele A, axa x, rot 0): [fata corp − fata front, stanga front − stanga corp] */
  const gap = (st: planner3d.PlannerState) => {
    const col = st.pr.items.find((i) => i.cabinetId === 'k-a5')!.box, fr = st.pr.items.find((i) => i.cabinetId === 'k-a6')!.box;
    return col.maxZ - fr.maxZ + (fr.minX - col.minX) * 1000;
  };
  it('REDIMENSIONEAZA coloana frigiderului (revizia restransa): frontul prins se muta odata cu ea, fara suprapunere', async () => {
    const c0 = base.corpuri.find((c) => c.id === 'k-a5') as AnyRec;
    for (const patch of [{ latimeMm: Number(c0.latime) + 60 }, { adancimeMm: Number(c0.adancime) + 40 }, { latimeMm: Number(c0.latime) + 60, adancimeMm: Number(c0.adancime) - 20 }]) {
      const r = ok(await applyChat3dOps(base, [op({ op: 'REDIMENSIONEAZA', corpId: 'k-a5', ...patch })], deps(), validate));
      const st = stateOf(r.draft);
      expect(planner3d.overlappingKeys(st.pr).size).toBe(0);
      const front = st.pr.items.find((i) => i.cabinetId === 'k-a6')!;
      expect(front.host).toBe(planner3d.itemKey('k-a5', 0));
      // frontul ramane la aceeasi distanta de fata corpului si de fata lui stanga (nu ingropat in carcasa)
      expect(Math.abs(gap(st) - gap(stateOf(base)))).toBeLessThan(1);
    }
  });

  it('MUTA doar cu pereteId pe peretele vecin (revizia restransa): ajunge pe peretele cerut; peretele plin → dupa capatul lui liber', async () => {
    const wA = wallOf(base, 'k-a2'), wB = wallOf(base, 'k-b3');
    for (const [id, w] of [['k-a2', wB], ['k-b3', wA]] as const) {
      const r = ok(await applyChat3dOps(base, [op({ op: 'MUTA', corpId: id, pereteId: w.id })], deps(), validate));
      expect([id, wallOf(r.draft, id).id]).toEqual([id, w.id]);
      const b = itemOf(r.draft, id).box;
      const [a, z] = w.axis === 'x' ? [b.minX, b.maxX] : [b.minZ, b.maxZ];
      const [lo, hi] = w.axis === 'x' ? [Math.min(w.x0, w.x1), Math.max(w.x0, w.x1)] : [Math.min(w.z0, w.z1), Math.max(w.z0, w.z1)];
      // peretele e plin: dupa capatul liber (nu peste colt), lipit de ultimul corp
      expect(a).toBeGreaterThanOrEqual(lo - 1);
      expect(Math.abs(a - hi)).toBeLessThan(1);
      expect(z).toBeGreaterThan(hi);
      expect(planner3d.overlappingKeys(stateOf(r.draft).pr).size).toBe(0);
    }
  });

  it('REDIMENSIONEAZA: mai ingust trece; mai lat peste vecin = OVERLAP; fara schimbare = NOTHING_TO_CHANGE', async () => {
    const r = ok(await applyChat3dOps(base, [op({ op: 'REDIMENSIONEAZA', corpId: 'k-b2', latimeMm: 700 })], deps(), validate));
    expect(r.draft.corpuri.find((c) => c.id === 'k-b2')).toMatchObject({ latime: 700 });
    const wide = await applyChat3dOps(base, [op({ op: 'REDIMENSIONEAZA', corpId: 'k-b2', latimeMm: 1400 })], deps(), validate);
    expect(wide).toMatchObject({ ok: false, reason: 'OVERLAP', cabinetId: 'k-b2' });
    expect(await applyChat3dOps(base, [op({ op: 'REDIMENSIONEAZA', corpId: 'k-b2', latimeMm: 900 })], deps(), validate)).toMatchObject({ ok: false, reason: 'NOTHING_TO_CHANGE' });
    expect(await applyChat3dOps(base, [op({ op: 'REDIMENSIONEAZA', corpId: 'k-b2' })], deps(), validate)).toMatchObject({ ok: false, reason: 'BAD_DIMENSIONS' });
  });

  it('MATERIAL: grupa potrivita rolului; material necunoscut sau din alta grupa = refuz', async () => {
    const pal = catalog.pal[1].id;
    const blat = (catalog.blaturi ?? [])[0].id;
    const mdf = ((catalog as AnyRec).mdf as { id: string }[])[0].id;
    const r = ok(await applyChat3dOps(base, [op({ op: 'MATERIAL', corpId: 'k-b2', rol: 'FRONT', materialId: mdf }), op({ op: 'MATERIAL', rol: 'BLAT', materialId: blat })], deps(), validate));
    expect(r.draft.corpuri.find((c) => c.id === 'k-b2')).toMatchObject({ palFrontId: mdf });
    expect(r.draft.materiale).toMatchObject({ blatId: blat });
    expect(await applyChat3dOps(base, [op({ op: 'MATERIAL', corpId: 'k-b2', rol: 'BLAT', materialId: pal })], deps(), validate)).toMatchObject({ ok: false, reason: 'MATERIAL_WRONG_GROUP' });
    expect(await applyChat3dOps(base, [op({ op: 'MATERIAL', corpId: 'k-b2', rol: 'CORP', materialId: mdf })], deps(), validate)).toMatchObject({ ok: false, reason: 'MATERIAL_WRONG_GROUP' });
    expect(await applyChat3dOps(base, [op({ op: 'MATERIAL', corpId: 'k-b2', rol: 'CORP', materialId: 'pal_inventat' })], deps(), validate)).toMatchObject({ ok: false, reason: 'MATERIAL_NOT_FOUND' });
  });

  it('ZONE: coloanele cu compartimente pe un corp standard; zone invalide = refuz; fara coloane = zonele scoase', async () => {
    const cols = [
      { latimeMm: 0, compartimente: [{ fel: 'DRAWERS', umplere: '', numar: 3, inaltimeMm: 0, foi: 0 }] },
      { latimeMm: 0, compartimente: [{ fel: 'DOOR', umplere: 'SHELVES', numar: 2, inaltimeMm: 0, foi: 1 }] },
    ] as Chat3dOp['coloane'];
    const r = ok(await applyChat3dOps(base, [op({ op: 'ZONE', corpId: 'k-b2', coloane: cols })], deps(), validate));
    const zones = (r.draft.corpuri.find((c) => c.id === 'k-b2') as AnyRec).zones as AnyRec;
    expect((zones.columns as unknown[]).length).toBe(2);
    const off = ok(await applyChat3dOps(r.draft, [op({ op: 'ZONE', corpId: 'k-b2' })], deps(), validate));
    expect((off.draft.corpuri.find((c) => c.id === 'k-b2') as AnyRec).zones).toBeFalsy();
    // corpul de colt nu are forma standard
    expect(await applyChat3dOps(base, [op({ op: 'ZONE', corpId: 'k-a1', coloane: cols })], deps(), validate)).toMatchObject({ ok: false, reason: 'ZONES_NOT_ALLOWED' });
  });

  describe('regulile firmei (docs/23 §11)', () => {
    const own: ConstructionRules = {
      ...START_CONSTRUCTION,
      sizes: { ...START_CONSTRUCTION.sizes, baseH: 780, baseD: 540 },
      fronts: { ...START_CONSTRUCTION.fronts, oneDoorUpToMm: 450 },
      drawers: { ...START_CONSTRUCTION.drawers, box: 'METAL' },
    };
    type Made = { latime: number; inaltime: number; adancime: number; usi: number; optiuni: AnyRec };
    const cabinet = (d: QuotingDraft, id: string) => d.corpuri.find((c) => c.id === id) as unknown as Made;
    const added = async (o: Partial<Chat3dOp>, over: Partial<ChatApplyDeps>) => {
      const r = ok(await applyChat3dOps(base, [op({ op: 'ADAUGA', tip: 'buc_baza', ...o })], deps(over), validate));
      const c = r.draft.corpuri.find((x) => !base.corpuri.some((b) => b.id === x.id)) as unknown as Made;
      return [c.latime, c.inaltime, c.adancime, c.usi, c.optiuni.tipSertar];
    };

    it('ADAUGA: cotele nespuse, usile si laterala sertarului sunt ale firmei; cota ceruta ramane; fara regulile ei, ale tipului', async () => {
      expect(await added({}, { own })).toEqual([600, 780, 540, 2, 'tandembox']);
      expect(await added({ latimeMm: 400, inaltimeMm: 700 }, { own })).toEqual([400, 700, 540, 1, 'tandembox']);
      expect(await added({ latimeMm: 400, inaltimeMm: 700 }, { own: null })).toEqual([400, 700, 560, 2, 'bile']);
    });

    it('REDIMENSIONEAZA: usile urmeaza latimea dupa regula firmei; numarul ales de ea ramane', async () => {
      // k-b2: 900 mm cu 2 usi, chiar cat da regula de 450 mm
      const resize = async (from: QuotingDraft, over: Partial<ChatApplyDeps>) => cabinet(ok(await applyChat3dOps(from, [op({ op: 'REDIMENSIONEAZA', corpId: 'k-b2', latimeMm: 400 })], deps(over), validate)).draft, 'k-b2').usi;
      const three = { ...base, corpuri: base.corpuri.map((c) => (c.id === 'k-b2' ? { ...c, usi: 3 } : c)) };
      expect([await resize(base, { own }), await resize(base, {}), await resize(three, { own })]).toEqual([1, 2, 3]);
    });

    it('ZONE scoase: usile revin la cate pune firma pe latimea corpului', async () => {
      const cols = [{ latimeMm: 0, compartimente: [{ fel: 'DOOR', umplere: 'SHELVES', numar: 2, inaltimeMm: 0, foi: 1 }] }] as Chat3dOp['coloane'];
      const ops = [op({ op: 'ZONE', corpId: 'k-b3', coloane: cols }), op({ op: 'ZONE', corpId: 'k-b3' })];
      // k-b3: 500 mm; tipul are 2 usi din oficiu, regula de 600 mm da una
      const wide = { ...own, fronts: { ...own.fronts, oneDoorUpToMm: 600 } };
      const doors = async (over: Partial<ChatApplyDeps>) => cabinet(ok(await applyChat3dOps(base, ops, deps(over), validate)).draft, 'k-b3').usi;
      expect([await doors({ own }), await doors({ own: wide }), await doors({})]).toEqual([2, 1, 2]);
    });

    it('cum se face latura la vedere la un corp ramane pe el dupa orice operatie', async () => {
      const from = { ...base, corpuri: base.corpuri.map((c) => (c.id === 'k-b2' ? { ...c, optiuni: { ...(c.optiuni as AnyRec), lateralaVazutaSt: true, vazutaCa: 'laterala' } } : c)) };
      const cols = [{ latimeMm: 0, compartimente: [{ fel: 'DOOR', umplere: 'SHELVES', numar: 2, inaltimeMm: 0, foi: 2 }] }] as Chat3dOp['coloane'];
      const ops = [
        op({ op: 'REDIMENSIONEAZA', corpId: 'k-b2', latimeMm: 800 }), op({ op: 'MATERIAL', corpId: 'k-b2', rol: 'CORP', materialId: catalog.pal[2].id }),
        op({ op: 'ZONE', corpId: 'k-b2', coloane: cols }), op({ op: 'ZONE', corpId: 'k-b2' }),
      ];
      for (const over of [{ own }, {}]) expect(cabinet(ok(await applyChat3dOps(from, ops, deps(over), validate)).draft, 'k-b2').optiuni).toMatchObject({ lateralaVazutaSt: true, vazutaCa: 'laterala' });
    });
  });

  it('nicio operatie: nicio schimbare', async () => {
    expect(await applyChat3dOps(base, [], deps(), validate)).toMatchObject({ ok: true, changed: false, draft: base });
  });

  it('o ciorna pe care motorul o refuza la final: PRICING_FAILED, nimic aplicat', async () => {
    const flaky: ChatApplyDeps = deps({ scene: () => { throw new Error('motor'); } });
    const r = await applyChat3dOps(base, [op({ op: 'MATERIAL', corpId: 'k-b2', rol: 'CORP', materialId: catalog.pal[2].id })], flaky, validate);
    expect(r.ok === false && r.reason).toBe('PRICING_FAILED');
  });

  /* PR-1: scena vine din piscina de calcul (asincron); serverul de calcul ocupat nu e un refuz al ciornei */
  it('scena asincrona: acelasi rezultat ca scena sincrona', async () => {
    const msg = [op({ op: 'REDIMENSIONEAZA', corpId: 'k-b2', latimeMm: 800 }), op({ op: 'ADAUGA', tip: 'buc_baza', latimeMm: 400 })];
    const sync = await applyChat3dOps(base, msg, deps(), validate);
    const late = await applyChat3dOps(base, msg, deps({ scene: (d) => new Promise((res) => setImmediate(() => res(sceneOf(d)))) }), validate);
    // corpul adaugat primeste un id aleator: il aducem la acelasi nume inainte de comparatie
    const same = (r: unknown) => { const j = JSON.stringify(r); const ids = [...new Set(j.match(/"(?:id|cabinetId)":"([0-9a-f]{10})"/g) ?? [])].map((m) => m.slice(-12, -1)); return ids.reduce((acc, id, i) => acc.split(id).join('ID' + i), j); };
    expect(same(late)).toEqual(same(sync));
    expect(sync.ok).toBe(true);
  });

  it('piscina ocupata (isUnavailable) la scena de mijloc sau la final: eroarea iese din aplicare, nu e PRICING_FAILED', async () => {
    const busy = new Error('busy');
    let calls = 0;
    const midway = deps({ scene: (d) => (++calls > 1 ? Promise.reject(busy) : sceneOf(d)), isUnavailable: (e) => e === busy });
    await expect(applyChat3dOps(base, [op({ op: 'REDIMENSIONEAZA', corpId: 'k-b2', latimeMm: 800 })], midway, validate)).rejects.toBe(busy);
    const atEnd = deps({ scene: () => Promise.reject(busy), isUnavailable: (e) => e === busy });
    await expect(applyChat3dOps(base, [op({ op: 'MATERIAL', corpId: 'k-b2', rol: 'CORP', materialId: catalog.pal[2].id })], atEnd, validate)).rejects.toBe(busy);
    // fara isUnavailable, aceeasi eroare ramane un refuz (comportamentul de dinainte)
    const r = await applyChat3dOps(base, [op({ op: 'MATERIAL', corpId: 'k-b2', rol: 'CORP', materialId: catalog.pal[2].id })], deps({ scene: () => Promise.reject(busy) }), validate);
    expect(r.ok === false && r.reason).toBe('PRICING_FAILED');
  });
});
