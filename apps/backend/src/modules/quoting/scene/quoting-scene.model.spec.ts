import { priceOfferV2, sampleKitchenL, sceneVisuals } from '@marketplace/pricing';
import { GOLDEN_TODAY, goldenCatalog } from '../../../test/quoting-fixtures';
import { SEND_IMAGE_SOURCES, sourceOf, view3dSource } from '../send/quoting-send.images';
import { cabinetDisplayName, clientSceneDto, sceneOf, snapshotVisuals, withFrozenPlacements } from './quoting-scene.model';
import { studioRoomPlan, type StudioOpening } from '@marketplace/shared';
import { axonometricSvg, drawOrder, viewDirection } from './quoting-scene.svg';

// OR-7a — scena 3D a versiunii pe server: lista alba catre client, locurile inghetate, cadrul 3D trimis (D-OR-9).
// Catalogul anonimizat (D-OR-5), date inventate; santinelele: un telefon in numele corpului, preturile si id-urile de catalog.

type AnyRec = Record<string, unknown>;
const CANARY_PHONE = '0722 123 456';
const CANARY_EMAIL = 'firma@canary.example.test';

function priced(mutate?: (d: { camere: AnyRec[]; corpuri: AnyRec[] }) => void) {
  const draft = sampleKitchenL();
  draft.corpuri[1] = { ...draft.corpuri[1], nume: `Chiuvetă ${CANARY_PHONE}` };
  // revizie OR-7a: si numele camerei (titlul cadrului 3D, numele fisierului) trece prin masca de contacte
  draft.camere[0] = { ...draft.camere[0], nume: `Bucătărie ${CANARY_PHONE} ${CANARY_EMAIL}` };
  mutate?.(draft);
  const catalog = goldenCatalog();
  const result = priceOfferV2(draft as never, catalog as never, { today: GOLDEN_TODAY }) as unknown as AnyRec;
  return { draft, result, catalog };
}

describe('OR-7a — scena clientului (lista alba)', () => {
  const { draft, result } = priced();
  const ids = new Set<string>();
  for (const row of result.rezultate as AnyRec[]) for (const p of ((row.r as AnyRec).panouri as AnyRec[])) if (p.materialId) ids.add(String(p.materialId));
  const visuals = sceneVisuals([...ids].map((id, i) => ({ id, group: i % 2 ? 'MDF_FINISHED' : 'SHEET', colorHex: i % 2 ? '#334455' : '#f0ece4', gloss: 'SATIN', grain: 'LENGTH' })));
  const dto = clientSceneDto(sceneOf(draft, result), visuals);
  const json = JSON.stringify(dto);

  it('o camera cu peretii, corpurile numerotate si piesele', () => {
    expect(dto.rooms).toHaveLength(1);
    expect(dto.rooms[0].walls).toHaveLength(2);
    expect(dto.rooms[0].items.length).toBe((result.rezultate as AnyRec[]).length);
    expect(dto.rooms[0].panels.length).toBeGreaterThan(100);
    expect(dto.materials.some((m) => m.fromCatalog && m.color === '#334455' && m.gloss === 'SATIN' && m.grain)).toBe(true);
  });

  it('fara preturi, costuri, id-uri de catalog, surse si date de contact (santinele)', () => {
    for (const key of ['cost', 'pret', 'vanzare', 'price', 'materialId', 'sursa', 'pozitie', 'nota', 'cheie', 'lot', 'costuri', 'manopera']) {
      expect([key, json.includes(`"${key}"`)]).toEqual([key, false]);
    }
    for (const id of ids) expect([id, json.includes(id)]).toEqual([id, false]);
    expect(json).not.toContain('0722');
    expect(json).not.toContain('room:bucatarie-demo');
    // doar cheile listei albe
    expect(Object.keys(dto).sort()).toEqual(['materials', 'rooms']);
    expect(Object.keys(dto.rooms[0]).sort()).toEqual(['approximate', 'bounds', 'items', 'name', 'panels', 'walls']);
    // corpul: numarul, numele, marimea din oferta (coltul are doua latimi, deci lipseste) si semnul celui prins pe perete
    const rows = result.rezultate as { r: { forma: string; W: number; H: number; D: number; suspendat: boolean } }[];
    expect(dto.rooms[0].items.map(({ size, hung, ...it }) => [Object.keys(it).sort(), size, hung])).toEqual(rows.map(({ r }) => [['name', 'nr'], r.forma === 'colt' ? undefined : [r.W, r.H, r.D], r.suspendat ? true : undefined]));
    expect(Object.keys(dto.rooms[0].panels[0]).sort()).toEqual(['b', 'f', 'i', 'm']);
    expect(Object.keys(dto.materials[0]).sort()).toEqual(['color', 'fromCatalog', 'gloss', 'grain', 'kind']);
  });

  it('versiunea veche fara aspect in fotografie: culori neutre, nu culoarea de azi a catalogului', () => {
    const old = clientSceneDto(sceneOf(draft, result), snapshotVisuals({}));
    expect(old.materials.every((m) => !m.fromCatalog)).toBe(true);
    const bad = snapshotVisuals({ visuals: { x: { color: 'javascript:alert(1)', gloss: 'NOPE', kind: 'EVIL', grain: 'yes' } } });
    expect(bad.x).toEqual({ color: null, gloss: null, grain: false, kind: 'PAL' });
  });
});

