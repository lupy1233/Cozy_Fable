/* =====================================================================
   rapid.js — ofertare rapidă: serii de corpuri, șabloane de cameră, estimare pe metru liniar.
   Fără DOM: funcții pure, testabile headless; app.js le folosește pentru butoane și câmpuri.
   ===================================================================== */
import { TIPURI_CORPURI, OPTIUNI_IMPLICITE, CAMERE_TIPURI, OPTIUNI_DESCHIDERE, OPTIUNI_SERTAR, OPTIUNI_SOCLU, esteTip, tipDef, optiuniPermise, curataOptiuni } from "./tipuri-corpuri.js";
import { calculeazaCorp, calculeazaCamera, totaluriOferta, num, primulActiv, rotunjeste } from "./motor.js";
import { listaDebitare } from "./debitare.js";

/* ---------------------------------------------------------------------
   SERII: „600 600 800" → trei corpuri; „3x600" → trei de 600; „2×450 800 900" → 450, 450, 800, 900.
   Acceptă separatori spațiu / virgulă / punct-virgulă / plus și x, X, × ca multiplicator.
   Întoarce { latimi: [mm], erori: [text] }.
   --------------------------------------------------------------------- */
export function parseazaSerie(text, { minim = 100, maxim = 3000, maxBucati = 40 } = {}) {
  const latimi = [], erori = [];
  const bucati = String(text || "").split(/[\s,;+]+/).filter(Boolean);
  for (const b of bucati) {
    const m = /^(?:(\d+)\s*[x×X]\s*)?(\d+(?:[.,]\d+)?)$/.exec(b);
    if (!m) { erori.push(`„${b}" nu e o lățime (ex. 600 sau 3x600)`); continue; }
    const nr = m[1] ? parseInt(m[1], 10) : 1;
    const lat = Math.round(parseFloat(m[2].replace(",", ".")));
    if (!(lat >= minim && lat <= maxim)) { erori.push(`lățimea ${lat} mm e în afara intervalului ${minim}–${maxim} mm`); continue; }
    if (!(nr >= 1 && nr <= maxBucati)) { erori.push(`numărul ${nr} nu e valid (1–${maxBucati})`); continue; }
    for (let i = 0; i < nr; i++) latimi.push(lat);
  }
  if (latimi.length > maxBucati) { erori.push(`prea multe corpuri (${latimi.length}); maximul e ${maxBucati}`); latimi.length = maxBucati; }
  return { latimi, erori };
}

/* Corpurile unei serii: pentru fiecare lățime un corp nou din `fabrica(tipId)` cu lățimea setată.
   Ultimul corp poate primi „umplere" sau „laterală văzută" prin `opt.capete`: "st" | "dr" | "ambele" | "fara". */
export function corpuriDinSerie(tipId, text, fabrica, opt = {}) {
  const { latimi, erori } = parseazaSerie(text, opt);
  const corpuri = latimi.map((lat, i) => {
    const c = fabrica(tipId);
    c.latime = lat;
    c.nume = `${(tipDef(tipId) || TIPURI_CORPURI.custom).nume} ${lat}`;
    if (opt.capete === "st" || opt.capete === "ambele") { if (i === 0) c.optiuni.lateralaVazutaSt = true; }
    if (opt.capete === "dr" || opt.capete === "ambele") { if (i === latimi.length - 1) c.optiuni.lateralaVazutaDr = true; }
    return c;
  });
  return { corpuri, erori };
}

/* ---------------------------------------------------------------------
   ȘABLOANE DE CAMERĂ: un șablon = tipul camerei + opțiunile ei + corpurile (fără id-uri, fără materiale).
   Materialele se iau la inserare din materialele implicite ale ofertei.
   --------------------------------------------------------------------- */
export function sablonDinCamera(camera, corpuri, nume) {
  const curata = c => ({
    tip: c.tip, nume: c.nume, latime: c.latime, latime2: c.latime2, inaltime: c.inaltime, adancime: c.adancime,
    polite: c.polite, usi: c.usi, sertare: c.sertare, bara: !!c.bara, inaltimeUsi: c.inaltimeUsi || 0,
    optiuni: { ...(c.optiuni || {}) }, cantitate: Math.max(1, Math.round(num(c.cantitate, 1)))
  });
  /* id-ul vine din nume, cu diacriticele transliterate: „Bucătărie mică" și „Bucatarie mare" nu mai ajung
     la același id (înainte diacriticele erau șterse, deci nume diferite se suprascriau între ele).
     Un nume repetat înseamnă „actualizează șablonul"; serverul refuză să suprascrie un nume diferit. */
  const slug = String(nume || camera.nume || "sablon").toLowerCase()
    .replace(/[ăâà]/g, "a").replace(/[îì]/g, "i").replace(/[șş]/g, "s").replace(/[țţ]/g, "t").replace(/[éèê]/g, "e").replace(/[öô]/g, "o").replace(/[üû]/g, "u")
    .replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40) || "sablon";
  return {
    id: `sab_${slug}`,
    nume: nume || camera.nume || "Șablon",
    tipCamera: camera.tip || "general",
    optiuniCamera: { ...(camera.optiuni || {}) },
    corpuri: corpuri.map(curata)
  };
}

