import { describe, expect, it } from 'vitest';
import { normalizePieceConfig, studioDraftDataSchema, STUDIO_MAX_PIECES, type StudioDraftData, type StudioRoom } from '@marketplace/shared';
import { overlappingPlacements, useStudioStore } from '@/stores/studio-store';
import en from '../../messages/en.json';
import ro from '../../messages/ro.json';
import { roomChecks } from './room-checks';
import * as start from './sample-room';
import { FIRST_NAMES, hasSampleFurniture, isSampleRoom, sampleRoom, SAMPLE_ROOM_ID, sendsSampleFurniture, type StudioStartState } from './sample-room';

const inRo = () => sampleRoom(ro.Studio.sample.room, (kind) => ro.Studio.kinds[kind], 1000);
const fresh = (over: Partial<StudioStartState> = {}): StudioStartState => ({
  pieces: {}, scenes: [{ id: 'sc_1', name: 'Camera 1', room: { widthM: 4.2, depthM: 3.4, wallHeightM: 2.6, wallColor: 'VAR', floorColor: 'STEJAR:PARCHET' }, placements: [], openings: [] }],
  tutorialSeen: false, persistenceError: false, recovery: null, accountDraft: null, history: [], future: [], ...over,
});
const first = useStudioStore.getInitialState().scenes[0].room;
const canStartFurnished = (s: StudioStartState) => start.canStartFurnished(s, first);
const own = (drawing: StudioDraftData, over: Partial<StudioStartState> = {}) => fresh({ pieces: drawing.pieces, scenes: drawing.scenes, ...over });

describe('camera model', () => {
  it('trece de schema stricta a ciornelor, deci se poate salva si trimite ca orice camera', () => {
    const data = inRo();
    expect(studioDraftDataSchema.parse(data)).toEqual(data);
    expect(Object.keys(data.pieces).length).toBeLessThan(STUDIO_MAX_PIECES / 4);
    for (const p of Object.values(data.pieces)) expect(normalizePieceConfig(p.kind, p.config)).toEqual(p.config);
  });

  it('piesele nu se ating si camera nu are nimic de observat la verificari', () => {
    const { scenes: [scene], pieces } = inRo();
    expect([...overlappingPlacements(scene.placements, pieces)]).toEqual([]);
    expect(roomChecks(scene, pieces)).toEqual([]);
  });

  it('are numele in limba paginii', () => {
    const data = sampleRoom(en.Studio.sample.room, (kind) => en.Studio.kinds[kind]);
    expect([data.scenes[0].name, data.pieces['model-canapea'].name]).toEqual(['Living room', 'Sofa']);
    expect([inRo().scenes[0].name, inRo().pieces['model-canapea'].name]).toEqual(['Living', 'Canapea']);
    // nicio piesa nu are numele alteia
    const names = Object.values(inRo().pieces).map((p) => p.name);
    expect(new Set(names).size).toBe(names.length);
  });

  it('se recunoaste neatinsa in orice limba; dupa cea mai mica schimbare, nu', () => {
    expect(isSampleRoom(inRo())).toBe(true);
    expect(isSampleRoom(sampleRoom('x', () => 'y'))).toBe(true);
    const moved = inRo();
    moved.scenes[0].placements[4].x += 0.01;
    expect(isSampleRoom(moved)).toBe(false);
    const painted = inRo();
    painted.scenes[0].room.wallColor = 'CREM';
    expect(isSampleRoom(painted)).toBe(false);
  });
});

