import { priceOfferV2, sampleKitchenL, sceneVisuals } from '@marketplace/pricing';
import { GOLDEN_TODAY, goldenCatalog } from '../../../test/quoting-fixtures';
import { SEND_IMAGE_SOURCES, sourceOf, view3dSource } from '../send/quoting-send.images';
import { cabinetDisplayName, clientSceneDto, sceneOf, snapshotVisuals, withFrozenPlacements } from './quoting-scene.model';
import { axonometricSvg, viewDirection } from './quoting-scene.svg';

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