/* Corpurile unui șablon, pregătite pentru o cameră existentă: materialele vin din `materiale` (implicitele ofertei). */
export function corpuriDinSablon(sablon, cameraId, fabrica) {
  return (sablon.corpuri || []).map(s => {
    const c = fabrica(s.tip);
    Object.assign(c, {
      cameraId, nume: s.nume || c.nume,
      latime: num(s.latime, c.latime), latime2: num(s.latime2, c.latime2), inaltime: num(s.inaltime, c.inaltime), adancime: num(s.adancime, c.adancime),
      polite: num(s.polite, c.polite), usi: num(s.usi, c.usi), sertare: num(s.sertare, c.sertare), bara: !!s.bara,
      inaltimeUsi: num(s.inaltimeUsi, c.inaltimeUsi || 0), cantitate: Math.max(1, Math.round(num(s.cantitate, 1))),
      /* un șablon vechi poate purta opțiuni care nu se aplică tipului (sau valori inventate de enum):
         păstrăm doar ce e permis, ca inserarea din șablon să nu aducă blat fantomă */
      optiuni: curataOptiuni(s.tip, { ...OPTIUNI_IMPLICITE, ...(c.optiuni || {}), ...(s.optiuni || {}) })
    });
    return c;
  });
}

/* ---------------------------------------------------------------------
   ESTIMARE PE METRU LINIAR (ofertă la telefon): compoziții standard pe tip de cameră.
   Fiecare compoziție spune ce corpuri intră pe fiecare metru liniar de front.
   --------------------------------------------------------------------- */
export const COMPOZITII = {
  bucatarie: {
    nume: "Bucătărie (bază + suspendate + blat)",
    /* pe un modul de 600 mm: un corp de bază (unul din patru cu sertare) și un suspendat */
    module: [
      { tip: "buc_baza", latime: 600, pondere: 0.75 },
      { tip: "buc_sertare", latime: 600, pondere: 0.25 },
      { tip: "buc_suspendat", latime: 600, pondere: 1 }
    ],
    camera: { cornisa: false, bandouLed: false }
  },
  dormitor: { nume: "Dulap dormitor (batant, cu bară și polițe)", module: [{ tip: "dor_dulap", latime: 1000, pondere: 1 }], camera: {} },
  dressing: { nume: "Dressing (module deschise: polițe, bară, sertare)", module: [{ tip: "dre_modul_polite", latime: 600, pondere: 0.5 }, { tip: "dre_modul_bara", latime: 1000, pondere: 0.35 }, { tip: "dre_modul_sertare", latime: 600, pondere: 0.15 }], camera: {} },
  living: { nume: "Living (comodă TV + bibliotecă)", module: [{ tip: "liv_comoda_tv", latime: 1600, pondere: 0.45, maxBuc: 1 }, { tip: "liv_biblioteca", latime: 900, pondere: 0.55 }], camera: {} },
  hol: { nume: "Hol (dulap + pantofar)", module: [{ tip: "hol_dulap", latime: 600, pondere: 0.7 }, { tip: "hol_pantofar", latime: 800, pondere: 0.3 }], camera: {} },
  baie: { nume: "Baie (mască lavoar + coloană)", module: [{ tip: "bai_masca", latime: 600, pondere: 0.7 }, { tip: "bai_coloana", latime: 350, pondere: 0.3 }], camera: {} },
  birou: { nume: "Birou (masă + corp sertare + etajeră)", module: [{ tip: "bir_birou", latime: 1400, pondere: 0.45, maxBuc: 1 }, { tip: "bir_corp_sertare", latime: 400, pondere: 0.2, maxBuc: 2 }, { tip: "bir_etajera", latime: 800, pondere: 0.35 }], camera: {} }
};

