/* Ajutoare comune pentru setul de aur al motorului de pret (OR-1).
   Le folosesc si generatorul (pe motorul vechi, inainte de mutare), si testele (pe pachet).
   Nu citesc niciun fisier: primesc catalogul si functiile motorului ca parametri. */

/* data fixa a testelor: avertizarea de preturi vechi si termenul nu depind de ziua rularii */
export const AZI = "2026-07-22";

/* copie adanca: testele isi pot modifica catalogul fara efecte intre ele */
export const clona = v => JSON.parse(JSON.stringify(v));

/* construieste un corp dintr-un tip, ca in aplicatia veche (portat din test/motor-harness.js de la dff43fe) */
export function corpDin(tipuri, tip, suprascrieri = {}, cat) {
  const { TIPURI_CORPURI, OPTIUNI_IMPLICITE } = tipuri;
  const def = TIPURI_CORPURI[tip] || TIPURI_CORPURI.custom;
  const imp = def.implicite || {};
  const optiuni = {};
  for (const k of Object.keys(OPTIUNI_IMPLICITE)) optiuni[k] = k in imp ? imp[k] : OPTIUNI_IMPLICITE[k];
  const { optiuni: optSupra, ...rest } = suprascrieri;
  return {
    id: "test",
    tip,
    cameraId: "cam",
    nume: def.nume,
    latime: def.dims.latime,
    latime2: def.dims.latime2 || 0,
    inaltime: def.dims.inaltime,
    adancime: def.dims.adancime,
    polite: imp.polite || 0,
    usi: imp.usi || 0,
    sertare: imp.sertare || 0,
    bara: !!imp.bara,
    inaltimeUsi: imp.inaltimeUsi || 0,
    optiuni: { ...optiuni, ...(optSupra || {}) },
    palId: cat.pal[0].id,
    palFrontId: cat.pal[0].id,
    blatId: ((cat.blaturi || [])[0] || {}).id,
    cantitate: 1,
    ...rest
  };
}

/* Variantele de catalog: setari suprascrise si articole scoase. Stau si in fisierele de aur, ca testul sa le reia din date. */
export const VARIANTE = {
  baza: {},
  operatii: { setari: { manoperaMod: "operatii" } },
  imbinareConfirmat: { setari: { imbinare: "confirmat" } },
  plintaPvc: { setari: { plintaAlteCamere: "pvc" } },
  adoorPartial: { faraFeronerie: ["adoor_amortizor", "adoor_profil_maner"] },
  adoorAbsent: { faraFeronerie: ["adoor_role"] },
  placiIntregi: { setari: { taxarePlaci: "placiIntregi" } },
  placiIntregiOperatii: { setari: { taxarePlaci: "placiIntregi", manoperaMod: "operatii" } }
};

export function aplicaVarianta(cat, varianta = {}) {
  const c = clona(cat);
  if (varianta.setari) c.setari = { ...c.setari, ...varianta.setari };
  if (varianta.faraFeronerie) c.feronerie = c.feronerie.filter(f => !varianta.faraFeronerie.includes(f.id));
  return c;
}

/* rotunjire la 6 zecimale in fisiere (tolerantele testelor sunt >= 1e-6) */
export const r6 = v => (typeof v === "number" && Number.isFinite(v) ? Math.round(v * 1e6) / 1e6 : v);

const linii = l => (l || [])
  .map(x => [x.id, x.lungime ?? null, r6(x.buc)])
  .sort((a, b) => String(a[0]).localeCompare(String(b[0])) || (a[1] ?? 0) - (b[1] ?? 0) || a[2] - b[2]);

/* ce se compara la un corp: totalul, vanzarea, orele, aria, reperele si liniile de necesar (id, lungime, cantitate) */
export function proiectCorp(r) {
  return {
    total: r6(r.costuri.total),
    vanzare: r.costuri.vanzare,
    ore: r6(r.ore),
    oreCorp: r6(r.oreCorp),
    oreOperatii: r6(r.oreOperatii),
    ariePal: r6(r.arii.corp + r.arii.front),
    repere: r.panouri.length,
    panouri: r.panouri.map(p => [p.nume, r6(p.l1), r6(p.l2), p.buc, p.mat]),
    feronerie: linii(r.liniiFeronerie),
    consumabile: linii(r.liniiConsumabile)
  };
}

/* Matricea de corpuri: pentru fiecare tip vizibil, valorile implicite si cate o optiune schimbata,
   pe catalogul de baza si pe manopera pe operatii; plinta si ÄDOOR si pe variantele lor de catalog. */