/* camera desenata de client in Studio: patru pereti, goluri, culori (studio-to-quoting) */
const OPENINGS: StudioOpening[] = [{ id: 'usa', wall: 'N', kind: 'DOOR', offset: 1.6 }, { id: 'geam', wall: 'E', kind: 'WINDOW_WIDE', offset: 0 }, { id: 'priza', wall: 'W', kind: 'OUTLET', offset: 1 }];
const clientRoom = (rot: 0 | 180 = 0) => priced((d) => {
  d.camere[0] = { ...d.camere[0], ...studioRoomPlan({ widthM: 6, depthM: 4, wallHeightM: 2.7, wallColor: 'SALVIE', floorColor: 'NUC' }, OPENINGS) };
  d.corpuri = d.corpuri.slice(0, 2).map((c, i) => ({ ...c, amplasare: [{ x: 1000 + i * 1500, y: 0, z: rot ? 3700 : 300, rot }] }));
});

describe('camera desenata de client (Studio 3D): golurile si culorile', () => {
  it('ajung la client in lista alba, fara id-uri; peretele golului = indexul lui din lista', () => {
    const { draft, result } = clientRoom();
    const [room] = clientSceneDto(sceneOf(draft, result), {}).rooms;
    expect(Object.keys(room).sort()).toEqual(['approximate', 'bounds', 'colors', 'items', 'name', 'openings', 'panels', 'walls']);
    expect(room.colors).toEqual({ wall: '#b3c0af', floor: '#8a6544' });
    expect(room.openings).toEqual([
      { w: 0, kind: 'DOOR', offset: 4150, width: 900, height: 2050, sill: 0 },
      { w: 1, kind: 'WINDOW_WIDE', offset: 1000, width: 2000, height: 1400, sill: 800 },
      { w: 3, kind: 'OUTLET', offset: 925, width: 150, height: 90, sill: 300 },
    ]);
    expect(room.walls.map((w) => Object.keys(w).sort())).toEqual(Array(4).fill(['height', 'x0', 'x1', 'z0', 'z1']));
    expect(JSON.stringify(room)).not.toMatch(/"(id|perete|fel|culori|goluri|pereti|cheie|sursa)"/);
  });

  it('versiunea inghetata le pastreaza, cu aceeasi scena', () => {
    const { draft, result } = clientRoom();
    draft.corpuri[1] = { ...draft.corpuri[1], amplasare: undefined };
    const frozen = withFrozenPlacements(draft, result) as { camere: AnyRec[]; corpuri: AnyRec[] };
    expect([frozen.camere[0].goluri, frozen.camere[0].culori, frozen.camere[0].pereti]).toEqual([draft.camere[0].goluri, draft.camere[0].culori, draft.camere[0].pereti]);
    expect(frozen.corpuri.every((c) => Array.isArray(c.amplasare))).toBe(true);
    const was = sceneOf(draft, result)[0], now = sceneOf(frozen, result)[0];
    expect([now.openings, now.colors, now.panels, now.walls]).toEqual([was.openings, was.colors, was.panels, expect.arrayContaining(was.walls)]);
  });

  it('cadrul trimis: peretii vazuti din spate lipsesc, golurile sunt desenate, iar privirea vine din partea fetelor', () => {
    const { draft, result } = clientRoom();
    const room = sceneOf(draft, result)[0];
    const { svg } = axonometricSvg(room, {}, { widthPx: 800 });
    // podeaua + doi pereti in culorile clientului; usa e pe peretele vazut, fereastra e pe cel vazut din spate
    expect((svg.match(/fill="#8a6544"/g) ?? []).length).toBe(2);   // podeaua NUC + foaia usii (acelasi ton)
    expect(svg).toContain('fill="#b3c0af"');
    expect(svg).not.toContain('fill="#cfe0e6"');
    expect(svg).toContain('fill="#fbfaf7"');                          // priza de pe peretele din stanga
    expect(viewDirection(room)[2]).toBeLessThan(0);
    // corpurile de pe peretele din fata se privesc din spatele camerei, deci li se vad fronturile
    const turned = clientRoom(180);
    expect(viewDirection(sceneOf(turned.draft, turned.result)[0])[2]).toBeGreaterThan(0);
    expect(axonometricSvg(room, {}, { widthPx: 800 }).svg).toBe(svg);
  });
});