describe('mobila model, inainte de trimitere', () => {
  const untouched = (change?: (data: StudioDraftData) => void) => { const data = inRo(); change?.(data); return hasSampleFurniture(data.scenes[0], data.pieces); };

  it('se recunoaste orice ar fi in jurul ei: pereti, podea, marime, usi, nume, piese nefolosite, alta copie a camerei', () => {
    const around: [string, (d: StudioDraftData) => void][] = [
      ['alti pereti', (d) => { d.scenes[0].room.wallColor = 'CREM'; }],
      ['alta podea si pereti mai inalti', (d) => { Object.assign(d.scenes[0].room, { floorColor: 'NUC', wallHeightM: 2.8 }); }],
      ['camera mai mare', (d) => { d.scenes[0].room.widthM = 5; }],
      ['fara usi si ferestre', (d) => { d.scenes[0].openings = []; }],
      ['alt nume', (d) => { d.scenes[0].name = 'Sufragerie'; d.pieces['model-canapea'].name = 'Canapeaua'; }],
      ['o piesa facuta, dar neasezata', (d) => { d.pieces.noua = { ...d.pieces['model-tv'], id: 'noua' }; }],
      ['o copie a camerei, cu alte id-uri si alta ordine', (d) => { d.scenes[0] = { ...d.scenes[0], id: 'sc_copie', placements: d.scenes[0].placements.map((p, i) => ({ ...p, id: `pl_${i}` })).reverse() }; }],
      ['dupa salvare si recitire', (d) => { Object.assign(d, studioDraftDataSchema.parse(JSON.parse(JSON.stringify(d)))); }],
    ];
    expect(untouched()).toBe(true);
    for (const [what, change] of around) expect([what, untouched(change)]).toEqual([what, true]);
  });

  it('impinsa de peretii adusi mai aproape e tot cea model, la orice marime in care incape, si dupa ce camera creste la loc', () => {
    const studio = () => useStudioStore.getState();
    // camera model trecuta prin marimile acestea, cu regulile Studioului; null = mobila nu mai incape, iar marimea e refuzata
    const after = (...sizes: Partial<StudioRoom>[]) => {
      const { pieces, scenes, activeSceneId } = inRo();
      useStudioStore.setState({ pieces, scenes, activeSceneId, house: undefined });
      return sizes.every((size) => studio().setRoom(size)) ? hasSampleFurniture(studio().scenes[0], studio().pieces) : null;
    };
    // centimetru cu centimetru, cat mai incape mobila: la ce marimi nu mai e recunoscuta
    const missed = (fromCm: number, sizes: (metres: number) => Partial<StudioRoom>[]) => {
      const no: number[] = [];
      let tried = 0;
      for (let cm = fromCm; cm > 0; cm--) {
        const same = after(...sizes(cm / 100));
        if (same === null) break;
        tried++;
        if (!same) no.push(cm);
      }
      expect(tried).toBeGreaterThan(50);
      return no;
    };
    expect(missed(419, (widthM) => [{ widthM }])).toEqual([]);
    expect(missed(379, (depthM) => [{ depthM }])).toEqual([]);
    expect(missed(379, (depthM) => [{ depthM }, { depthM: 3.8 }])).toEqual([]);
    expect(missed(379, (depthM) => [{ depthM }, { depthM: 5 }])).toEqual([]);
  });

  it('orice schimbare la mobila o face a omului', () => {
    const changes: [string, (d: StudioDraftData) => void][] = [
      ['mutata un centimetru', (d) => { d.scenes[0].placements[4].x += 0.01; }],
      // mai multe piese mutate de mana, pe rand, nu ajung toate la aceeasi linie, ca impinse de un perete
      ['toate cele de la perete, trase un centimetru', (d) => { for (const p of d.scenes[0].placements.slice(0, 4)) p.z += 0.01; }],
      ['canapeaua si fotoliul, mai aproape de mijloc', (d) => { d.scenes[0].placements[4].x += 0.22; d.scenes[0].placements[8].x -= 0.01; }],
      ['rotita', (d) => { d.scenes[0].placements[7].rotation = 90; }],
      ['una mai putin', (d) => { d.scenes[0].placements.pop(); }],
      ['una de doua ori', (d) => { d.scenes[0].placements.push({ ...d.scenes[0].placements[7], id: 'inca', x: -1.6, z: 1.6 }); }],
      ['alta culoare', (d) => { d.pieces['model-tv'].config = { ...d.pieces['model-tv'].config, finish: 'STEJAR' }; }],
      ['camera goala', (d) => { d.scenes[0].placements = []; }],
    ];
    for (const [what, change] of changes) expect([what, untouched(change)]).toEqual([what, false]);
  });

  it('se intreaba doar pentru ce pleaca: camera deschisa sau, cu planul casei, toate camerele', () => {
    const data = inRo(), [living] = data.scenes, two = { ...data, scenes: [living, { ...living, id: 'hol', placements: [] }] };
    expect(sendsSampleFurniture(two)).toBe(true);
    expect(sendsSampleFurniture({ ...two, activeSceneId: 'hol' })).toBe(false);
    expect(sendsSampleFurniture({ ...two, activeSceneId: 'hol', house: { version: 1, floors: [], roomTransforms: {}, connections: [] } })).toBe(true);
  });
});

