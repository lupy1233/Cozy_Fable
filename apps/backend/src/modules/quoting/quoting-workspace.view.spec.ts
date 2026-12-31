import { layoutCabinet, priceCabinetV2, priceOfferV2, START_CONSTRUCTION } from '@marketplace/pricing';
import { GOLDEN_TODAY, applyVariant, cabinetFrom, goldenCatalog, goldenOffers } from '../../test/quoting-fixtures';
import { workspaceCabinetView, workspaceProjectView } from './quoting-workspace.view';

// OR-4 — vederea pe corp pentru cine nu are QUOTING_COSTS_VIEW: nicio cheie de cost, nicio suma de bani in avertizari,
// orele modelului A sub `workHours` (D-OR-18, „Vizibile, fara lei”) si nicio suma de manopera, iar desenul =
// layoutCabinet (aceleasi cifre ca pretul). Avertizarile de catalog repetate de motor pe fiecare corp (preturi vechi,
// curs EUR lipsa) nu stau pe randuri: preturile vechi vin din lista lor, cursul lipsa o data, la nivel de proiect.
// Cheile de cost ale testului OR-3 (quoting.integration.spec.ts) plus tot ce ar purta un pret, un tarif sau orele.
const COST_KEY =
  /^(cost.*|costuri|listPrice|priceOverride|variantPriceOverrides|price.*|pret.*|priceSnapshot|labour.*|tarif.*|val|valoare|vanzare.*|moneda|currency|mat|fer|man|materiale|feronerie|manopera|adaos.*|markup.*|sections|rates|ore|ore.*|hours|minute.*|furnizor|supplier.*)$/;
const costKeys = (x: unknown, at = '$', out: string[] = []): string[] => {
  if (Array.isArray(x)) x.forEach((v, i) => costKeys(v, `${at}[${i}]`, out));
  else if (x && typeof x === 'object')
    for (const [k, v] of Object.entries(x)) {
      if (COST_KEY.test(k)) out.push(`${at}.${k}`);
      costKeys(v, `${at}.${k}`, out);
    }
  return out;
};

function pricedGoldenOffers() {
  const g = goldenOffers();
  const out: { id: string; totals: Record<string, unknown>; catalog: ReturnType<typeof goldenCatalog> }[] = [];
  for (const c of g.cazuri) {
    const catalog = applyVariant(goldenCatalog(), g.variante[c.varianta]);
    const def = g.oferte[c.oferta];
    const corpuri = def.corpuri.map((k, i) => cabinetFrom(k.tip, k.supra ?? {}, catalog, i));
    const offer = { camere: def.camere, corpuri, extra: [], ajustari: g.ajustari[c.ajustari] ?? {} };
    out.push({ id: c.id, catalog, totals: JSON.parse(JSON.stringify(priceOfferV2(offer as never, catalog as never, { today: GOLDEN_TODAY }))) });
  }
  return out;
}