export function cazuriCorpuri(tipuri) {
  const { TIPURI_CORPURI, OPTIUNI_DESCHIDERE, OPTIUNI_SERTAR, OPTIUNI_SOCLU, optiuniPermise } = tipuri;
  const cazuri = [];
  const adauga = (tip, supra, varianta) => cazuri.push({ id: `${tip}#${cazuri.length}`, tip, supra, varianta });
  for (const [tip, def] of Object.entries(TIPURI_CORPURI)) {
    if (def.ascuns) continue;
    const opt = new Set(optiuniPermise(tip));
    const imp = def.implicite || {};
    const campuri = def.campuri || [];
    const S = [{}];
    if (opt.has("deschidere") && !def.deschidereFixa) {
      for (const d of Object.keys(OPTIUNI_DESCHIDERE)) if (d !== (imp.deschidere || "balamale")) S.push({ optiuni: { deschidere: d } });
    }
    if (opt.has("tipSertar")) {
      const n = campuri.includes("sertare") ? Math.max(imp.sertare || 0, 2) : (imp.sertare || 0);
      for (const ts of Object.keys(OPTIUNI_SERTAR)) S.push({ sertare: n, optiuni: { tipSertar: ts } });
    }
    if (opt.has("soclu")) {
      for (const s of Object.keys(OPTIUNI_SOCLU)) if (s !== (imp.soclu || "picioare")) S.push({ optiuni: { soclu: s } });
    }
    if (opt.has("imbinare")) {
      S.push({ optiuni: { imbinare: "confirmat" } });
      S.push({ optiuni: { imbinare: "demontabil" } });
    }
    for (const k of ["subBlat", "led", "sticla", "spateVazut", "flacon", "politaRotativa", "usiStivuite", "lateralaVazutaSt"]) {
      if (opt.has(k) && imp[k] !== true) S.push({ optiuni: { [k]: true } });
    }
    if (opt.has("contrablat")) S.push({ optiuni: { subBlat: true, contrablat: true } });
    if (opt.has("decupaje")) S.push({ optiuni: { subBlat: true, decupaje: 1 } });
    if (opt.has("nisa")) S.push({ optiuni: { nisa: 450 } });
    if (opt.has("umplereDr")) S.push({ optiuni: { umplereDr: 50 } });
    for (const s of S) {
      adauga(tip, s, "baza");
      adauga(tip, s, "operatii");
      const o = s.optiuni || {};
      if ((o.soclu || imp.soclu) === "plinta") adauga(tip, s, "plintaPvc");
      if ((o.deschidere || def.deschidereFixa || imp.deschidere) === "glisante") {
        adauga(tip, s, "adoorPartial");
        adauga(tip, s, "adoorAbsent");
      }
    }
    if (opt.has("imbinare")) adauga(tip, {}, "imbinareConfirmat");
  }
  return cazuri;
}

/* Ofertele cu mai multe corpuri (nivelul la care actioneaza taxarea pe placi intregi, blatul pe camera si termenul). */
export const OFERTE = {
  bucatarie: {
    camere: [{ id: "K", tip: "bucatarie", nume: "Bucatarie", optiuni: {} }],
    corpuri: [
      ["buc_baza", { optiuni: { subBlat: true } }],
      ["buc_sertare", { optiuni: { subBlat: true } }],
      ["buc_chiuveta", { optiuni: { subBlat: true, decupaje: 1 } }],
      ["buc_colt", { optiuni: { subBlat: true } }],
      ["buc_suspendat", { cantitate: 2 }],
      ["buc_suspendat_clapeta", {}],
      ["buc_coloana", {}],
      ["buc_hota", {}]
    ].map(([tip, s], i) => ({ tip, supra: { ...s, id: `K${i + 1}`, cameraId: "K" } }))
  },
  dormitor: {
    camere: [{ id: "D", tip: "dormitor", nume: "Dormitor", optiuni: {} }],
    corpuri: [
      ["dor_dulap", { latime: 1800, usi: 4 }],
      ["dor_dulap_glisant", {}],
      ["dor_comoda", {}],
      ["dor_noptiera", { cantitate: 2 }],
      ["dor_supra", {}]
    ].map(([tip, s], i) => ({ tip, supra: { ...s, id: `D${i + 1}`, cameraId: "D" } }))
  },
  mixt: {
    camere: [
      { id: "L", tip: "living", nume: "Living", optiuni: {} },
      { id: "H", tip: "hol", nume: "Hol", optiuni: {} },
      { id: "B", tip: "baie", nume: "Baie", optiuni: {} }
    ],
    corpuri: [
      ["liv_comoda_tv", { optiuni: { soclu: "plinta" } }, "L"],
      ["liv_biblioteca", {}, "L"],
      ["liv_vitrina", { optiuni: { led: true } }, "L"],
      ["hol_pantofar", {}, "H"],
      ["hol_dulap", {}, "H"],
      ["hol_cuier", {}, "H"],
      ["bai_masca", { optiuni: { subBlat: true, decupaje: 1 } }, "B"],
      ["bai_oglinda", { optiuni: { led: true } }, "B"]
    ].map(([tip, s, cam], i) => ({ tip, supra: { ...s, id: `M${i + 1}`, cameraId: cam } }))
  }
};

