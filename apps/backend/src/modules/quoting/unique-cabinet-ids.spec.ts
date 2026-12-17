import { uniqueCabinetIds } from '@marketplace/shared';
import { priceOfferV2 } from '@marketplace/pricing';
import { GOLDEN_TODAY, cabinetFrom, goldenCatalog } from '../../test/quoting-fixtures';

// OR-4 c1 runda 3 (R3-5, dedupe-drops-cornice-led-membership): serverul face id-urile de corp unice la fiecare citire a
// ciornei salvate (GET, calculul ciornei salvate, inghetarea, exportul). Redenumirea nu are voie sa schimbe pretul:
// cornisa si banda LED acopera doar corpurile din listele camerei (cornisaMembri / ledMembri), dupa id. Motorul real,
// catalogul de aur anonimizat.

function priced(draft: unknown) {
  const catalog = goldenCatalog();
  return JSON.parse(JSON.stringify(priceOfferV2(draft as never, catalog as never, { today: GOLDEN_TODAY }))) as {
    final: number;
    produse: number;
    mat: number;
    fer: number;
    man: number;
    avertizari: string[];
  };
}

function kitchen(membri: string[]) {
  const catalog = goldenCatalog();
  const susp = (id: string, latime: number, i: number) => ({ ...cabinetFrom('buc_suspendat', { latime }, catalog, i), id, cameraId: 'K' });
  return {
    camere: [{ id: 'K', tip: 'bucatarie', nume: 'Bucatarie', optiuni: { cornisa: true, cornisaMembri: membri, bandouLed: true, ledMembri: membri } }],
    // doua suspendate cu acelasi id (client API / import vechi) si unul in afara listelor
    corpuri: [susp('k1', 600, 0), susp('k1', 800, 1), susp('k3', 500, 2)],
    extra: [],
    ajustari: {},
  };
}

describe('uniqueCabinetIds pastreaza pretul (runda 3, R3-5)', () => {
  it('ciorna cu id-uri duplicate in listele de cornisa si LED: acelasi pret inainte si dupa redenumire', () => {
    const raw = kitchen(['k1']);
    const deduped = uniqueCabinetIds(raw as never) as unknown as typeof raw;
    expect(deduped.corpuri.map((c) => c.id)).toEqual(['k1', 'k1~2', 'k3']);
    const a = priced(raw);
    const b = priced(deduped);
    expect(b.final).toBe(a.final);
    expect(b.produse).toBe(a.produse);
    expect([b.mat, b.fer, b.man]).toEqual([a.mat, a.fer, a.man]);
    expect(b.avertizari).toEqual(a.avertizari);
  });

  it('controlul: testul vede lipsa corpului din lista (fara el, pretul cornisei / LED-ului scade)', () => {
    const full = priced(kitchen(['k1']));
    const one = priced(kitchen(['k3']));
    expect(one.final).not.toBe(full.final);
  });
});