describe('vederea pe corp fara costuri (OR-4)', () => {
  const offers = pricedGoldenOffers();

  it('toate corpurile din setul de aur: nicio cheie de cost, de tarif sau de manopera (orele doar sub workHours)', () => {
    const leaks: string[] = [];
    let cabinets = 0;
    for (const o of offers) {
      const view = workspaceProjectView(o.totals);
      cabinets += view.cabinets.length;
      const keys = costKeys(view);
      if (keys.length) leaks.push(`${o.id}: ${keys.slice(0, 5).join(', ')}`);
    }
    expect(leaks).toEqual([]);
    expect(cabinets).toBeGreaterThan(100);
  });

  it('control: aceeasi cautare gaseste cheile de cost in rezultatul brut al motorului (testul de mai sus nu e gol)', () => {
    const raw = (offers[0].totals.rezultate as unknown[])[0];
    expect(costKeys(raw).length).toBeGreaterThan(5);
  });

  it('desenul e layoutCabinet pe acelasi corp, cu `mat` redenumit `kind`', () => {
    const o = offers[0];
    const row = (o.totals.rezultate as { corp: Record<string, unknown>; r: unknown; q: number }[])[0];
    const view = workspaceCabinetView(row as never)!;
    const ref = layoutCabinet(row.corp as never, o.catalog as never, { today: GOLDEN_TODAY });
    expect(view.layout!.panels.map((p) => [p.role, p.kind, p.x, p.y, p.z, p.w, p.h, p.d])).toEqual(ref.panels.map((p) => [p.role, p.mat, p.x, p.y, p.z, p.w, p.h, p.d]));
    // inaltimea = carcasa (campul „Inaltime”); soclul / picioarele separat, ca suma sa dea desenul intreg
    const r = row.r as { H: number };
    expect([view.layout!.width, view.layout!.height, view.layout!.depth]).toEqual([ref.width, r.H, ref.depth]);
    expect(view.layout!.height + view.layout!.base).toBe(ref.height);
  });

  it('docs/23 §11: inaltimea la care firma prinde corpurile suspendate ajunge si la cine nu vede costurile; fara regulile ei, cheia lipseste', () => {
    const o = offers[0];
    const row = (o.totals.rezultate as { corp: Record<string, unknown>; r: Record<string, unknown>; q: number }[])[0];
    expect(workspaceCabinetView(row as never)!.layout).not.toHaveProperty('mountMm');
    const own = priceCabinetV2(row.corp as never, o.catalog as never, { today: GOLDEN_TODAY, recipeSet: 'v2', rules: { construction: START_CONSTRUCTION } } as never) as unknown as { constructie: { montaj: number } };
    const view = workspaceCabinetView({ ...row, r: JSON.parse(JSON.stringify(own)) } as never)!;
    expect(view.layout!.mountMm).toBe(own.constructie.montaj);
    expect(costKeys(view)).toEqual([]);
  });

  it('OR-Z: corpul cu zone are zonele in desen (aceleasi ca layoutCabinet), fara chei de cost; cel fara zone are null', () => {
    const catalog = offers[0].catalog;
    const corp = { id: 'z1', tip: 'dulap', latime: 1800, inaltime: 2400, adancime: 600, usi: 0, polite: 0, zones: { columns: [{ cells: [{ type: 'DOOR', fill: 'HANGING' }] }, { cells: [{ type: 'DOOR', fill: 'SHELVES', count: 5 }] }, { cells: [{ type: 'DOOR', fill: 'SHELVES', count: 2 }, { type: 'DRAWERS', count: 4, heightMm: 720 }] }] } };
    const totals = JSON.parse(JSON.stringify(priceOfferV2({ camere: [], corpuri: [corp], extra: [], ajustari: {} } as never, catalog as never, { today: GOLDEN_TODAY })));
    const view = workspaceProjectView(totals);
    const v = view.cabinets[0];
    const ref = layoutCabinet(corp as never, catalog as never, { today: GOLDEN_TODAY });
    expect(v.layout!.zones!.columns.map((c) => [c.x0, c.x1, c.cells.map((z) => [z.y0, z.y1, z.type, z.fill, z.count])])).toEqual(
      ref.zones!.columns.map((c) => [c.x0, c.x1, c.cells.map((z) => [z.y0, z.y1, z.type, z.fill ?? null, z.count])]),
    );
    expect(v.layout!.zones!.columns[2].cells.map((z) => z.type)).toEqual(['DOOR', 'DRAWERS']);
    expect(costKeys(view)).toEqual([]);
    const fara = workspaceCabinetView(((offers[0].totals.rezultate as unknown[])[0]) as never)!;
    expect(fara.layout!.zones).toBeNull();
  });

  it('corpul cu soclu: inaltimea din desen e a carcasei, nu carcasa + soclu (drawing-height-label-includes-plinth)', () => {
    let seen = 0;
    for (const o of offers)
      for (const row of o.totals.rezultate as { corp: Record<string, unknown>; r: { H: number; yCarcasa?: number; suspendat?: boolean }; q: number }[]) {
        const v = workspaceCabinetView(row as never)!;
        if (!v.layout || row.r.suspendat || !(Number(row.r.yCarcasa) > 0)) continue;
        seen++;
        expect([v.cabinetId, v.layout.height, v.layout.base]).toEqual([v.cabinetId, row.r.H, row.r.yCarcasa]);
      }
    expect(seen).toBeGreaterThan(10);
  });

  it('D-OR-18: orele pe corp (modelul A) si pe proiect, egale cu ale motorului; nicio valoare in lei', () => {
    const o = offers[0];
    const t = o.totals as { ore: number; rezultate: { corp: { id: string }; r: { ore: number } }[] };
    const v = workspaceProjectView(o.totals);
    expect(v.cabinets.map((c) => c.workHours)).toEqual(t.rezultate.map((x) => Math.round(x.r.ore * 100) / 100));
    expect(v.workHours).toBe(Math.round(t.ore * 100) / 100);
    expect(v.workHours).toBeGreaterThan(0);
    expect(Object.keys(v.cabinets[0]).sort()).toEqual(['cabinetId', 'carcass', 'contents', 'front', 'layout', 'quantity', 'toComplete', 'warnings', 'workHours', 'zone']);   // OR-P: toComplete
  });

  it('zona = zona motorului (superior → sus, tip mai inalt de 1500 mm → coloane); panourile separat', () => {
    const zones = new Set<string>();
    for (const o of offers)
      for (const row of o.totals.rezultate as { r: { zona: string; forma?: string } }[]) {
        const v = workspaceCabinetView(row as never)!;
        zones.add(v.zone);
        const want = row.r.forma === 'front' || row.r.forma === 'panou' ? 'panel' : row.r.zona === 'frontUpper' ? 'wall' : row.r.zona === 'frontTall' ? 'tall' : 'base';
        expect([v.cabinetId, v.zone]).toEqual([v.cabinetId, want]);
      }
    expect([...zones].sort()).toEqual(expect.arrayContaining(['base', 'tall', 'wall']));
  });

  it('preturile vechi si cursul EUR lipsa nu stau pe fiecare rand; avertizarile camerelor ajung o data la proiect', () => {
    const stale = '3 prețuri neactualizate de peste 82 de zile (PAL alb, Balama, Glisiera) — verificați catalogul înainte de a trimite oferta.';
    // textele exacte ale motorului (engine.js, calculeazaCorp)
    const eur = 'Corpul folosește articole cu preț în EUR, dar cursul EUR (Catalog → Parametri) lipsește sau e invalid — acele articole s-au calculat cu 0 lei.';
    const row = (id: string) => ({ corp: { id }, q: 1, r: { avertizari: [stale, eur, 'Corp fara usi'], panouri: [], liniiFeronerie: [], liniiConsumabile: [] } });
    const totals = { rezultate: [row('a'), row('b')], camereCalc: { k1: { avertizari: ['Blatul lipseste in camera', stale] } }, ore: 0 };
    const v = workspaceProjectView(totals);
    expect(v.cabinets.map((c) => c.warnings)).toEqual([['Corp fara usi'], ['Corp fara usi']]);
    // cursul lipsa poarta o suma („0 lei”): la angajat ajunge doar prin avertizarile catalogului din sales (salesOfferView);
    // preturile vechi nu se repeta din text (vin din sales.stalePrices)
    expect(v.projectWarnings).toEqual(['Blatul lipseste in camera']);
    expect(workspaceProjectView({ ...totals, rezultate: [{ corp: { id: 'a' }, q: 1, r: { avertizari: [eur.replace('0 lei', 'zero')], panouri: [] } }] }).projectWarnings[0]).toMatch(/^Corpul folosește articole cu preț în EUR/);
  });

  it('frontul corpului = materialul cu cea mai mare arie de front; fara fronturi → null (no-front-cabinets)', () => {
    const base = { panouri: [] as unknown[], liniiFeronerie: [], liniiConsumabile: [], matCorp: { id: 'pal', nume: 'PAL', fel: 'pal' }, matFront: { id: 'pal', nume: 'PAL', fel: 'pal' } };
    const noFront = workspaceCabinetView({ corp: { id: 'x' }, q: 1, r: { ...base, panouri: [{ nume: 'Lateral', l1: 1, l2: 1, buc: 2, mat: 'corp' }] } })!;
    expect(noFront.front).toBeNull();
    const mixed = workspaceCabinetView({
      corp: { id: 'y' },
      q: 1,
      r: {
        ...base,
        panouri: [{ nume: 'Usa', l1: 700, l2: 400, buc: 1, mat: 'front' }],
        frontPeMaterial: { pal: { id: 'pal', nume: 'PAL', fel: 'pal', arie: 0.1 }, mdf: { id: 'mdf', nume: 'MDF vopsit', fel: 'mdf', arie: 0.5 } },
      },
    })!;
    expect(mixed.front).toEqual({ id: 'mdf', name: 'MDF vopsit', kind: 'MDF' });
  });

  it('runda 2 (G10): suspendat cu usi de sticla si laterala vazuta / umplere din PAL = front „sticla” (motorul real)', () => {
    const catalog = goldenCatalog();
    // si cu doua laterale vazute (aria lor e mai mare decat a usilor)
    for (const extra of [{ lateralaVazutaSt: true }, { umplereDr: 50 }, { lateralaVazutaSt: true, lateralaVazutaDr: true }, { lateralaVazutaSt: true, umplereDr: 40 }]) {
      const corp = cabinetFrom('buc_suspendat', {}, catalog, 0) as Record<string, unknown> & { optiuni: Record<string, unknown> };
      corp.optiuni = { ...corp.optiuni, sticla: true, ...extra };
      const totals = JSON.parse(JSON.stringify(priceOfferV2({ camere: [], corpuri: [corp], extra: [], ajustari: {} } as never, catalog as never, { today: GOLDEN_TODAY })));
      const row = (totals.rezultate as { r: { panouri: { mat: string }[] } }[])[0];
      // controlul: corpul chiar are piese de front (laterala / umplerea) langa usile de sticla
      expect(row.r.panouri.some((p) => p.mat === 'front')).toBe(true);
      expect(row.r.panouri.some((p) => p.mat === 'sticla')).toBe(true);
      expect(workspaceCabinetView(row as never)!.front?.kind).toBe('GLASS');
    }
  });

  it('runda 2 (G10): sticla mai mica decat frontul de PAL ramane PAL', () => {
    const base = { panouri: [] as unknown[], liniiFeronerie: [], liniiConsumabile: [], matCorp: { id: 'pal', nume: 'PAL', fel: 'pal' }, matFront: { id: 'pal', nume: 'PAL', fel: 'pal' } };
    const v = workspaceCabinetView({
      corp: { id: 'z' },
      q: 1,
      r: {
        ...base,
        panouri: [
          { nume: 'Usa', l1: 700, l2: 600, buc: 2, mat: 'front', component: 'DOOR', materialId: 'pal' },
          { nume: 'Vitrina', l1: 300, l2: 300, buc: 1, mat: 'sticla', component: 'DOOR', materialId: 'sticla' },
        ],
        frontPeMaterial: { pal: { id: 'pal', nume: 'PAL', fel: 'pal', arie: 0.84 } },
      },
    })!;
    expect(v.front?.kind).toBe('PAL');
  });

  it('avertizarile cu o suma de bani raman la cine vede costurile; celelalte trec', () => {
    const row = {
      corp: { id: 'c1' },
      q: 2,
      r: { avertizari: ['Pret vechi: 12,50 lei', 'Adaos 30 %', 'Corp fara usi', 'Blatul lipseste'], panouri: [], liniiFeronerie: [], liniiConsumabile: [] },
    };
    const v = workspaceCabinetView(row)!;
    expect(v.warnings).toEqual(['Corp fara usi', 'Blatul lipseste']);
    expect(v.quantity).toBe(2);
  });

  it('feroneria si consumabilele: nume, cod, bucati, fara pret, valoare sau furnizor', () => {
    const row = {
      corp: { id: 'c1' },
      q: 1,
      r: {
        panouri: [
          { nume: 'Lateral', l1: 742, l2: 560, buc: 2, mat: 'corp', role: 'SIDE', materialId: 'pal_x', muchii: { l1: '0.4' } },
          { nume: 'Usa', l1: 716, l2: 396, buc: 1, mat: 'front', role: 'DOOR', component: 'DOOR', materialId: null },
        ],
        liniiFeronerie: [{ id: 'b', nume: 'Balama', cod: 'B1', furnizor: 'Furnizor B', buc: 4, um: 'buc', pret: 4.83, val: 19.32, role: 'HINGE', lungime: null }],
        liniiConsumabile: [],
        matCorp: { id: 'pal_x', nume: 'PAL alb', fel: 'pal', pretM2: 30, pretPlaca: 33, furnizor: 'Furnizor A' },
        matFront: { id: 'mdf_x', nume: 'MDF vopsit', fel: 'mdf', pretM2: 90 },
      },
    };
    const v = workspaceCabinetView(row)!;
    expect(v.contents.hardware).toEqual([{ name: 'Balama', code: 'B1', role: 'HINGE', count: 4, unit: 'buc', length: null }]);
    expect(v.contents.pieces[0]).toMatchObject({ name: 'Lateral', kind: 'corp', length: 742, width: 560, count: 2 });
    expect(v.carcass).toEqual({ id: 'pal_x', name: 'PAL alb', kind: 'PAL' });
    expect(v.front).toEqual({ id: 'mdf_x', name: 'MDF vopsit', kind: 'MDF' });
    expect(JSON.stringify(v)).not.toMatch(/4\.83|19\.32|Furnizor/);
  });
});

