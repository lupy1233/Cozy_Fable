/* Calibrarea procentelor implicite ale manoperei B (D-OR-6, docs/19 §9.8).
   Tinta: B sa dea cat manopera A in modul „corp” (ore pe tip de corp × tarif), pe setul de aur extins,
   cu catalogul anonimizat din test/fixtures. Determinist: aceleasi date → aceleasi procente.

   Doua rezultate:
   - potrivirea libera (fitul de mai jos): referinta, documentata in docs/19 §9.8; cantul iese la 1000 %;
   - procentele alese de PO pe 2026-12-10 („cant cel mult 200 %”), din DEFAULT_LABOUR_B_PERCENT: aceleasi erori,
     calculate pe aceleasi cazuri (`ales`). Constanta din catalog-v1.ts e cea aleasa, nu fitul.

   Eroarea se raporteaza pe total, pe camera (bucatarie, dormitor …) si pe categoria B (cazurile in care categoria are baza > 0).

   Metoda:
   1. Cazurile: corpurile din corpuri-extins.json cu manoperaMod = "corp" (toate variantele fara „operatii”).
      Bazele pe categorie vin din motorul v2 (cost fara adaos, cu pierderi): r.manopera.B.byCategory[c].base.
   2. Fiecare tip de corp cantareste la fel (ponderea unui caz = 1 / cazurile tipului lui);
      eroarea e relativa: (B − A) / A, deci un corp mic conteaza cat unul mare.
   3. Cele mai mici patrate cu procente ≥ 0 (coborare pe coordonate, convexa → minimul unic).
   4. FRONT_MDF nu apare in setul de aur: se calibreaza pe aceleasi cazuri cu fronturile trecute pe primul MDF activ,
      cu celelalte procente fixate (orele nu depind de materialul frontului).
   5. Rotunjire la pasi de 5 %: dintre combinatiile in jos / in sus ale fiecarui procent se alege cea cu eroarea minima.

   Rulare (din packages/pricing, dupa `pnpm -F @marketplace/pricing build`):  node scripts/calibreaza-b.mjs
   Testul test/v2-calibration.test.ts reface calculul pe sursa si verifica procentele din catalog-v1.ts. */
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';

export const CATEGORII = ['CARCASS_PAL', 'FRONT_PAL', 'FRONT_MDF', 'GLASS', 'WORKTOP', 'EDGE_BAND', 'HARDWARE'];
const PAS = 0.05;

/* minimul lui Σ w (y − X p)² cu p ≥ 0, pe coordonatele `libere` (celelalte raman fixate) */
function nnls(randuri, libere, fixe = {}) {
  const k = CATEGORII.length;
  const Q = Array.from({ length: k }, () => new Array(k).fill(0)), b = new Array(k).fill(0);
  const idxLibere = libere.map(c => CATEGORII.indexOf(c));
  for (const { x, y, w } of randuri) {
    const yRest = y - CATEGORII.reduce((s, c, i) => s + (fixe[c] ?? 0) * x[i], 0);
    for (const i of idxLibere) {
      b[i] += w * x[i] * yRest;
      for (const j of idxLibere) Q[i][j] += w * x[i] * x[j];
    }
  }
  const p = new Array(k).fill(0);
  for (let iter = 0; iter < 100000; iter++) {
    let maxDelta = 0;
    for (const i of idxLibere) {
      if (!(Q[i][i] > 0)) continue;
      const rest = idxLibere.reduce((s, j) => (j === i ? s : s + Q[i][j] * p[j]), 0);
      const nou = Math.max(0, (b[i] - rest) / Q[i][i]);
      maxDelta = Math.max(maxDelta, Math.abs(nou - p[i]));
      p[i] = nou;
    }
    if (maxDelta < 1e-13) break;
  }
  return Object.fromEntries(CATEGORII.map((c, i) => [c, idxLibere.includes(i) ? p[i] : (fixe[c] ?? 0)]));
}

const obiectiv = (randuri, pct) => randuri.reduce((s, { x, y, w }) => {
  const r = CATEGORII.reduce((t, c, i) => t + pct[c] * x[i], 0) - y;
  return s + w * r * r;
}, 0);

/* rotunjirea la grila de 5 %: cea mai buna combinatie jos/sus (egalitate → valorile mai mici) */
function rotunjeste(randuri, continuu, categorii) {
  const variante = categorii.map(c => {
    const jos = Math.floor(continuu[c] / PAS + 1e-9) * PAS, sus = Math.ceil(continuu[c] / PAS - 1e-9) * PAS;
    return jos === sus ? [jos] : [jos, sus];
  });
  let best = null, bestVal = Infinity;
  const pune = (i, curent) => {
    if (i === categorii.length) {
      const pct = { ...continuu, ...curent };
      const v = obiectiv(randuri, pct);
      if (v < bestVal - 1e-15) { bestVal = v; best = pct; }
      return;
    }
    for (const val of variante[i]) pune(i + 1, { ...curent, [categorii[i]]: Math.round(val * 100) / 100 });
  };
  pune(0, {});
  return best;
}

