/* =====================================================================
   spec.js — FurnitureSpec v1: contractul dintre planner-ul 3D (Three.js) și motorul de preț.
   Fără DOM și fără dependențe: importabil de server.js (/api/calcul), de teste și de planner.

   Un „spec" descrie CE se construiește (camere, pereți, corpuri parametrice, poziții, elemente de cameră),
   NU cât costă: prețurile vin din catalog. Geometria 3D e doar vizual — nu se deduc corpuri din mesh-uri.

   API:
     validateSpec(spec)                → { ok, erori[], avertizari[] }
     migreazaSpec(spec)                → spec adus la versiunea curentă
     deriveAdiacenta(camera, defaults)  → adiacențe și laturi văzute calculate din poziții
     specToOferta(spec, catalog)        → { camere, corpuri, extra, ajustari, avertizari } pentru motor
     ofertaToSpec(oferta, catalog)      → spec (dus-întors cu specToOferta)
   Convenții: milimetri, plan XY (Z în sus), pereți ca segmente from→to, corpurile poziționate pe perete
   (wallId + offset de la wall.from + elevation = cota de jos a corpului). Vezi docs/furniture-spec.v1.example.json.
   ===================================================================== */
import { TIPURI_CORPURI, OPTIUNI_IMPLICITE, CAMERE_TIPURI, OPTIUNI_DESCHIDERE, OPTIUNI_SERTAR, OPTIUNI_SOCLU, OPTIUNI_IMBINARE, esteTip, tipDef, optiuniPermise } from "./tipuri-corpuri.js";
import { num, primulActiv, G, OPTIUNI_CAMERA_IMPLICITE, inaltimePlintaPentru } from "./motor.js";

export const SPEC_SCHEMA = "ofertare-rapida.furniture-spec";
export const SPEC_VERSIUNE = "1.0.0";

/* numele opțiunilor din spec (contract public, camelCase englezit unde e stabilit în exemplu) → opțiunile motorului */
export const OPT_SPEC = {
  deschidere: "deschidere", tipSertar: "tipSertar", soclu: "soclu", subBlat: "subBlat", contrablat: "contrablat",
  decupaje: "decupaje", led: "led", sticla: "sticla", spateVazut: "spateVazut", flacon: "flacon",
  politaRotativa: "politaRotativa", usiStivuite: "usiStivuite", nisa: "nisa",
  lateralaVazutaSt: "lateralaVazutaSt", lateralaVazutaDr: "lateralaVazutaDr", umplereSt: "umplereSt", umplereDr: "umplereDr",
  imbinare: "imbinare"
};

export const IMPLICITE_SPEC = {
  grosimeCorp: 18, rostFront: 2, inaltimePlinta: 120, retragerePlinta: 60,
  latimeMaxUmplere: 150, tolerantaAdiacenta: 3, politicaLateralaVazuta: "panouCapat",
  cotaJosSuspendate: 1450
};

/* Materialele acceptate într-un spec: cheile în engleză (contractul) și sinonimele românești (ca în exemplu).
   Spatele (PFL) și cantul NU se aleg per corp — vin din catalog; dacă sunt trimise, se spune explicit că se ignoră. */
export const MAT_SPEC = { carcass: "carcass", corp: "carcass", carcasa: "carcass", front: "front", fronturi: "front", countertop: "countertop", blat: "countertop" };
export const MAT_IGNORATE = ["spate", "back", "cantSubtire", "cantGros", "edge", "edgeThin", "edgeThick"];

export function normalizeazaMateriale(mat, unde = "materials", avertizari = []) {
  const rez = {};
  if (!mat || typeof mat !== "object") return rez;
  for (const [k, v] of Object.entries(mat)) {
    if (v === undefined || v === null || v === "") continue;
    const cheie = MAT_SPEC[k];
    if (cheie) { if (rez[cheie] === undefined) rez[cheie] = v; continue; }
    if (MAT_IGNORATE.includes(k)) avertizari.push(`${unde}.${k} se ignoră: spatele și cantul se aleg din catalog, nu din spec.`);
    else avertizari.push(`${unde}.${k} e ignorat (material necunoscut în contract).`);
  }
  return rez;
}

/* numele românești ale electrocasnicelor, ca să nu apară „hob" pe oferta clientului */
export const NUME_ELECTROCASNIC = {
  sink: "Chiuvetă", chiuveta: "Chiuvetă", hob: "Plită", plita: "Plită", oven: "Cuptor", cuptor: "Cuptor",
  hood: "Hotă", hota: "Hotă", fridge: "Frigider", frigider: "Frigider", dishwasher: "Mașină de spălat vase",
  washer: "Mașină de spălat", microwave: "Cuptor cu microunde", freezer: "Congelator", tap: "Baterie", baterie: "Baterie"
};