/* Câte corpuri din fiecare modul intră pe un rând de lungimea dată.
   Se adaugă mereu modulul care e cel mai „în urmă" față de metrii care i se cuvin după pondere (deficit în mm),
   iar un modul se adaugă doar dacă rândul nu depășește lungimea cerută cu mai mult de `tol`.
   Așa compoziția respectă ponderile (nu se umple cu cel mai îngust modul) și prețul crește cu lungimea. */
export function distribuieModule(module, lungimeMm, tol = 0.08) {
  const lista = (module || []).filter(m => m && num(m.latime, 0) > 0 && num(m.pondere, 1) > 0);
  if (!lista.length || !(lungimeMm > 0)) return [];
  const sumaPonderi = lista.reduce((s, m) => s + num(m.pondere, 1), 0);
  const stare = lista.map(m => ({ m, buc: 0, tinta: lungimeMm * num(m.pondere, 1) / sumaPonderi }));
  const maxim = lungimeMm * (1 + tol);
  let folosit = 0;
  /* Modulul principal (cea mai mare pondere) trebuie să existe: un birou de 1 m e o masă de 1 m, nu o etajeră.
     Dacă nu încape la lățimea standard, se face la lățimea cerută — altfel prețul pe ml ar sări aiurea
     (1 m de birou = etajeră scumpă, 1,4 m = doar masă ieftină). */
  const principal = stare.reduce((x, y) => (num(x.m.pondere, 1) >= num(y.m.pondere, 1) ? x : y));
  if (principal.m.latime > maxim && lungimeMm >= principal.m.latime * 0.6) {
    principal.latimeCustom = Math.max(300, Math.round(lungimeMm));
    principal.buc = 1;
    folosit += principal.latimeCustom;
  }
  for (let pas = 0; pas < 500; pas++) {
    let cel = null, celDeficit = -Infinity;
    for (const x of stare) {
      if (folosit + x.m.latime > maxim) continue;                 // nu depășim lungimea cerută
      if (x.m.maxBuc && x.buc >= x.m.maxBuc) continue;            // module unicat (o masă de birou, o comodă TV)
      const deficit = x.tinta - x.buc * x.m.latime;               // în mm: cât îi mai „datorăm" modulului
      if (deficit > celDeficit) { cel = x; celDeficit = deficit; }
    }
    if (!cel || celDeficit <= -cel.m.latime / 2) break;           // toate modulele și-au depășit ținta cu ≥ ½ modul
    cel.buc += 1;
    folosit += cel.m.latime;
  }
  const rezultat = stare.filter(x => x.buc > 0).map(x => ({ modul: x.latimeCustom ? { ...x.m, latime: x.latimeCustom } : x.m, buc: x.buc }));
  const golRamas = Math.round(lungimeMm - folosit);
  if (!folosit) {   /* nici modulul principal nu se poate face la lățimea cerută: un singur corp, la măsură */
    return [{ modul: { ...principal.m, latime: Math.max(300, Math.round(lungimeMm)) }, buc: 1 }];
  }
  if (golRamas >= 200) {
    /* ce rămâne neacoperit (≥ 200 mm) devine un corp la măsură din modulul principal, ca în atelier —
       nu un gol în ofertă și nici un modul scump strecurat la coadă */
    rezultat.push({ modul: { ...principal.m, latime: golRamas }, buc: 1 });
  }
  return rezultat;
}
/* Estimarea pentru `ml` metri liniari dintr-un tip de cameră, cu materialele date.
   Prețul e calculat cu ACELAȘI lanț ca o ofertă reală (totaluriOferta: adaosuri pe categorii, rotunjire pe linie,
   elemente de cameră, taxare pe plăci întregi dacă e activată), ca estimarea de la telefon să fie onorabilă. */