// OR-P (D-OR-32): piesele fara corp in vederea fara costuri — zona „furniture”, produsul cumparat fara pret, starea
// „preț de completat” si avertizarea ei (fara sume, deci ajunge la angajat)
describe('OR-P: mobilierul si produsele cumparate in vederea fara costuri', () => {
  const catalog = goldenCatalog() as Record<string, any>;
  const cat = {
    ...catalog,
    feronerie: [...catalog.feronerie, { id: 'proba_picior', role: 'FURNITURE_LEG', nume: 'Picior (probă)', furnizor: 'Furnizor de probă', cod: 'P-LEG', pret: 20, um: 'buc', moneda: 'RON', actualizat: '2026-12-01', activ: true }],
    produse: [
      { id: 'proba_canapea', role: 'PRODUCT_SOFA', nume: 'Canapea (probă)', furnizor: 'Furnizor de probă', cod: 'P-SOFA', pret: 2000, um: 'buc', moneda: 'RON', actualizat: '2026-12-01', activ: true },
      { id: 'proba_lavoar', role: 'PRODUCT_WASHBASIN', nume: 'Lavoar (probă)', furnizor: 'Furnizor de probă', cod: 'P-WSH', pret: 0, um: 'buc', moneda: 'RON', actualizat: '2026-12-01', activ: true },
    ],
  };
  const corp = (id: string, tip: string, extra: Record<string, unknown> = {}) => ({ id, tip, cameraId: 'L', latime: 1000, inaltime: 750, adancime: 800, cantitate: 1, usi: 0, sertare: 0, polite: 0, optiuni: {}, ...extra });
  const offer = {
    camere: [{ id: 'L', tip: 'living', nume: 'Living', optiuni: {} }],
    corpuri: [corp('m1', 'mob_masa'), corp('p1', 'prod_canapea', { montaj: true, oreMontaj: 1 }), corp('p2', 'prod_lavoar')],
    extra: [], ajustari: {},
  };
  const totals = priceOfferV2(offer as never, cat as never, { today: GOLDEN_TODAY }) as unknown as Record<string, unknown>;
  const v = workspaceProjectView(totals);

  it('zona „furniture”, eticheta produsului, linia produsului fara pret; nicio cheie de cost', () => {
    expect(v.cabinets.map((c) => c.zone)).toEqual(['furniture', 'furniture', 'furniture']);
    const [masa, canapea, lavoar] = v.cabinets;
    expect(masa.contents.hardware.find((l) => l.role === 'FURNITURE_LEG')?.count).toBe(4);
    expect(masa.toComplete).toBe(false);
    expect(canapea.carcass).toEqual({ id: 'proba_canapea', name: 'Canapea (probă)', kind: 'PRODUCT' });
    expect(canapea.front).toBeNull();
    expect(canapea.contents.products).toEqual([{ name: 'Canapea (probă)', code: 'P-SOFA', role: 'PRODUCT_SOFA', count: 1, unit: 'buc', length: null }]);
    expect(canapea.contents.pieces).toEqual([]);
    expect(lavoar.toComplete).toBe(true);
    expect(lavoar.warnings.some((w) => /preț de completat/.test(w))).toBe(true);
    expect(costKeys(v)).toEqual([]);
    expect(JSON.stringify(v)).not.toMatch(/2000|Furnizor/);
  });
});
