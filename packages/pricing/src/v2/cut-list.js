/* =====================================================================
   debitare.js — lista de debitare a unei oferte, pe materiale, cu nesting pe plăci, export CSV și etichete.
   Fără DOM. Folosește motorul (calculeazaCorp, calculeazaCamera) și nesting.js.

   listaDebitare(oferta, catalog, opt) → {
     repere: [{ id, nr, corpId, corpNr, corpNume, camera, reper, l, w, lBrut, wBrut, buc, materialId, materialNume, materialCod,
                furnizor, fel, grosime, fibra, rol, muchii, cant }],
     peMaterial: { [materialId]: { id, nume, cod, furnizor, fel, grosime, placa: {latime, inaltime} | null, repere, arie, placiEstimate, nesting | null } },
     avertizari }
   csvDebitare(lista) → text CSV (separator „;", BOM UTF-8, zecimale cu virgulă, pentru Excel românesc)
   etichete(lista)    → o etichetă per bucată (pentru print)

   Convenții: l = lungimea reperului (l1 din motor = direcția fibrei), w = lățimea (l2). Dimensiunile l/w sunt cele FINITE
   (cu cant); lBrut/wBrut = dimensiunile de tăiere (fără cantul de 2 mm; cantul de 0,4 nu se scade). Nesting-ul folosește
   dimensiunile brute. muchii = { l1, l2, w1, w2 } cu "0.4" | "2" | "" (l1/l2 = muchiile lungi, w1/w2 = cele scurte).
   Corpurile facute dupa regulile de constructie ale firmei (docs/23 §11): "0.4" si "2" raman cele doua feluri, subtire si gros;
   grosimea lor adevarata si cat se scade la taiere (frezarea) vin din reguli, iar lista poarta `cantMm` = { subtire, gros }. */
import { calculeazaCorp, calculeazaCamera, colectorAvertizari, gasesteMaterial, MAX_OFFER_WARNINGS, num, optiuniPeCamera, rezolva } from "./engine";
import { nesting } from "../legacy/nesting";
import { PricingInputError } from "../errors";
import { bandMm, edgeCut } from "./construction";

/* calculate-nesting-dos (runda 2 a review-ului OR-3): nesting-ul ruleaza sincron si e patratic in numarul de piese
   (o piesa = un exemplar: buc × cantitatea corpului). Peste limita, lista de debitare se refuza INAINTE de nesting
   (backendul raspunde 400 VALIDATION_ERROR cu details.pricing = TOO_MANY_PIECES). Cea mai mare oferta din setul de
   aur are 76 de piese la nesting; masurat: 3.800 de piese ≈ 0,4 s, 7.600 ≈ 1,4 s, 15.200 ≈ 5 s. */
export const MAX_NESTED_PIECES = 5000;
/* piesele care ar intra la nesting: doar materialele cu dimensiuni de placa (MDF-ul vopsit si sticla nu se aseaza) */
const piesePeGrupe = peMaterial => Object.values(peMaterial).reduce((n, g) => (g.placa ? n + g.repere.reduce((t, rp) => t + rp.buc, 0) : n), 0);
/* aceeasi limita si acelasi mesaj la pret si la fisierele de productie */
export function verificaNumarPiese(peMaterial) {
  const piese = piesePeGrupe(peMaterial);
  if (piese > MAX_NESTED_PIECES) {
    throw new PricingInputError("TOO_MANY_PIECES", `Proiectul are ${piese} de piese de debitat; limita pentru un calcul este ${MAX_NESTED_PIECES}. Împărțiți proiectul sau micșorați cantitățile.`);
  }
}