export function estimarePeMetru(tipCamera, ml, cat, fabrica, opt = {}) {
  const comp = (Object.hasOwn(COMPOZITII, tipCamera) ? COMPOZITII[tipCamera] : null) || COMPOZITII.bucatarie;
  const metri = Math.max(0.6, num(ml, 3));
  const avertizari = [];
  const corpuri = [];
  /* modulele se grupează pe rânduri: la bucătărie corpurile suspendate sunt al doilea rând, deasupra bazei,
     deci nu consumă aceiași metri liniari */
  const randuri = new Map();
  for (const m of comp.module) {
    const cheie = m.rand || ((tipDef(m.tip) || {}).superior ? "sus" : "jos");
    if (!randuri.has(cheie)) randuri.set(cheie, []);
    randuri.get(cheie).push(m);
  }
  const construit = {};
  for (const [cheie, module] of randuri) {
    let lungimeRand = 0;
    for (const { modul, buc } of distribuieModule(module, metri * 1000)) {
      for (let i = 0; i < buc; i++) {
        const c = fabrica(modul.tip);
        c.latime = modul.latime;
        c.cameraId = "estimare";
        corpuri.push(c);
        lungimeRand += modul.latime;
      }
    }
    construit[cheie] = lungimeRand / 1000;
  }
  if (!corpuri.length) avertizari.push(`Compoziția „${comp.nume}" nu are module cu pondere — nu s-a putut estima.`);
  const mlConstruit = Math.max(0, ...Object.values(construit).map(v => num(v, 0)));
  if (mlConstruit > 0 && Math.abs(mlConstruit - metri) / metri > 0.08) {
    avertizari.push(`Compoziția acoperă ${mlConstruit.toFixed(2)} ml din ${metri.toFixed(2)} ml ceruți (corpurile vin în lățimi fixe) — prețul e pentru lungimea acoperită.`);
  }
  const camera = { id: "estimare", tip: tipCamera, nume: comp.nume, optiuni: { ...comp.camera, ...(opt.optiuniCamera || {}) } };
  const oferta = { camere: [camera], corpuri, extra: [], ajustari: {} };
  /* exact lanțul de preț al unei oferte reale, inclusiv taxarea pe plăci întregi */
  const optCalcul = { ...opt };
  if ((cat.setari || {}).taxarePlaci === "placiIntregi") {
    const deb = listaDebitare(oferta, cat, opt);
    optCalcul.placiNesting = {};
    for (const g of Object.values(deb.peMaterial)) if (g.nesting) optCalcul.placiNesting[g.id] = { nrPlaci: g.nesting.nrPlaci };
  }
  const t = totaluriOferta(oferta, cat, optCalcul);
  const pentruMl = mlConstruit > 0 ? mlConstruit : metri;
  return {
    compozitie: comp.nume, corpuri, camera, ml: metri, mlConstruit: Math.round(pentruMl * 100) / 100,
    ore: t.ore, cost: Math.round(t.cost * 100) / 100, produse: Math.round(t.produse * 100) / 100,
    net: Math.round(t.net * 100) / 100, final: t.final,
    pePmlNet: Math.round(t.net / pentruMl), pePmlFinal: Math.round(t.final / pentruMl),
    raportMateriale: t.raportMateriale,
    raportTinta: t.raportTinta,
    avertizari: [...avertizari, ...(t.camereCalc.estimare ? t.camereCalc.estimare.avertizari : [])]
  };
}
/* Materialele implicite ale unei oferte (primul PAL/blat activ dacă nu s-a ales nimic) */
export function materialeImplicite(cat, alese = {}) {
  const pal = primulActiv(cat.pal) || {};
  const blat = primulActiv(cat.blaturi) || {};
  const exista = (id, lista) => !!id && (lista || []).some(x => x.id === id);
  return {
    palId: exista(alese.palId, [...(cat.pal || []), ...(cat.mdf || [])]) ? alese.palId : pal.id,
    palFrontId: exista(alese.palFrontId, [...(cat.pal || []), ...(cat.mdf || [])]) ? alese.palFrontId : pal.id,
    blatId: exista(alese.blatId, cat.blaturi) ? alese.blatId : blat.id
  };
}

/* ---------------------------------------------------------------------
   RĂSPUNSUL AI (schema v2: camere → pereți → corpuri) → rânduri editabile pentru tabelul de confirmare.
   Numele opțiunilor din schemă (snake_case) se traduc în cele ale aplicației.
   --------------------------------------------------------------------- */
export const OPT_AI = {
  deschidere: "deschidere", tip_sertar: "tipSertar", soclu: "soclu", sub_blat: "subBlat", contrablat: "contrablat",
  decupaje: "decupaje", led: "led", sticla: "sticla", spate_vazut: "spateVazut", usi_stivuite: "usiStivuite",
  laterala_vazuta_st: "lateralaVazutaSt", laterala_vazuta_dr: "lateralaVazutaDr"
};