describe('ordinea de desen a cadrului trimis', () => {
  it('nimic din spate nu se deseneaza peste ce e in fata, la corpurile din toate rotatiile', () => {
    const kitchen = priced();
    const rooms = [...sceneOf(kitchen.draft, kitchen.result), ...[0, 180].map((rot) => { const c = clientRoom(rot as 0 | 180); return sceneOf(c.draft, c.result)[0]; })];
    for (const room of rooms) {
      const v = viewDirection(room);
      const place = new Map(drawOrder(room.panels, v).map((panel, i) => [panel, i]));
      expect(place.size).toBe(room.panels.length);
      const axes = [['x', 'w', 0], ['y', 'h', 1], ['z', 'd', 2]] as const;
      const wrong: string[] = [];
      // se acopera pe desen (dreptunghiurile proiectiei): doar atunci conteaza ordinea
      const flat = Math.hypot(v[0], v[2]), R = [-v[2] / flat, 0, v[0] / flat], U = [-v[1] * R[2], R[2] * v[0] - R[0] * v[2], v[1] * R[0]];
      const covers = (a: (typeof room.panels)[number], b: (typeof room.panels)[number]) => [R, U].every((s) =>
        Math.abs((a.x - b.x) * s[0] + (a.y - b.y) * s[1] + (a.z - b.z) * s[2]) < ((a.w + b.w) * Math.abs(s[0]) + (a.h + b.h) * Math.abs(s[1]) + (a.d + b.d) * Math.abs(s[2])) / 2 - 1);
      room.panels.forEach((a, i) => room.panels.forEach((b, j) => {
        // a e clar in spatele lui b: despartite pe o axa, cu a dincolo, si nicio alta axa care le desparte
        const gaps = axes.map(([c, s, k]) => ({ apart: Math.abs(a[c] - b[c]) - (a[s] + b[s]) / 2 >= -0.5, far: (a[c] - b[c]) * v[k] }));
        const apart = gaps.filter((g) => g.apart);
        if (i !== j && apart.length === 1 && apart[0].far > 0 && covers(a, b) && place.get(i)! > place.get(j)!) wrong.push(`${a.role} peste ${b.role}`);
      }));
      expect(wrong).toEqual([]);
    }
  });
});

describe('oglinda in cadrul trimis', () => {
  it('nu lasa sa se vada corpul prin ea; sticla da', () => {
    const { draft, result } = clientRoom();
    const room = sceneOf(draft, result)[0], door = room.panels.findIndex((p) => p.role === 'DOOR');
    expect(door).toBeGreaterThanOrEqual(0);
    const drawn = (mirrorGlass: boolean) => axonometricSvg({ ...room, panels: room.panels.map((p, i) => (i === door ? { ...p, mat: 'sticla' as never, materialId: null, ...(mirrorGlass ? { mirrorGlass: true } : {}) } : p)) }, {}, { widthPx: 800 }).svg.split('fill-opacity').length - 1;
    const plain = axonometricSvg(room, {}, { widthPx: 800 }).svg.split('fill-opacity').length - 1;
    expect(drawn(true)).toBe(plain);
    expect(drawn(false)).toBeGreaterThan(plain);
  });
});

describe('cadrul trimis la proiectele mari', () => {
  it('zeci de mii de placi se deseneaza in cateva secunde, nu in minute (desenul se face in procesul serverului)', () => {
    const { draft, result } = clientRoom();
    const room = sceneOf(draft, result)[0];
    const copies = Math.ceil(30_000 / room.panels.length);
    const panels = Array.from({ length: copies }, (_, i) => room.panels.map((p) => ({ ...p, item: p.item + i * room.items.length, x: p.x + i * 700 }))).flat();
    const items = Array.from({ length: copies }, () => room.items).flat();
    const started = Date.now();
    const { svg } = axonometricSvg({ ...room, panels, items }, {}, { widthPx: 800 });
    const took = Date.now() - started;
    expect(panels.length).toBeGreaterThanOrEqual(30_000);
    expect(svg.length).toBeGreaterThan(100_000);
    expect(took).toBeLessThan(6_000);
  });
});