/* grosimea cantului pe hartie: „0,4" si „2", sau cea din regulile firmei */
const mmCant = (v, cantMm) => String(cantMm ? (v === "2" ? cantMm.gros : cantMm.subtire) : v).replace(".", ",");
const textMuchii = (m, cantMm) => {
  const n04 = ["l1", "l2", "w1", "w2"].filter(k => m[k] === "0.4").length;
  const n2 = ["l1", "l2", "w1", "w2"].filter(k => m[k] === "2").length;
  if (!n04 && !n2) return "—";
  return [n2 ? `${mmCant("2", cantMm)} mm ×${n2}` : "", n04 ? `${mmCant("0.4", cantMm)} mm ×${n04}` : ""].filter(Boolean).join(" + ");
};
/* harta muchiilor pe etichetă: „L1 2 · W1 2 · W2 2" */
const hartaMuchii = (m, cantMm) => ["l1", "l2", "w1", "w2"].filter(k => m[k]).map(k => `${k.toUpperCase()} ${mmCant(m[k], cantMm)}`).join(" · ") || "fără cant";
/* piesele fără fibră vizibilă (cutii de sertar, traverse, spate, funduri) se pot roti oricând */
/* reperele ascunse se pot roti la nesting; spatele PAL VĂZUT nu (fibra lui trebuie să rămână verticală) */
const faraFibra = nume => /cutie sertar|Traversă|Spate PFL|Spate sertar|Fund sertar|Poliță fixă/.test(nume);