export const AJUSTARI = {
  fara: {},
  procentMontaj: { discountTip: "procent", discountVal: 10, montajActiv: true, montajProcent: 8, transport: 150 },
  valoare: { discountTip: "lei", discountVal: 500 }
};

export function cazuriOferte() {
  const cazuri = [];
  for (const oferta of Object.keys(OFERTE)) {
    for (const varianta of ["baza", "placiIntregi", "operatii", "placiIntregiOperatii"]) {
      for (const ajustari of Object.keys(AJUSTARI)) cazuri.push({ id: `${oferta}/${varianta}/${ajustari}`, oferta, varianta, ajustari });
    }
  }
  return cazuri;
}

export function construiesteOferta(tipuri, def, cat, ajustari = {}) {
  return {
    camere: clona(def.camere),
    corpuri: def.corpuri.map(c => corpDin(tipuri, c.tip, clona(c.supra), cat)),
    extra: [],
    ajustari: clona(ajustari)
  };
}

/* placile intregi vin din nestingul listei de debitare, ca in aplicatia veche */
export function placiNestingDin(deb) {
  const placi = {};
  for (const g of Object.values(deb.peMaterial)) if (g.nesting) placi[g.id] = { nrPlaci: g.nesting.nrPlaci };
  return placi;
}

/* fn = { totaluri(oferta, cat, opt), debitare(oferta, cat, opt), necesar(oferta, cat, opt) } */
export function proiectOferta(fn, oferta, cat, azi = AZI) {
  const debPre = fn.debitare(oferta, cat, { azi });
  const opt = { azi, placiNesting: placiNestingDin(debPre) };
  const t = fn.totaluri(oferta, cat, opt);
  const deb = fn.debitare(oferta, cat, opt);
  const nec = fn.necesar(oferta, cat, opt);
  const plat = grupuri => linii(Object.values(grupuri || {}).flat());
  return {
    totaluri: {
      cost: r6(t.cost), materiale: r6(t.mat), feronerie: r6(t.fer), manopera: r6(t.man),
      produse: r6(t.produse), discount: r6(t.discount), montaj: r6(t.montaj), transport: r6(t.transport),
      net: r6(t.net), tva: r6(t.tva), final: r6(t.final), ore: r6(t.ore), ajustarePlaci: r6(t.ajustarePlaci)
    },
    livrare: {
      ore: r6(t.livrare.ore), oreZi: t.livrare.oreZi, zileLucru: t.livrare.zileLucru,
      zileAprovizionare: t.livrare.zileAprovizionare, zileTotal: t.livrare.zileTotal
    },
    camere: Object.entries(t.camereCalc).map(([id, rc]) => [id, r6(rc.cost.total), rc.blat.placi, rc.blat.imbinari, r6(rc.cornisaMl), r6(rc.ledMl)]),
    necesar: {
      placi: nec.placi.map(p => [p.id, p.placi, r6(p.arie)]),
      mdf: nec.mdf.map(p => [p.id, r6(p.arie)]),
      blaturi: nec.blaturi.map(b => [b.id, b.placi, b.imbinari, r6(b.ml)]),
      cant: [r6(nec.cant.cant04), r6(nec.cant.cant2), nec.cant.comanda04, nec.cant.comanda2],
      feronerie: plat(nec.feronerie),
      consumabile: plat(nec.consumabile)
    },
    debitare: {
      repere: deb.repere.length,
      peMaterial: Object.values(deb.peMaterial).map(g => [g.id, r6(g.arie), g.placiEstimate, g.nesting ? g.nesting.nrPlaci : null])
    }
  };
}