describe('cand se pune camera model', () => {
  it('la prima vizita, si din nou cat timp omul nu a atins-o si nu a inchis cardul', () => {
    expect(fresh().scenes[0].room).toEqual(first);
    expect(canStartFurnished(fresh())).toBe(true);
    expect(canStartFurnished(own(inRo()))).toBe(true);
    // camera cu care porneste Studioul are numele ei in fiecare limba
    expect([ro, en].map((m) => m.Studio.sceneDefaultName.replace('{n}', '1'))).toEqual(FIRST_NAMES);
    for (const name of FIRST_NAMES) expect(canStartFurnished(fresh({ scenes: [{ ...fresh().scenes[0], name }] }))).toBe(true);
  });

  it('niciodata peste ceva al omului', () => {
    const drawing = inRo();
    drawing.scenes[0].id = 'sc_al_meu';
    const opening = fresh();
    opening.scenes[0].openings = [{ id: 'u', wall: 'N', kind: 'DOOR', offset: 0 }];
    const [empty] = fresh().scenes, room = (part: object) => fresh({ scenes: [{ ...empty, room: { ...empty.room, ...part } }] });
    const cases: [string, StudioStartState][] = [
      ['i-a schimbat marimea camerei goale', room({ widthM: 5 })],
      ['i-a schimbat culoarea', room({ wallColor: 'SALVIE' })],
      ['i-a schimbat podeaua', room({ floorColor: 'NUC' })],
      ['i-a dat un nume', fresh({ scenes: [{ ...empty, name: 'Dormitor' }] })],
      // starea din e2e/house-placement.spec.ts: doua camere goale, asezate intr-o casa
      ['are o casa cu doua camere goale', fresh({ scenes: [{ ...empty, id: 'study', name: 'Study' }, { ...empty, id: 'living', name: 'Living room' }], house: { version: 1 }, tutorialSeen: true })],
      ['a ales camera goala si a reincarcat pagina', fresh({ scenes: [{ ...empty, name: 'Camera 1' }], tutorialSeen: true, history: [] })],
      ['are piese asezate', own(drawing)],
      ['are piese doar in biblioteca', fresh({ pieces: drawing.pieces })],
      ['are doar o usa', opening],
      ['are doua camere', fresh({ scenes: [fresh().scenes[0], { ...fresh().scenes[0], id: 'sc_2' }] })],
      ['a ales camera goala', fresh({ tutorialSeen: true })],
      ['desenul de pe disc nu s-a putut citi', fresh({ persistenceError: true })],
      ['desenul de pe disc a fost reparat', fresh({ recovery: { report: {} } })],
      ['lucreaza la o ciorna din cont', fresh({ accountDraft: { id: 'c', name: 'Casa' } })],
      ['are planul casei', fresh({ house: {} })],
      ['a facut deja ceva', fresh({ history: [{}] })],
    ];
    for (const [why, state] of cases) expect([why, canStartFurnished(state)]).toEqual([why, false]);
  });

  it('id-ul camerei model e fix, ca sa fie recunoscuta', () => expect(inRo().activeSceneId).toBe(SAMPLE_ROOM_ID));
});