function pregatesteDebitare(oferta, cat, opt = {}) {
  const optPeCamera = optiuniPeCamera(oferta, opt);   // plinta (deci panoul de capăt) depinde de tipul camerei
  const reguli = rezolva(cat, opt).rules;
  const K = reguli.construction || null, cantMm = K ? { subtire: bandMm("0.4", K), gros: bandMm("2", K) } : null;
  const camere = new Map((oferta.camere || []).map(c => [c.id, c.nume]));
  const repere = [];
  const peMaterial = {};
  /* offer-warning-cap-drops-room-and-nesting-lines (runda 6): blocul corpurilor are limita lui, aplicata in timp ce se
     aduna; liniile nesting-ului se adauga dupa el, cu limita lor (listaDebitare) */
  const avertizari = colectorAvertizari(MAX_OFFER_WARNINGS);
  /* doar ce descoperă debitarea (material lipsă, nesting); avertizările motorului pe corp le dă deja necesarul */
  const avertizariDebitare = colectorAvertizari(MAX_OFFER_WARNINGS);
  let contorReper = 0;

  const materialDe = (mat, fel) => {
    if (fel === "pfl") { const f = (cat.pfl || []).find(x => x.activ !== false) || (cat.pfl || [])[0]; return f ? { id: f.id, nume: f.nume, cod: f.cod || "", furnizor: f.furnizor || "", fel: "pfl", fibra: false, grosime: num(f.grosime, 3), latime: f.latime, inaltime: f.inaltime } : null; }
    if (fel === "sticla") return { id: "sticla", nume: "Sticlă / oglindă (furnizor)", cod: "", furnizor: "", fel: "sticla", fibra: false, grosime: 4, latime: 0, inaltime: 0 };
    if (!mat) return null;
    return { id: mat.id, nume: mat.nume, cod: mat.cod || "", furnizor: mat.furnizor || "", fel: mat.fel, fibra: !!mat.fibra, grosime: num(mat.grosime, 18), latime: mat.latime, inaltime: mat.inaltime };
  };
  const grupa = m => peMaterial[m.id] || (peMaterial[m.id] = { id: m.id, nume: m.nume, cod: m.cod, furnizor: m.furnizor, fel: m.fel, grosime: m.grosime, fibra: m.fibra, placa: m.latime > 0 ? { latime: m.latime, inaltime: m.inaltime } : null, repere: [], arie: 0, placiEstimate: 0, nesting: null });

  const adaugaReper = ({ corpId, corpNr, corpNume, camera, reper, l1, l2, buc, m, muchii, rol }) => {
    /* cantul ABS se aplica doar pe PAL: la MDF vopsit (sau sticla) muchia e vopsita, deci nu se scade nimic
       din cota de taiere si nu se cere cant in atelier */
    if (m.fel !== "pal") muchii = { l1: "", l2: "", w1: "", w2: "" };
    const lBrut = Math.round(l1 - edgeCut(muchii.w1, K) - edgeCut(muchii.w2, K));
    const wBrut = Math.round(l2 - edgeCut(muchii.l1, K) - edgeCut(muchii.l2, K));
    const rep = {
      id: `R${++contorReper}`, nr: contorReper, corpId, corpNr, corpNume, camera, reper,
      l: Math.round(l1), w: Math.round(l2), lBrut, wBrut, buc,
      materialId: m.id, materialNume: m.nume, materialCod: m.cod, furnizor: m.furnizor, fel: m.fel, grosime: m.grosime,
      /* cu regulile firmei toate piesele din decor cu fibra o pastreaza, si cele ascunse */
      fibra: m.fibra && (!!K || !faraFibra(reper)), rol, muchii, cant: textMuchii(muchii, cantMm)
    };
    repere.push(rep);
    const g = grupa(m);
    g.repere.push(rep);
    g.arie += rep.lBrut * rep.wBrut * rep.buc / 1e6;
  };

  let nrCorp = 0;
  (oferta.corpuri || []).forEach(corp => {
    const r = calculeazaCorp(corp, cat, optPeCamera(corp));
    const q = Math.max(1, Math.round(num(corp.cantitate, 1)));
    const corpNr = `C${++nrCorp}`;
    const corpNume = String(corp.nume || "");
    const proprie = a => { avertizari.push(a); avertizariDebitare.push(a); };
    r.avertizari.forEach(a => avertizari.push(`${corpNr} ${corpNume}: ${a}`));
    if (r.matCorp.lipsa) proprie(`${corpNr} ${corpNume}: materialul corpului lipsește din catalog — reperele au fost puse la „${r.matCorp.nume}".`);
    if (r.matFront.lipsa && !r.matCorp.lipsa) proprie(`${corpNr} ${corpNume}: materialul fronturilor lipsește din catalog — reperele au fost puse la materialul corpului.`);
    r.panouri.forEach(p => {
      if (!(p.l1 > 0 && p.l2 > 0 && p.buc > 0)) return;
      /* piesa de front ia materialul ei (§9.6); fără suprascrieri, materialul fronturilor corpului */
      const m = materialDe(p.mat === "front" ? ((r.frontPeMaterial[p.materialId] || {}).material || r.matFront) : r.matCorp, p.mat);
      if (!m) { proprie(`${corpNr} ${corpNume}: „${p.nume}" nu are material în catalog.`); return; }
      adaugaReper({ corpId: corp.id, corpNr, corpNume, camera: camere.get(corp.cameraId) || "", reper: p.nume, l1: p.l1, l2: p.l2, buc: p.buc * q, m, muchii: p.muchii || { l1: "", l2: "", w1: "", w2: "" }, rol: p.mat });
    });
  });

  /* elementele de cameră cu repere de debitat: fâșia de cornișă (100 mm, cant 2 mm pe ambele muchii lungi), pe bucăți ≤ lungimea plăcii */
  (oferta.camere || []).forEach(cam => {
    const rc = calculeazaCamera(cam, (oferta.corpuri || []).filter(c => c.cameraId === cam.id), cat, opt);
    const cornisa = rc.linii.find(l => l.id === "cornisa");
    if (!cornisa || !(num(cornisa.ml, 0) > 0)) return;
    const mat = gasesteMaterial(cornisa.matId, cat);
    const m = materialDe(mat, "front");
    if (!m) return;
    const total = Math.round(num(cornisa.ml, 0) * 1000);
    /* MDF-ul vopsit nu are dimensiuni de placă în catalog: folosim lungimea implicită de placă din setări,
       altfel cornișa ar apărea ca o singură fâșie de 4 m, care nu se poate tăia nici transporta */
    const lungimePlaca = m.latime > 0 ? m.latime : reguli.defaultSheetLengthMm;
    const maxL = Math.max(600, lungimePlaca - 2 * reguli.nestingMarginMm);
    const bucati = Math.max(1, Math.ceil(total / maxL));
    const lung = Math.ceil(total / bucati);
    adaugaReper({ corpId: cam.id, corpNr: "CAM", corpNume: `Cornișă ${cam.nume}`, camera: cam.nume, reper: bucati > 1 ? `Fâșie cornișă (${bucati} bucăți, se îmbină)` : "Fâșie cornișă", l1: lung, l2: 100, buc: bucati, m, muchii: { l1: "2", l2: "2", w1: "", w2: "" }, rol: "front" });
  });

  return { repere, peMaterial, avertizari: avertizari.gata(), avertizariDebitare: avertizariDebitare.gata(), reguli, cantMm };
}

/* productie (docs/23): aceleasi repere, materiale si cote de taiere ca in lista de debitare, fara nesting */
export function listaRepere(oferta, cat, opt = {}) {
  return pregatesteDebitare(oferta, cat, opt);
}