/* erorile relative (B − A) / A cu procentele date, pe grupuri */
function erori(cazuri, pct) {
  const grupuri = {};
  for (const c of cazuri) {
    const B = CATEGORII.reduce((t, k, i) => t + pct[k] * c.x[i], 0);
    const e = (B - c.A) / c.A;
    const grupe = ['TOTAL', c.camera, ...CATEGORII.filter((k, i) => c.x[i] > 0).map(k => `B:${k}`)];
    for (const g of grupe) (grupuri[g] ??= []).push({ e, w: c.w });
  }
  const rezumat = {};
  for (const [g, l] of Object.entries(grupuri)) {
    const sw = l.reduce((s, x) => s + x.w, 0);
    const abs = l.map(x => Math.abs(x.e)).sort((a, b) => a - b);
    rezumat[g] = {
      cazuri: l.length,
      eroareMedie: l.reduce((s, x) => s + x.w * Math.abs(x.e), 0) / sw,       // ponderata pe tip
      abatereMedie: l.reduce((s, x) => s + x.w * x.e, 0) / sw,                // semnul: + = B peste A
      mediana: abs[Math.floor(abs.length / 2)],
      sub15: l.filter(x => Math.abs(x.e) <= 0.15).length / l.length
    };
  }
  return rezumat;
}

/* erorile, partea din B si erorile pe fronturi MDF pentru un set de procente */
function evalueaza(cazuri, cazuriMdf, percent) {
  const totalB = cazuri.reduce((s, c) => s + CATEGORII.reduce((t, k, i) => t + percent[k] * c.x[i], 0), 0);
  const parteDinB = Object.fromEntries(CATEGORII.map((k, i) => [k, totalB > 0 ? cazuri.reduce((s, c) => s + percent[k] * c.x[i], 0) / totalB : 0]));
  return {
    percent, parteDinB,
    erori: erori(cazuri, percent),
    eroriMdf: cazuriMdf.length ? erori(cazuriMdf, percent).TOTAL : null
  };
}

/* calculul intreg; primeste motorul si ajutoarele ca parametri (sursa in test, dist in linia de comanda).
   `procente` (optional) = setul ales, evaluat pe aceleasi cazuri ca fitul. */
export function calibreazaB({ calculeazaCorp, tipuri, corpDin, clona, aplicaVarianta, catalog, corpuri, azi, procente = null }) {
  const strange = (frontMdf) => {
    const cazuri = [];
    for (const c of corpuri.cazuri) {
      const cat = aplicaVarianta(catalog, corpuri.variante[c.varianta]);
      if ((cat.setari.manoperaMod || 'corp') !== 'corp') continue;
      const corp = corpDin(tipuri, c.tip, clona(c.supra), cat);
      if (frontMdf) corp.palFrontId = frontMdf;
      const r = calculeazaCorp(clona(corp), cat, { azi });
      const A = r.manopera.A.valoare;
      if (!(A > 0)) continue;
      const x = CATEGORII.map(k => r.manopera.B.byCategory[k].base);
      const def = tipuri.TIPURI_CORPURI[c.tip] || {};
      cazuri.push({ id: c.id, tip: c.tip, camera: def.camera && def.camera !== '*' ? def.camera : 'general', A, x });
    }
    const peTip = {};
    for (const c of cazuri) peTip[c.tip] = (peTip[c.tip] || 0) + 1;
    for (const c of cazuri) c.w = 1 / peTip[c.tip];
    return cazuri;
  };
  /* randurile celor mai mici patrate, relative: (B − A)/A = Σ p (x/A) − 1 */
  const randuri = cazuri => cazuri.map(c => ({ x: c.x.map(v => v / c.A), y: 1, w: c.w }));

  const cazuri = strange(null);
  const faraMdf = CATEGORII.filter(c => c !== 'FRONT_MDF');
  const continuu = nnls(randuri(cazuri), faraMdf);
  const rotunjit = rotunjeste(randuri(cazuri), continuu, faraMdf);

  const mdf = (catalog.mdf || []).find(m => m.activ !== false);
  let cazuriMdf = [];
  if (mdf) {
    cazuriMdf = strange(mdf.id).filter(c => c.x[CATEGORII.indexOf('FRONT_MDF')] > 0);
    const fixe = Object.fromEntries(faraMdf.map(c => [c, rotunjit[c]]));
    const contMdf = nnls(randuri(cazuriMdf), ['FRONT_MDF'], fixe);
    continuu.FRONT_MDF = contMdf.FRONT_MDF;
    Object.assign(rotunjit, rotunjeste(randuri(cazuriMdf), { ...fixe, FRONT_MDF: contMdf.FRONT_MDF }, ['FRONT_MDF']));
  }
  const percent = Object.fromEntries(CATEGORII.map(c => [c, Math.round((rotunjit[c] ?? 0) * 100) / 100]));
  const acoperire = Object.fromEntries(CATEGORII.map((k, i) => [k, cazuri.filter(c => c.x[i] > 0).length]));
  const fit = evalueaza(cazuri, cazuriMdf, percent);

  return {
    percent, continuous: continuu, cazuri: cazuri.length, tipuri: new Set(cazuri.map(c => c.tip)).size,
    acoperire, parteDinB: fit.parteDinB,
    erori: fit.erori, eroriMdf: fit.eroriMdf, cazuriMdf: cazuriMdf.length,
    materialMdf: mdf ? mdf.id : null,
    ales: procente ? evalueaza(cazuri, cazuriMdf, procente) : null
  };
}