describe('OR-7a — inghetarea scrie locurile in datele versiunii', () => {
  it('amplasare pe fiecare corp, peretii pe camera; aceeasi scena din datele inghetate; ciorna nu se schimba', () => {
    const { draft, result } = priced((d) => {
      d.corpuri = d.corpuri.map((c) => ({ ...c, sursa: undefined }));   // fara pozitii: asezarea automata
    });
    const before = JSON.stringify(draft);
    const frozen = withFrozenPlacements(draft, result);
    expect(JSON.stringify(draft)).toBe(before);
    expect((frozen.corpuri as AnyRec[]).every((c) => Array.isArray(c.amplasare) && (c.amplasare as unknown[]).length === 1)).toBe(true);
    expect(((frozen.camere as AnyRec[])[0].pereti as unknown[]).length).toBe(1);
    expect(sceneOf(frozen, result)[0].panels).toEqual(sceneOf(draft, result)[0].panels);
  });

  it('un loc deja scris (planificator) nu se suprascrie', () => {
    const { draft, result } = priced((d) => {
      d.corpuri[0] = { ...d.corpuri[0], amplasare: [{ x: 5000, y: 0, z: 2000, rot: 180 }] };
    });
    const frozen = withFrozenPlacements(draft, result);
    expect((frozen.corpuri as AnyRec[])[0].amplasare).toEqual([{ x: 5000, y: 0, z: 2000, rot: 180 }]);
  });

  it('numele corpului pe desene: mascat de contacte, altfel numele tipului', () => {
    expect(cabinetDisplayName({ nume: `Corp ${CANARY_PHONE}`, tip: 'buc_baza' })).not.toContain('0722');
    expect(cabinetDisplayName({ tip: 'buc_baza' })).toBe('Corp bază cu uși');
  });
});

describe('OR-7a — cadrul 3D trimis cu oferta (sursa view_3d)', () => {
  const { draft, result } = priced();
  const src = { draft: draft as never, result, snapshot: { visuals: {} } };

  it('sursa e in lista, dupa desenele 2D; id-urile se recunosc', () => {
    expect(SEND_IMAGE_SOURCES.map((s) => s.kind)).toEqual(['front_2d', 'view_3d']);
    expect(sourceOf('view_3d:0')).toBe(view3dSource);
    const list = view3dSource.list(src);
    expect(list.map((x) => x.id)).toEqual(['view_3d:0']);
    expect(list[0].label).toContain('vedere 3D');
    expect(list[0].previewSvg).toMatch(/^<svg /);
    expect(list[0].label).toContain('Bucătărie');
    for (const x of [list[0].label, list[0].previewSvg ?? '']) {
      expect(x).not.toContain('0722');
      expect(x).not.toContain('canary');
    }
  });

  it('PNG prin randatorul documentelor; SVG fara contacte, fara preturi; id necunoscut = null', async () => {
    let svg = '';
    const renderer = { png: async (s: string, w: number, h: number) => { svg = s; expect(w).toBe(1600); expect(h).toBeGreaterThan(300); return Buffer.from('png'); } };
    const file = await view3dSource.render(src, 'view_3d:0', renderer);
    expect(file).toMatchObject({ mimeType: 'image/png', filename: expect.stringMatching(/^3d-.*\.png$/) });
    expect(svg).not.toContain('0722');
    expect(svg).not.toContain('canary');
    expect((file as { filename: string }).filename).not.toMatch(/0722|canary/);
    expect(svg).not.toMatch(/\blei\b|\bRON\b|\bEUR\b|cost/);
    expect(await view3dSource.render(src, 'view_3d:9', renderer)).toBeNull();
    expect(await view3dSource.render(src, 'view_3d:x', renderer)).toBeNull();
  });

  it('privirea vine din partea fara perete lateral; fetele din spate nu se deseneaza', () => {
    const room = sceneOf(draft, result)[0];
    expect(viewDirection(room)[0]).toBeLessThan(0);   // peretele B e in stanga → privim din dreapta
    const mirrored = { ...room, walls: room.walls.map((w) => (w.x0 === w.x1 ? { ...w, x0: 4000, x1: 4000 } : w)) };
    expect(viewDirection(mirrored)[0]).toBeGreaterThan(0);
    const { svg } = axonometricSvg(room, {}, { widthPx: 800 });
    const paths = (svg.match(/<path /g) ?? []).length;
    expect(paths).toBeLessThanOrEqual(1 + room.walls.length + room.panels.length * 3);
    expect(paths).toBeGreaterThan(room.panels.length);
  });
});