/* doar numarul de piese de la nesting, fara nesting (migrarea il verifica inainte de motorul vechi) */
export function numarPieseNesting(oferta, cat, opt = {}) {
  return piesePeGrupe(pregatesteDebitare(oferta, cat, opt).peMaterial);
}

export function listaDebitare(oferta, cat, opt = {}) {
  const { repere, peMaterial, avertizari, avertizariDebitare, reguli, cantMm } = pregatesteDebitare(oferta, cat, opt);
  verificaNumarPiese(peMaterial);
  const pierderi = reguli.wasteSheet;
  const kerf = reguli.kerfMm, margine = reguli.nestingMarginMm, restMinim = reguli.minOffcutMm;
  const avNesting = colectorAvertizari(MAX_OFFER_WARNINGS);
  for (const g of Object.values(peMaterial)) {
    if (!g.placa) continue; // MDF la vopsitorie / sticlă: doar m²
    const ariePlaca = g.placa.latime * g.placa.inaltime / 1e6;
    g.placiEstimate = Math.ceil(g.arie * (1 + pierderi) / ariePlaca);
    g.nesting = nesting({
      placa: g.placa, kerf, margine, restMinim,
      repere: g.repere.map(rp => ({ id: rp.id, nr: rp.corpNr, eticheta: `${rp.corpNume.slice(0, 16)} · ${rp.reper.slice(0, 22)}`, l: rp.lBrut, w: rp.wBrut, buc: rp.buc, fibra: rp.fibra, rol: rp.rol }))
    });
    if (g.nesting.neplasate.length) avNesting.push(`${g.nume}: ${g.nesting.neplasate.length} repere nu încap pe placa de ${g.placa.latime}×${g.placa.inaltime}${g.fibra ? " fără rotire (fibră)" : ""} (ex. ${g.nesting.neplasate[0].nr} ${g.nesting.neplasate[0].eticheta} ${g.nesting.neplasate[0].l}×${g.nesting.neplasate[0].w}).`);
  }
  /* nesting-ul dupa blocul corpurilor (deja limitat), cu limita lui: liniile „nu încap” raman in ambele liste */
  const nest = avNesting.gata();
  return { repere, peMaterial, avertizari: nest.length ? [...avertizari, ...nest] : avertizari, avertizariDebitare: nest.length ? [...avertizariDebitare, ...nest] : avertizariDebitare, proiect: oferta.proiect || "", client: oferta.client || "", ...(cantMm ? { cantMm } : {}) };
}

/* CSV pentru fierăstrău / serviciul de debitare al furnizorului: separator „;", zecimale cu virgulă, BOM pentru Excel.
   Celulele care ar fi interpretate ca formule (=, +, -, @) primesc un apostrof. */
/* o celula CSV: formulele (=, +, -, @, tab, CR la inceput) primesc un apostrof; separatorul, ghilimelele si liniile noi
   se pun intre ghilimele */