/* ------------------------------ VALIDARE ------------------------------ */
export function validateSpec(spec) {
  const erori = [], avertizari = [];
  const E = m => erori.push(m), A = m => avertizari.push(m);
  if (!spec || typeof spec !== "object" || Array.isArray(spec)) return { ok: false, erori: ["specul nu este un obiect"], avertizari };
  if (spec.schema !== SPEC_SCHEMA) E(`schema trebuie să fie „${SPEC_SCHEMA}" (primit: ${JSON.stringify(spec.schema)})`);
  if (!/^\d+\.\d+\.\d+$/.test(String(spec.version || ""))) E(`version trebuie să fie semver (primit: ${JSON.stringify(spec.version)})`);
  else if (parseInt(String(spec.version), 10) > parseInt(SPEC_VERSIUNE, 10)) E(`versiunea ${spec.version} e mai nouă decât cea suportată (${SPEC_VERSIUNE})`);
  if (spec.units && spec.units !== "mm") E(`units trebuie să fie „mm" (primit: ${JSON.stringify(spec.units)})`);
  if (!Array.isArray(spec.rooms) || !spec.rooms.length) E("rooms lipsește sau e gol");
  if (spec.defaults && spec.defaults.materiale) normalizeazaMateriale(spec.defaults.materiale, "defaults.materiale", avertizari);

  const idCamere = new Set(), idCorpuri = new Set();
  (Array.isArray(spec.rooms) ? spec.rooms : []).forEach((r, i) => {
    const unde = `rooms[${i}]`;
    if (!r || typeof r !== "object") { E(`${unde} nu este un obiect`); return; }
    if (!r.id) E(`${unde}.id lipsește`);
    else if (idCamere.has(r.id)) E(`${unde}.id „${r.id}" e duplicat`);
    else idCamere.add(r.id);
    if (!r.type) A(`${unde}.type lipsește — se folosește „general" (fără regulile de bucătărie: restul de placă de blat nu se mai taxează)`);
    else if (!CAMERE_TIPURI.some(c => c.tip === r.type) && r.type !== "general") A(`${unde}.type „${r.type}" nu e un tip de cameră cunoscut — se folosește „general" (fără regulile de bucătărie)`);
    if (r.options && typeof r.options === "object") {
      for (const k2 of Object.keys(r.options)) if (!Object.hasOwn(OPTIUNI_CAMERA_IMPLICITE, k2)) A(`${unde}.options.${k2} e ignorat (opțiune de cameră necunoscută: ${Object.keys(OPTIUNI_CAMERA_IMPLICITE).join(" | ")})`);
    }
    const idPereti = new Set();
    (Array.isArray(r.walls) ? r.walls : []).forEach((w, j) => {
      if (!w || !w.id) { E(`${unde}.walls[${j}].id lipsește`); return; }
      if (idPereti.has(w.id)) E(`${unde}.walls[${j}].id „${w.id}" e duplicat`);
      idPereti.add(w.id);
      for (const cap of ["from", "to"]) {
        if (!Array.isArray(w[cap]) || w[cap].length !== 2 || w[cap].some(v => !Number.isFinite(num(v, NaN)))) E(`${unde}.walls[${j}].${cap} trebuie să fie [x, y] în mm`);
      }
    });
    if (!Array.isArray(r.cabinets) || !r.cabinets.length) A(`${unde} nu are corpuri`);
    (Array.isArray(r.cabinets) ? r.cabinets : []).forEach((c, k) => {
      const u = `${unde}.cabinets[${k}]`;
      if (!c || typeof c !== "object") { E(`${u} nu este un obiect`); return; }
      if (!c.id) E(`${u}.id lipsește`);
      else if (idCorpuri.has(c.id)) E(`${u}.id „${c.id}" e duplicat`);
      else idCorpuri.add(c.id);
      if (!c.type) E(`${u}.type lipsește`);
      else if (!esteTip(c.type)) E(`${u}.type „${c.type}" nu e un tip cunoscut (vezi GET /api/registry)`);
      const d = c.dims || {};
      for (const [cheie, minim] of [["w", 50], ["h", 50], ["d", 10]]) {
        if (cheie in d && !(num(d[cheie], 0) >= minim)) E(`${u}.dims.${cheie} = ${JSON.stringify(d[cheie])} nu e o dimensiune validă (≥ ${minim} mm)`);
      }
      /* un corp de 60 × 82 e un spec în cm trimis ca mm: trece validarea, dar ar da o ofertă de nimic */
      if (num(d.w, 1000) < 200 && num(d.h, 1000) < 200) A(`${u}.dims (${num(d.w, 0)} × ${num(d.h, 0)}) pare să fie în cm — contractul cere milimetri`);
      if (c.placement) {
        const p = c.placement;
        if (p.wallId && !idPereti.has(p.wallId)) E(`${u}.placement.wallId „${p.wallId}" nu există în rooms[${i}].walls`);
        if ("offset" in p && !Number.isFinite(num(p.offset, NaN))) E(`${u}.placement.offset nu e număr`);
        if ("elevation" in p && !Number.isFinite(num(p.elevation, NaN))) E(`${u}.placement.elevation nu e număr`);
      }
      if (c.options && typeof c.options === "object") {
        const permise = new Set(optiuniPermise(c.type));
        for (const [k2, v2] of Object.entries(c.options)) {
          if (!(k2 in OPT_SPEC)) { A(`${u}.options.${k2} e ignorat (opțiune necunoscută)`); continue; }
          /* valorile din enum se verifică: „plinth" în loc de „plinta" ar scoate plinta din ofertă în silență */
          const enumuri = { deschidere: OPTIUNI_DESCHIDERE, tipSertar: OPTIUNI_SERTAR, soclu: OPTIUNI_SOCLU, imbinare: OPTIUNI_IMBINARE }[k2];
          if (enumuri && v2 !== "" && !Object.hasOwn(enumuri, v2)) E(`${u}.options.${k2} = ${JSON.stringify(v2)} nu e o valoare acceptată (${Object.keys(enumuri).join(" | ")})`);
          if (v2 !== undefined && v2 !== null && v2 !== "" && v2 !== false && !permise.has(OPT_SPEC[k2]) && esteTip(c.type)) {
            A(`${u}.options.${k2} se ignoră: tipul „${c.type}" nu are această opțiune`);
          }
        }
      }
      if (c.params && typeof c.params === "object") {
        for (const k2 of Object.keys(c.params)) if (!["polite", "usi", "sertare", "bara", "inaltimeUsi"].includes(k2)) A(`${u}.params.${k2} e ignorat`);
      }
      if (c.materials && typeof c.materials === "object") normalizeazaMateriale(c.materials, `${u}.materials`, avertizari);
    });
    (Array.isArray(r.appliances) ? r.appliances : []).forEach((a, k) => {
      if (a && a.hostCabinetId && !idCorpuri.has(a.hostCabinetId)) A(`${unde}.appliances[${k}].hostCabinetId „${a.hostCabinetId}" nu e un corp din spec`);
    });
    (Array.isArray(r.runs) ? r.runs : []).forEach((run, k) => {
      if (!run || !run.kind) { A(`${unde}.runs[${k}].kind lipsește — se ignoră`); return; }
      if (!["countertop", "plinth", "cornice", "lighting"].includes(run.kind)) A(`${unde}.runs[${k}].kind „${run.kind}" nu e cunoscut — se ignoră`);
      (run.members || []).forEach(m => { if (!idCorpuri.has(m)) A(`${unde}.runs[${k}] conține corpul necunoscut „${m}"`); });
    });
  });
  return { ok: !erori.length, erori, avertizari };
}