export function randuriDinRaspunsAI(date) {
  const intreg = v => Math.max(0, Math.round(num(v, 0)));
  const randDin = (c, camera, perete) => {
    const tip = esteTip(c.tip) ? c.tip : "custom";
    const def = TIPURI_CORPURI[tip];
    const d = def.dims;
    /* Opțiunile se aplică DOAR dacă tipul le are: altfel AI-ul pune sub_blat pe un corp suspendat
       și oferta primește blat fantomă (la fel nisa pe un tip fără nișă, care ar anula panoul median). */
    const permise = new Set(optiuniPermise(tip));
    const optiuni = {};
    const ignorate = [];
    for (const [aiKey, appKey] of Object.entries(OPT_AI)) {
      const v = (c.optiuni || {})[aiKey];
      if (v === undefined || v === null || v === "") continue;
      if (!permise.has(appKey)) { ignorate.push(aiKey); continue; }
      if (appKey === "decupaje") optiuni[appKey] = intreg(v);
      else if (appKey === "deschidere") { if (typeof v === "string" && Object.hasOwn(OPTIUNI_DESCHIDERE, v)) optiuni[appKey] = v; else ignorate.push(aiKey); }
      else if (appKey === "tipSertar") { if (typeof v === "string" && Object.hasOwn(OPTIUNI_SERTAR, v)) optiuni[appKey] = v; else ignorate.push(aiKey); }
      else if (appKey === "soclu") { if (typeof v === "string" && Object.hasOwn(OPTIUNI_SOCLU, v)) optiuni[appKey] = v; else ignorate.push(aiKey); }
      else optiuni[appKey] = !!v;
    }
    const nisa = permise.has("nisa") ? num(c.nisa_mm, 0) : 0;
    if (nisa > 0) optiuni.nisa = nisa;
    return {
      include: true, tip, nume: c.nume || TIPURI_CORPURI[tip].nume,
      camera: (camera && camera.nume) || "Cameră",
      tipCamera: CAMERE_TIPURI.some(x => x.tip === (camera || {}).tip) ? camera.tip : "general",
      perete: perete ? (perete.eticheta || "") : "",
      latime: num(c.latime_mm, d.latime), latime2: num(c.latime2_mm, d.latime2 || 0),
      inaltime: num(c.inaltime_mm, d.inaltime), adancime: num(c.adancime_mm, d.adancime),
      polite: intreg(c.nr_polite), usi: intreg(c.nr_usi), sertare: intreg(c.nr_sertare), bara: !!c.bara_haine,
      inaltimeUsi: num(c.inaltime_usi_mm, (def.implicite || {}).inaltimeUsi || 0), nisa,
      cantitate: Math.max(1, intreg(c.cantitate) || 1),
      optiuni, materialHint: c.material_hint || "", incredere: c.incredere || "",
      observatii: [c.observatii || "", ignorate.length ? `ignorat (tipul nu are): ${ignorate.join(", ")}` : ""].filter(Boolean).join(" · ")
    };
  };
  const randuri = [];
  if (Array.isArray(date.camere)) {
    date.camere.forEach(cam => (cam.pereti || []).forEach(p => (p.corpuri || []).forEach(c => randuri.push(randDin(c, cam, p)))));
  }
  /* compatibilitate cu răspunsuri vechi (o listă plată de corpuri, fără camere) */
  (date.corpuri || []).forEach(c => randuri.push(randDin(c, { nume: "Cameră", tip: "general" }, null)));
  return randuri;
}

/* Verifică dacă suma lățimilor de pe fiecare perete depășește lungimea peretelui (când e cunoscută) */
export function verificaPereti(date) {
  const probleme = [];
  (date.camere || []).forEach(cam => (cam.pereti || []).forEach(p => {
    const lung = num(p.lungime_mm, 0);
    if (!(lung > 0)) return;
    /* Suspendatele stau DEASUPRA corpurilor de bază: fiecare zonă are propriul buget de lungime,
       altfel orice bucătărie normală (bază + suspendate pe același perete) ar părea că nu încape. */
    const zone = { baza: 0, suspendat: 0 };
    (p.corpuri || []).forEach(c => {
      const def = tipDef(c.tip) || {};
      const zona = (def.suspendat || def.superior) ? "suspendat" : "baza";
      zone[zona] += num(c.latime_mm, 0) * Math.max(1, num(c.cantitate, 1));
    });
    for (const [zona, suma] of Object.entries(zone)) {
      if (suma > lung * 1.02) probleme.push({ camera: cam.nume, perete: p.eticheta || "", zona, lungime: lung, suma: Math.round(suma), diferenta: Math.round(suma - lung) });
    }
  }));
  return probleme;
}

/* Aplică materialele pe o listă de corpuri (toată oferta sau o cameră) */
export function aplicaMateriale(corpuri, materiale) {
  let n = 0;
  for (const c of corpuri) {
    if (materiale.palId) c.palId = materiale.palId;
    if (materiale.palFrontId) c.palFrontId = materiale.palFrontId;
    if (materiale.blatId) c.blatId = materiale.blatId;
    n++;
  }
  return n;
}