/* ---------------- linia de comanda: motorul compilat din dist/ ---------------- */
const aici = path.dirname(fileURLToPath(import.meta.url));
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const require = createRequire(import.meta.url);
  const dist = path.join(aici, '..', 'dist');
  if (!fs.existsSync(path.join(dist, 'v2', 'engine.js'))) {
    console.error('Lipseste dist/: rulati intai `pnpm -F @marketplace/pricing build`.');
    process.exit(1);
  }
  const { calculeazaCorp } = require(path.join(dist, 'v2', 'engine.js'));
  const { DEFAULT_LABOUR_B_PERCENT } = require(path.join(dist, 'v2', 'catalog-v1.js'));
  const tipuri = require(path.join(dist, 'legacy', 'tipuri-corpuri.js'));
  const harness = await import(pathToFileURL(path.join(aici, '..', 'test', 'harness.mjs')).href);
  const citeste = f => JSON.parse(fs.readFileSync(path.join(aici, '..', 'test', 'fixtures', f), 'utf8'));
  const rez = calibreazaB({
    calculeazaCorp, tipuri, corpDin: harness.corpDin, clona: harness.clona, aplicaVarianta: harness.aplicaVarianta,
    catalog: citeste('catalog.snapshot.json'), corpuri: citeste('corpuri-extins.json'), azi: harness.AZI,
    procente: DEFAULT_LABOUR_B_PERCENT
  });
  const pr = v => `${(v * 100).toFixed(1)} %`;
  const ordine = ([a], [b]) => (a === 'TOTAL' ? -1 : b === 'TOTAL' ? 1 : a.startsWith('B:') !== b.startsWith('B:') ? (a.startsWith('B:') ? 1 : -1) : a.localeCompare(b));
  const tabelErori = (er, mdfE) => {
    console.log('| Grup | Cazuri | Eroare medie | Abatere medie | Mediana | In ±15 % |');
    console.log('|---|---|---|---|---|---|');
    for (const [g, e] of Object.entries(er).sort(ordine)) {
      console.log(`| ${g} | ${e.cazuri} | ${pr(e.eroareMedie)} | ${pr(e.abatereMedie)} | ${pr(e.mediana)} | ${pr(e.sub15)} |`);
    }
    if (mdfE) console.log(`| fronturi MDF | ${mdfE.cazuri} | ${pr(mdfE.eroareMedie)} | ${pr(mdfE.abatereMedie)} | ${pr(mdfE.mediana)} | ${pr(mdfE.sub15)} |`);
  };
  console.log(`Cazuri: ${rez.cazuri} (${rez.tipuri} tipuri), FRONT_MDF pe ${rez.cazuriMdf} cazuri cu ${rez.materialMdf}\n`);
  console.log('## Procentele alese (DEFAULT_LABOUR_B_PERCENT)\n');
  console.log('| Categorie | Ales | Fit liber | Continuu | Cazuri cu baza | Parte din B (ales) |');
  console.log('|---|---|---|---|---|---|');
  for (const c of CATEGORII) console.log(`| ${c} | ${Math.round(rez.ales.percent[c] * 100)} % | ${Math.round(rez.percent[c] * 100)} % | ${pr(rez.continuous[c] ?? 0)} | ${rez.acoperire[c]} | ${pr(rez.ales.parteDinB[c])} |`);
  console.log('');
  tabelErori(rez.ales.erori, rez.ales.eroriMdf);
  console.log('\n## Fitul liber (referinta)\n');
  tabelErori(rez.erori, rez.eroriMdf);
  console.log('\nJSON ales: ' + JSON.stringify(rez.ales.percent) + '\nJSON fit: ' + JSON.stringify(rez.percent));
}