/* ------------------------------ MIGRARE ------------------------------ */
export function migreazaSpec(spec) {
  const s = JSON.parse(JSON.stringify(spec || {}));
  if (!s.schema) s.schema = SPEC_SCHEMA;
  if (!s.version) s.version = SPEC_VERSIUNE;
  if (!s.units) s.units = "mm";
  if (!Array.isArray(s.rooms)) s.rooms = [];
  s.defaults = { ...IMPLICITE_SPEC, ...(s.defaults || {}) };
  s.rooms.forEach((r, i) => {
    if (!r.id) r.id = "R" + (i + 1);
    if (!r.type) r.type = "general";
    if (!Array.isArray(r.walls)) r.walls = [];
    if (!Array.isArray(r.cabinets)) r.cabinets = [];
    r.cabinets.forEach((c, k) => { if (!c.id) c.id = `${r.id}-C${k + 1}`; });
  });
  return s;
}

/* ------------------------------ ADIACENȚE ------------------------------
   Din pozițiile de pe pereți: vecinii din stânga/dreapta, laturile văzute și spațiile de umplere.
   Corpurile sunt grupate pe (perete, zonă): zona e „baza" / „suspendat" după cota de jos (elevation).
   Valorile explicite din spec (adjacency / exposed / attachments) au prioritate; la conflict se avertizează. */