const esc = v => {
  let s = String(v ?? "");
  if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
  return /[;"\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

export function csvDebitare(lista) {
  const cant = v => (v ? mmCant(v, lista.cantMm) : "0");
  const antet = ["ID reper", "ID corp", "Cameră", "Corp", "Reper", "Lungime finită (mm)", "Lățime finită (mm)", "Lungime brută (mm)", "Lățime brută (mm)", "Buc", "Material", "Cod material", "Furnizor", "Grosime (mm)", "Cant L1", "Cant L2", "Cant W1", "Cant W2", "Fibră"];
  const linii = [antet.join(";")];
  for (const r of lista.repere) {
    const mdf = r.fel === "mdf";
    linii.push([r.id, r.corpNr, r.camera, r.corpNume, r.reper, r.l, r.w, r.lBrut, r.wBrut, r.buc, r.materialNume, r.materialCod, r.furnizor, String(r.grosime).replace(".", ","),
      mdf ? "vopsit" : cant(r.muchii.l1), mdf ? "vopsit" : cant(r.muchii.l2), mdf ? "vopsit" : cant(r.muchii.w1), mdf ? "vopsit" : cant(r.muchii.w2), r.fibra ? "da" : "nu"].map(esc).join(";"));
  }
  return "﻿" + linii.join("\r\n") + "\r\n";
}

/* OR-4 2b — necesarul pe furnizor (necesarAprovizionare, cu plăcile din nesting) ca CSV pentru comandă: o linie pe articol,
   cu furnizorul și codul din catalog. Prețurile de achiziție (preț unitar, valoare) doar cu `cuPreturi` (cine are
   QUOTING_COSTS_VIEW, D-OR-26); fără ele coloanele lipsesc cu totul. Coloanele se aleg dintr-o listă (nu se șterg din
   rezultatul motorului), ca un câmp nou din motor să nu ajungă în fișier fără să fie ales aici. */
export function csvNecesar(necesar, { cuPreturi = false } = {}) {
  const n = necesar || {};
  const zec = v => {
    const x = Number(v);
    return Number.isFinite(x) ? String(Math.round(x * 100) / 100).replace(".", ",") : "";
  };
  const antet = ["Secțiune", "Furnizor", "Articol", "Cod", "Cantitate", "UM", ...(cuPreturi ? ["Preț unitar (lei, fără TVA)", "Valoare (lei, fără TVA)"] : [])];
  const linii = [antet.join(";")];
  const rand = (sectiune, furnizor, articol, cod, cantitate, um, pret, valoare) => {
    linii.push([sectiune, furnizor || "Fără furnizor", articol, cod || "", zec(cantitate), um, ...(cuPreturi ? [pret === undefined ? "" : zec(pret), valoare === undefined ? "" : zec(valoare)] : [])].map(esc).join(";"));
  };
  for (const p of n.placi || []) rand("Plăci", p.furnizor, p.nume, p.cod, p.placi, "plăci");
  for (const m of n.mdf || []) rand("MDF vopsit (vopsitorie)", m.furnizor, m.nume, "", m.arie, "m²");
  if (Number(n.sticlaArie) > 0) rand("Sticlă / oglindă", "", "Fronturi sticlă / oglindă", "", n.sticlaArie, "m²");
  const cant = n.cant || {};
  const ac04 = cant.articol04, ac2 = cant.articol2;
  if (Number(cant.comanda04) > 0 && ac04) rand("Cant ABS", ac04.furnizor, ac04.nume, ac04.cod, cant.comanda04, "ml");
  if (Number(cant.comanda2) > 0 && ac2) rand("Cant ABS", ac2.furnizor, ac2.nume, ac2.cod, cant.comanda2, "ml");
  for (const b of n.blaturi || []) {
    if (Number(b.placi) > 0) rand("Blaturi", b.furnizor, b.nume, b.cod, b.placi, "plăci");
    else if (Number(b.ml) > 0) rand("Blaturi", b.furnizor, b.nume, b.cod, b.ml, "ml");
    if (Number(b.contrablatMl) > 0) rand("Blaturi", b.furnizor, `Contrablat ${b.nume}`, b.cod, b.contrablatMl, "ml");
  }
  const peFurnizor = (sectiune, grupe) => {
    for (const [furnizor, randuri] of Object.entries(grupe || {}).sort(([a], [b]) => a.localeCompare(b, "ro"))) {
      for (const l of randuri) rand(sectiune, furnizor, l.nume, l.cod, l.buc, l.um || "buc", l.pret, l.val);
    }
  };
  peFurnizor("Feronerie", n.feronerie);
  peFurnizor("Consumabile", n.consumabile);
  peFurnizor("Elemente suplimentare", n.extra);
  return "﻿" + linii.join("\r\n") + "\r\n";
}

/* o etichetă per bucată: corp, reper, dimensiuni finite / brute, material, harta muchiilor */
export function etichete(lista) {
  const out = [];
  for (const r of lista.repere) {
    for (let k = 1; k <= r.buc; k++) {
      out.push({
        id: `${r.id}/${k}`, camera: r.camera, corpNr: r.corpNr, corp: r.corpNume, reper: r.reper,
        dims: `${r.l} × ${r.w}`, dimsBrut: (r.lBrut !== r.l || r.wBrut !== r.w) ? `${r.lBrut} × ${r.wBrut}` : "",
        material: r.materialNume, grosime: r.grosime, cant: r.fel === "mdf" ? "muchii vopsite" : r.cant, muchii: r.fel === "mdf" ? "" : hartaMuchii(r.muchii, lista.cantMm),
        nr: `${k}/${r.buc}`, fibra: r.fibra, proiect: lista.proiect || "", client: lista.client || ""
      });
    }
  }
  return out;
}