export function deriveAdiacenta(camera, implicite = {}) {
  const def = { ...IMPLICITE_SPEC, ...implicite };
  const tol = num(def.tolerantaAdiacenta, 3);
  const maxUmplere = num(def.latimeMaxUmplere, 150);
  const cotaSus = num(def.cotaJosSuspendate, 1450);
  const rezultat = new Map(); // idCorp -> { stanga, dreapta, vazutSt, vazutDr, umplereSt, umplereDr }
  const avertizari = [];
  const pereti = new Map((camera.walls || []).map(w => [w.id, w]));
  const capete = w => (w && Array.isArray(w.from) && Array.isArray(w.to)
    ? [[num(w.from[0], 0), num(w.from[1], 0)], [num(w.to[0], 0), num(w.to[1], 0)]] : null);
  const lungimePerete = w => { const c = capete(w); return c ? Math.hypot(c[1][0] - c[0][0], c[1][1] - c[0][1]) : 0; };
  /* punctul comun al doi pereți, ca offset pe fiecare dintre ei: 0 = la wall.from, L = la wall.to */
  const junctie = (w1, w2) => {
    const a = capete(w1), b = capete(w2);
    if (!a || !b) return null;
    for (const i of [0, 1]) for (const j of [0, 1]) {
      if (Math.hypot(a[i][0] - b[j][0], a[i][1] - b[j][1]) <= 50) return { pe1: i === 0 ? 0 : lungimePerete(w1), pe2: j === 0 ? 0 : lungimePerete(w2) };
    }
    return null;
  };

  /* peretele care închide un capăt al peretelui dat (peretele perpendicular din colț): „C1 se oprește la W4",
     nu „la W1" — altfel adjacency-ul trimis de planner ar părea greșit la fiecare corp lipit de un colț. */
  const peretePerpendicular = (wallId, capat) => {
    const w = pereti.get(wallId), c = capete(w);
    if (!c) return wallId;
    const punct = capat === "a" ? c[0] : c[1];
    for (const alt of pereti.values()) {
      if (alt.id === wallId) continue;
      const ca = capete(alt);
      if (!ca) continue;
      if (ca.some(q => Math.hypot(q[0] - punct[0], q[1] - punct[1]) <= 50)) return alt.id;
    }
    return wallId;
  };

  /* Fiecare corp ocupă un interval pe un perete; corpurile de colț ocupă și un al doilea interval pe al doilea
     perete (brațul de după colț) — fără el, primul corp de după colț ar primi un panou de capăt fantomă. */
  const intervale = [];
  (camera.cabinets || []).forEach(c => {
    rezultat.set(c.id, { stanga: null, dreapta: null, vazutSt: false, vazutDr: false, umplereSt: 0, umplereDr: 0 });
    const p = c.placement || {};
    const d = (tipDef(c.type) || TIPURI_CORPURI.custom).dims;
    const off = num(p.offset, 0), lat = num((c.dims || {}).w, d.latime);
    const el = num(p.elevation, 0), h = num((c.dims || {}).h, d.inaltime);
    if (!p.wallId) return;
    if (off < -tol) avertizari.push(`Corpul „${c.id}" are offset negativ (${Math.round(off)} mm) pe peretele ${p.wallId}.`);
    const perete = pereti.get(p.wallId);
    const hPerete = num((perete || {}).height, 0);
    if (hPerete > 0 && el + h > hPerete + tol) avertizari.push(`Corpul „${c.id}" depășește înălțimea peretelui ${p.wallId} cu ${Math.round(el + h - hPerete)} mm.`);
    /* zona verticală: intervalul [jos, sus] — două rânduri de suspendate nu se mai amestecă între ele */
    const jos = el, sus = el + (h > 0 ? h : (el >= cotaSus ? 720 : 742));
    /* slotSt/slotDr: care capăt al intervalului alimentează „stânga" și care „dreapta" din opțiunile corpului.
       La un corp normal: capătul „a" = stânga, „b" = dreapta. La un corp de colț, capătul dinspre colț nu e un
       capăt al rândului (acolo continuă celălalt braț), deci rămâne nefolosit, iar brațul al doilea îl înlocuiește. */
    const principal = { id: c.id, wallId: p.wallId, a: off, b: off + lat, jos, sus, slotA: "stanga", slotB: "dreapta" };
    intervale.push(principal);
    const lat2 = num((c.dims || {}).w2, 0);
    if ((tipDef(c.type) || {}).forma === "colt" && !(p.secondWallId && lat2 > 0)) {
      avertizari.push(`Corpul de colț „${c.id}" nu are ${p.secondWallId ? "dims.w2" : "placement.secondWallId"} — brațul al doilea nu poate fi plasat, deci adiacențele și capetele văzute de după colț sunt greșite.`);
    }
    if (p.secondWallId && lat2 > 0) {
      const p2 = pereti.get(p.secondWallId);
      const L2 = lungimePerete(p2);
      const j = junctie(perete, p2);
      if (!j) avertizari.push(`Corpul de colț „${c.id}" cere pereții ${p.wallId} și ${p.secondWallId}, dar ei nu se ating — brațul al doilea s-a pus la începutul peretelui.`);
      const colțLaB = !j || j.pe1 > tol;            // colțul e la capătul „b" al brațului principal
      const laInceput = !j || j.pe2 <= tol;         // brațul al doilea pornește din colț, la începutul peretelui 2
      const a2 = laInceput ? 0 : Math.max(0, L2 - lat2);
      const slotBraț = colțLaB ? "dreapta" : "stanga";
      intervale.push({
        id: c.id, wallId: p.secondWallId, a: a2, b: a2 + lat2, jos, sus,
        slotA: laInceput ? null : slotBraț, slotB: laInceput ? slotBraț : null
      });
      if (colțLaB) principal.slotB = null; else principal.slotA = null;
    }
  });

  const faraPerete = (camera.cabinets || []).filter(c => !((c.placement || {}).wallId));
  if (faraPerete.length) avertizari.push(`${faraPerete.length} corp(uri) fără perete în „${camera.name || camera.id}" (${faraPerete.map(c => c.id).join(", ")}) — adiacențele și capetele văzute nu pot fi deduse.`);
  for (const c of camera.cabinets || []) {
    const w = (c.placement || {}).wallId;
    if (w && !pereti.get(w)) avertizari.push(`Corpul „${c.id}" e pe peretele „${w}", care nu are geometrie (from/to) — adiacențele nu pot fi deduse.`);
  }

  const peWall = new Map();
  for (const s of intervale) { if (!pereti.get(s.wallId)) continue; if (!peWall.has(s.wallId)) peWall.set(s.wallId, []); peWall.get(s.wallId).push(s); }
  const raportate = new Set();
  for (const [wallId, lista] of peWall) {
    const L = lungimePerete(pereti.get(wallId));
    lista.sort((x, y) => x.a - y.a);
    for (const s of lista) {
      const r = rezultat.get(s.id);
      /* vecini = doar corpurile care se suprapun pe verticală (un suspendat nu e vecinul unui corp de bază) */
      const vecini = lista.filter(o => o.id !== s.id && Math.min(s.sus, o.sus) - Math.max(s.jos, o.jos) > 50);
      for (const o of vecini) {
        const suprapunere = Math.min(s.b, o.b) - Math.max(s.a, o.a);
        const cheie = [s.id, o.id].sort().join("|") + wallId;
        if (suprapunere > tol && !raportate.has(cheie)) { raportate.add(cheie); avertizari.push(`Corpurile „${s.id}" și „${o.id}" se suprapun cu ${Math.round(suprapunere)} mm pe peretele ${wallId}.`); }
      }
      const vecinSt = vecini.filter(o => o.b <= s.a + tol).sort((x, y) => y.b - x.b)[0];
      const vecinDr = vecini.filter(o => o.a >= s.b - tol).sort((x, y) => x.a - y.a)[0];
      /* capătul dinspre începutul peretelui */
      if (s.slotA) {
        const cheieVecin = s.slotA;
        const cheieVazut = s.slotA === "stanga" ? "vazutSt" : "vazutDr";
        const cheieUmpl = s.slotA === "stanga" ? "umplereSt" : "umplereDr";
        if (vecinSt) {
          const gol = s.a - vecinSt.b;
          r[cheieVecin] = { kind: "cabinet", id: vecinSt.id, gap: Math.round(gol) };
          /* golul dintre două corpuri aparține corpului din STÂNGA lui (ramura slotB de mai jos):
             altfel același gol primea două fâșii de umplere și rândul ieșea mai lung decât peretele */
          if (gol > tol && gol > maxUmplere) {
            const cheieGol = `gol|${vecinSt.id}|${s.id}`;
            if (!raportate.has(cheieGol)) { raportate.add(cheieGol); avertizari.push(`Spațiu de ${Math.round(gol)} mm între „${vecinSt.id}" și „${s.id}" — prea mare pentru o umplere (max. ${maxUmplere} mm).`); }
          }
        } else {
          const gol = s.a;
          r[cheieVecin] = { kind: "wall", id: peretePerpendicular(wallId, "a"), gap: Math.round(gol) };
          if (gol <= tol) r[cheieVazut] = false;
          else if (gol <= maxUmplere) r[cheieUmpl] = Math.round(gol);
          else r[cheieVazut] = true;
        }
      }
      /* capătul dinspre sfârșitul peretelui */
      if (s.slotB) {
        const cheieVecin = s.slotB;
        const cheieVazut = s.slotB === "stanga" ? "vazutSt" : "vazutDr";
        const cheieUmpl = s.slotB === "stanga" ? "umplereSt" : "umplereDr";
        if (vecinDr) {
          const gol = vecinDr.a - s.b;
          r[cheieVecin] = { kind: "cabinet", id: vecinDr.id, gap: Math.round(gol) };
          if (gol > tol) {
            if (gol <= maxUmplere) r[cheieUmpl] = Math.round(gol);   // umplerea e a corpului din stânga golului
            else {
              const cheieGol = `gol|${s.id}|${vecinDr.id}`;
              if (!raportate.has(cheieGol)) { raportate.add(cheieGol); avertizari.push(`Spațiu de ${Math.round(gol)} mm între „${s.id}" și „${vecinDr.id}" — prea mare pentru o umplere (max. ${maxUmplere} mm).`); }
            }
          }
        } else if (L > 0) {
          const gol = L - s.b;
          r[cheieVecin] = { kind: "wall", id: peretePerpendicular(wallId, "b"), gap: Math.round(gol) };
          if (gol < -tol) avertizari.push(`Corpul „${s.id}" depășește peretele ${wallId} cu ${Math.round(-gol)} mm.`);
          else if (gol <= tol) r[cheieVazut] = false;
          else if (gol <= maxUmplere) r[cheieUmpl] = Math.round(gol);
          else r[cheieVazut] = true;
        }
      }
    }
  }

  /* valorile explicite din spec au prioritate; semnalăm diferențele */
  (camera.cabinets || []).forEach(c => {
    const r = rezultat.get(c.id);
    const ex = c.exposed || {};
    for (const [latura, cheieR] of [["left", "vazutSt"], ["right", "vazutDr"]]) {
      if (latura in ex) {
        if (!!ex[latura] !== r[cheieR]) avertizari.push(`„${c.id}": planner-ul spune latura ${latura} ${ex[latura] ? "văzută" : "acoperită"}, pozițiile spun invers — s-a folosit valoarea din planner.`);
        r[cheieR] = !!ex[latura];
      }
    }
    /* adjacency explicit: folosit unde pozițiile nu spun nimic; la conflict câștigă planner-ul, cu avertizare */
    const adj = c.adjacency || {};
    for (const [latura, cheieR] of [["left", "stanga"], ["right", "dreapta"]]) {
      const v = adj[latura];
      if (!v || typeof v !== "object") continue;
      const dedus = r[cheieR];
      if (dedus && v.kind && v.id && (dedus.kind !== v.kind || dedus.id !== v.id)) {
        avertizari.push(`„${c.id}": planner-ul spune vecinul ${latura} = ${v.kind} „${v.id}", pozițiile spun ${dedus.kind} „${dedus.id}" — s-a folosit valoarea din planner.`);
      }
      r[cheieR] = { kind: v.kind || "cabinet", id: v.id || null, gap: Math.round(num(v.gap, dedus ? dedus.gap : 0)) };
    }
    (c.attachments || []).forEach(a => {
      if (a && a.kind === "filler") {
        if (a.side === "left") r.umplereSt = Math.max(0, num(a.width, 0));
        if (a.side === "right") r.umplereDr = Math.max(0, num(a.width, 0));
      }
    });
  });
  return { adiacente: rezultat, avertizari };
}

/* ------------------------------ SPEC → OFERTĂ ------------------------------ */
export function specToOferta(specBrut, cat, opt = {}) {
  const spec = migreazaSpec(specBrut);
  const v = validateSpec(spec);
  const avertizari = [...v.avertizari];
  if (!v.ok) return { ok: false, erori: v.erori, avertizari, camere: [], corpuri: [], extra: [] };

  const implicite = spec.defaults || {};
  /* Ce se onorează din defaults: latimeMaxUmplere, tolerantaAdiacenta, cotaJosSuspendate, materiale.
     Restul vine din catalog / din motor; dacă planner-ul cere altceva, o spunem cu valoarea reală. */
  const dateBrute = (specBrut && specBrut.defaults) || {};
  const valoriReale = { grosimeCorp: G, compartimentMax: num((cat.setari || {}).compartimentMax, 900) };
  /* plinta depinde de camere (120 bucătărie / 80 rest): se avertizează doar dacă valoarea nu corespunde niciunei camere din spec */
  if ("inaltimePlinta" in dateBrute) {
    const reale = [...new Set((spec.rooms || []).map(r => inaltimePlintaPentru(cat.setari, r && r.type)))];
    if (!reale.some(h => Math.abs(num(dateBrute.inaltimePlinta, h) - h) <= 0.5)) {
      avertizari.push(`defaults.inaltimePlinta = ${dateBrute.inaltimePlinta}, dar atelierul lucrează cu ${reale.join(" / ")} mm (din catalog, după tipul camerei) — s-a folosit plinta camerei.`);
    }
  }
  for (const [cheie, real] of Object.entries(valoriReale)) {
    if (cheie in dateBrute && Math.abs(num(dateBrute[cheie], real) - real) > 0.5) {
      avertizari.push(`defaults.${cheie} = ${dateBrute[cheie]}, dar atelierul lucrează cu ${real} (din catalog) — s-a folosit ${real}.`);
    }
  }
  const matImplicite = normalizeazaMateriale(implicite.materiale, "defaults.materiale", avertizari);
  const palRezerva = (primulActiv(cat.pal) || {}).id;
  const blatRezerva = (primulActiv(cat.blaturi) || {}).id;
  const materialValid = (id, grupe) => !!id && grupe.some(g => (cat[g] || []).some(x => x.id === id));
  const alegeMaterial = (id, rezerva, grupe, unde) => {
    if (!id) return rezerva;
    if (materialValid(id, grupe)) return id;
    avertizari.push(`${unde}: materialul „${id}" nu există în catalog — s-a folosit „${rezerva}".`);
    return rezerva;
  };

  const camere = [], corpuri = [], extra = [];
  const camereBrute = Array.isArray((specBrut || {}).rooms) ? specBrut.rooms : [];
  spec.rooms.forEach((r, i) => {
    /* tipul de cameră lipsă: migrarea îl pune „general", dar atunci se pierd regulile de bucătărie
       (restul de placă de blat nu se mai taxează) — deci o spunem răspicat */
    if (!((camereBrute[i] || {}).type)) avertizari.push(`rooms[${i}] („${r.name || r.id}") nu are type — s-a folosit „general", deci fără regulile de bucătărie (restul de placă de blat nu se taxează).`);
  });
  for (const r of spec.rooms) {
    const tip = CAMERE_TIPURI.some(c => c.tip === r.type) ? r.type : "general";
    const cam = { id: r.id, tip, nume: r.name || r.id, optiuni: {} };
    /* elementele de cameră vin din runs: cornișă și bandou LED */
    for (const run of r.runs || []) {
      /* lista de corpuri a runului se păstrează: cornișa și banda LED se taxează doar pe corpurile din run,
         nu pe toate suspendatele camerei (o insulă cu suspendate proprii nu plătește cornișa peretelui) */
      for (const [fel, bifa, cheie] of [["cornice", "cornisa", "cornisaMembri"], ["lighting", "bandouLed", "ledMembri"]]) {
        if (run.kind !== fel) continue;
        cam.optiuni[bifa] = true;
        if (Array.isArray(run.members)) {
          cam.optiuni[cheie] = [...run.members];
          if (!run.members.length) avertizari.push(`Runul „${run.id || fel}" din „${r.name || r.id}" nu are niciun corp în members — nu s-a taxat nimic (scoateți runul dacă nu e nevoie de el).`);
        }
      }
    }
    if (r.options && typeof r.options === "object") {
      for (const [k, v] of Object.entries(r.options)) if (Object.hasOwn(OPTIUNI_CAMERA_IMPLICITE, k)) cam.optiuni[k] = v;
    }
    /* geometria și electrocasnicele rămân pe cameră: fără ele, oferta nu se mai poate întoarce în scenă */
    if (Array.isArray(r.walls) && r.walls.length) cam.pereti = JSON.parse(JSON.stringify(r.walls));
    /* doar electrocasnicele legate de un corp rămân pe cameră; cele fără gazdă devin linii de „extra" mai jos,
       iar dacă le-am păstra și aici, fiecare dus-întors cu planner-ul le-ar mai adăuga o dată în preț */
    const cuGazda = (r.appliances || []).filter(a => a && a.hostCabinetId);
    if (cuGazda.length) cam.electrocasnice = JSON.parse(JSON.stringify(cuGazda));
    camere.push(cam);

    const { adiacente, avertizari: avAdj } = deriveAdiacenta(r, implicite);
    avertizari.push(...avAdj);
    /* blatul: corpurile membre ale unui run de tip countertop primesc subBlat + materialul runului */
    const blatPerCorp = new Map();
    const plintaPerCorp = new Set();
    for (const run of r.runs || []) {
      if (run.kind === "plinth") { for (const m of run.members || []) plintaPerCorp.add(m); continue; }
      if (run.kind !== "countertop") continue;
      for (const m of run.members || []) blatPerCorp.set(m, run.material || matImplicite.countertop);
    }
    const decupajePerCorp = new Map();
    for (const a of r.appliances || []) {
      if (!a || !a.hostCabinetId) continue;
      if (["sink", "hob", "chiuveta", "plita"].includes(String(a.kind || "").toLowerCase()) || a.cutout) {
        decupajePerCorp.set(a.hostCabinetId, (decupajePerCorp.get(a.hostCabinetId) || 0) + 1);
      }
    }

    for (const c of r.cabinets || []) {
      const def = tipDef(c.type) || TIPURI_CORPURI.custom;
      const imp = def.implicite || {};
      const optiuni = {};
      for (const k of Object.keys(OPTIUNI_IMPLICITE)) optiuni[k] = k in imp ? imp[k] : OPTIUNI_IMPLICITE[k];
      const permise = new Set(optiuniPermise(c.type));
      for (const [kSpec, kApp] of Object.entries(OPT_SPEC)) {
        const val = (c.options || {})[kSpec];
        if (val === undefined || val === null || val === "") continue;
        /* o opțiune pe care tipul nu o are nu se scrie (altfel un suspendat ar primi blat fantomă) */
        if (!permise.has(kApp)) continue;
        optiuni[kApp] = ["decupaje", "umplereSt", "umplereDr", "nisa"].includes(kApp) ? Math.max(0, num(val, 0)) : val;
      }
      const adj = adiacente.get(c.id) || {};
      /* laturile văzute și umplerile: valorile deduse completează ce nu e spus explicit în options */
      if (permise.has("lateralaVazutaSt") && !("lateralaVazutaSt" in (c.options || {}))) optiuni.lateralaVazutaSt = !!adj.vazutSt;
      if (permise.has("lateralaVazutaDr") && !("lateralaVazutaDr" in (c.options || {}))) optiuni.lateralaVazutaDr = !!adj.vazutDr;
      if (permise.has("umplereSt") && !("umplereSt" in (c.options || {}))) optiuni.umplereSt = num(adj.umplereSt, 0);
      if (permise.has("umplereDr") && !("umplereDr" in (c.options || {}))) optiuni.umplereDr = num(adj.umplereDr, 0);
      if (blatPerCorp.has(c.id)) {
        if (permise.has("subBlat")) {
          if ((c.options || {}).subBlat === false) avertizari.push(`„${c.id}": runul de blat îl include, dar options.subBlat = false — s-a folosit runul (scoateți-l din members dacă nu are blat).`);
          optiuni.subBlat = true;
        } else avertizari.push(`„${c.id}": e în runul de blat, dar tipul „${c.type}" nu poate avea blat — s-a ignorat.`);
      }
      if (plintaPerCorp.has(c.id)) {
        /* runul de plintă din planner pune plinta pe corpurile membre (o valoare explicită din options câștigă, cu avertizare) */
        if (!permise.has("soclu")) avertizari.push(`„${c.id}": e în runul de plintă, dar tipul „${c.type}" nu are soclu — s-a ignorat.`);
        else if ((c.options || {}).soclu && c.options.soclu !== "plinta") avertizari.push(`„${c.id}": runul de plintă îl include, dar options.soclu = ${JSON.stringify(c.options.soclu)} — s-a folosit valoarea din options.`);
        else optiuni.soclu = "plinta";
      }
      if (decupajePerCorp.has(c.id)) {
        if (permise.has("decupaje")) optiuni.decupaje = Math.max(num(optiuni.decupaje, 0), decupajePerCorp.get(c.id));
        else avertizari.push(`„${c.id}": electrocasnicul cere un decupaj, dar tipul „${c.type}" nu are decupaje — nu s-a taxat.`);
      }

      const mat = normalizeazaMateriale(c.materials, `${c.id}.materials`, avertizari);
      const corp = {
        id: c.id, tip: c.type, cameraId: cam.id, nume: c.name || def.nume,
        latime: num((c.dims || {}).w, def.dims.latime),
        latime2: num((c.dims || {}).w2, def.dims.latime2 || 0),
        inaltime: num((c.dims || {}).h, def.dims.inaltime),
        adancime: num((c.dims || {}).d, def.dims.adancime),
        polite: Math.max(0, Math.round(num((c.params || {}).polite, imp.polite || 0))),
        usi: Math.max(0, Math.round(num((c.params || {}).usi, imp.usi || 0))),
        sertare: Math.max(0, Math.round(num((c.params || {}).sertare, imp.sertare || 0))),
        bara: (c.params || {}).bara !== undefined ? !!(c.params || {}).bara : !!imp.bara,
        inaltimeUsi: num((c.params || {}).inaltimeUsi, imp.inaltimeUsi || 0),
        cantitate: Math.max(1, Math.round(num(c.quantity, 1))),
        optiuni,
        palId: alegeMaterial(mat.carcass || matImplicite.carcass, palRezerva, ["pal", "mdf"], `${c.id} (carcasă)`),
        palFrontId: alegeMaterial(mat.front || matImplicite.front, palRezerva, ["pal", "mdf"], `${c.id} (fronturi)`),
        blatId: alegeMaterial(blatPerCorp.get(c.id) || mat.countertop || matImplicite.countertop, blatRezerva, ["blaturi"], `${c.id} (blat)`),
        /* poziția rămâne pe corp: e nevoie de ea la reexport și la desenul din planner */
        pozitie: c.placement ? { wallId: c.placement.wallId || null, offset: num(c.placement.offset, 0), elevation: num(c.placement.elevation, 0), secondWallId: c.placement.secondWallId || null } : null
      };
      corpuri.push(corp);
    }
    /* electrocasnicele și accesoriile fără corp gazdă devin elemente suplimentare (fără preț) */
    for (const a of r.appliances || []) {
      if (!a || a.hostCabinetId) continue;
      const pret = num(a.price, 0);
      const nume = a.name || NUME_ELECTROCASNIC[String(a.kind || "").toLowerCase()] || a.kind || "Electrocasnic";
      if (!(pret > 0)) avertizari.push(`Electrocasnicul „${nume}" nu are corp gazdă și nici preț — a intrat în ofertă ca linie de 0 lei (completați prețul sau scoateți-l).`);
      extra.push({ nume, cant: Math.max(1, num(a.quantity, 1)), um: "buc", pret, furnizor: a.supplier || "" });
    }
  }
  for (const x of spec.extras || []) {
    const cantBruta = x.quantity !== undefined ? x.quantity : x.cant;
    const cant = Math.max(0, num(cantBruta, 1));
    if (cantBruta !== undefined && !(num(cantBruta, -1) > 0)) avertizari.push(`Elementul suplimentar „${x.name || x.nume || "fără nume"}" are cantitatea ${JSON.stringify(cantBruta)} — a intrat în ofertă cu ${cant}.`);
    extra.push({ nume: x.name || x.nume || "Element", cant, um: x.unit || x.um || "buc", pret: num(x.price || x.pret, 0), furnizor: x.supplier || x.furnizor || "" });
  }

  return { ok: true, erori: [], avertizari, camere, corpuri, extra, ajustari: spec.adjustments || {}, meta: spec.meta || {} };
}

/* ------------------------------ OFERTĂ → SPEC ------------------------------ */
export function ofertaToSpec(oferta, cat, meta = {}) {
  const rooms = (oferta.camere || []).map(cam => {
    const corpuri = (oferta.corpuri || []).filter(c => c.cameraId === cam.id);
    /* Pereții: dacă oferta a venit dintr-un spec, geometria reală e păstrată pe cameră (cam.pereti).
       Altfel o reconstruim: un perete drept, lung cât cere ultimul corp de pe el — ca adiacențele să iasă la fel. */
    const pereti = new Map();
    for (const w of cam.pereti || []) if (w && w.id) pereti.set(w.id, JSON.parse(JSON.stringify(w)));
    const nevoie = new Map();
    corpuri.forEach(c => {
      const p = c.pozitie;
      if (!p || !p.wallId) return;
      const capat = num(p.offset, 0) + num(c.latime, 0);
      nevoie.set(p.wallId, Math.max(num(nevoie.get(p.wallId), 0), capat));
      if (p.secondWallId) nevoie.set(p.secondWallId, Math.max(num(nevoie.get(p.secondWallId), 0), num(c.latime2, 0)));
    });
    /* pereții reconstruiți pornesc după geometria reală a camerei, cu spațiu între ei: altfel s-ar suprapune
       cu pereții reali și ar apărea colțuri care nu există */
    let x = 0;
    for (const w of pereti.values()) {
      for (const cap of [w.from, w.to]) if (Array.isArray(cap)) x = Math.max(x, num(cap[0], 0));
    }
    if (x > 0) x += 5000;
    for (const [id, lungime] of nevoie) {
      if (pereti.has(id)) continue;
      const L = Math.max(600, Math.ceil(lungime));
      pereti.set(id, { id, from: [x, 0], to: [x + L, 0], height: 2600, _reconstruit: true });
      x += L + 5000;
    }
    /* blatul: câte un run per material, altfel două blaturi diferite s-ar amesteca într-unul */
    const perMaterial = new Map();
    corpuri.filter(c => (c.optiuni || {}).subBlat).forEach(c => {
      const k = c.blatId || "implicit";
      if (!perMaterial.has(k)) perMaterial.set(k, []);
      perMaterial.get(k).push(c.id);
    });
    const runs = [];
    let i = 0;
    for (const [material, membri] of perMaterial) {
      i += 1;
      runs.push({ id: `${cam.id}-blat${perMaterial.size > 1 ? i : ""}`, kind: "countertop", material: material === "implicit" ? null : material, members: membri });
    }
    const superioare = corpuri.filter(c => (tipDef(c.tip) || {}).superior).map(c => c.id);
    /* dacă lista acoperă toate corpurile suspendate, o emitem ca „toate" (fără filtru): altfel un corp suspendat
       adăugat mai târziu nu ar mai primi niciodată cornișă sau bandă LED */
    const membri = lista => {
      if (!Array.isArray(lista)) return superioare;
      const pastrate = lista.filter(id => corpuri.some(c => c.id === id));
      const acoperaTot = superioare.length > 0 && superioare.every(id => pastrate.includes(id));
      return acoperaTot ? superioare : pastrate;
    };
    if ((cam.optiuni || {}).cornisa) runs.push({ id: `${cam.id}-cornisa`, kind: "cornice", members: membri(cam.optiuni.cornisaMembri) });
    if ((cam.optiuni || {}).bandouLed) runs.push({ id: `${cam.id}-led`, kind: "lighting", members: membri(cam.optiuni.ledMembri) });
    /* electrocasnicele: cele păstrate de la import, plus câte unul pentru fiecare decupaj rămas nejustificat */
    const electro = (cam.electrocasnice || []).map(a => JSON.parse(JSON.stringify(a)));
    const cuElectro = new Set(electro.filter(a => a && a.hostCabinetId).map(a => a.hostCabinetId));
    corpuri.forEach(c => {
      const dec = Math.max(0, num((c.optiuni || {}).decupaje, 0));
      if (!dec || cuElectro.has(c.id)) return;
      for (let k = 0; k < dec; k++) electro.push({ id: `${c.id}-dec${k + 1}`, kind: "cutout", hostCabinetId: c.id });
    });
    return {
      id: cam.id, type: cam.tip, name: cam.nume,
      walls: [...pereti.values()],
      cabinets: corpuri.map(c => ({
        id: c.id, type: c.tip, name: c.nume,
        dims: { w: c.latime, w2: c.latime2 || 0, h: c.inaltime, d: c.adancime },
        params: { polite: c.polite, usi: c.usi, sertare: c.sertare, bara: !!c.bara, inaltimeUsi: c.inaltimeUsi || 0 },
        options: Object.fromEntries(Object.entries(OPT_SPEC)
          .map(([kSpec, kApp]) => [kSpec, (c.optiuni || {})[kApp]])
          .filter(([kSpec, v]) => v !== undefined && optiuniPermise(c.tip).includes(OPT_SPEC[kSpec]))),
        materials: { carcass: c.palId, front: c.palFrontId, countertop: c.blatId },
        quantity: c.cantitate,
        ...(c.pozitie ? { placement: { wallId: c.pozitie.wallId, offset: c.pozitie.offset, elevation: c.pozitie.elevation, ...(c.pozitie.secondWallId ? { secondWallId: c.pozitie.secondWallId } : {}) } } : {}),
        exposed: { left: !!(c.optiuni || {}).lateralaVazutaSt, right: !!(c.optiuni || {}).lateralaVazutaDr },
        ...(num((c.optiuni || {}).umplereSt, 0) > 0 || num((c.optiuni || {}).umplereDr, 0) > 0
          ? { attachments: [
            ...(num((c.optiuni || {}).umplereSt, 0) > 0 ? [{ kind: "filler", side: "left", width: num(c.optiuni.umplereSt, 0) }] : []),
            ...(num((c.optiuni || {}).umplereDr, 0) > 0 ? [{ kind: "filler", side: "right", width: num(c.optiuni.umplereDr, 0) }] : [])
          ] } : {})
      })),
      appliances: electro,
      runs,
      options: cam.optiuni || {}
    };
  });
  /* Ce ar deduce singur motorul din poziții nu se mai scrie explicit în spec: altfel prima mutare din planner ar
     rămâne cu panourile de capăt și umplerile vechi (geometrie îngheață) și nu s-ar mai recalcula niciodată. */
  for (const r of rooms) {
    const { adiacente } = deriveAdiacenta(r, IMPLICITE_SPEC);
    for (const c of r.cabinets) {
      const d = adiacente.get(c.id);
      if (!d) continue;
      if (c.exposed && !!c.exposed.left === !!d.vazutSt) delete c.exposed.left;
      if (c.exposed && !!c.exposed.right === !!d.vazutDr) delete c.exposed.right;
      if (c.exposed && !Object.keys(c.exposed).length) delete c.exposed;
      if (Array.isArray(c.attachments)) {
        c.attachments = c.attachments.filter(a => !(a.kind === "filler"
          && ((a.side === "left" && num(a.width, 0) === num(d.umplereSt, 0)) || (a.side === "right" && num(a.width, 0) === num(d.umplereDr, 0)))));
        if (!c.attachments.length) delete c.attachments;
      }
    }
  }
  return {
    schema: SPEC_SCHEMA, version: SPEC_VERSIUNE, units: "mm",
    meta: { generator: { name: "ofertare-rapida", version: "2" }, ...meta },
    /* plinta nu se trimite ca valoare unică: vine din tipul fiecărei camere */
    defaults: { ...Object.fromEntries(Object.entries(IMPLICITE_SPEC).filter(([k]) => k !== "inaltimePlinta")), materiale: { carcass: (oferta.materialeImplicite || {}).palId, front: (oferta.materialeImplicite || {}).palFrontId, countertop: (oferta.materialeImplicite || {}).blatId } },
    rooms,
    extras: (oferta.extra || []).map(x => ({ name: x.nume, quantity: x.cant, unit: x.um, price: x.pret, supplier: x.furnizor || "" })),
    adjustments: oferta.ajustari || {}
  };
}
