/* =====================================================================
   motor.js — motorul de calcul al ofertelor (fără DOM, fără stare globală).
   Folosit de app.js (browser), de testele din test/ (Node) și de server.js
   (/api/calcul, viitorul planner 3D — același cod, aceleași prețuri).

   API:
     calculeazaCorp(corp, catalog, opt)        → debitare, cant, feronerie, ore, costuri, avertizări
     calculeazaCamera(camera, corpuri, catalog, opt) → elementele comune ale camerei (blat pe plăci întregi, îmbinări, cornișă, LED)
     totaluriOferta(oferta, catalog, opt)      → lanțul cost → adaos → discount → montaj → transport → TVA (+ camere)
     necesarAprovizionare(oferta, catalog, opt)→ cantități agregate pe materiale / furnizori (fără HTML)
     normalizeazaCorp(corp)                    → corp cu câmpuri numerice sigure
     gasesteMaterial(id, catalog)              → PAL sau MDF cu preț/m² în RON
     pretRon(valoare, articol, setari)         → conversie EUR → RON după cursul din catalog
     ajustariImplicite(catalog)                → ajustările unei oferte noi
   opt.azi = data „de azi" (pentru avertizarea de prețuri neactualizate; implicit acum).
   ===================================================================== */
import { CABINET_TYPE_DEFS as TIPURI_CORPURI, DEFAULT_OPTIONS as OPTIUNI_IMPLICITE, ROOM_TYPE_DEFS as CAMERE_TIPURI, cabinetTypeDef as tipDef, allowedOptions as optiuniPermise } from "./cabinet-types";
import { NEW_FIRM_DEFAULTS, resolveLegacyCatalog } from "./catalog-v1";
import { createRecipeRunner, MAX_RECIPE_WARNINGS } from "./recipes";
import { compareAB, installConflict, labourB, teamCapacity } from "./labour";
import { PricingInputError } from "../errors";
import { geometrieMobilier, optiuniPiesa } from "./furniture";
import { isFurnitureShape } from "./furniture-types";
import { readZones, checkZoneLimits, resolveCabinetZones, zoneCount, doorLeavesFor, ZONE_HANGING_MIN_DEPTH_MM, ZONE_HANGING_MIN_HEIGHT_MM } from "./zones";


/* catalogul rezolvat (roluri, retete, reguli): dat de apelant (opt.resolved) sau facut din catalogul de azi prin adaptor */
export const rezolva = (cat, opt = {}) => opt.resolved || resolveLegacyCatalog(cat, { recipeSet: opt.recipeSet, inactiveNotCharged: opt.inactiveNotCharged });

/* primul articol activ dintr-o listă (rezervă: primul de tot) — articolele inactive nu se propun ca implicite */
export const primulActiv = lista => (lista || []).find(x => x && x.activ !== false) || (lista || [])[0] || null;

/* zile trecute de la o dată AAAA-LL-ZZ până la `azi` (null dacă data lipsește / e invalidă) */
export function zileDeLa(data, azi = new Date()) {
  const t = Date.parse(data);
  if (!Number.isFinite(t)) return null;
  const a = azi instanceof Date ? azi.getTime() : Date.parse(azi);
  return Math.floor((a - t) / 86400000);
}

/* număr sigur: orice valoare ne-numerică devine implicitul */
export const num = (v, implicit = 0) => {
  const n = (v === null || v === undefined || v === "") ? NaN : Number(v);
  return Number.isFinite(n) ? n : implicit;
};
const round2 = v => Math.round(v * 100) / 100;
/* OR-3 runda 3 (usi-loop-before-piece-cap): usile, sertarele si politele unui corp pornesc bucle si alocari pe bucata
   (panouriFront, sertarele pe randuri), inaintea limitei de piese din lista de debitare. Peste limita → PricingInputError.
   Aceeasi limita e in @marketplace/shared (cabinetSchema); motorul o verifica si el, pentru ciornele stocate si migrare. */
export const MAX_CABINET_COUNT = 50;
/* fronts-array-scan-per-front-unit (runda 4): corp.fronts (o intrare pe front: usa k, sertarul k …) se parcurge o data pe
   fiecare front al corpului; fara limita, un tablou de ~1 MB costa ~0,9 s pe calcul (masurat). 4 × 50 acopera orice corp
   real (usi, usi sus / jos, sertare, fronturi de electrocasnice); aceeasi limita e in @marketplace/shared (cabinetSchema). */
export const MAX_CABINET_FRONTS = 4 * MAX_CABINET_COUNT;
/* recipe-cap-warning-amplification-oom (OR-3 runda 5): limita dura pe fiecare lista de avertizari. Un corp sau o camera
   pastreaza primele MAX_LIST_WARNINGS, listele ofertei (debitare, necesar) primele MAX_OFFER_WARNINGS; restul devine
   un singur rand „… și încă N”. Sub limita lista ramane neatinsa (setul de aur are cel mult 3 pe corp). */
export const MAX_LIST_WARNINGS = 100;
export const MAX_OFFER_WARNINGS = 500;
const coadaAvertizari = rest => `… și încă ${rest} ${rest === 1 ? "avertizare nu este afișată" : "avertizări nu sunt afișate"}.`;
export function limiteazaAvertizari(lista, max) {
  if (lista.length <= max) return lista;
  const rest = lista.length - max;
  lista.length = max;
  lista.push(coadaAvertizari(rest));
  return lista;
}
/* offer-warning-cap-drops-room-and-nesting-lines (runda 6): fiecare sursa a unei liste a ofertei (corpurile, camerele,
   nesting-ul) are limita ei, aplicata in timp ce se aduna, si randul ei „… și încă N”, inainte sa se adauge sursa
   urmatoare: liniile corpurilor nu mai pot scoate din lista liniile camerelor sau ale nesting-ului. Sub limita, sursa
   ramane exact cum era (aceeasi ordine, acelasi text). */
export function colectorAvertizari(max) {
  const lista = [];
  let rest = 0;
  return {
    push(a) { if (lista.length < max) lista.push(a); else rest++; },
    /* lista sursei, cu randul de coada daca s-a oprit ceva */
    gata() { return rest > 0 ? [...lista, coadaAvertizari(rest)] : lista; }
  };
}

/* prețul unui articol în RON: articolele cu moneda EUR se convertesc la cursul din catalog (regula eurRate) */
export function pretRon(valoare, articol, reguli) {
  const v = num(valoare, 0);
  if (articol && articol.moneda === "EUR") {
    const curs = num(reguli && reguli.eurRate, 0);
    return curs > 0 ? v * curs : 0; // fără curs valid (lipsă / 0 / negativ) → 0, iar motorul avertizează
  }
  return v;
}

/* ajustările implicite ale unei oferte noi — procentul de montaj vine din Catalog → „Montaj implicit (%)" */
export function ajustariImplicite(cat) {
  const reguli = rezolva(cat || {}).rules;
  return { montajActiv: false, montajProcent: Math.round(reguli.installPercentDefault * 100), transport: 0, discountVal: 0, discountTip: "procent" };
}

/* aduce un corp (din ofertă salvată, draft, AI sau planner) la o formă numerică sigură */
export function normalizeazaCorp(c) {
  const def = tipDef(c.tip) || TIPURI_CORPURI.custom;
  const poz = (v, implicit) => { const n = num(v, implicit); return n > 0 ? n : implicit; };
  const intreg = (v, implicit) => Math.max(0, Math.round(num(v, implicit)));
  c.latime = poz(c.latime, def.dims.latime);
  c.inaltime = poz(c.inaltime, def.dims.inaltime);
  c.adancime = poz(c.adancime, def.dims.adancime);
  c.latime2 = num(c.latime2, def.dims.latime2 || 0);
  /* câmp adăugat în faza 0: corpurile salvate înainte iau implicitul tipului (bibliotecă = 800); un 0 explicit rămâne „toată înălțimea" */
  c.inaltimeUsi = ("inaltimeUsi" in c) ? num(c.inaltimeUsi, 0) : num((def.implicite || {}).inaltimeUsi, 0);
  c.polite = intreg(c.polite, 0);
  c.usi = intreg(c.usi, 0);
  c.sertare = intreg(c.sertare, 0);
  c.cantitate = Math.max(1, Math.round(num(c.cantitate, 1)));
  if (!c.optiuni || typeof c.optiuni !== "object") c.optiuni = {};
  if ("decupaje" in c.optiuni) c.optiuni.decupaje = intreg(c.optiuni.decupaje, 0);
  for (const k of ["umplereSt", "umplereDr", "nisa"]) if (k in c.optiuni) c.optiuni[k] = Math.max(0, num(c.optiuni[k], 0));
  if (!c.palFrontId) c.palFrontId = c.palId;
  return c;
}

/* ============================ MATERIALE ============================ */
/* dimensiune de placă sigură: 0 / lipsă / invalid → implicitul (altfel prețul/m² ar fi Infinity) */
const dimPlaca = (v, implicit) => { const n = num(v, implicit); return n > 0 ? n : implicit; };

export function gasesteMaterial(id, cat, reguli = rezolva(cat).rules) {
  const pretM2Pal = p => pretRon(p.pretPlaca, p, reguli) / (dimPlaca(p.latime, 2800) * dimPlaca(p.inaltime, 2070) / 1e6);
  const pal = cat.pal.find(p => p.id === id);
  if (pal) return { ...pal, fel: "pal", pretM2: pretM2Pal(pal) };
  const mdf = (cat.mdf || []).find(m => m.id === id);
  if (mdf) return { ...mdf, fel: "mdf", pretM2: pretRon(mdf.pretM2, mdf, reguli) };
  /* id necunoscut (material șters/redenumit în catalog): calculăm cu primul PAL activ, dar marcăm `lipsa` ca să apară avertizare */
  const p0 = primulActiv(cat.pal);
  /* OR-3: catalogul din baza poate fi gol (firmă nouă) — eroare de intrare clară, nu TypeError */
  if (!p0) throw new PricingInputError("NO_SHEET_MATERIAL", `Catalogul firmei nu are nicio placă pentru corpuri (materialul „${id || "(nesetat)"}" lipsește) — adăugați o placă în catalog.`);
  return { ...p0, fel: "pal", pretM2: pretM2Pal(p0), lipsa: id || "(nesetat)" };
}

/* preț valid = număr finit ≥ 0 */
const pretValid = v => { const n = num(v, NaN); return Number.isFinite(n) && n >= 0; };

/* prețul unei feronerii pentru o anumită lungime (glisiere / tandembox): varianta exactă (validă), altfel prețul de bază.
   pret = NaN înseamnă „nu există preț valid" — apelantul avertizează și exclude linia. */
function pretFeronerie(art, lungime, reguli) {
  const variante = Array.isArray(art.variante) ? art.variante : [];
  const baza = { pret: pretValid(art.pret) ? pretRon(art.pret, art, reguli) : NaN, cod: art.cod || "", varianta: false };
  if (lungime && variante.length) {
    const v = variante.find(x => num(x.lungime, 0) === lungime);
    if (v && pretValid(v.pret)) return { pret: pretRon(v.pret, art, reguli), cod: v.cod || art.cod || "", varianta: true };
    /* fără variantă pentru lungimea cerută: prețul de bază, dar NU codul altei lungimi (ar ajunge greșit în comandă) */
    return { ...baza, cod: "", lipsaVarianta: true, variantaInvalida: !!v };
  }
  return baza;
}

/* ============================ CALCUL CORP ============================ */
/* Tariful de manoperă în lei: poate fi dat în euro (regula labourRateCurrency = "EUR"), convertit cu cursul EUR din catalog.
   NaN dacă tariful sau cursul nu sunt valide (apelantul avertizează și calculează cu 0). */
export function tarifManopera(reguli) {
  return reguli ? reguli.labourRate : NaN;
}

/* Înălțimea plintei: 120 mm în bucătărie, 80 mm în rest (practica atelierului).
   Un catalog vechi, cu o singură valoare, o folosește peste tot. */
export function inaltimePlintaPentru(reguli, tipCamera) {
  if (tipCamera === "bucatarie" && reguli.plinthHeightKitchenMm !== null) return reguli.plinthHeightKitchenMm;
  return reguli.plinthHeightMm;
}

/* Opțiunile de calcul pentru un corp, completate cu tipul camerei lui (plinta depinde de cameră). */
export function optiuniPeCamera(oferta, optiuniCalcul = {}) {
  const lista = (((oferta || {}).camere) || []).filter(c => c && c.id !== undefined);
  /* duplicate-room-id (OR-3 runda 4): fiecare intrare din camere recalculeaza toate corpurile cu acel id si isi aduna
     costurile in totaluri — doua camere cu acelasi id inseamna bani numarati de doua ori. Toate calculele pe oferta
     (debitare, totaluri, necesar, blat) trec pe aici inaintea primului corp → PricingInputError. Aceeasi regula e in
     @marketplace/shared (quotingDraftSchema); motorul o verifica si el, pentru ciornele stocate si migrare. */
  const vazute = new Set();
  for (const c of lista) {
    if (vazute.has(c.id)) throw new PricingInputError("DUPLICATE_ROOM_ID", `Camera „${String(c.nume || c.id)}" apare de două ori în proiect (id „${String(c.id)}"); fiecare cameră trebuie să aibă un id unic.`);
    vazute.add(c.id);
  }
  const camere = new Map(lista.map(c => [c.id, c]));
  return corp => (corp && camere.has(corp.cameraId) ? optiuniCamera(camere.get(corp.cameraId), optiuniCalcul) : optiuniCalcul);
}

/* opțiunile unui corp din camera dată: tipul camerei, materialele pe zone și suprascrierile de rol ale camerei (OR-2) */
export function optiuniCamera(camera, optiuniCalcul = {}) {
  if (!camera) return optiuniCalcul;
  return {
    ...optiuniCalcul, tipCamera: camera.tip,
    ...(camera.zoneMaterials ? { roomMaterials: camera.zoneMaterials } : {}),
    ...(camera.roleOverrides ? { roomRoleOverrides: camera.roleOverrides } : {})
  };
}

export function calculeazaCorp(corp, cat, optiuniCalcul = {}) {
  const R = rezolva(cat, optiuniCalcul), reguli = R.rules;
  const def = tipDef(corp.tip) || TIPURI_CORPURI.custom;
  /* tipul camerei pentru regulile care depind de ea (plinta): „general" sau un tip necunoscut nu spune nimic despre corp,
     deci contează camera tipului — un corp de bucătărie pus în camera „General" rămâne corp de bucătărie */
  const tipCameraCorp = (optiuniCalcul.tipCamera && optiuniCalcul.tipCamera !== "general" && CAMERE_TIPURI.some(x => x.tip === optiuniCalcul.tipCamera))
    ? optiuniCalcul.tipCamera : def.camera;
  const o = { ...OPTIUNI_IMPLICITE, ...(corp.optiuni || {}) };
  /* sistemul de sertar ales pe corp (§9.3): BOX_SYSTEM = tandembox, BALL_SLIDE = glisiere cu bile */
  if (corp.drawerSystem === "BOX_SYSTEM") o.tipSertar = "tandembox";
  else if (corp.drawerSystem === "BALL_SLIDE") o.tipSertar = "bile";
  o.decupaje = Math.max(0, Math.round(num(o.decupaje, 0)));
  /* O opțiune pe care tipul NU o are nu are voie să schimbe nimic: altfel un corp suspendat cu subBlat
     (venit de la AI, dintr-un șablon, dintr-un spec sau dintr-o ofertă veche) primește blat fantomă, iar un
     decupaj pe un tip fără decupaje ar anula panoul median. Filtrul e aici, în singurul loc prin care trec toate căile. */
  const permiseTip = new Set(optiuniPermise(corp.tip));
  /* OR-Z: un corp standard cu zone poate avea sertare chiar daca tipul lui nu are sertare (dulap de hol, biblioteca):
     sistemul sertarului ales conteaza atunci (doar cu zone; corpurile fara zone raman neschimbate) */
  if (permiseTip.size && (def.forma || "standard") === "standard" && readZones(corp.zones)?.columns.some(c => c.cells.some(z => z.type === "DRAWERS"))) permiseTip.add("tipSertar");
  const ignorateTip = [];
  if (permiseTip.size) {
    for (const k of Object.keys(OPTIUNI_IMPLICITE)) {
      if (permiseTip.has(k)) continue;
      const implicit = k in (def.implicite || {}) ? def.implicite[k] : OPTIUNI_IMPLICITE[k];
      const dat = o[k];
      const schimbat = JSON.stringify(dat) !== JSON.stringify(implicit);
      /* se raportează doar ce a trimis cineva explicit pe corp, nu implicitele generale completate de motor
         (altfel un dulap glisant venit prin API fără opțiuni ar primi avertizarea „deschidere ignorată”) */
      if (schimbat && Object.hasOwn(corp.optiuni || {}, k) && dat !== undefined && dat !== null && dat !== "" && dat !== false && dat !== 0) ignorateTip.push(k);
      o[k] = implicit;
    }
  }
  o.nisa = Math.max(0, num(o.nisa, 0));
  o.umplereSt = Math.max(0, num(o.umplereSt, 0));
  o.umplereDr = Math.max(0, num(o.umplereDr, 0));
  const forma = def.forma || "standard";
  const avertizari = [];
  if (ignorateTip && ignorateTip.length) avertizari.push(`Opțiuni care nu se aplică tipului „${def.nume}" — ignorate: ${ignorateTip.join(", ")}.`);
  /* toate intrările numerice trec prin num(): un câmp gol / NaN / ≤ 0 nu mai poate strica prețul pe tăcute — cade pe implicitul tipului */
  const dim = k => { const n = num(corp[k], def.dims[k]); return n > 0 ? n : def.dims[k]; };
  const W = dim("latime"), H = dim("inaltime"), D = dim("adancime");
  if (["latime", "inaltime", "adancime"].some(k => !(num(corp[k], def.dims[k]) > 0))) avertizari.push("Dimensiuni invalide (lipsă sau ≤ 0) — s-au folosit dimensiunile implicite ale tipului; verificați corpul.");
  const W2 = num(corp.latime2, def.dims.latime2 || 0);
  let P = Math.max(0, Math.round(num(corp.polite, 0)));
  const U = Math.max(0, Math.round(num(corp.usi, 0))), S = Math.max(0, Math.round(num(corp.sertare, 0)));
  for (const [camp, v] of [["usi", U], ["sertare", S], ["polite", P]]) {
    if (v > MAX_CABINET_COUNT) {
      throw new PricingInputError("CABINET_COUNT_TOO_LARGE", `Corpul „${String(corp.nume || corp.id || def.nume)}" are ${camp} = ${v}; limita pe corp este ${MAX_CABINET_COUNT}.`);
    }
  }
  if (Array.isArray(corp.fronts) && corp.fronts.length > MAX_CABINET_FRONTS) {
    throw new PricingInputError("CABINET_COUNT_TOO_LARGE", `Corpul „${String(corp.nume || corp.id || def.nume)}" are ${corp.fronts.length} fronturi descrise (fronts); limita pe corp este ${MAX_CABINET_FRONTS}.`);
  }
  /* OR-Z (D-OR-31): zonele corpului (coloane × compartimente). Limitele de numar se verifica pe orice forma (protejeaza
     calculul pe server); zonele se aplica doar formei standard. Campurile vechi (usi / sertare / polite / bara / inaltimeUsi /
     usiStivuite / nisa / fronts) nu se citesc la un corp cu zone: continutul vine din zone. */
  const prisoseZone = checkZoneLimits(corp.zones);
  if (prisoseZone) throw new PricingInputError("CABINET_COUNT_TOO_LARGE", `Corpul „${String(corp.nume || corp.id || def.nume)}" are prea multe zone: ${prisoseZone}.`);
  const zoneCitite = readZones(corp.zones);
  if (zoneCitite && forma !== "standard") avertizari.push(`Zonele se aplică doar corpurilor cu carcasă standard (tipul „${def.nume}" nu are) — zonele NU au fost incluse în preț.`);
  const cuZone = !!zoneCitite && forma === "standard";
  if (cuZone) {
    const ignorate = [];
    if (U > 0) ignorate.push("uși");
    if (S > 0) ignorate.push("sertare");
    if (P > 0) ignorate.push("polițe");
    if (corp.bara) ignorate.push("bară");
    if (num(corp.inaltimeUsi, 0) > 0) ignorate.push("înălțimea ușilor");
    if (o.usiStivuite) ignorate.push("uși suprapuse");
    if (o.nisa > 0) ignorate.push("nișă");
    if (Array.isArray(corp.fronts) && corp.fronts.length) ignorate.push("fronturile pe bucăți");
    if (ignorate.length) avertizari.push(`Corpul are zone (ușile, sertarele și polițele se iau din ele) — ignorate: ${ignorate.join(", ")}.`);
    o.usiStivuite = false;
    o.nisa = 0;
    P = 0;
  }
  /* OR-P (D-OR-32): piesele fara corp. Produsele cumparate au calculul lor (o linie din catalog); piesele din placi nu
     au optiunile corpului (soclu, LED, blat, laturi vazute …): se calculeaza cu implicitele, doar imbinarea ramane */
  const esteMobilier = isFurnitureShape(forma);
  if (forma === "produs") return calculeazaProdus(corp, cat, optiuniCalcul, R, def, { W, H, D }, avertizari);
  if (esteMobilier) {
    for (const k of Object.keys(OPTIUNI_IMPLICITE)) if (k !== "imbinare") o[k] = OPTIUNI_IMPLICITE[k];
    o.soclu = "fara";
    P = 0;
  }
  const deschidere = def.deschidereFixa || o.deschidere;
  const areFronturi = deschidere !== "fara";
  /* uși suprapuse cu sistem glisant nu există: se calculează cu balamale (și se raportează așa) */
  const glisanteImposibile = deschidere === "glisante" && (o.usiStivuite || ["colt", "clapeta"].includes(forma));
  const deschidereEfectiva = glisanteImposibile ? "balamale" : deschidere;
  if (glisanteImposibile && !o.usiStivuite) avertizari.push("Corpul de colț / cu clapetă nu are uși glisante — s-a calculat cu balamale.");
  if (forma === "jolly" && o.flacon) P = 0; // coșul extractibil ocupă tot interiorul

  /* articolele folosite efectiv de acest corp — pentru avertizarea „preț neactualizat" și pentru cursul EUR */
  const folosite = new Set();
  let folositEur = false;
  const foloseste = art => { if (art && !art.lipsa) { folosite.add(art); if (art.moneda === "EUR") folositEur = true; } };

  const panouri = [];      // {nume, l1, l2, buc, mat: corp|front|pfl|sticla}
  const fer = {}, cons = {};
  /* feroneria se ține pe id (+ lungime pentru glisiere/tandembox, ca să se poată alege varianta de preț); cantități ≤ 0 se ignoră */
  const rolCons = {};
  const zeroCons = {};
  const adF = (id, n, lungime, rol, zero) => {
    if (!(n > 0)) return;
    const k = lungime ? `${id}@${lungime}` : id;
    const e = fer[k] || (fer[k] = { id, lungime: lungime || null, buc: 0, rol });
    e.buc += n;
    if (zero) e.zero = true;
  };
  const adC = (id, n, rol, zero) => { if (!(n > 0)) return; cons[id] = (cons[id] || 0) + n; if (rol && !rolCons[id]) rolCons[id] = rol; if (zero) zeroCons[id] = true; };
  /* linia cu preț 0 (politica ZERO_PRICE), când articolul lipsește sau e inactiv */
  /* altaLista (OR-3 runda 7, cross-list-zero-line-hijacks-supply-aggregate): linia cu pret 0 a unui articol cautat in lista
     rolului lui (ex. cant), nu in consumabile; necesarul o tine separat de articolul cu acelasi id folosit normal */
  const liniePretZero = (lista, id, art, buc, rol, um, altaLista) => {
    avertizari.push(`„${art ? art.nume : id}" ${art ? "e inactiv" : "lipsește din catalog"} — inclus cu preț 0 (de verificat).`);
    lista.push({ id, nume: art ? art.nume : id, cod: (art && art.cod) || "", furnizor: (art && art.furnizor) || "", buc, um: (art && art.um) || um, pret: 0, val: 0, role: rol || null, priceStatus: "ESTIMATED", toVerify: true, ...(altaLista ? { sourceList: altaLista } : {}) });
  };
  /* retetele (docs/19 §9.4): geometria emite evenimente, reteta da rolurile, rolul da articolul (cu suprascrierile corp → camera → proiect) */
  /* suprascrierile pe corp (§9.3): câmpurile dedicate, apoi harta generală pe rol */
  const supraCorp = {
    ...(corp.handleItemId ? { HANDLE: corp.handleItemId } : {}),
    ...(corp.hingeItemId ? { HINGE: corp.hingeItemId } : {}),
    ...(corp.legItemId ? { LEG: corp.legItemId } : {}),
    ...(corp.drawerSystemItemId ? { [o.tipSertar === "tandembox" ? "DRAWER_BOX_SYSTEM" : "DRAWER_BALL_SLIDE"]: corp.drawerSystemItemId } : {}),
    ...(corp.roleOverrides || {})
  };
  const supra = { cabinet: supraCorp, room: optiuniCalcul.roomRoleOverrides, project: optiuniCalcul.projectRoleOverrides };
  /* liniile cu pret 0 pentru articolele care nu sunt active in lista rolului lor (ex. cant), pe (id, rol) */
  const zeroAltaLista = {};
  const adZeroAltaLista = (id, n, rol, lista) => {
    if (!(n > 0)) return;
    const k = `${id}\u0000${rol}`;
    const e = zeroAltaLista[k] || (zeroAltaLista[k] = { id, rol, lista, buc: 0 });
    e.buc += n;
  };
  const retete = createRecipeRunner(R, {
    hardware: adF, consumable: adC, zeroPriceLine: adZeroAltaLista,
    warn: t => avertizari.push(t) - 1,
    rewriteWarning: (i, t) => { avertizari[i] = t; }
  }, supra);
  const inc = reguli.hourIncrements;
  /* Îmbinarea carcasei: „demontabil" (excentric + bolț + capac pe fiecare punct — cum lucrează atelierul la majoritatea
     mobilierului) sau „confirmat" (euroșurub + capac). Alegerea vine de pe corp (opțiunea imbinare) sau din catalog
     (regula joinery); un catalog vechi, fără setare, rămâne pe confirmat. */
  const imbinare = (o.imbinare === "demontabil" || o.imbinare === "confirmat") ? o.imbinare : reguli.joinery;
  let nrConectori = 0;
  /* evenimentul unui driver, cu contextul corpului (forma, deschiderea, imbinarea) */
  const ev = (driver, n, ctx = {}, masuri) => retete.emit(driver, n, { shape: forma, opening: deschidere, joinery: imbinare, ...ctx }, masuri);
  const adImbinare = n => {
    if (!(n > 0)) return;
    nrConectori += n;
    ev("JOINT_POINT", n);
  };
  let cant04 = 0, cant2 = 0, mlBlat = 0, areSpate = true;
  let mlFata = W / 1000;        // lungimea frontală (pentru plintă) — la colț se corectează mai jos
  let mlContrablat = 0;          // lungimea pe perete (contrablat) — la colț e mai mare decât linia de blat
  let mlPlintaExtra = 0;   // retururi de plintă pe laturile văzute
  let usiReale = 0;        // uși puse efectiv în corp (manopera pe ușă se plătește doar pentru ele)
  let sertareReale = 0;    // sertare puse efectiv (o nișă prea mare le poate elimina)
  let compartimente = 1;   // corpurile late se împart în compartimente cu despărțitor vertical
  /* OR-Z: geometria zonelor rezolvata (pentru layout), despartitoarele orizontale si barele puse din zone */
  let zoneRez = null, nrDespOriz = 0, nrBareZone = 0;
  /* OR-P: piesele de desen (fara pret) si optiunile rezolvate ale piesei */
  let desenMobilier = null, optiuniMobilier = null;
  let ore = reguli.baseHours[tipDef(corp.tip) ? corp.tip : "custom"] || reguli.baseHoursFallback;
  /* materialele (docs/19 §9.6): corp → zona camerei → proiect → implicitul firmei; fronturile cad la urmă pe materialul corpului, ca azi */
  const zone = optiuniCalcul.roomMaterials || {}, proiectMat = optiuniCalcul.projectMaterials || {};
  const zonaCorp = def.superior ? "frontUpper" : (def.dims.inaltime > 1500 ? "frontTall" : "frontLower");
  const matCorp = gasesteMaterial(corp.palId || zone.carcass || proiectMat.palId || R.roleDefaults.CARCASS_SHEET, cat, reguli);
  /* grosimea plăcii de carcasă: din articol (grosime), altfel regula firmei (implicit 18 mm) */
  const G = num(matCorp.grosime, 0) > 0 ? num(matCorp.grosime, 0) : reguli.sheetThicknessMm;
  let yCarcasa = 0;   // înălțimea plintei sub carcasă (pentru layoutCabinet)
  /* fronturile fără material propriu (sau cu un id dispărut din catalog) iau materialul corpului, nu primul PAL din catalog */
  const mfBrut = gasesteMaterial(corp.palFrontId || zone[zonaCorp] || proiectMat.palFrontId || R.roleDefaults.FRONT_MATERIAL || corp.palId, cat, reguli);
  const matFront = (mfBrut.lipsa && !matCorp.lipsa) ? { ...matCorp } : mfBrut;
  if (matCorp.lipsa) avertizari.push(`Materialul corpului „${matCorp.lipsa}" nu există în catalog — s-a calculat cu „${matCorp.nume}".`);
  /* OR-P: piesele fara fronturi (masa, banca, taburet, oglinda, patul fara sertare) nu au material de front de raportat */
  const folosesteFront = !isFurnitureShape(forma) || (forma === "pat" && optiuniPiesa(def, corp).depozitare === "DRAWERS");
  if (mfBrut.lipsa && folosesteFront) avertizari.push(`Materialul fronturilor „${mfBrut.lipsa}" nu există în catalog — s-a calculat cu ${matCorp.lipsa ? `„${matFront.nume}"` : "materialul corpului"}.`);
  if (!(Number.isFinite(matCorp.pretM2) && matCorp.pretM2 > 0)) avertizari.push(`Materialul corpului „${matCorp.nume}" nu are preț valid în catalog.`);
  if (folosesteFront && !(Number.isFinite(matFront.pretM2) && matFront.pretM2 > 0)) avertizari.push(`Materialul fronturilor „${matFront.nume}" nu are preț valid în catalog.`);
  foloseste(matCorp); if (folosesteFront) foloseste(matFront);
  const matFrontFel = o.sticla ? "sticla" : "front";

  /* fronturile pe componente: frontul individual (corp.fronts[i].materialId) → componenta (corp.frontMaterials) → zona componentei
     (doar fără palFrontId și doar când diferă de zona corpului) → materialul fronturilor corpului */
  /* la un corp cu zone fronts[] (pe indice) nu se citeste: materialul vine de pe compartiment (frontMaterialId) */
  const fronturiCorp = !cuZone && Array.isArray(corp.fronts) ? corp.fronts.filter(f => f && typeof f === "object") : [];
  const zonaComponentei = c => (c === "DOOR_UPPER" ? "frontUpper" : c === "DOOR_LOWER" ? "frontLower" : zonaCorp);
  const materialeFront = { [matFront.id]: matFront }, aleseFront = {};
  /* k = indicele piesei în componenta generală (ușa a k-a), kc = indicele în componenta proprie (DOOR_UPPER / DOOR_LOWER) */
  /* idCompartiment (OR-Z): materialul ales pe compartimentul zonei, inaintea celui pe componenta */
  const matPiesa = (componenta, k = 0, kc = k, idCompartiment) => {
    const generala = componenta === "DOOR_UPPER" || componenta === "DOOR_LOWER" ? "DOOR" : null;
    const spec = fronturiCorp.filter(f => f.kind === componenta)[kc] || (generala ? fronturiCorp.filter(f => f.kind === generala)[k] : undefined);
    const fm = corp.frontMaterials || {};
    const zc = zonaComponentei(componenta);
    const id = idCompartiment || (spec && spec.materialId) || fm[componenta] || (generala && fm[generala])
      || (!corp.palFrontId && zc !== zonaCorp ? zone[zc] : null);
    if (!id || id === matFront.id) return matFront;
    if (aleseFront[id]) return aleseFront[id];
    const m = gasesteMaterial(id, cat, reguli);
    if (m.lipsa) {
      avertizari.push(`Materialul „${id}" ales pentru ${componenta} nu există în catalog — s-a calculat cu materialul fronturilor.`);
      return (aleseFront[id] = matFront);
    }
    if (!(Number.isFinite(m.pretM2) && m.pretM2 > 0)) avertizari.push(`Materialul „${m.nume}" (${componenta}) nu are preț valid în catalog.`);
    foloseste(m);
    materialeFront[m.id] = m;
    return (aleseFront[id] = m);
  };
  /* piesele unei componente de front, grupate pe material (fără suprascrieri rămâne un singur rând, ca azi); start = indicele în corp.fronts */
  /* componenta poate fi o funcție (i → [componenta, indice propriu]) pentru ușile de sus / de jos ale coloanelor */
  const panouriFront = (baza, componenta, nr, start = 0) => {
    const puse = [];
    const comp = typeof componenta === "function" ? componenta : () => [componenta, null];
    const mat = i => { const [c, kc] = comp(i); return matPiesa(c, i, kc === null ? i : kc); };
    for (let k = 0; k < nr;) {
      const m = mat(start + k);
      let j = k + 1;
      while (j < nr && mat(start + j) === m) j++;
      const comps = new Set(Array.from({ length: j - k }, (_, t) => comp(start + k + t)[0]));
      const p = { ...baza, buc: j - k, component: comps.size === 1 ? [...comps][0] : "DOOR", materialId: baza.mat === "sticla" ? "sticla" : m.id };
      panouri.push(p);
      puse.push(p);
      k = j;
    }
    return puse;
  };

  /* balamale pe ușă după înălțime (regula hingesByHeight; implicit ≤900 → 2, ≤1500 → 3, ≤2000 → 4, peste → 5) */
  const praguri = reguli.hingesByHeight;
  const nrBalamale = h => (praguri.find(p => p.maxHeightMm === null || h <= p.maxHeightMm) || praguri[praguri.length - 1]).hinges;

  /* cutia unui grup de n sertare, într-un compartiment cu lățimea interioară wInt, fiecare sertar înalt de hSertar */
  const cutieSertar = (n, wInt, hSertar) => {
    const spatiu = D - reguli.drawerDepthClearanceMm;
    /* lungimile disponibile depind de sistem: tandembox-ul nu există sub 270 mm */
    const lungimi = o.tipSertar === "tandembox" ? reguli.boxSystemLengths : reguli.ballSlideLengths;
    const minL = lungimi[lungimi.length - 1];
    const L = lungimi.find(l => l <= spatiu) || minL;
    if (spatiu < minL) avertizari.push(`Adâncime prea mică pentru sertare (${D} mm) — cele mai scurte ${o.tipSertar === "tandembox" ? "tandembox-uri" : "glisiere"} au ${minL} mm; măriți adâncimea la minim ${minL + reguli.drawerDepthClearanceMm} mm.`);
    if (o.tipSertar === "tandembox") {
      const lInt = Math.max(wInt - 42, 100);
      /* spatele tandembox urmează înălțimea sertarului (max 160, cu ~30 mm sub front) */
      /* sub o nișă, polița fixă a electrocasnicului mănâncă încă o grosime de placă din înălțimea sertarului */
      const hSpate = Math.min(160, Math.max(Math.round(num(hSertar, 190)) - 30 - (o.nisa > 0 ? G : 0), 60));
      panouri.push({ nume: "Fund sertar (tandembox)", l1: lInt, l2: L, buc: n, mat: "pfl", role: "DRAWER_BOX", ax: "WD" });
      panouri.push({ nume: "Spate sertar (tandembox)", l1: lInt, l2: hSpate, buc: n, mat: "corp", role: "DRAWER_BOX", ax: "WH" });
      ev("DRAWER", n, { drawerSystem: "BOX_SYSTEM", slideLengthMm: L });
      if (matCorp.fel === "pal") cant04 += n * lInt / 1000; // muchia de sus a spatelui, vizibilă cu sertarul deschis
    } else {
      const hCutie = reguli.drawerBoxHeightMm;
      panouri.push({ nume: "Laterală cutie sertar", l1: L, l2: hCutie, buc: 2 * n, mat: "corp", role: "DRAWER_BOX", ax: "DH" });
      panouri.push({ nume: "Față/spate cutie sertar", l1: Math.max(wInt - 26, 100), l2: hCutie, buc: 2 * n, mat: "corp", role: "DRAWER_BOX", ax: "WH" });
      panouri.push({ nume: "Fund sertar PFL", l1: Math.max(wInt - 20, 100), l2: L, buc: n, mat: "pfl", role: "DRAWER_BOX", ax: "WD" });
      ev("DRAWER", n, { drawerSystem: "BALL_SLIDE", slideLengthMm: L });
      if (matCorp.fel === "pal") cant04 += n * (2 * L + 2 * Math.max(wInt - 26, 100)) / 1000;
    }
    return L;
  };

  const balamaleUsa = (nrUsi, hUsa) => {
    const n = nrBalamale(hUsa) * nrUsi;
    ev("HINGE", n);
    /* mânerul sau push-opener-ul ușii (reteta mânerului alege după deschidere) */
    ev("HANDLE", nrUsi);
    if (deschidere === "push") ore += inc.PUSH_DOOR * nrUsi;
  };

  /* ------------------------------ FORME ------------------------------ */
  if (forma === "panou") {
    /* Cuier: panou de perete + agățătoare (fibra pe verticală: l1 = înălțimea) */
    panouri.push({ nume: "Panou cuier", l1: H, l2: W, buc: 1, mat: "corp", role: "BACK", ax: "HW" });
    if (matCorp.fel === "pal") cant04 += 2 * (W + H) / 1000;
    ev("CABINET", 1, { site: "BODY" });
    ev("SHELF", P, { site: "HOOK" });
    areSpate = false;
    P = 0; // nu sunt polițe reale

  } else if (forma === "front") {
    /* Front(uri) pentru electrocasnice, panouri de capăt / umplere de sine stătătoare: doar panouri din materialul fronturilor.
       U = numărul de panouri suprapuse pe înălțimea H (ex. frigider încorporabil: 2), lățimea = W. */
    const n = Math.max(1, U);
    const hF = (H - (n - 1) * reguli.stackedGapMm) / n;
    /* panourile de capăt / umplere de sine stătătoare au aceleași muchii ca variantele atașate (3, respectiv 1) */
    /* panoul de sine stătător: capăt (3 muchii vizibile), umplere (1) sau front de electrocasnic */
    const muchiiVizibile = def.muchiiPanou ? Object.values(def.muchiiPanou).filter(v => v).length : 0;
    const componentaPanou = !def.muchiiPanou ? "APPLIANCE_FRONT" : muchiiVizibile >= 3 ? "END_PANEL" : "FILLER";
    panouriFront({ nume: n > 1 ? `Front (${n} suprapuse)` : "Front / panou", l1: hF, l2: W, mat: matFrontFel, ...(def.muchiiPanou ? { muchii: { ...def.muchiiPanou } } : {}) }, componentaPanou, n);
    /* frontul stă pe ușa electrocasnicului: doar mânerul (push-to-open = fără mâner, fără mecanism) */
    ev("APPLIANCE_FRONT", n, { withHandle: def.cuManer !== false, frontsEnabled: areFronturi });
    ore += inc.APPLIANCE_FRONT * n;
    usiReale = areFronturi ? n : 0;
    areSpate = false;
    P = 0;

  } else if (forma === "masa") {
    /* Birou / masă de lucru */
    panouri.push({ nume: "Blat birou", l1: W, l2: D, buc: 1, mat: "corp", role: "TOP", ax: "WD" });
    panouri.push({ nume: "Laterală (picior)", l1: H - G, l2: D, buc: 2, mat: "corp", role: "SIDE", ax: "HD" });
    panouri.push({ nume: "Traversă spate", l1: W - 2 * G, l2: 300, buc: 1, mat: "corp", role: "BACK", ax: "WH" });
    if (matCorp.fel === "pal") cant04 += (2 * (W + D) + 2 * (H - G) + (W - 2 * G)) / 1000;
    adImbinare(8);
    ev("CABINET", 1, { site: "BODY" });
    areSpate = false;
    if (W > 1600) avertizari.push("Blat mai lung de 1600 mm — recomandat picior/traversă suplimentară la mijloc.");

  } else if (esteMobilier) {
    /* OR-P: patul, masa, banca, taburetul, oglinda (furniture.js) */
    const m = geometrieMobilier({ forma, def, corp, W, H, D, G, reguli, inc, panouri, panouriFront, ev, adImbinare, avertizari });
    ore += m.ore;
    usiReale = m.usi;
    sertareReale = m.sertare;
    P = m.polite;
    desenMobilier = m.desen;
    optiuniMobilier = m.optiuni;
    areSpate = false;

  } else if (forma === "colt") {
    /* Corp de colț în L */
    const B = W2 > 0 ? W2 : (def.dims.latime2 || D + 100);
    if (W <= D || B <= D) avertizari.push(`Corp de colț: ambele lățimi (${W} / ${B} mm) trebuie să fie mai mari decât adâncimea (${D} mm).`);
    panouri.push({ nume: "Laterală", l1: H, l2: D, buc: 2, mat: "corp", role: "SIDE", ax: "HD" });
    /* brațul 1 are o singură laterală (celălalt capăt e planul spatelui de pe brațul 2): piesa 1 = W − G */
    panouri.push({ nume: "Fund (jos) — piesa 1", l1: W - G, l2: D, buc: 1, mat: "corp", role: "BOTTOM", ax: "WD" });
    panouri.push({ nume: "Fund (jos) — piesa 2", l1: Math.max(B - D - G, 100), l2: D, buc: 1, mat: "corp", role: "BOTTOM", ax: "WD", arm: 2 });
    panouri.push({ nume: "Capac (sus) — piesa 1", l1: W - G, l2: D, buc: 1, mat: "corp", role: "TOP", ax: "WD" });
    panouri.push({ nume: "Capac (sus) — piesa 2", l1: Math.max(B - D - G, 100), l2: D, buc: 1, mat: "corp", role: "TOP", ax: "WD", arm: 2 });
    if (P > 0) {
      panouri.push({ nume: "Poliță — piesa 1", l1: W - G, l2: Math.max(D - 30, 100), buc: P, mat: "corp", role: "SHELF", ax: "WD" });
      panouri.push({ nume: "Poliță — piesa 2", l1: Math.max(B - D - G, 100), l2: Math.max(D - 30, 100), buc: P, mat: "corp", role: "SHELF", ax: "WD", arm: 2 });
    }
    panouri.push({ nume: "Spate PFL — perete 1", l1: W - 4, l2: H - 4, buc: 1, mat: "pfl", role: "BACK", ax: "WH" });
    /* spatele de pe brațul 2 merge pe toată lungimea brațului: fundul și capacul acoperă pătratul din colț,
       deci carcasa trebuie închisă pe tot B (înainte se comanda cu o adâncime mai puțin și rămânea o gaură în colț) */
    panouri.push({ nume: "Spate PFL — perete 2", l1: Math.max(B - 4, 100), l2: H - 4, buc: 1, mat: "pfl", role: "BACK", ax: "WH", arm: 2 });
    if (areFronturi) {
      const f1 = Math.max(W - D - 4, 120), f2 = Math.max(B - D - 4, 120);
      panouriFront({ nume: "Front bifold — foaia 1", l1: H - 4, l2: f1, mat: matFrontFel }, "DOOR", 1, 0);
      panouriFront({ nume: "Front bifold — foaia 2", l1: H - 4, l2: f2, mat: matFrontFel }, "DOOR", 1, 1);
      usiReale = 2; // două foi de front (bifold)
      const n = nrBalamale(H - 4);
      ev("HINGE", n);
      ev("HINGE", n, { corner: true });
      ev("HANDLE", 1);
      if (deschidere === "push") ore += inc.PUSH_DOOR;
    }
    if (o.politaRotativa) { ev("CABINET", 1, { site: "CAROUSEL" }); ore += inc.CAROUSEL; }
    if (matCorp.fel === "pal") cant04 += (2 * H + 2 * (W - G) + 2 * Math.max(B - D - G, 100) + P * (W - G + Math.max(B - D - G, 100))) / 1000;
    adImbinare(12);
    ev("CABINET", 1, { site: "BODY" });
    ev("LINEAR_M", 1, {}, { BACK_PERIMETER: 2 * (W + B + 2 * H) });
    /* Un corp de colț în L are trei lungimi diferite: placa de blat merge pe W + B − D (colțul se taie o dată),
       linia frontală (plinta) e (W − D) + (B − D), iar contrablatul urmează cei doi pereți întregi (W + B). */
    mlBlat = Math.max(0, (W + B - D) / 1000);
    mlFata = Math.max(0, (W + B - 2 * D) / 1000);
    mlContrablat = Math.max(0, (W + B) / 1000);

  } else if (forma === "clapeta") {
    /* Suspendat cu front orizontal pe pistoane */
    panouri.push({ nume: "Laterală", l1: H, l2: D, buc: 2, mat: "corp", role: "SIDE", ax: "HD" });
    panouri.push({ nume: "Fund (jos)", l1: W - 2 * G, l2: D, buc: 1, mat: "corp", role: "BOTTOM", ax: "WD" });
    panouri.push({ nume: "Capac (sus)", l1: W - 2 * G, l2: D, buc: 1, mat: "corp", role: "TOP", ax: "WD" });
    if (P > 0) panouri.push({ nume: "Poliță", l1: W - 2 * G, l2: Math.max(D - 30, 100), buc: P, mat: "corp", role: "SHELF", ax: "WD" });
    panouri.push({ nume: "Spate PFL", l1: W - 4, l2: H - 4, buc: 1, mat: "pfl", role: "BACK", ax: "WH" });
    if (areFronturi) {
      panouriFront({ nume: "Front clapetă", l1: H - 4, l2: W - 4, mat: matFrontFel }, "DOOR", 1);
      usiReale = 1;
      ev("HINGE", 2);
      ev("CABINET", 1, { site: "LIFT" });
      ev("HANDLE", 1);
      if (deschidere === "push") ore += inc.PUSH_DOOR;
    }
    if (matCorp.fel === "pal") cant04 += (2 * H + 2 * (W - 2 * G) + P * (W - 2 * G)) / 1000;
    adImbinare(8);
    ev("CABINET", 1, { site: "BODY" });
    ev("LINEAR_M", 1, {}, { BACK_PERIMETER: 2 * (W + H) });
    if (H > 500) avertizari.push("Clapetă mai înaltă de 500 mm — folosiți pistoane mai puternice sau sistem cu braț.");

  } else if (cuZone) {
    /* ---------------- OR-Z: corp standard cu zone (D-OR-31) ----------------
       Carcasa ca la standard; interiorul si fronturile din zonele rezolvate (resolveCabinetZones): despartitoare verticale
       intre coloane, orizontale intre compartimente, continutul fiecarui compartiment. Fara compartimentarea automata
       (compartmentMaxMm): coloanele le deseneaza firma. Fiecare piesa poarta `at` (centrul fiecarei bucati, mm: x de la
       latura stanga, y de la fundul carcasei, z optional fata de mijloc) pentru layoutFromResult. */
    panouri.push({ nume: "Laterală", l1: H, l2: D, buc: 2, mat: "corp", role: "SIDE", ax: "HD" });
    panouri.push({ nume: "Fund (jos)", l1: W - 2 * G, l2: D, buc: 1, mat: "corp", role: "BOTTOM", ax: "WD" });
    if (o.subBlat && reguli.worktopRails) {
      panouri.push({ nume: "Traversă sus față", l1: W - 2 * G, l2: 100, buc: 1, mat: "corp", role: "TOP", ax: "WD", edge: "FRONT" });
      panouri.push({ nume: "Traversă sus spate", l1: W - 2 * G, l2: 100, buc: 1, mat: "corp", role: "TOP", ax: "WD", edge: "BACK", muchii: { l1: "", l2: "", w1: "", w2: "" } });
    } else panouri.push({ nume: "Capac (sus)", l1: W - 2 * G, l2: D, buc: 1, mat: "corp", role: "TOP", ax: "WD" });
    if (o.spateVazut) panouri.push({ nume: "Spate PAL (văzut)", l1: H - 4, l2: W - 4, buc: 1, mat: "corp", role: "BACK", ax: "HW", muchii: { l1: "0.4", l2: "0.4", w1: "0.4", w2: "0.4" } });
    else panouri.push({ nume: "Spate PFL", l1: W - 4, l2: H - 4, buc: 1, mat: "pfl", role: "BACK", ax: "WH" });

    const rz = resolveCabinetZones(zoneCitite, { W, H, G });
    zoneRez = rz;
    if (!rz.ok) {
      avertizari.push(`Zonele corpului nu încap (${rz.errors.slice(0, 3).join("; ")}${rz.errors.length > 3 ? "; …" : ""}) — interiorul și fronturile NU au fost incluse în preț.`);
    } else {
      const glis = deschidere === "glisante" && areFronturi;
      const areAdoorZ = glis && retete.groupAvailable("ADOOR");
      const adancDesp = areAdoorZ ? Math.max(D - reguli.slidingMedianReductionMm, 100) : D;
      const nCol = rz.columns.length;
      /* fronturile compartimentului: materialul ales pe compartiment, apoi lantul de azi (frontMaterials → zona → corp) */
      const frontZona = (baza, componenta, nr, celula) => {
        const m = matPiesa(componenta, 0, 0, celula && celula.frontMaterialId);
        const p = { ...baza, buc: nr, component: componenta, materialId: baza.mat === "sticla" ? "sticla" : m.id };
        panouri.push(p);
        return p;
      };
      if (nCol > 1) {
        panouri.push({ nume: "Despărțitor vertical (median)", l1: H - 2 * G, l2: adancDesp, buc: nCol - 1, mat: "corp", role: "DIVIDER", ax: "HD", at: rz.columns.slice(1).map(c => ({ x: c.x0 - G / 2, y: H / 2 })) });
        adImbinare(4 * (nCol - 1));
        ore += inc.MEDIAN * (nCol - 1);
      }
      let nPolite = 0;
      for (const col of rz.columns) {
        const wc = col.width, cx = (col.x0 + col.x1) / 2;
        const spanX = col.frontX1 - col.frontX0, fx = (col.frontX0 + col.frontX1) / 2;
        if (col.cells.length > 1) {
          const nd = col.cells.length - 1;
          panouri.push({ nume: "Despărțitor orizontal", l1: wc, l2: adancDesp, buc: nd, mat: "corp", role: "SHELF", ax: "WD", at: col.cells.slice(1).map(z => ({ x: cx, y: z.y1 + G / 2 })) });
          adImbinare(4 * nd);
          ore += inc.NICHE_FIXED_SHELF * nd;
          nrDespOriz += nd;
        }
        const grupuriUsi = [];
        let usaDeschisa = null;
        for (const z of col.cells) {
          const c = z.cell, n = zoneCount(c);
          const unde = `coloana ${col.index + 1}, compartimentul ${z.index + 1}`;
          if (c.type !== "DRAWERS" && c.fill && n > 0) {
            if (c.fill === "SHELVES" || c.fill === "SHOE_RACK") {
              panouri.push({ nume: c.fill === "SHOE_RACK" ? "Poliță pantofi" : "Poliță", l1: wc, l2: Math.max(D - 30, 100), buc: n, mat: "corp", role: "SHELF", ax: "WD", at: Array.from({ length: n }, (_, j) => ({ x: cx, y: z.y1 - (j + 1) * z.height / (n + 1) })) });
              nPolite += n;
              if (wc > 900) avertizari.push(`Polițe late de ${Math.round(wc)} mm (${unde}) — peste 900 mm se încovoaie; împărțiți coloana sau adăugați rigidizare.`);
              if (z.height / (n + 1) < 99.5) avertizari.push(`${n} polițe în ${Math.round(z.height)} mm (${unde}) — rămân mai puțin de 100 mm între ele.`);
            } else if (c.fill === "HANGING") {
              nrBareZone += n;
              if (D < ZONE_HANGING_MIN_DEPTH_MM) avertizari.push(`Bară de haine într-un corp adânc de ${D} mm (${unde}) — umerașele cer minim ${ZONE_HANGING_MIN_DEPTH_MM} mm.`);
              if (z.height < n * ZONE_HANGING_MIN_HEIGHT_MM - 0.5) avertizari.push(`${n === 1 ? "Bara de haine" : `${n} bare de haine`} în ${Math.round(z.height)} mm (${unde}) — e nevoie de minim ${n * ZONE_HANGING_MIN_HEIGHT_MM} mm.`);
            }
          }
          /* usile: o usa pe compartiment, sau comuna cu cel de deasupra (joinAbove) */
          if (c.type === "DOOR" && areFronturi && !glis) {
            if (c.joinAbove && usaDeschisa) usaDeschisa.frontY0 = z.frontY0;
            else {
              if (c.joinAbove) avertizari.push(`Ușa comună (${unde}) nu are ușă deasupra — s-a pus ușă proprie.`);
              usaDeschisa = { cell: c, unde, frontY0: z.frontY0, frontY1: z.frontY1 };
              grupuriUsi.push(usaDeschisa);
            }
          } else usaDeschisa = null;
          /* fata pe care tipul nu o poate avea: se spune, nu dispare pe tacute (usa din spatele glisantelor = glisanta) */
          if ((c.type === "DOOR" || c.type === "FLAP") && !areFronturi) avertizari.push(`Tipul „${def.nume}" nu are fronturi — ${c.type === "DOOR" ? "ușa" : "clapeta"} din ${unde} NU a fost inclusă în preț.`);
          if (c.type === "FLAP" && glis) avertizari.push(`Clapeta din ${unde} stă în spatele ușilor glisante — clapeta NU a fost inclusă în preț.`);
          if (c.type === "FLAP" && areFronturi && !glis) {
            const hF = z.frontY1 - z.frontY0 - 4, wF = spanX - 4;
            if (hF < 146) avertizari.push(`Clapeta din ${unde} are doar ${Math.round(hF)} mm — clapeta NU a fost inclusă în preț.`);
            else {
              frontZona({ nume: "Front clapetă", l1: hF, l2: wF, mat: matFrontFel, ax: "HW", at: [{ x: fx, y: (z.frontY0 + z.frontY1) / 2, hinge: "TOP" }] }, "DOOR", 1, c);
              usiReale += 1;
              ev("HINGE", 2);
              ev("CABINET", 1, { site: "LIFT" });
              ev("HANDLE", 1);
              if (deschidere === "push") ore += inc.PUSH_DOOR;
              if (o.sticla) ore += inc.GLASS_DOOR;
              if (hF > 500) avertizari.push(`Clapetă mai înaltă de 500 mm (${unde}) — folosiți pistoane mai puternice sau sistem cu braț.`);
            }
          }
          if (c.type === "DRAWERS") {
            const slot = (z.frontY1 - z.frontY0) / n;
            const minSertar = o.tipSertar === "tandembox" ? 100 : 165;
            if (slot < minSertar) {
              avertizari.push(`Sertare prea joase (${Math.round(slot)} mm fiecare, minim ${minSertar} mm pentru ${o.tipSertar === "tandembox" ? "tandembox" : "cutie PAL de 150 mm"}; ${unde}) — sertarele NU au fost incluse în preț.`);
            } else {
              frontZona({ nume: "Front sertar", l1: slot - 4, l2: spanX - 4, mat: "front", at: Array.from({ length: n }, (_, j) => ({ x: fx, y: z.frontY0 + (j + 0.5) * slot })) }, "DRAWER_FRONT", n, c);
              const inainte = panouri.length;
              cutieSertar(n, wc, slot);
              /* bucatile cutiilor, in dreptul sertarului lor (de jos in sus) */
              for (const p of panouri.slice(inainte)) {
                const k = Math.max(1, Math.round(p.buc / n));
                p.at = Array.from({ length: p.buc }, (_, i) => {
                  const j = Math.min(n - 1, Math.floor(i / k)), yb = z.frontY0 + j * slot + 15;
                  if (p.ax === "DH") return { x: cx + (i % 2 === 0 ? -1 : 1) * (wc / 2 - 20), y: yb + p.l2 / 2, z: D / 2 - G - p.l1 / 2 };
                  if (p.ax === "WD") return { x: cx, y: yb, z: D / 2 - G - p.l2 / 2 };
                  return { x: cx, y: yb + p.l2 / 2, z: k === 2 && i % 2 === 0 ? D / 2 - G - 10 : -D / 2 + 40 };
                });
              }
              if (deschidereEfectiva !== "glisante") ev("HANDLE", n, { opening: deschidereEfectiva });
              sertareReale += n;
              if (slot > 450) avertizari.push(`Sertare foarte înalte (${Math.round(slot)} mm; ${unde}) — verificați dacă nu lipsesc polițe sau uși.`);
              if (spanX - 4 > 1200) avertizari.push("Sertare mai late de 1200 mm — obligatoriu tandembox sau glisiere heavy-duty.");
            }
          }
        }
        for (const g of grupuriUsi) {
          const foi = doorLeavesFor(g.cell, spanX);
          const wUsa = spanX / foi - 4, hUsa = g.frontY1 - g.frontY0 - 4;
          if (hUsa < 146) avertizari.push(`Ușa din ${g.unde} are doar ${Math.round(hUsa)} mm (minim 150) — ușa NU a fost inclusă în preț.`);
          else if (!(wUsa > 0)) avertizari.push(`Coloana ${col.index + 1} e prea îngustă pentru ${foi} uși — ușile NU au fost incluse în preț.`);
          else {
            const yc = (g.frontY0 + g.frontY1) / 2;
            frontZona({ nume: "Ușă", l1: hUsa, l2: wUsa, mat: matFrontFel, at: Array.from({ length: foi }, (_, l) => ({ x: col.frontX0 + (l + 0.5) * spanX / foi, y: yc, hinge: foi === 1 ? (col.index < nCol / 2 ? "LEFT" : "RIGHT") : (l === 0 ? "LEFT" : "RIGHT") })) }, "DOOR", foi, g.cell);
            usiReale += foi;
            balamaleUsa(foi, hUsa);
            if (o.sticla) ore += inc.GLASS_DOOR * foi;
            if (wUsa < 200) avertizari.push(`Uși înguste (${Math.round(wUsa)} mm) — verificați numărul de uși.`);
            if (wUsa > 600) avertizari.push(`Uși late de ${Math.round(wUsa)} mm — peste 600 mm brațul e mare, risc de lăsare în balamale.`);
            if (hUsa > 2350) avertizari.push("Fronturi peste 2350 mm — necesită 5 balamale și PAL perfect drept.");
          }
        }
      }
      /* usile glisante: cate una pe coloana (minim 2), pe toata inaltimea, ca doorMode SLIDING din configurator */
      if (glis) {
        const Ug = Math.max(2, nCol);
        const wUsa = areAdoorZ ? (W - 2 * G + G * (Ug - 1)) / Ug : W / Ug - 4;
        const hUsa = areAdoorZ ? H - 2 * G : H - 4;
        const usiPuse = [frontZona({ nume: "Ușă", l1: hUsa, l2: wUsa, mat: matFrontFel, at: Array.from({ length: Ug }, (_, k) => ({ x: (k + 0.5) * W / Ug, y: H / 2 })) }, "DOOR", Ug, null)];
        usiReale = Ug;
        if (areAdoorZ) {
          if (retete.roleAvailable("SLIDING_HANDLE_PROFILE")) usiPuse.forEach(p => { p.muchii = { l1: "", l2: "", w1: "2", w2: "2" }; });
          else avertizari.push("Profilul mâner ÄDOOR EASY U-18 lipsește din catalog — ușile s-au canturit pe 4 laturi, fără profil.");
          ore += inc.SLIDING_ADOOR_DOOR * Ug;
          const cuAmortizare = retete.roleAvailable("SLIDING_DAMPER");
          ev("SLIDING_DOOR", Ug, { site: "ADOOR" }, { SLIDING_TRACK: W / 1000 });
          if (hUsa > 2700) avertizari.push(`Uși glisante de ${Math.round(hUsa)} mm — profilul mâner ÄDOOR EASY U-18 are bare de 2700 mm.`);
          const latMin = cuAmortizare ? 650 : 500;
          if (wUsa < latMin) avertizari.push(`Uși glisante de ${Math.round(wUsa)} mm — ÄDOOR EASY cere minim ${latMin} mm pe ușă${cuAmortizare ? " cu amortizare dublă" : ""}.`);
        } else ev("SLIDING_DOOR", Ug, { site: "SET" });
        ore += inc.SLIDING_SYSTEM;
        if (o.sticla) ore += inc.GLASS_DOOR * Ug;
        if (wUsa < 200) avertizari.push(`Uși înguste (${Math.round(wUsa)} mm) — verificați numărul de uși.`);
      }
      if (nrBareZone > 0) { ev("COMPARTMENT", nrBareZone, { site: "RAIL" }); ore += inc.HANGING_RAIL * nrBareZone; }
      P = nPolite;
    }
    let confirmatZ = 8;
    if (H > 1500) confirmatZ += 4;
    adImbinare(confirmatZ);
    ev("CABINET", 1, { site: "BODY" });
    if (o.spateVazut) adImbinare(Math.max(4, Math.ceil(2 * (W + H) / 500)));
    else ev("LINEAR_M", 1, {}, { BACK_PERIMETER: 2 * (W + H) });
    mlBlat = W / 1000;
    mlContrablat = mlBlat;

  } else {
    /* ---------------- standard + jolly ---------------- */
    /* compartimente: peste lățimea maximă (implicit 900 mm) corpul primește despărțitoare verticale; polițele, bara și
       sertarele se calculează pe compartiment (regula atelierului: peste 900 e nevoie de perete median de susținere) */
    /* compartimentăm doar când e ceva de susținut (polițe, bară, sertare) și nu există nișă; lățimea comparată e cea interioară,
       plafonată la 10 compartimente; un maxim sub 200 mm e tratat ca dezactivat */
    const maxComp = reguli.compartmentMaxMm;
    /* panoul median e STRUCTURAL (susține capacul / blatul), deci se pune și la un corp gol;
       excepție: nișa pentru electrocasnic, care are deja panou fix de susținere */
    const blocatDeSus = o.nisa > 0 || num(o.decupaje, 0) > 0;   // nișa are panou fix, chiuveta/plita ocupă mijlocul
    compartimente = (forma === "standard" && maxComp >= 200 && !blocatDeSus && W - 2 * G > maxComp)
      ? Math.min(10, Math.ceil((W - G) / (maxComp + G))) : 1;
    if (forma === "standard" && maxComp >= 200 && blocatDeSus && W - 2 * G > maxComp) {
      avertizari.push(`Corp de ${W} mm cu ${o.nisa > 0 ? "nișă" : "decupaj (chiuvetă/plită)"}: nu s-a pus panou median — verificați sprijinul peste ${maxComp} mm.`);
    }
    const nc = compartimente;
    const wInt = (W - 2 * G - (nc - 1) * G) / nc;   // lățimea interioară a unui compartiment
    panouri.push({ nume: "Laterală", l1: H, l2: D, buc: 2, mat: "corp", role: "SIDE", ax: "HD" });
    panouri.push({ nume: "Fund (jos)", l1: W - 2 * G, l2: D, buc: 1, mat: "corp", role: "BOTTOM", ax: "WD" });
    /* corpurile de bucătărie de sub blat au două traverse în loc de capac plin (practica atelierului), dacă e activată setarea;
       doar traversa din față are muchia vizibilă (canturită) */
    const traverse = (forma === "standard" || forma === "jolly") && o.subBlat && reguli.worktopRails;
    if (traverse) {
      panouri.push({ nume: "Traversă sus față", l1: W - 2 * G, l2: 100, buc: 1, mat: "corp", role: "TOP", ax: "WD", edge: "FRONT" });
      panouri.push({ nume: "Traversă sus spate", l1: W - 2 * G, l2: 100, buc: 1, mat: "corp", role: "TOP", ax: "WD", edge: "BACK", muchii: { l1: "", l2: "", w1: "", w2: "" } });
    } else panouri.push({ nume: "Capac (sus)", l1: W - 2 * G, l2: D, buc: 1, mat: "corp", role: "TOP", ax: "WD" });
    if (P > 0) panouri.push({ nume: nc > 1 ? `Poliță (${P} pe compartiment)` : "Poliță", l1: wInt, l2: Math.max(D - 30, 100), buc: P * nc, mat: "corp", role: "SHELF", ax: "WD" });
    /* spatele văzut din PAL se taie cu fibra pe verticală (ca laterale și uși): l1 = înălțimea */
    /* spatele văzut se vede din lateral pe tot conturul: cant 0,4 pe toate cele 4 muchii (confirmat de atelier) */
    if (o.spateVazut) panouri.push({ nume: "Spate PAL (văzut)", l1: H - 4, l2: W - 4, buc: 1, mat: "corp", role: "BACK", ax: "HW", muchii: { l1: "0.4", l2: "0.4", w1: "0.4", w2: "0.4" } });
    else panouri.push({ nume: "Spate PFL", l1: W - 4, l2: H - 4, buc: 1, mat: "pfl", role: "BACK", ax: "WH" });

    /* zona cu fronturi: toată înălțimea, sau doar partea de jos (inaltimeUsi), minus nișa deschisă pentru electrocasnic (nisa) */
    const inaltimeUsiCorp = num(corp.inaltimeUsi, 0);
    const zonaMax = (inaltimeUsiCorp > 0 ? Math.min(inaltimeUsiCorp, H) : H) - o.nisa;
    if (o.nisa > 0 && zonaMax < 0) avertizari.push(`Nișa (${o.nisa} mm) depășește înălțimea corpului.`);
    if (o.nisa > 0 && forma === "standard") {
      /* electrocasnicul stă pe un panou fix (nu pe polițe cu pini); la coloană nișa e închisă și deasupra —
         dacă nișa pornește de la fund (frigider, def.nisaJos), doar panoul de deasupra */
      const nrFixe = (H > 1500 && !def.nisaJos) ? 2 : 1;
      panouri.push({ nume: "Poliță fixă nișă", l1: W - 2 * G, l2: D, buc: nrFixe, mat: "corp", role: "SHELF", ax: "WD" });
      adImbinare(4 * nrFixe);
      ore += inc.NICHE_FIXED_SHELF * nrFixe;
      if (matCorp.fel === "pal") cant04 += nrFixe * Math.max(0, W - 2 * G) / 1000;
    }
    const areUsi = U > 0 && areFronturi;
    if (o.usiStivuite && deschidere === "glisante") avertizari.push("Uși suprapuse cu sistem glisant nu există — s-au calculat cu balamale.");
    const deschidereUsi = deschidereEfectiva;
    /* ÄDOOR EASY (regula atelierului, provizorie): șinele stau în interiorul carcasei — ușile sunt cu două grosimi mai scunde
       decât zona de uși (H − 36), se suprapun cu o grosime (18 mm) și medianele pierd 50 mm în adâncime ca să nu lovească ușile.
       Fără articolele ÄDOOR în catalog (catalog vechi) ușile rămân dimensionate ca cele batante, cu setul glisant generic. */
    const areAdoor = deschidereUsi === "glisante" && !o.usiStivuite && retete.groupAvailable("ADOOR");
    const REDUCERE_MEDIAN_ADOOR = reguli.slidingMedianReductionMm;
    if (areUsi && nc > 1 && deschidereUsi !== "glisante" && U % nc !== 0) avertizari.push(`${U} uși pe ${nc} compartimente — ușile batante nu se aliniază cu despărțitoarele; folosiți un multiplu de ${nc}.`);

    if (forma === "jolly") {
      /* un singur front pe toată înălțimea */
      if (areFronturi) {
        panouriFront({ nume: o.flacon ? "Front coș extractibil" : "Front jolly", l1: H - 4, l2: W - 4, mat: matFrontFel }, o.flacon ? "DRAWER_FRONT" : "DOOR", 1);
        if (o.flacon) {
          ev("CABINET", 1, { site: "BOTTLE" });
          ore += inc.BOTTLE_PULLOUT;
        } else {
          balamaleUsa(1, H - 4);
          usiReale = 1;
        }
      }
      if (W < 150 || W > 350) avertizari.push("Corp jolly: lățimea uzuală este 150–350 mm.");
    } else {
      /* sertarele se distribuie pe compartimente (coloane) doar când se împart exact: 4 sertare într-o comodă de 1200 = 2 coloane × 2;
         altfel (ex. 1 sertar într-un corp de 1600) sertarul rămâne pe toată lățimea, ca un rând deasupra ușilor */
      const coloane = S > 0 && nc > 1 && S % nc === 0 ? nc : (S > 0 ? 1 : 0);
      const wSertar = coloane > 1 ? wInt : W - 2 * G;          // lățimea interioară pe care stă cutia
      const wFrontSertar = coloane > 1 ? W / nc - 4 : W - 4;    // frontul acoperă coloana (jumătate de median de fiecare parte)
      const sertarePeColoana = [];
      for (let j = 0; j < coloane; j++) sertarePeColoana.push(S / coloane);
      const maxS = sertarePeColoana.length ? sertarePeColoana.reduce((m, v) => Math.max(m, v), 0) : 0;
      let inaltimeSertar = 0, inaltimeZonaUsi = zonaMax;
      if (S > 0 && areUsi) {
        /* unele tipuri au o zonă de sertare fixă (coloana de cuptor cu sertar: sertarul adânc sub nișă ridică cuptorul) */
        const zonaFixa = num(def.zonaSertare, 0);
        /* sertarul de sub uși are înălțimea obișnuită a atelierului (regula drawerHeightUnderDoorsMm, 200 mm; 180 la un catalog vechi) */
        inaltimeSertar = zonaFixa > 0 ? Math.min(zonaFixa, zonaMax) / maxS : reguli.drawerHeightUnderDoorsMm;
        inaltimeZonaUsi = zonaMax - maxS * inaltimeSertar;
      }
      else if (S > 0 && P > 0 && !areFronturi) { inaltimeSertar = 200; inaltimeZonaUsi = 0; } // sertare interioare + polițe într-un modul deschis (dressing): sertarele NU umplu tot modulul
      else if (S > 0) { inaltimeSertar = zonaMax / maxS; inaltimeZonaUsi = 0; }             // corp integral cu sertare (comodă): sertarele împart înălțimea
      /* înălțimile pe front (§9.6): corp numai cu sertare, pe o coloană, cu câte o înălțime pentru fiecare front de sertar; altfel împărțire egală */
      const ceruteSertare = fronturiCorp.filter(f => f.kind === "DRAWER_FRONT").map(f => num(f.heightMm, 0));
      let inaltimiSertare = null;
      if (S > 0 && !areUsi && coloane === 1 && ceruteSertare.length === S && ceruteSertare.every(h => h > 0)) {
        const sloturi = ceruteSertare.map(h => h + reguli.frontGapMm);
        const suma = sloturi.reduce((s, h) => s + h, 0);
        if (suma <= zonaMax + 1) { inaltimiSertare = sloturi; inaltimeSertar = suma / S; }
        else avertizari.push(`Înălțimile cerute pe fronturile de sertar (${Math.round(suma)} mm cu rosturi) depășesc zona disponibilă (${Math.round(zonaMax)} mm) — s-a împărțit egal.`);
      }
      const hMinSertar = inaltimiSertare ? Math.min(...inaltimiSertare) : inaltimeSertar;
      const hMaxSertar = inaltimiSertare ? Math.max(...inaltimiSertare) : inaltimeSertar;

      /* despărțitoarele: pe toată înălțimea, sau doar sub un rând de sertare pe toată lățimea (coloane === 1 cu nc > 1) */
      if (nc > 1) {
        const hMedian = (S > 0 && coloane === 1) ? (H - 2 * G - maxS * inaltimeSertar) : (H - 2 * G);
        if (hMedian >= 150) {
          panouri.push({ nume: "Despărțitor vertical (median)", l1: hMedian, l2: areAdoor ? Math.max(D - REDUCERE_MEDIAN_ADOOR, 100) : D, buc: nc - 1, mat: "corp", role: "DIVIDER", ax: "HD" });
          adImbinare(4 * (nc - 1));
          ore += inc.MEDIAN * (nc - 1);
        } else avertizari.push("Sertarele pe toată lățimea nu lasă loc de despărțitor — corpul rămâne fără median; verificați rigidizarea.");
      }

      if (areUsi) {
        /* la 2 uși lățimile însumează W − 18 (vezi areAdoor mai sus) */
        const wUsa = areAdoor ? (W - 2 * G + G * (U - 1)) / U : (o.usiStivuite ? W - 4 : W / U - 4);
        const hUsa = areAdoor ? inaltimeZonaUsi - 2 * G : (o.usiStivuite ? inaltimeZonaUsi / U : inaltimeZonaUsi) - 4;
        if (deschidereUsi === "glisante" && U < 2) avertizari.push("O singură ușă glisantă acoperă tot golul și nu are unde să gliseze — folosiți minim 2 uși sau balamale.");
        if (inaltimeZonaUsi < 150 || (o.usiStivuite && hUsa < 146)) {
          /* configurație imposibilă (ex. 5 sertare × 180 într-un corp de 820) — nu inventăm uși de 100 mm */
          avertizari.push(S > 0
            ? `Nu rămâne loc pentru uși sub cele ${S} sertare (zonă uși ${Math.round(inaltimeZonaUsi)} mm) — reduceți sertarele sau eliminați ușile. Ușile NU au fost incluse în preț.`
            : `Zona de uși are doar ${Math.round(inaltimeZonaUsi)} mm (minim 150${o.usiStivuite ? ` pe ușă, sunt ${U} suprapuse` : ""}) — măriți zona de fronturi sau reduceți nișa. Ușile NU au fost incluse în preț.`);
        } else if (!(wUsa > 0)) {
          avertizari.push(`Corp prea îngust (${W} mm) pentru ${U} uși — ușile NU au fost incluse în preț.`);
        } else {
          usiReale = U;
          /* la coloane, ușile suprapuse sunt DOOR_UPPER (prima) și DOOR_LOWER (restul), cu zona sus / jos implicit (§9.6) */
          const compUsa = o.usiStivuite && U > 1 && zonaCorp === "frontTall" ? (i => (i === 0 ? ["DOOR_UPPER", 0] : ["DOOR_LOWER", i - 1])) : "DOOR";
          const usiPuse = panouriFront({ nume: o.usiStivuite && U > 1 ? `Ușă (${U} suprapuse)` : "Ușă", l1: hUsa, l2: wUsa, mat: matFrontFel }, compUsa, U);
          if (deschidereUsi === "glisante") {
            /* ÄDOOR EASY (sistemul atelierului): pe fiecare ușă un set de role și o amortizare Premium, câte 2 profile mâner U-18
               (bare de 2,7 m, pe ambele laterale ale ușii), iar șinele dublă sus și jos pe lățimea corpului.
               Fără articolele ÄDOOR în catalog (catalog vechi) rămâne setul glisant generic. */
            if (areAdoor) {
              /* profilul mâner U-18 îmbracă ambele laterale ale ușii: cant doar sus și jos; fără profil în catalog ușa se cantuiește pe 4 laturi */
              const cuProfil = retete.roleAvailable("SLIDING_HANDLE_PROFILE");
              if (cuProfil) usiPuse.forEach(p => { p.muchii = { l1: "", l2: "", w1: "2", w2: "2" }; });
              else avertizari.push("Profilul mâner ÄDOOR EASY U-18 lipsește din catalog — ușile s-au canturit pe 4 laturi, fără profil.");
              /* role, amortizare și 2 profile se montează pe fiecare ușă */
              ore += inc.SLIDING_ADOOR_DOOR * U;
              const cuAmortizare = retete.roleAvailable("SLIDING_DAMPER");
              ev("SLIDING_DOOR", U, { site: "ADOOR" }, { SLIDING_TRACK: W / 1000 });
              if (hUsa > 2700) avertizari.push(`Uși glisante de ${Math.round(hUsa)} mm — profilul mâner ÄDOOR EASY U-18 are bare de 2700 mm.`);
              const latMin = cuAmortizare ? 650 : 500;
              if (wUsa < latMin) avertizari.push(`Uși glisante de ${Math.round(wUsa)} mm — ÄDOOR EASY cere minim ${latMin} mm pe ușă${cuAmortizare ? " cu amortizare dublă" : ""}.`);
            } else {
              ev("SLIDING_DOOR", U, { site: "SET" });
            }
            ore += inc.SLIDING_SYSTEM;
          } else {
            balamaleUsa(U, hUsa);
          }
          if (wUsa < 200) avertizari.push(`Uși înguste (${Math.round(wUsa)} mm) — verificați numărul de uși.`);
          if (wUsa > 600 && deschidereUsi !== "glisante") avertizari.push(`Uși late de ${Math.round(wUsa)} mm — peste 600 mm brațul e mare, risc de lăsare în balamale.`);
          if (hUsa > 2350 && deschidereUsi !== "glisante") avertizari.push("Fronturi peste 2350 mm — necesită 5 balamale și PAL perfect drept.");
          if (o.sticla) ore += inc.GLASS_DOOR * U;
        }
      }
      if (S > 0) {
        const hFront = inaltimeSertar - 4;
        /* cutia de sertar din PAL are 150 mm; sub ~165 mm pe sertar nu mai încape (tandembox-ul are cutii joase, ~100 mm) */
        const minSertar = o.tipSertar === "tandembox" ? 100 : 165;
        const incapSertare = hMinSertar >= 60 && maxS * inaltimeSertar <= zonaMax + 1;
        if (hMinSertar - (o.nisa > 0 ? G : 0) < minSertar) {
          avertizari.push(`Sertare prea joase (${Math.round(hMinSertar)} mm fiecare, minim ${minSertar} mm pentru ${o.tipSertar === "tandembox" ? "tandembox" : "cutie PAL de 150 mm"}) — reduceți numărul de sertare${!incapSertare ? "; sertarele NU au fost incluse în preț" : ""}.`);
        } else if (!incapSertare) {
          avertizari.push(`Cele ${S} sertare (${maxS} × ${Math.round(inaltimeSertar)} mm) nu încap în zona disponibilă (${Math.round(zonaMax)} mm) — sertarele NU au fost incluse în preț.`);
        }
        if (incapSertare) {
          if (hMaxSertar > 450) avertizari.push(`Sertare foarte înalte (${Math.round(hMaxSertar)} mm) — verificați dacă nu lipsesc polițe sau uși.`);
          /* fronturile de sertar sunt mereu din materialul fronturilor (nu sticlă) */
          if (inaltimiSertare) {
            /* fronturi cu înălțimi proprii: câte un rând pe înălțime (și pe material), cutia după înălțimea sertarului */
            for (let k = 0; k < S;) {
              let j = k + 1;
              while (j < S && inaltimiSertare[j] === inaltimiSertare[k]) j++;
              panouriFront({ nume: "Front sertar", l1: inaltimiSertare[k] - reguli.frontGapMm, l2: wFrontSertar, mat: "front" }, "DRAWER_FRONT", j - k, k);
              cutieSertar(j - k, wSertar, inaltimiSertare[k]);
              k = j;
            }
          } else {
            panouriFront({ nume: coloane > 1 ? `Front sertar (${coloane} coloane)` : "Front sertar", l1: hFront, l2: wFrontSertar, mat: "front" }, "DRAWER_FRONT", S);
            sertarePeColoana.forEach(n => { if (n > 0) cutieSertar(n, wSertar, inaltimeSertar); });
          }
          /* sertarele din spatele ușilor glisante nu au mâner */
          if (deschidereUsi !== "glisante") ev("HANDLE", S, { opening: deschidereUsi });
          if (wFrontSertar > 1200) avertizari.push("Sertare mai late de 1200 mm — obligatoriu tandembox sau glisiere heavy-duty.");
          sertareReale = S;
        }
      }
    }

    if (corp.bara) { ev("COMPARTMENT", nc, { site: "RAIL" }); ore += inc.HANGING_RAIL * nc; }

    if (matCorp.fel === "pal") {
      cant04 += 2 * H / 1000;
      cant04 += 2 * (W - 2 * G) / 1000;
      cant04 += P * nc * wInt / 1000;
      cant04 += (nc - 1) * (H - 2 * G) / 1000;
    }
    let confirmat = 8;
    if (H > 1500) confirmat += 4;
    adImbinare(confirmat);
    ev("CABINET", 1, { site: "BODY" });
    /* spatele PAL văzut (18 mm) nu se prinde cu holzșuruburi 3×16 ca PFL-ul: se îmbină ca restul carcasei */
    if (o.spateVazut) adImbinare(Math.max(4, Math.ceil(2 * (W + H) / 500)));
    else ev("LINEAR_M", 1, {}, { BACK_PERIMETER: 2 * (W + H) });

    if (wInt > 900 && P > 0) avertizari.push(`Polițe late de ${Math.round(wInt)} mm — peste 900 mm se încovoaie; activați compartimentarea (Catalog → Parametri) sau adăugați rigidizare.`);
    mlBlat = W / 1000;
    mlContrablat = mlBlat;
  }

  /* --------------------- comune tuturor formelor --------------------- */
  const areCarcasa = !["panou", "masa", "front"].includes(forma) && !esteMobilier;
  /* la colț fiecare nivel de poliță are 2 piese → 8 suporți; la corpurile compartimentate, 4 pe fiecare poliță */
  if (P > 0 && areCarcasa) ev("SHELF", forma === "colt" ? P : P * compartimente, { site: "SHELF" });

  /* laturi văzute (panou de capăt din materialul fronturilor) și umpleri până la perete — practica atelierului: capăt = panou, nu cant gros */
  if (areCarcasa) {
    const inaltimePlinta = inaltimePlintaPentru(reguli, tipCameraCorp);
    const laFloor = !def.suspendat && o.soclu === "plinta";
    const hCapat = H + (laFloor ? inaltimePlinta : 0);
    /* panoul de capăt acoperă și grosimea frontului (D + 18 + 2 mm) — un capăt tăiat la adâncimea carcasei lasă frontul să iasă în afară */
    const adCapat = reguli.endPanelExtraMm;
    for (const [latura, vazuta, umplere] of [["stânga", o.lateralaVazutaSt, o.umplereSt], ["dreapta", o.lateralaVazutaDr, o.umplereDr]]) {
      if (vazuta) {
        /* cant 2 mm pe 3 muchii vizibile: față + sus + jos (nu pe muchia lipită de perete) */
        panouriFront({ nume: `Panou de capăt ${latura}`, l1: hCapat, l2: D + adCapat, mat: "front", side: latura === "stânga" ? "LEFT" : "RIGHT", muchii: { l1: "2", l2: "", w1: "2", w2: "2" } }, "END_PANEL", 1, latura === "stânga" ? 0 : 1);
        ev("END_PANEL", 1);
        ore += inc.END_PANEL;
        /* panoul de capăt coboară până la pardoseală (hCapat), deci plinta se oprește în el: fără retur de plintă */
        if (umplere > 0) avertizari.push(`Latura ${latura} e marcată văzută și are și umplere — de obicei e una sau alta (perete sau capăt liber).`);
      }
      if (umplere > 0) {
        /* umplerea are o singură muchie vizibilă (cea din față) */
        panouriFront({ nume: `Umplere ${latura} (${Math.round(umplere)} mm)`, l1: hCapat, l2: umplere, mat: "front", side: latura === "stânga" ? "LEFT" : "RIGHT", muchii: { l1: "2", l2: "", w1: "", w2: "" } }, "FILLER", 1, latura === "stânga" ? 0 : 1);
        ev("FILLER", 1);
        ore += inc.FILLER;
        if (umplere > reguli.fillerMaxMm) avertizari.push(`Umplere ${latura} de ${Math.round(umplere)} mm — peste ${reguli.fillerMaxMm} mm e mai bine un corp mai lat sau un corp suplimentar.`);
      }
    }
  }

  /* prindere: suspendat / picioare / plintă */
  if (def.suspendat) {
    if (forma !== "panou") ev("CABINET", 1, { site: "WALL_HUNG" });
    if (W > 1000) avertizari.push("Corp suspendat lat — prindeți în minim 3 puncte pe perete.");
  } else if (areCarcasa && o.soclu !== "fara") {
    const nrPicioare = (W > 1000 || forma === "colt") ? 6 : 4;
    /* piciorul se alege după înălțimea plintei: varianta cu „lungime" = înălțimea (ex. 120 / 80) dacă există în catalog,
       altfel prețul de bază (fără avertizare când articolul nu are variante) */
    const hPlinta = Math.round(inaltimePlintaPentru(reguli, tipCameraCorp));
    yCarcasa = hPlinta;
    ev("LEG", nrPicioare, { plinthHeightMm: hPlinta, socle: o.soclu });
    /* suportul care prinde piciorul AXILO de corp și clipsul care prinde plinta de picior se vând separat la furnizor;
       se taxează doar dacă articolele există în catalog. Clipsurile merg pe picioarele din față (jumătate). */
    if (o.soclu === "plinta") {
      if (tipCameraCorp !== "bucatarie" && reguli.plinthOtherRooms === "front") {
        /* în afara bucătăriei atelierul taie plinta din materialul fronturilor (PAL sau MDF, ca ușile):
           reper în lista de debitare (fibra pe lungime), plus câte un retur pe fiecare latură văzută */
        const fara = { l1: "", l2: "", w1: "", w2: "" };
        if (forma === "colt") {
          /* la corpul de colț linia frontală e în L: două bucăți de plintă, câte una pe braț */
          const bratB = W2 > 0 ? W2 : (def.dims.latime2 || D + 100);
          [["Plintă braț 1 (material front)", W - D], ["Plintă braț 2 (material front)", bratB - D]].forEach(([nume, l], i) => {
            if (l > 0) panouriFront({ nume, l1: Math.round(l), l2: hPlinta, mat: "front", muchii: { ...fara }, ...(i === 1 ? { arm: 2 } : {}) }, "PLINTH", 1, i);
          });
        } else {
          const lFata = Math.round(mlFata * 1000);
          if (lFata > 0) panouriFront({ nume: "Plintă (material front)", l1: lFata, l2: hPlinta, mat: "front", muchii: { ...fara } }, "PLINTH", 1);
        }
      } else {
        /* bucătărie (sau catalog vechi): plinta PVC pe înălțime — plinta_pvc_<înălțime> dacă există, altfel plinta generică */
        ev("LINEAR_M", 1, { plinthHeightMm: hPlinta }, { PLINTH: mlFata + mlPlintaExtra });
        ev("CABINET", 1, { site: "PLINTH_PVC" });
      }
    }
  }

  if (o.led) { ev("CABINET", 1, { site: "LED" }); ore += inc.LED; }

  /* blat + contrablat */
  let costBlat = 0, costContrablat = 0, blatItem = null;
  if (o.subBlat && mlBlat > 0) {
    const listaBlaturi = cat.blaturi || [];
    const idBlat = corp.blatId || zone.worktop || proiectMat.blatId || R.roleDefaults.WORKTOP;
    const blatGasit = listaBlaturi.find(b => b.id === idBlat);
    blatItem = blatGasit || primulActiv(listaBlaturi);
    if (!blatItem) avertizari.push(`Nu există blaturi în catalog — blatul (${round2(mlBlat)} ml) NU a fost inclus în preț.`);
    else if (!blatGasit) avertizari.push(`Blatul „${idBlat || "(nesetat)"}" nu există în catalog — s-a calculat cu „${blatItem.nume}".`);
    if (blatItem) {
      foloseste(blatItem);
      if (!pretValid(blatItem.pretMl)) avertizari.push(`Blatul „${blatItem.nume}" nu are preț valid în catalog.`);
      costBlat = mlBlat * pretRon(blatItem.pretMl, blatItem, reguli);
      if (o.contrablat) {
        if (!pretValid(blatItem.pretContrablatMl)) avertizari.push(`Blatul „${blatItem.nume}" nu are preț valid pentru contrablat în catalog — contrablatul s-a calculat cu 0.`);
        costContrablat = (mlContrablat > 0 ? mlContrablat : mlBlat) * pretRon(blatItem.pretContrablatMl, blatItem, reguli);
        /* un contrablat (fâșie) mai scump pe ml decât blatul întreg e aproape sigur o valoare greșită în catalog */
        if (num(blatItem.pretContrablatMl, 0) > num(blatItem.pretMl, 0) && num(blatItem.pretMl, 0) > 0) {
          avertizari.push(`Blatul „${blatItem.nume}": contrablatul e mai scump pe ml decât blatul — verificați prețul din catalog.`);
        }
      }
      ore += inc.WORKTOP;
    }
  }
  /* decupajele (chiuvetă / plită / sifon) se taxează și fără blat în ofertă — ex. masca de lavoar are decupaj de sifon în fund;
     doar la tipurile care oferă opțiunea (o valoare rămasă ascunsă într-un corp vechi nu se taxează) */
  if (o.decupaje > 0 && (def.optiuni || []).includes("decupaje")) ev("WORKTOP_CUTOUT", o.decupaje);

  /* ------------------------------ muchii canturite pe fiecare reper ------------------------------
     muchii = { l1, l2, w1, w2 } cu "0.4" | "2" | "" (l = muchiile lungi, w = cele scurte); le folosesc lista de debitare, etichetele și CSV-ul.
     Reperele care nu au muchii setate explicit le primesc după rol (aceeași logică cu totalurile cant04 / cant2). */
  /* fiecare piesă poartă materialul ei (§9.6): carcasa, spatele, sticla sau materialul de front al componentei */
  const pflSpate = primulActiv(cat.pfl);
  for (const p of panouri) {
    if (p.materialId) continue;
    p.materialId = p.mat === "corp" ? matCorp.id : p.mat === "pfl" ? (pflSpate ? pflSpate.id : null) : p.mat === "sticla" ? "sticla" : matFront.id;
  }
  const corpPal = matCorp.fel === "pal";
  const fataPal = p => (materialeFront[p.materialId] || matFront).fel === "pal";
  for (const p of panouri) {
    if (p.muchii) {
      /* muchiile explicite se anulează dacă materialul nu primește cant ABS (front sau carcasă din MDF vopsit) */
      if ((p.mat === "front" && !fataPal(p)) || (p.mat === "corp" && !corpPal)) p.muchii = { l1: "", l2: "", w1: "", w2: "" };
      continue;
    }
    const nimic = { l1: "", l2: "", w1: "", w2: "" };
    if (p.mat === "pfl" || p.mat === "sticla") p.muchii = nimic;
    else if (p.mat === "front") p.muchii = fataPal(p) ? { l1: "2", l2: "2", w1: "2", w2: "2" } : nimic;
    else if (!corpPal) p.muchii = nimic;
    else if (/^Spate/.test(p.nume) && !/sertar/.test(p.nume)) p.muchii = nimic;
    else if (/^Fund sertar/.test(p.nume)) p.muchii = nimic;
    else if (/^Panou cuier|^Blat birou/.test(p.nume)) p.muchii = { l1: "0.4", l2: "0.4", w1: "0.4", w2: "0.4" };
    else if (/^Laterală \(picior\)|^Traversă spate/.test(p.nume)) p.muchii = { l1: "0.4", l2: "0.4", w1: "", w2: "" }; // picioarele de birou se văd pe ambele muchii lungi
    else if (/^Laterală$/.test(p.nume)) {
      /* laterala: muchia din față; la corpurile joase libere se vede și muchia de sus, la suspendate cea de jos */
      const susVizibil = !def.suspendat && !o.subBlat && H <= 1200;
      p.muchii = { l1: "0.4", l2: "", w1: susVizibil ? "0.4" : "", w2: def.suspendat ? "0.4" : "" };
    }
    else p.muchii = { l1: "0.4", l2: "", w1: "", w2: "" };
  }
  /* cantul de 0,4 se derivă din muchiile reperelor (o singură sursă de adevăr pentru cost, necesar, etichete și CSV) */
  cant04 = 0;
  for (const p of panouri) {
    if (p.mat !== "corp" || !(p.l1 > 0 && p.l2 > 0)) continue;
    const m = p.muchii;
    cant04 += ((m.l1 === "0.4" ? p.l1 : 0) + (m.l2 === "0.4" ? p.l1 : 0) + (m.w1 === "0.4" ? p.l2 : 0) + (m.w2 === "0.4" ? p.l2 : 0)) * p.buc / 1000;
  }

  /* ------------------------------ arii ------------------------------ */
  const arii = { corp: 0, front: 0, pfl: 0, sticla: 0 };
  if (panouri.some(p => !(p.l1 > 0 && p.l2 > 0))) avertizari.push("Există repere cu dimensiuni ≤ 0 mm — verificați dimensiunile corpului; reperele invalide nu au fost adunate la preț.");
  const ariiFront = {};
  panouri.forEach(p => {
    if (!(p.l1 > 0 && p.l2 > 0)) return;
    arii[p.mat] += (p.l1 * p.l2 * p.buc) / 1e6;
    if (p.mat === "front") ariiFront[p.materialId] = (ariiFront[p.materialId] || 0) + (p.l1 * p.l2 * p.buc) / 1e6;
  });
  cant04 = Math.max(0, cant04);

  /* cant 2 mm pe fronturi din PAL, după muchiile fiecărui reper (MDF vopsit: muchii vopsite; sticla nu are cant) */
  cant2 = 0;
  panouri.forEach(p => {
    if (p.mat !== "front" || !(p.l1 > 0 && p.l2 > 0)) return;
    const m = p.muchii;
    const ml = ((m.l1 === "2" ? p.l1 : 0) + (m.l2 === "2" ? p.l1 : 0) + (m.w1 === "2" ? p.l2 : 0) + (m.w2 === "2" ? p.l2 : 0)) / 1000;
    cant2 += ml * p.buc;
  });

  /* ------------------------------ ore ------------------------------ */
  ore += inc.SHELF * P * compartimente;
  /* manoperă pe ușă doar pentru ușile puse efectiv la forma standard/jolly; la colț/clapetă e în oreBaza, la „front" mai sus */
  if (deschidereEfectiva !== "glisante" && !["front", "colt", "clapeta"].includes(forma)) ore += inc.DOOR_HINGED * usiReale;
  ore += (o.tipSertar === "tandembox" ? inc.DRAWER_BOX : inc.DRAWER_BALL) * (areCarcasa ? sertareReale : 0);
  if (H > 1800 && areCarcasa) ore += inc.TALL_OVER_1800;
  /* evenimentele folosite doar de retetele v2 (setul v1 nu are linii pe ele) */
  ev("DOOR", usiReale);
  if (H > 1800 && areCarcasa && !def.suspendat) ev("TALL_CABINET", 1);

  /* ------------------------------ costuri ------------------------------ */
  /* spatele: primul PFL/HDF activ din catalog (registry-ul și configuratorul arată doar articolele active) */
  const pfl = primulActiv(cat.pfl);
  if (arii.pfl > 0) foloseste(pfl);
  const pretM2Pfl = pfl ? pretRon(pfl.pretPlaca, pfl, reguli) / (dimPlaca(pfl.latime, 2850) * dimPlaca(pfl.inaltime, 2070) / 1e6) : 0;
  if (!(Number.isFinite(pretM2Pfl) && pretM2Pfl > 0) && arii.pfl > 0) avertizari.push("PFL/HDF-ul de spate nu are preț valid în catalog.");
  const pierderiPal = reguli.wasteSheet;
  const costPalCorp = arii.corp * matCorp.pretM2 * (matCorp.fel === "pal" ? 1 + pierderiPal : 1);
  /* costul fronturilor pe material (cu un singur material = calculul de azi) */
  const frontPeMaterial = {};
  let costPalFront = 0;
  for (const [id, arie] of Object.entries(ariiFront)) {
    const m = materialeFront[id] || matFront;
    const cost = arie * m.pretM2 * (m.fel === "pal" ? 1 + pierderiPal : 1);
    frontPeMaterial[id] = { id, nume: m.nume, fel: m.fel, arie, cost, material: m };
    costPalFront += cost;
  }
  if (!Object.keys(ariiFront).length) costPalFront = arii.front * matFront.pretM2 * (matFront.fel === "pal" ? 1 + pierderiPal : 1);
  const costPfl = arii.pfl * pretM2Pfl * (1 + pierderiPal);
  /* sticlă: preț per m² din parametri; 0 / lipsă → 482.92 (ca înainte), cu avertizare dacă chiar se folosește sticlă */
  const pretSticlaSetat = reguli.glassPriceSet;
  const pretSticla = pretSticlaSetat > 0 ? pretSticlaSetat : 482.92;
  if (arii.sticla > 0 && !(pretSticlaSetat > 0)) avertizari.push("Prețul fronturilor de sticlă (Catalog → Parametri) lipsește — s-a folosit 482.92 RON/m².");
  const costSticla = arii.sticla * pretSticla;

  const pretCant = (id, rol) => {
    /* ignored-edge-band-default-null-warning (runda 6): rolul fara articol de cant se numeste pe nume, nu „null” */
    if (id === null || id === undefined) { avertizari.push(`Rolul „${rol}" nu are articol de cant ales — s-a calculat cu 0 lei.`); return 0; }
    const c = cat.cant.find(x => x.id === id);
    if (!c) { avertizari.push(`Cantul „${id}" lipsește din catalog — s-a calculat cu 0 lei.`); return 0; }
    foloseste(c);
    if (c.activ === false) avertizari.push(`Cantul „${c.nume}" este marcat inactiv în catalog, dar e necesar la calcul — verificați catalogul.`);
    if (!pretValid(c.pretMl)) avertizari.push(`Cantul „${c.nume}" nu are preț valid în catalog.`);
    return pretRon(c.pretMl, c, reguli);
  };
  /* pierderile la cant (capete, reglaje) se aplică și în cost, la fel ca în necesarul de aprovizionare; prețul se caută doar dacă se folosește cantul */
  const pierderiCant = reguli.wasteEdge;
  const costCant = ((cant04 > 0 ? cant04 * pretCant(retete.itemFor("EDGE_BAND_THIN"), "EDGE_BAND_THIN") : 0) + (cant2 > 0 ? cant2 * pretCant(retete.itemFor("EDGE_BAND_THICK"), "EDGE_BAND_THICK") : 0)) * (1 + pierderiCant);

  /* liniile „de verificat” (§9.10): preț estimat în catalog sau rol nou din setul v2 */
  const deVerificat = (art, rol) => ((art.priceStatus === "ESTIMATED" || (rol && R.roles[rol] && R.roles[rol].newInV2)) ? { priceStatus: "ESTIMATED", toVerify: true } : {});
  let costFeronerie = 0;
  const liniiFeronerie = [];
  for (const e of Object.values(fer)) {
    const art = cat.feronerie.find(f => f.id === e.id);
    if (e.zero && (!art || art.activ === false)) { liniePretZero(liniiFeronerie, e.id, art, e.buc, e.rol, "buc"); continue; }
    if (!art) { avertizari.push(`Feroneria „${e.id}" lipsește din catalog — ${e.buc} buc NU au fost incluse în preț.`); continue; }
    /* bifa „Activ” (OR-2): un articol inactiv nu se mai taxează; catalogul rezolvat cu inactiveNotCharged = false păstrează comportamentul vechi */
    if (art.activ === false && R.inactiveNotCharged) { avertizari.push(`Feroneria „${art.nume}" e inactivă în catalog — ${e.buc} buc NU au fost incluse în preț.`); continue; }
    const pf = pretFeronerie(art, e.lungime, reguli);
    if (!Number.isFinite(pf.pret)) { avertizari.push(`Feroneria „${art.nume}" nu are preț valid în catalog — ${e.buc} buc NU au fost incluse în preț.`); continue; }
    foloseste(art);
    if (pf.lipsaVarianta) avertizari.push(pf.variantaInvalida
      ? `„${art.nume}": prețul pentru lungimea ${e.lungime} mm nu este valid în catalog — s-a folosit prețul de bază.`
      : `„${art.nume}": nu există preț pentru lungimea ${e.lungime} mm în catalog — s-a folosit prețul de bază.`);
    const val = pf.pret * e.buc;
    costFeronerie += val;
    liniiFeronerie.push({
      id: art.id, lungime: e.lungime, nume: pf.varianta ? `${art.nume} — ${e.lungime} mm` : art.nume,
      cod: pf.cod, furnizor: art.furnizor || "", buc: e.buc, um: art.um, pret: pf.pret, val,
      role: e.rol || null, ...deVerificat(art, e.rol)
    });
  }
  let costConsumabile = 0;
  const liniiConsumabile = [];
  for (const [id, buc] of Object.entries(cons)) {
    const art = cat.consumabile.find(c => c.id === id);
    if (zeroCons[id] && (!art || art.activ === false)) { liniePretZero(liniiConsumabile, id, art, buc, rolCons[id], "buc"); continue; }
    if (!art) { avertizari.push(`Consumabilul „${id}" lipsește din catalog — cantitatea ${buc} NU a fost inclusă în preț.`); continue; }
    if (art.activ === false && R.inactiveNotCharged) { avertizari.push(`Consumabilul „${art.nume}" e inactiv în catalog — cantitatea ${buc} NU a fost inclusă în preț.`); continue; }
    if (!pretValid(art.pret)) { avertizari.push(`Consumabilul „${art.nume}" nu are preț valid în catalog — cantitatea ${buc} NU a fost inclusă în preț.`); continue; }
    foloseste(art);
    const pret = pretRon(art.pret, art, reguli);
    const val = pret * buc;
    costConsumabile += val;
    liniiConsumabile.push({ id: art.id, nume: art.nume, cod: art.cod || "", furnizor: art.furnizor || "", buc, um: art.um, pret, val, role: rolCons[id] || null, ...deVerificat(art, rolCons[id]) });
  }
  /* cant-role-override-recipe-line-billed-as-consumable (runda 6): ZERO_PRICE pe un articol care nu e activ in lista
     rolului lui (cautat in lista rolului, nu in consumabile) */
  for (const e of Object.values(zeroAltaLista)) {
    const art = (cat[e.lista] || []).find(x => x && x.id === e.id);
    liniePretZero(liniiConsumabile, e.id, art, e.buc, e.rol, "buc", e.lista);
  }

  const costMateriale = costPalCorp + costPalFront + costPfl + costCant + costSticla + costBlat + costContrablat;
  const tarifBrut = tarifManopera(reguli);
  const manoperaOra = Number.isFinite(tarifBrut) ? tarifBrut : 0;
  if (!Number.isFinite(tarifBrut)) {
    avertizari.push(reguli.labourRateCurrency === "EUR" && reguli.labourRateGiven
      ? "Tariful de manoperă e în EUR, dar cursul EUR din catalog nu e valid — manopera s-a calculat cu 0."
      : "Tariful de manoperă nu este valid în catalog — manopera s-a calculat cu 0.");
  }

  /* ---- manoperă pe operații (alternativă la orele „pe corp"): minute pe reper debitat, pe ml de cant, pe reper găurit, pe element asamblat ---- */
  const op = k => reguli.opMinutes[k];
  const nrRepere = panouri.reduce((s, p) => s + (p.l1 > 0 && p.l2 > 0 ? p.buc : 0), 0);
  const nrRepereCorp = panouri.reduce((s, p) => s + (p.mat === "corp" && p.l1 > 0 && p.l2 > 0 ? p.buc : 0), 0);
  /* despărțitoarele puse efectiv (un rând de sertare pe toată lățimea le poate elimina) */
  const nrMediane = panouri.filter(p => /^Despărțitor vertical/.test(p.nume)).reduce((s, p) => s + p.buc, 0);
  /* îmbinarea demontabilă cere o gaură de excentric și bolțul în plus față de confirmat, pe fiecare punct */
  const minuteDemontabil = imbinare === "demontabil" ? nrConectori * op("opDemontabilMin") : 0;
  ore += minuteDemontabil / 60;
  const minuteOperatii =
    nrRepere * op("opDebitareMin") +
    cant04 * op("opCant04MinMl") + cant2 * op("opCant2MinMl") +
    nrRepereCorp * op("opGaurireMin") +
    ((areCarcasa || forma === "masa" || esteMobilier) ? op("opAsamblareMin") : op("opPanouMin")) +
    (forma === "panou" ? Math.max(0, Math.round(num(corp.polite, 0))) * op("opAgatatorMin") : 0) +
    P * compartimente * op("opPolitaMin") + usiReale * op("opUsaMin") +
    sertareReale * (o.tipSertar === "tandembox" ? op("opSertarTandemboxMin") : op("opSertarBileMin")) +
    (nrMediane + nrDespOriz) * op("opMedianMin") +
    (mlBlat > 0 && o.subBlat ? mlBlat * op("opBlatMinMl") : 0) +
    (areCarcasa ? ((o.lateralaVazutaSt ? 1 : 0) + (o.lateralaVazutaDr ? 1 : 0) + (o.umplereSt > 0 ? 1 : 0) + (o.umplereDr > 0 ? 1 : 0)) * op("opCapatMin") : 0) +
    (o.led ? op("opLedMin") : 0) + (cuZone ? nrBareZone * op("opBaraMin") : areCarcasa && corp.bara ? compartimente * op("opBaraMin") : 0) +
    (deschidereEfectiva === "glisante" && usiReale > 0 ? op("opGlisanteMin") : 0) +
    (o.nisa > 0 ? op("opNisaMin") : 0) +
    (o.flacon ? op("opFlaconMin") : 0) + (o.politaRotativa ? op("opCaruselMin") : 0) +
    (o.sticla ? usiReale * op("opSticlaMin") : 0) +
    minuteDemontabil;
  const oreOperatii = round2(minuteOperatii / 60);
  const oreCorp = ore;
  if (reguli.labourMode === "operatii") ore = oreOperatii;
  /* manopera A: orele × tariful; pe operații, cu tarif pe activitate când firma le are diferite (§9.7) */
  const minutePeActivitate = {
    CUTTING: nrRepere * op("opDebitareMin"),
    EDGE_BANDING: cant04 * op("opCant04MinMl") + cant2 * op("opCant2MinMl"),
    DRILLING: nrRepereCorp * op("opGaurireMin") + minuteDemontabil
  };
  minutePeActivitate.ASSEMBLY = Math.max(0, minuteOperatii - minutePeActivitate.CUTTING - minutePeActivitate.EDGE_BANDING - minutePeActivitate.DRILLING);
  /* fără dublă taxare (§9.8): debitarea / cantuirea cumpărate ca serviciu anulează minutele activității; orele pe tip de corp nu se pot împărți */
  const servicii = new Set(reguli.purchasedServices || []);
  let minuteEfective = minuteOperatii;
  if (reguli.labourMode === "operatii" && (servicii.has("CUTTING") || servicii.has("EDGE_BANDING"))) {
    for (const a of ["CUTTING", "EDGE_BANDING"]) if (servicii.has(a)) { minuteEfective -= minutePeActivitate[a]; minutePeActivitate[a] = 0; }
    ore = round2(minuteEfective / 60);
  }
  const tarife = reguli.activityRates;
  const tarifeDiferite = reguli.labourMode === "operatii" && !!tarife && Object.values(tarife).some(t => t !== manoperaOra);
  const costManoperaA = tarifeDiferite && minuteEfective > 0
    ? Object.entries(minutePeActivitate).reduce((s, [a, m]) => s + ore * (m / minuteEfective) * num(tarife[a], manoperaOra), 0)
    : ore * manoperaOra;
  /* manopera B (§9.8): procent din costul fiecărei piese, fără adaos (cu pierderi; excludeWaste le scoate); PFL → carcasă, consumabile → feronerie */
  const piese = [];
  const piesa = (category, label, cost, costNoWaste) => piese.push({ category, label, cost, costNoWaste });
  for (const p of panouri) {
    if (!(p.l1 > 0 && p.l2 > 0)) continue;
    const arie = p.l1 * p.l2 * p.buc / 1e6;
    if (p.mat === "corp") piesa("CARCASS_PAL", p.nume, arie * matCorp.pretM2 * (matCorp.fel === "pal" ? 1 + pierderiPal : 1), arie * matCorp.pretM2);
    else if (p.mat === "pfl") piesa("CARCASS_PAL", p.nume, arie * pretM2Pfl * (1 + pierderiPal), arie * pretM2Pfl);
    else if (p.mat === "sticla") piesa("GLASS", p.nume, arie * pretSticla, arie * pretSticla);
    else {
      const m = materialeFront[p.materialId] || matFront;
      piesa(m.fel === "pal" ? "FRONT_PAL" : "FRONT_MDF", p.nume, arie * m.pretM2 * (m.fel === "pal" ? 1 + pierderiPal : 1), arie * m.pretM2);
    }
  }
  piesa("EDGE_BAND", "Cant", costCant, costCant / (1 + pierderiCant));
  piesa("WORKTOP", "Blat", costBlat + costContrablat, costBlat + costContrablat);
  for (const l of [...liniiFeronerie, ...liniiConsumabile]) piesa("HARDWARE", l.nume, l.val, l.val);
  const manoperaB = labourB(piese, reguli.labourB);
  const costManopera = reguli.labourPricedBy === "B" ? manoperaB.value : costManoperaA;
  const total = costMateriale + costFeronerie + costConsumabile + costManopera;

  /* ---- preț de vânzare pe corp: adaos diferit pe materiale / feronerie / manoperă, rotunjit la lei (setari.rotunjire) ---- */
  const adaosBaza = reguli.markup.base;
  const aM = reguli.markup.materials, aF = reguli.markup.hardware, aMan = reguli.markup.labour;
  const vanzareBrut = costMateriale * (1 + aM) + (costFeronerie + costConsumabile) * (1 + aF) + costManopera * (1 + aMan);
  const vanzare = rotunjeste(vanzareBrut, reguli);

  /* articole în EUR folosite de acest corp fără curs valid → s-au calculat cu 0 */
  if (folositEur && !(reguli.eurRate > 0)) avertizari.push("Corpul folosește articole cu preț în EUR, dar cursul EUR (Catalog → Parametri) lipsește sau e invalid — acele articole s-au calculat cu 0 lei.");

  /* prețuri neactualizate: articolele folosite a căror dată de preț e mai veche decât setari.zileVechime (implicit 60 de zile) */
  const azi = optiuniCalcul.azi ? new Date(optiuniCalcul.azi) : new Date();
  const zileVechime = reguli.stalePriceDays;
  const preturiVechi = [];
  for (const a of folosite) {
    const z = zileDeLa(a.actualizat, azi);
    if (z !== null && z > zileVechime) preturiVechi.push({ id: a.id, nume: a.nume, zile: z });
  }
  if (folositEur) {
    const z = zileDeLa(reguli.eurRateUpdatedAt, azi);
    if (z !== null && z > zileVechime) preturiVechi.push({ id: "cursEur", nume: "Cursul EUR", zile: z });
  }
  if (preturiVechi.length) {
    const nume = preturiVechi.slice(0, 3).map(p => p.nume).join(", ") + (preturiVechi.length > 3 ? "…" : "");
    avertizari.push(`${preturiVechi.length} ${preturiVechi.length === 1 ? "preț neactualizat" : "prețuri neactualizate"} de peste ${zileVechime} de zile (${nume}) — verificați catalogul înainte de a trimite oferta.`);
  }
  retete.flushWarnings();
  limiteazaAvertizari(avertizari, MAX_LIST_WARNINGS);

  return {
    panouri, arii, cant04, cant2, ore, oreCorp, oreOperatii, avertizari, forma, usiReale, sertareReale, compartimente, preturiVechi,
    liniiFeronerie, liniiConsumabile,
    tarifOra: manoperaOra, imbinare, nrConectori,
    manopera: { A: { ore, valoare: costManoperaA, minutePeActivitate }, B: manoperaB, pricedBy: reguli.labourPricedBy, ...compareAB(costManoperaA, manoperaB.value) },
    grosime: G, yCarcasa,
    matCorp, matFront, frontPeMaterial, zona: zonaCorp, blatItem, mlBlat: o.subBlat ? mlBlat : 0, mlContrablat: o.subBlat ? (mlContrablat > 0 ? mlContrablat : mlBlat) : 0,
    suspendat: !!def.suspendat, superior: !!def.superior, W, H, D,
    optiuni: o, deschidere: deschidereEfectiva,
    /* OR-Z: zonele rezolvate (null = corp fara zone); zoneAplicate = au intrat in pret */
    zone: zoneRez, zoneAplicate: !!(zoneRez && zoneRez.ok), nrDespOriz, nrBare: nrBareZone,
    /* OR-P: piesele de desen ale mobilierului (fara pret), optiunile piesei; liniile produselor (goale aici) */
    desen: desenMobilier, piesa: optiuniMobilier, liniiProduse: [], produs: null,
    costuri: {
      palCorp: costPalCorp, palFront: costPalFront, pfl: costPfl, cant: costCant,
      sticla: costSticla, blat: costBlat, contrablat: costContrablat,
      materiale: costMateriale, feronerie: costFeronerie, consumabile: costConsumabile,
      manopera: costManopera, total, vanzareBrut, vanzare
    }
  };
}

/* OR-P (D-OR-32): un produs cumparat (canapea, fotoliu, taburet tapitat, lavoar, orice produs din catalog). O singura linie
   din catalogul firmei (lista `produse`, grupa PRODUCT), cu pret pe bucata si adaosul pe materiale (ca liniile extra);
   fara piese, cant, retete sau manopera A / B. Montajul optional = ore × tariful de manopera (acelasi sub A si sub B), cu
   adaosul pe manopera. Articolul lipsa, inactiv sau fara pret (sau cu pret 0) → „preț de completat”: linia la 0 lei,
   avertizare si `produs.deCompletat` (oferta nu se poate trimite clientului pana nu se completeaza pretul). */
export const PRODUCT_INSTALL_HOURS_MAX = 24;
function calculeazaProdus(corp, cat, optiuniCalcul, R, def, dims, avertizari) {
  const reguli = R.rules;
  const { W, H, D } = dims;
  const lista = cat.produse || [];
  const supra = { cabinet: corp.roleOverrides || {}, room: optiuniCalcul.roomRoleOverrides, project: optiuniCalcul.projectRoleOverrides };
  const retete = createRecipeRunner(R, { hardware() {}, consumable() {}, warn() {} }, supra);
  const ales = typeof corp.produsId === "string" && corp.produsId ? corp.produsId : (def.rolProdus ? retete.itemFor(def.rolProdus) : null);
  const art = ales ? lista.find(x => x && x.id === ales) || null : null;
  let pret = 0, motiv = null;
  if (!ales) motiv = "nu e ales niciun produs din catalog";
  else if (!art) motiv = `produsul „${ales}" lipsește din catalog`;
  else if (art.activ === false) motiv = `produsul „${art.nume}" e inactiv în catalog`;
  else {
    pret = pretRon(art.pret, art, reguli);
    if (!pretValid(art.pret) || !(pret > 0)) {
      motiv = art.moneda === "EUR" && pretValid(art.pret) && num(art.pret, 0) > 0 ? `produsul „${art.nume}" are prețul în EUR, dar cursul EUR nu e valid` : `produsul „${art.nume}" nu are preț în catalog`;
      pret = 0;
    }
  }
  const deCompletat = motiv !== null;
  if (deCompletat) avertizari.push(`${def.nume}: ${motiv} — preț de completat; oferta nu poate fi trimisă clientului până nu completați prețul.`);
  const deVerificat = deCompletat || (art && art.priceStatus === "ESTIMATED");
  const linie = {
    id: art ? art.id : (ales || String(corp.tip)), role: def.rolProdus || (art && art.role) || null,
    nume: art ? art.nume : def.nume, cod: (art && art.cod) || "", furnizor: (art && art.furnizor) || "",
    buc: 1, um: (art && art.um) || "buc", pret, val: pret,
    ...(deVerificat ? { priceStatus: "ESTIMATED", toVerify: true } : {}), ...(deCompletat ? { pretDeCompletat: true } : {})
  };
  const oreDate = num(corp.oreMontaj, NaN);
  const oreMontaj = corp.montaj === true ? Math.min(PRODUCT_INSTALL_HOURS_MAX, Math.max(0, Number.isFinite(oreDate) ? oreDate : num(def.oreMontaj, 0))) : 0;
  const tarifBrut = tarifManopera(reguli);
  const tarif = Number.isFinite(tarifBrut) ? tarifBrut : 0;
  if (oreMontaj > 0 && !Number.isFinite(tarifBrut)) avertizari.push("Tariful de manoperă nu este valid în catalog — montajul produsului s-a calculat cu 0.");
  const costMontaj = oreMontaj * tarif;
  const costProdus = linie.val;
  const vanzareBrut = costProdus * (1 + reguli.markup.materials) + costMontaj * (1 + reguli.markup.labour);
  const vanzare = rotunjeste(vanzareBrut, reguli);
  /* pretul vechi al produsului (ca la articolele corpurilor) */
  const preturiVechi = [];
  if (art && !deCompletat) {
    const azi = optiuniCalcul.azi ? new Date(optiuniCalcul.azi) : new Date();
    const z = zileDeLa(art.actualizat, azi);
    if (z !== null && z > reguli.stalePriceDays) {
      preturiVechi.push({ id: art.id, nume: art.nume, zile: z });
      avertizari.push(`1 preț neactualizat de peste ${reguli.stalePriceDays} de zile (${art.nume}) — verificați catalogul înainte de a trimite oferta.`);
    }
  }
  limiteazaAvertizari(avertizari, MAX_LIST_WARNINGS);
  const material = { id: linie.id, nume: linie.nume, fel: "produs", pretM2: 0 };
  return {
    panouri: [], arii: { corp: 0, front: 0, pfl: 0, sticla: 0 }, cant04: 0, cant2: 0,
    ore: oreMontaj, oreCorp: oreMontaj, oreOperatii: oreMontaj, avertizari, forma: "produs", usiReale: 0, sertareReale: 0, compartimente: 1, preturiVechi,
    liniiFeronerie: [], liniiConsumabile: [], liniiProduse: [linie],
    tarifOra: tarif, imbinare: reguli.joinery, nrConectori: 0,
    manopera: {
      A: { ore: oreMontaj, valoare: costMontaj, minutePeActivitate: { CUTTING: 0, EDGE_BANDING: 0, DRILLING: 0, ASSEMBLY: oreMontaj * 60 } },
      B: { byCategory: {}, hours: oreMontaj, value: costMontaj }, pricedBy: reguli.labourPricedBy, ...compareAB(costMontaj, costMontaj)
    },
    grosime: 0, yCarcasa: 0, matCorp: material, matFront: material, frontPeMaterial: {}, zona: "frontLower", blatItem: null, mlBlat: 0, mlContrablat: 0,
    suspendat: false, superior: false, W, H, D, optiuni: { ...OPTIUNI_IMPLICITE }, deschidere: "fara",
    zone: null, zoneAplicate: false, nrDespOriz: 0, nrBare: 0,
    /* desenul: conturul produsului (fara pret) */
    desen: [{ nume: def.nume, role: "PRODUCT", mat: "corp", x: W / 2, y: H / 2, z: 0, w: W, h: H, d: D }], piesa: null,
    produs: { id: art ? art.id : null, deCompletat, montaj: oreMontaj > 0 },
    costuri: {
      palCorp: 0, palFront: 0, pfl: 0, cant: 0, sticla: 0, blat: 0, contrablat: 0,
      materiale: 0, feronerie: 0, consumabile: 0, produse: costProdus, manopera: costMontaj, total: costProdus + costMontaj, vanzareBrut, vanzare
    }
  };
}

/* rotunjirea prețului de vânzare (setari.rotunjire: 0 = fără, 1 = la leu, 10 = la 10 lei) */
export function rotunjeste(valoare, reguli) {
  const pas = reguli.roundingStep;
  if (!(pas > 0)) return valoare;
  return Math.round(valoare / pas) * pas;
}

/* Sărbătorile legale din România pentru un an (fixe + cele legate de Paștele ortodox), ca „AAAA-LL-ZZ" */
export function sarbatoriRO(an) {
  if (!Number.isFinite(an)) return [];   // un an invalid nu are sărbători (altfel lista ar conține „NaN-NaN-NaN")
  const iso = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  /* Paștele ortodox (algoritmul Meeus pe calendarul iulian, convertit la gregorian) */
  const a = an % 4, b = an % 7, c = an % 19, d = (19 * c + 15) % 30, e = (2 * a + 4 * b - d + 34) % 7;
  const luna = Math.floor((d + e + 114) / 31), zi = ((d + e + 114) % 31) + 1;
  const pasteIulian = new Date(Date.UTC(an, luna - 1, zi));
  const decalaj = an < 2100 ? 13 : 14;
  const paste = new Date(an, pasteIulian.getUTCMonth(), pasteIulian.getUTCDate() + decalaj);
  const plus = z => { const x = new Date(paste); x.setDate(x.getDate() + z); return iso(x); };
  return [
    `${an}-01-01`, `${an}-01-02`, `${an}-01-06`, `${an}-01-07`, `${an}-01-24`,
    plus(-2), plus(0), plus(1),          // Vinerea Mare, Paște, a doua zi de Paște
    `${an}-05-01`, `${an}-06-01`,
    plus(49), plus(50),                  // Rusalii
    `${an}-08-15`, `${an}-11-30`, `${an}-12-01`, `${an}-12-25`, `${an}-12-26`
  ];
}

/* adaugă n zile lucrătoare (luni–vineri, fără sărbătorile din lista dată) la o dată;
   dacă n = 0, rezultatul se mută la prima zi lucrătoare ≥ data */
export function adaugaZileLucratoare(data, n, zileLibere = []) {
  const d = new Date(data);
  if (!Number.isFinite(d.getTime())) return new Date(NaN);   // dată invalidă → nu inventăm un termen
  const libere = new Set((zileLibere || []).filter(z => /^\d{4}-\d{2}-\d{2}$/.test(String(z))));
  const iso = x => `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, "0")}-${String(x.getDate()).padStart(2, "0")}`;
  const nelucratoare = x => x.getDay() === 0 || x.getDay() === 6 || libere.has(iso(x));
  let ramase = Math.min(3650, Math.max(0, Math.ceil(num(n, 0))));
  /* paza: chiar dacă lista de zile libere ar acoperi tot calendarul, bucla se termină (fără ea, o dată invalidă bloca procesul) */
  let paza = 0;
  while (ramase > 0 && paza++ < 20000) {
    d.setDate(d.getDate() + 1);
    if (!nelucratoare(d)) ramase--;
  }
  let paza2 = 0;
  while (nelucratoare(d) && paza2++ < 30) d.setDate(d.getDate() + 1);
  return d;
}

/* ============================ ELEMENTE DE CAMERĂ ============================
   Ce nu se poate calcula per corp: blatul se cumpără pe plăci întregi (4100 mm) și are îmbinări la colțuri,
   cornișa / bandoul de deasupra suspendatelor, banda LED continuă cu un singur driver pe cameră.
   camera = { id, tip, nume, optiuni: { cornisa, bandouLed, blatPlacaIntreaga } }; corpuri = corpurile camerei. */
export const OPTIUNI_CAMERA_IMPLICITE = { cornisa: false, bandouLed: false, blatPlacaIntreaga: null, cornisaMembri: null, ledMembri: null, perechiVecine: null };

/* Plăcile de blat se cumpără o dată pe ofertă: strângem metrii pe material din toate corpurile și numim camera
   care plătește plăcile (prima care folosește materialul), ca să nu fie numărate de două ori când același blat
   apare în mai multe camere. Folosit atât la preț, cât și la necesarul de aprovizionare. */
export function cuPoolBlat(oferta, cat, optiuniCalcul = {}, rezultate = null) {
  const optCorp = optiuniPeCamera(oferta, optiuniCalcul);
  const rez = rezultate || (oferta.corpuri || []).map(c => ({ corp: c, r: calculeazaCorp(c, cat, optCorp(c)), q: Math.max(1, Math.round(num(c.cantitate, 1))) }));
  const blatOferta = {};
  rez.forEach(({ corp, r, q }) => {
    if (!(r.mlBlat > 0 && r.blatItem)) return;
    const b = blatOferta[r.blatItem.id] || (blatOferta[r.blatItem.id] = { ml: 0, colturi: 0, camere: 0, seturiCamere: new Set(), proprietar: null, numeProprietar: "" });
    b.ml += r.mlBlat * q;
    if (r.forma === "colt") b.colturi += q;
    b.seturiCamere.add(corp.cameraId);
  });
  (oferta.camere || []).forEach(cam => {
    for (const b of Object.values(blatOferta)) {
      if (b.proprietar === null && b.seturiCamere.has(cam.id)) { b.proprietar = cam.id; b.numeProprietar = cam.nume || cam.id; }
    }
  });
  for (const b of Object.values(blatOferta)) { b.camere = b.seturiCamere.size; delete b.seturiCamere; }
  return Object.keys(blatOferta).length ? { ...optiuniCalcul, blatOferta } : optiuniCalcul;
}

export function calculeazaCamera(camera, corpuri, cat, optiuniCalcul = {}) {
  const R = rezolva(cat, optiuniCalcul), reguli = R.rules;
  const o = { ...OPTIUNI_CAMERA_IMPLICITE, ...((camera && camera.optiuni) || {}) };
  const linii = [], avertizari = [];
  let ore = 0;
  const folosite = new Set();
  let folositEur = false;
  const foloseste = art => { if (art && !art.lipsa) { folosite.add(art); if (art.moneda === "EUR") folositEur = true; } };
  const adauga = (l) => { l.val = round2(l.cant * l.pret); linii.push(l); };
  /* articolele camerei vin din roluri (suprascrise pe cameră sau pe proiect); liniile din rețetele camerei (setul v2) se adaugă aici.
     recipe-cap-warning-amplification-oom (runda 6): ca adF / adC la corp, liniile retetelor camerei se aduna pe (fel, id, rol):
     o linie pe articol, pe locul primei aparitii, cu cantitatea totala; un articol lipsa / inactiv avertizeaza o data pe
     cheie, cel mult MAX_RECIPE_WARNINGS, restul doar se numara — chiar in timp ce camera se calculeaza, nu doar la sfarsit.
     Valoarea liniei unite = suma valorilor rotunjite ale fiecarui eveniment, ca inainte (cand erau linii separate): pretul
     camerei nu se schimba nici cu un ban, si nici la preturile in EUR (pret cu mai mult de doua zecimale). */
  const dinReteta = new Map();
  let avertizariReteta = 0, reteteAscunse = 0;
  const adaugaDinReteta = (lista, id, n, rol) => {
    const cheie = `${lista}\u0000${id}\u0000${rol}`;
    const e = dinReteta.get(cheie);
    /* cantitatea unita se rotunjeste la 4 zecimale doar pentru afisare (0,1 + 0,2 → 0,3, nu 0,30000000000000004); valoarea
       ramane suma valorilor rotunjite ale fiecarui eveniment (runda 7) */
    if (e) { if (e.linie) { e.linie.cant = Math.round((e.linie.cant + n) * 1e4) / 1e4; e.linie.val = round2(e.linie.val + round2(n * e.linie.pret)); } return; }
    const art = (cat[lista] || []).find(x => x && x.id === id);
    const text = (!art || !pretValid(art.pret)) ? `Articolul „${id}" (${rol}) lipsește din catalog sau nu are preț — NU a fost inclus.`
      : (art.activ === false && R.inactiveNotCharged) ? `Articolul „${art.nume}" e inactiv în catalog — NU a fost inclus.` : null;
    if (text !== null) {
      dinReteta.set(cheie, { linie: null });
      if (avertizariReteta < MAX_RECIPE_WARNINGS) { avertizariReteta++; avertizari.push(text); } else reteteAscunse++;
      return;
    }
    foloseste(art);
    const deVerificat = art.priceStatus === "ESTIMATED" || (R.roles[rol] && R.roles[rol].newInV2);
    const linie = { id: art.id, nume: art.nume, eticheta: deVerificat ? `${art.nume} (de verificat)` : "", cant: n, um: art.um || "buc", pret: pretRon(art.pret, art, reguli), fel: lista, furnizor: art.furnizor || "", cod: art.cod || "", role: rol, ...(deVerificat ? { priceStatus: "ESTIMATED", toVerify: true } : {}) };
    adauga(linie);
    dinReteta.set(cheie, { linie });
  };
  const reteteCamera = createRecipeRunner(R, {
    hardware: (id, n, _lungime, rol) => adaugaDinReteta("feronerie", id, n, rol),
    consumable: (id, n, rol) => adaugaDinReteta("consumabile", id, n, rol),
    warn: t => avertizari.push(t) - 1,
    rewriteWarning: (i, t) => { avertizari[i] = t; }
  }, { room: (camera && camera.roleOverrides) || optiuniCalcul.roomRoleOverrides, project: optiuniCalcul.projectRoleOverrides });
  const idRol = rol => reteteCamera.itemFor(rol);
  const optCamera = camera && camera.tip ? optiuniCamera(camera, optiuniCalcul) : optiuniCalcul;
  const rez = (corpuri || []).map(c => ({ c, r: calculeazaCorp(c, cat, optCamera), q: Math.max(1, Math.round(num(c.cantitate, 1))) }));

  /* ---- blat pe plăci întregi + îmbinări (doar la blaturile vândute pe placă — lungimePlaca > 0; quartz/HPL se taxează pe ml) ----
     Implicit, taxarea pe plăci întregi se aplică doar bucătăriilor; alte camere doar dacă e bifată explicit pe cameră. */
  const tipCam = (camera && camera.tip) || "";
  const placaIntreaga = (o.blatPlacaIntreaga === null || o.blatPlacaIntreaga === undefined)
    ? (tipCam === "bucatarie" && reguli.worktopWholeSheet)
    : !!o.blatPlacaIntreaga;
  const peBlat = {};
  rez.forEach(({ r, q }) => {
    if (!(r.mlBlat > 0 && r.blatItem)) return;
    const b = peBlat[r.blatItem.id] || (peBlat[r.blatItem.id] = { item: r.blatItem, ml: 0, colturi: 0 });
    b.ml += r.mlBlat * q;
    if (r.forma === "colt") b.colturi += q;
  });
  /* Plăcile de blat se cumpără pe ofertă, nu pe cameră: dacă același blat apare în mai multe camere, plăcile,
     îmbinările și restul se calculează pe totalul ofertei și se taxează o singură dată (în prima cameră care
     folosește materialul). Fără asta, aceleași corpuri împărțite în două camere plăteau două plăci. */
  const pool = optiuniCalcul.blatOferta || null;
  const idCamera = (camera && camera.id) || "";
  const blat = { ml: 0, placi: 0, imbinari: 0, restMl: 0, detalii: [] };
  const artImbinare = (cat.consumabile || []).find(x => x.id === idRol("WORKTOP_JOINT"));
  for (const b of Object.values(peBlat)) {
    const L = num(b.item.lungimePlaca, 0) / 1000;
    blat.ml += b.ml;
    if (!(L > 0)) { blat.detalii.push({ id: b.item.id, nume: b.item.nume, ml: round2(b.ml), placi: 0, lungimePlaca: 0, rest: 0, imbinari: 0, peMl: true }); continue; }
    foloseste(b.item);
    const info = pool && pool[b.item.id];
    const proprietar = !info || info.proprietar === idCamera;   // cine plătește plăcile și îmbinările
    const mlTaxabil = info ? num(info.ml, b.ml) : b.ml;
    const placi = proprietar ? Math.ceil(mlTaxabil / L - 1e-9) : 0;
    const rest = proprietar ? Math.max(0, round2(placi * L - mlTaxabil)) : 0;
    /* colțul e locul unde se rupe placa: îmbinări = max(plăci − 1, colțuri) */
    const imbinari = proprietar ? Math.max(placi - 1, info ? num(info.colturi, b.colturi) : b.colturi) : 0;
    if (info && !proprietar && info.camere > 1) avertizari.push(`Blatul „${b.item.nume}" e folosit și în altă cameră — plăcile, îmbinările și restul de placă sunt taxate o singură dată, la „${info.numeProprietar || info.proprietar}".`);
    blat.placi += placi; blat.imbinari += imbinari; blat.restMl += rest;
    blat.detalii.push({ id: b.item.id, nume: b.item.nume, ml: round2(b.ml), placi, lungimePlaca: L, rest, imbinari });
    if (placaIntreaga && rest > 0.005) {
      adauga({ id: "rest_blat:" + b.item.id, nume: `Rest de blat „${b.item.nume}" (${placi} × ${L} m − ${round2(b.ml)} ml folosiți)`, eticheta: `Blat pe placă întreagă (${placi} × ${L} m)`, cant: rest, um: "ml", pret: pretRon(b.item.pretMl, b.item, reguli), fel: "materiale", furnizor: b.item.furnizor || "", cod: b.item.cod || "" });
    }
    if (imbinari > 0) {
      if (artImbinare && pretValid(artImbinare.pret)) { foloseste(artImbinare); adauga({ id: artImbinare.id, nume: artImbinare.nume, eticheta: `Îmbinare blat (${imbinari})`, cant: imbinari, um: artImbinare.um || "buc", pret: pretRon(artImbinare.pret, artImbinare, reguli), fel: "consumabile", furnizor: artImbinare.furnizor || "", cod: artImbinare.cod || "" }); }
      else avertizari.push(`Blatul are ${imbinari} îmbinări, dar articolul „${idRol("WORKTOP_JOINT")}" lipsește din catalog sau nu are preț — NU a fost inclus.`);
      ore += imbinari * reguli.opMinutes.opImbinareMin / 60;
      reteteCamera.emit("WORKTOP_JOINT", imbinari);
    }
  }

  /* ---- corpurile superioare (suspendate de bucătărie / hotă): lungimea frontală + retururi pe laturile văzute ---- */
  const adCapat = reguli.endPanelExtraMm;
  const suspendate = rez.filter(({ r }) => r.superior);
  /* cornișa și banda LED pot acoperi doar o parte din suspendate (lista de corpuri a runului din planner) */
  const alese = (membri) => {
    if (!Array.isArray(membri)) return suspendate;
    const set2 = new Set(membri);
    return suspendate.filter(({ c }) => set2.has(c.id));
  };
  const mlFrontal = lista => lista.reduce((s, { r, q }) => s + q * (r.W + (r.optiuni.lateralaVazutaSt ? r.D + adCapat : 0) + (r.optiuni.lateralaVazutaDr ? r.D + adCapat : 0)) / 1000, 0);
  const suspCornisa = alese(o.cornisaMembri), suspLed = alese(o.ledMembri);
  const mlSuspendate = mlFrontal(suspCornisa);
  const mlSuspendateFata = suspLed.reduce((s, { r, q }) => s + q * r.W / 1000, 0);

  /* ---- cornișă / bandou decorativ deasupra suspendatelor: fâșie de 100 mm din materialul fronturilor + cant 2 mm ---- */
  let cornisaMl = 0;
  if (o.cornisa) {
    if (!suspCornisa.length) avertizari.push("Cornișa e bifată, dar camera nu are corpuri superioare (suspendate de bucătărie).");
    else {
      cornisaMl = round2(mlSuspendate);
      /* materialul cornișei (§9.6, componenta CORNICE): primul corp ales → camera → materialul fronturilor acelui corp */
      const idCornisa = (suspCornisa[0].c.frontMaterials || {}).CORNICE || ((camera && camera.frontMaterials) || {}).CORNICE;
      const mCornisa = idCornisa ? gasesteMaterial(idCornisa, cat, reguli) : null;
      const matF = mCornisa && !mCornisa.lipsa ? mCornisa : suspCornisa[0].r.matFront;
      if (mCornisa && mCornisa.lipsa) avertizari.push(`Materialul „${idCornisa}" ales pentru cornișă nu există în catalog — s-a folosit materialul fronturilor.`);
      foloseste(matF);
      const m2 = cornisaMl * reguli.corniceBandMm / 1000;
      const pierderi = matF.fel === "pal" ? 1 + reguli.wasteSheet : 1;
      adauga({ id: "cornisa", nume: `Cornișă / bandou ${reguli.corniceBandMm} mm din „${matF.nume}" (${cornisaMl} ml)`, eticheta: `Cornișă decorativă (${cornisaMl} ml)`, cant: round2(m2), um: "m²", pret: round2(matF.pretM2 * pierderi), fel: "materiale", furnizor: matF.furnizor || "", cod: matF.cod || "", matId: matF.id, matFel: matF.fel, ml: cornisaMl });
      if (matF.fel === "pal") {
        const c2 = (cat.cant || []).find(x => x.id === idRol("EDGE_BAND_THICK"));
        if (c2) { foloseste(c2); adauga({ id: "cornisa_cant", nume: "Cant 2 mm pe cornișă (2 muchii)", eticheta: "", cant: round2(2 * cornisaMl * (1 + reguli.wasteEdge)), mlBrut: round2(2 * cornisaMl), um: "ml", pret: pretRon(c2.pretMl, c2, reguli), fel: "materiale", furnizor: c2.furnizor || "", cod: c2.cod || "" }); }
      }
      ore += (cornisaMl * reguli.opMinutes.opCornisaMinMl + reguli.opMinutes.opCornisaFixMin) / 60;
    }
  }

  /* ---- bandou LED continuu sub suspendate: bandă pe ml + un driver + un întrerupător pe cameră ---- */
  let ledMl = 0;
  if (o.bandouLed) {
    if (!suspLed.length) avertizari.push("Bandoul LED e bifat, dar camera nu are corpuri superioare (suspendate de bucătărie).");
    else {
      ledMl = round2(mlSuspendateFata);
      const art = id => (cat.feronerie || []).find(x => x.id === id);
      const banda = art(idRol("LED_STRIP"));
      if (banda && pretValid(banda.pret)) {
        foloseste(banda);
        adauga({ id: banda.id, nume: banda.nume, eticheta: `Iluminare LED sub corpurile suspendate (${ledMl} ml)`, cant: ledMl, um: banda.um || "ml", pret: pretRon(banda.pret, banda, reguli), fel: "feronerie", furnizor: banda.furnizor || "", cod: banda.cod || "" });
        ore += (ledMl * reguli.opMinutes.opLedMinMl + reguli.opMinutes.opLedFixMin) / 60;
      } else avertizari.push(`Bandoul LED: articolul „${idRol("LED_STRIP")}" lipsește din catalog sau nu are preț — NU a fost inclus.`);
      for (const id of [idRol("LED_DRIVER"), idRol("LED_SWITCH")]) {
        const a = art(id);
        if (a && pretValid(a.pret)) { foloseste(a); adauga({ id: a.id, nume: a.nume, eticheta: "", cant: 1, um: a.um || "buc", pret: pretRon(a.pret, a, reguli), fel: "feronerie", furnizor: a.furnizor || "", cod: a.cod || "" }); }
        else avertizari.push(`Bandoul LED: articolul „${id}" lipsește din catalog sau nu are preț — NU a fost inclus.`);
      }
      suspLed.forEach(({ c, r }) => { if (r.optiuni.led) avertizari.push(`„${c.nume}" are și kit LED propriu — cu bandoul LED al camerei riscați să plătiți iluminarea de două ori.`); });
    }
  }

  /* perechile de corpuri alăturate (conectori între corpuri, setul v2): estimare = corpurile cu carcasă din cameră − 1.
     OR-7b: planificatorul 3D scrie numărul real (`perechiVecine`, din locurile corpurilor), limitat la estimare (o cameră
     schimbată din listă după planificare nu poate număra mai multe perechi decât corpuri − 1). Fără el: estimarea de azi. */
  const nrCarcase = rez.reduce((s, { r, q }) => s + (["panou", "masa", "front"].includes(r.forma) || isFurnitureShape(r.forma) ? 0 : q), 0);
  const perechiReale = typeof o.perechiVecine === "number" && Number.isFinite(o.perechiVecine) ? Math.max(0, Math.floor(o.perechiVecine)) : null;
  reteteCamera.emit("ADJACENT_PAIR", perechiReale === null ? nrCarcase - 1 : Math.min(perechiReale, Math.max(0, nrCarcase - 1)));

  if (folositEur && !(reguli.eurRate > 0)) avertizari.push("Elementele camerei folosesc articole în EUR, dar cursul EUR lipsește sau e invalid — s-au calculat cu 0 lei.");
  const azi = optiuniCalcul.azi ? new Date(optiuniCalcul.azi) : new Date();
  const zileVechime = reguli.stalePriceDays;
  const preturiVechi = [];
  for (const a of folosite) { const z = zileDeLa(a.actualizat, azi); if (z !== null && z > zileVechime) preturiVechi.push({ id: a.id, nume: a.nume, zile: z }); }
  if (reteteAscunse > 0) avertizari.push(`… și încă ${reteteAscunse} ${reteteAscunse === 1 ? "articol din rețetele camerei lipsește sau e inactiv" : "articole din rețetele camerei lipsesc sau sunt inactive"} (peste primele ${MAX_RECIPE_WARNINGS}) — NU au fost incluse.`);
  reteteCamera.flushWarnings();
  limiteazaAvertizari(avertizari, MAX_LIST_WARNINGS);

  const cost = { materiale: 0, feronerie: 0, consumabile: 0, manopera: round2(ore * Math.max(0, num(tarifManopera(reguli), 0))), total: 0 };
  for (const l of linii) cost[l.fel] += l.val;
  cost.total = round2(cost.materiale + cost.feronerie + cost.consumabile + cost.manopera);
  const adaosBaza = reguli.markup.base;
  cost.vanzareBrut = cost.materiale * (1 + reguli.markup.materials) + (cost.feronerie + cost.consumabile) * (1 + reguli.markup.hardware) + cost.manopera * (1 + reguli.markup.labour);
  cost.vanzare = rotunjeste(cost.vanzareBrut, reguli);
  return { linii, cost, ore, avertizari, blat, cornisaMl, ledMl, optiuni: o, preturiVechi };
}

/* ============================ TOTALURI OFERTĂ ============================
   oferta = { corpuri: [...], camere: [{id, tip, nume, optiuni}], extra: [{cant, pret}], ajustari: {...} }
   Lanț: cost (corpuri + camere + extra) → preț de vânzare pe linie (adaos pe materiale / feronerie / manoperă, rotunjit)
         → produse → −discount → +montaj (din produse după discount) + transport → net → +TVA.
   optiuniCalcul.placiNesting = { [materialId]: { nrPlaci } } (din lista de debitare) — cu setari.taxarePlaci = "placiIntregi"
   diferența dintre plăcile întregi și materialul cu pierderi procentuale se adaugă ca linie separată. */
export function totaluriOferta(oferta, cat, optiuniCalcul = {}) {
  const reguli = rezolva(cat, optiuniCalcul).rules;
  const optTotaluri = optiuniPeCamera(oferta, optiuniCalcul);
  const aj = oferta.ajustari || {};
  /* montajul: o singură metodă activă (§9.9) */
  const conflictMontaj = installConflict(aj);
  if (conflictMontaj) { const e = new Error(conflictMontaj); e.code = "INSTALL_METHOD_CONFLICT"; throw e; }
  let mat = 0, fer = 0, man = 0, ore = 0, produse = 0, manA = 0, manB = 0, prodCost = 0;
  /* OR-P: produsele cumparate (cost la pret de catalog) si cele fara pret (de completat inainte de trimitere) */
  const deCompletat = [];
  const peCamere = Object.create(null);
  const rezultate = [];
  const preturiVechi = new Map(); // id → {id, nume, zile} — reuniune pe toată oferta
  const costPeMaterial = Object.create(null);   // materialId → cost PAL/PFL cu pierderi procentuale (pentru taxarea pe plăci întregi)
  (oferta.corpuri || []).forEach(c => {
    const r = calculeazaCorp(c, cat, optTotaluri(c));
    const q = Math.max(1, Math.round(num(c.cantitate, 1)));
    rezultate.push({ corp: c, r, q });
    r.preturiVechi.forEach(p => preturiVechi.set(p.id, p));
    mat += r.costuri.materiale * q;
    fer += (r.costuri.feronerie + r.costuri.consumabile) * q;
    man += r.costuri.manopera * q;
    manA += r.manopera.A.valoare * q;
    manB += r.manopera.B.value * q;
    ore += r.ore * q;
    produse += r.costuri.vanzare * q;
    prodCost += num(r.costuri.produse, 0) * q;
    if (r.produs && r.produs.deCompletat) deCompletat.push({ corpId: c.id, nume: c.nume || (tipDef(c.tip) || {}).nume || "Produs" });
    peCamere[c.cameraId] = (peCamere[c.cameraId] || 0) + r.costuri.total * q;
    /* pe id-ul efectiv folosit (inclusiv materialul de rezervă când id-ul lipsește) — același sub care le grupează lista de debitare */
    costPeMaterial[r.matCorp.id] = (costPeMaterial[r.matCorp.id] || 0) + r.costuri.palCorp * q;
    for (const f of Object.values(r.frontPeMaterial)) costPeMaterial[f.id] = (costPeMaterial[f.id] || 0) + f.cost * q;
    const pfl = primulActiv(cat.pfl);
    if (pfl) costPeMaterial[pfl.id] = (costPeMaterial[pfl.id] || 0) + r.costuri.pfl * q;
  });
  const optCamere = cuPoolBlat(oferta, cat, optiuniCalcul, rezultate);

  /* elementele comune ale fiecărei camere */
  const camereCalc = Object.create(null);
  (oferta.camere || []).forEach(cam => {
    const rc = calculeazaCamera(cam, (oferta.corpuri || []).filter(c => c.cameraId === cam.id), cat, optCamere);
    camereCalc[cam.id] = rc;
    rc.preturiVechi.forEach(p => preturiVechi.set(p.id, p));
    mat += rc.cost.materiale;
    fer += rc.cost.feronerie + rc.cost.consumabile;
    man += rc.cost.manopera;
    manA += rc.cost.manopera;   // elementele camerei rămân în minute (A), și sub B
    manB += rc.cost.manopera;
    ore += rc.ore;
    produse += rc.cost.vanzare;
    peCamere[cam.id] = (peCamere[cam.id] || 0) + rc.cost.total;
    /* materialul cornișei e deja debitat din plăci → intră în costul pe material, ca să nu fie taxat de două ori */
    const cornisa = rc.linii.find(l => l.id === "cornisa");
    if (cornisa && cornisa.matId) costPeMaterial[cornisa.matId] = (costPeMaterial[cornisa.matId] || 0) + cornisa.val;
  });
  /* taxarea pe plăci întregi: diferența față de materialul cu pierderi procentuale (doar în plus) */
  const adaosBaza = reguli.markup.base;
  const aM = reguli.markup.materials, aF = reguli.markup.hardware, aMan = reguli.markup.labour;
  let ajustarePlaci = 0;
  const detaliiPlaci = [];
  if (reguli.sheetPricing === "placiIntregi" && optiuniCalcul.placiNesting) {
    for (const [id, info] of Object.entries(optiuniCalcul.placiNesting)) {
      const nrPlaci = num(info && info.nrPlaci, 0);
      if (!(nrPlaci > 0)) continue;
      const art = cat.pal.find(p => p.id === id) || (cat.pfl || []).find(p => p.id === id);
      if (!art) continue;
      const costPlaci = nrPlaci * pretRon(art.pretPlaca, art, reguli);
      const dif = costPlaci - num(costPeMaterial[id], 0);
      if (dif > 0.005) { ajustarePlaci += dif; detaliiPlaci.push({ id, nume: art.nume, nrPlaci, costPlaci: round2(costPlaci), costProcent: round2(num(costPeMaterial[id], 0)), diferenta: round2(dif) }); }
    }
    mat += ajustarePlaci;
  }
  /* prețul de vânzare al diferenței de plăci întregi — apare ca poziție separată pe ofertă */
  const ajustarePlaciVanzare = ajustarePlaci > 0 ? rotunjeste(ajustarePlaci * (1 + aM), reguli) : 0;
  produse += ajustarePlaciVanzare;
  const extraCost = (oferta.extra || []).reduce((s, x) => s + num(x.cant, 0) * num(x.pret, 0), 0);
  /* la extra se rotunjește VALOAREA liniei (nu prețul unitar): altfel un articol de 2 lei ar ajunge la 0 */
  const extraLinii = (oferta.extra || []).map(x => {
    const cant = num(x.cant, 0);
    const val = rotunjeste(num(x.pret, 0) * (1 + aM) * cant, reguli);
    return { ...x, val, pretUnit: cant > 0 ? round2(val / cant) : rotunjeste(num(x.pret, 0) * (1 + aM), reguli) };
  });
  produse += extraLinii.reduce((s, x) => s + x.val, 0);
  /* echipa aleasă de mână {people, days} (§9.7): orele de preț = oameni × zile × ore pe zi */
  const echipa = optiuniCalcul.team || reguli.team;
  const supraEchipa = optiuniCalcul.teamOverride;
  /* orele de preț înlocuiesc manopera A a întregului proiect (corpuri + elementele camerei); sub B prețul rămâne B, doar termenul urmează echipa.
     Diferența e un rând separat (ajustareEchipa), ca rezultatele pe corp și pe cameră să rămână cele calculate. */
  let oreEchipa = null, ajustareEchipa = null;
  if (supraEchipa && num(supraEchipa.people, 0) > 0 && num(supraEchipa.days, 0) > 0) {
    /* o zi de om: orele pe zi ale echipei; fără echipă definită, ziua implicită a firmelor noi (8 h), nu capacitatea atelierului */
    const oz = echipa ? echipa.hoursPerDay : NEW_FIRM_DEFAULTS.team.hoursPerDay;
    oreEchipa = num(supraEchipa.people, 0) * num(supraEchipa.days, 0) * oz;
    if (reguli.labourPricedBy !== "B") {
      const delta = oreEchipa * Math.max(0, num(tarifManopera(reguli), 0)) - man;
      const vanzareDelta = rotunjeste(delta * (1 + aMan), reguli);
      man += delta;
      produse += vanzareDelta;
      ajustareEchipa = { ore: oreEchipa, cost: delta, vanzare: vanzareDelta };
    }
  }
  const cost = mat + fer + man + extraCost + prodCost;
  const discount = rotunjeste(aj.discountTip === "procent" ? produse * num(aj.discountVal, 0) / 100 : num(aj.discountVal, 0), reguli);
  const dupaDiscount = Math.max(produse - discount, 0);
  const cfgMontaj = aj.montaj && aj.montaj.method ? aj.montaj : null;
  /* OR-P: montajul procentual nu se ia din produsele cumparate (au montajul lor, pe linie), ca la corp / ml; discountul se
     imparte proportional. Fara produse baza ramane exact dupaDiscount (aceleasi preturi ca inainte) */
  const vanzareProduse = rezultate.reduce((s, x) => s + (x.r.forma === "produs" ? num(x.r.costuri.vanzare, 0) * x.q : 0), 0);
  const bazaProcent = vanzareProduse > 0 && produse > 0 ? Math.max(dupaDiscount * (produse - vanzareProduse) / produse, 0) : dupaDiscount;
  const valoareMontaj = () => {
    if (!cfgMontaj) return aj.montajActiv ? bazaProcent * num(aj.montajProcent, 0) / 100 : 0;
    if (cfgMontaj.method === "PERCENT") return bazaProcent * num(cfgMontaj.percent, num(aj.montajProcent, 0)) / 100;
    /* produsele cumparate au montajul lor (pe linie): nu intra in montajul pe corp / pe ml */
    if (cfgMontaj.method === "PER_CABINET") return rezultate.reduce((s, x) => s + (x.r.forma === "produs" ? 0 : x.q), 0) * num(cfgMontaj.perCabinet, 0);
    if (cfgMontaj.method === "PER_ML") return rezultate.reduce((s, x) => s + (x.r.forma === "produs" ? 0 : (x.r.W / 1000) * x.q), 0) * num(cfgMontaj.perMl, 0);
    const tarifMontaj = num((reguli.activityRates || {}).INSTALLATION, Math.max(0, num(tarifManopera(reguli), 0)));
    return num(cfgMontaj.people, 0) * num(cfgMontaj.hours, 0) * tarifMontaj;
  };
  const montaj = rotunjeste(valoareMontaj(), reguli);
  /* transportul: sumă fixă + lei/km × km (km pe proiect) */
  const transport = num(aj.transport, 0) + num(aj.transportPerKm, 0) * num(aj.km, num(optiuniCalcul.km, 0));
  const net = dupaDiscount + montaj + transport;
  /* TVA și totalul se rotunjesc la ban, ca sumele tipărite pe ofertă să se adune exact */
  const tva = Math.round(net * reguli.vatRate * 100) / 100;
  const final = Math.round((net + tva) * 100) / 100;
  /* raportul preț / materiale — regula atelierului: prețul de vânzare ≈ 1,58–1,92 × costul materialelor */
  const raportMateriale = mat > 0 ? produse / mat : 0;
  /* ținta raportului depinde de fronturi: cu PAL prețul ≈ 1,92× materialele, cu MDF vopsit ≈ 1,58× (frontul scump „mănâncă" raportul);
     la o ofertă mixtă ținta se ponderează cu valoarea corpurilor cu front MDF */
  const tP = reguli.targetRatioPal, tM = reguli.targetRatioMdf;
  const tintaPal = tP > 0 ? tP : 1.92, tintaMdf = tM > 0 ? tM : 1.58;
  const vanzareCorpuri = rezultate.reduce((s, x) => s + x.r.costuri.vanzare * x.q, 0);
  /* un modul deschis sau cu sticlă moștenește id-ul de front al ofertei fără să-l folosească: nu contează ca MDF */
  /* cu fronturi pe mai multe materiale, corpul contează proporțional cu aria frontului MDF */
  const parteFrontMdf = r => {
    const a = num(r.arii && r.arii.front, 0);
    if (!(a > 0)) return 0;
    return Object.values(r.frontPeMaterial || {}).reduce((s, f) => s + (f.fel !== "pal" ? f.arie : 0), 0) / a;
  };
  const vanzareMdf = rezultate.reduce((s, x) => { const p = parteFrontMdf(x.r); return s + (p > 0 ? x.r.costuri.vanzare * x.q * p : 0); }, 0);
  const parteMdf = vanzareCorpuri > 0 ? vanzareMdf / vanzareCorpuri : 0;
  const raportTinta = round2(tintaPal + (tintaMdf - tintaPal) * parteMdf);
  /* plasă de siguranță pentru ajustări: discount / montaj / transport nu au voie să ducă oferta sub costul real */
  const avertizariOferta = [];
  if (cost > 0 && net < cost) avertizariOferta.push(`Prețul net (${round2(net)} lei) e sub costul de producție (${round2(cost)} lei) — oferta ar fi pe pierdere.`);
  else if (cost > 0 && net < cost * 1.15) avertizariOferta.push(`Prețul net (${round2(net)} lei) acoperă costul (${round2(cost)} lei) cu mai puțin de 15 % — verificați discountul.`);
  if (num(aj.discountVal, 0) < 0) avertizariOferta.push("Discountul e negativ — se ignoră (folosiți adaosul din catalog dacă vreți un preț mai mare).");
  /* termen estimat: aprovizionare + ore atelier / capacitate zilnică, în zile lucrătoare (fără sărbătorile legale) */
  const oreZi = echipa ? teamCapacity(echipa) : reguli.workshopHoursPerDay;
  const oreRotunjite = round2(ore);
  /* minimul de zile se aplică și peste echipa aleasă de mână (§9.7) */
  const zileLucru = Math.max(Math.ceil(reguli.minWorkDays), oreEchipa !== null ? Math.ceil(num(supraEchipa.days, 0)) : Math.ceil(oreRotunjite / oreZi - 1e-9));
  const zileAprov = reguli.supplyDays;
  /* `azi` vine din afară (server, teste, planner): dacă nu e o dată reală, folosim ziua de azi — niciodată NaN */
  const aziCerut = optiuniCalcul.azi ? new Date(optiuniCalcul.azi) : new Date();
  const azi = Number.isFinite(aziCerut.getTime()) ? aziCerut : new Date();
  const anul = azi.getFullYear();
  const zileLibere = reguli.holidays && reguli.holidays.length ? reguli.holidays : [...sarbatoriRO(anul), ...sarbatoriRO(anul + 1)];
  const livrare = { ore: oreRotunjite, oreZi, zileLucru, zileAprovizionare: zileAprov, zileTotal: zileLucru + zileAprov, data: (optiuniCalcul.calendarLucru || adaugaZileLucratoare)(azi, zileLucru + zileAprov, zileLibere) };
  return {
    mat, fer, man, extra: extraCost, extraLinii, produseCumparate: prodCost, deCompletat, cost, produse, discount, dupaDiscount, montaj, transport, net, tva, final,
    adaosuri: { materiale: aM, feronerie: aF, manopera: aMan }, ajustarePlaci, ajustarePlaciVanzare, detaliiPlaci, avertizari: avertizariOferta,
    peCamere, rezultate, camereCalc, raportMateriale, raportTinta, parteMdf: round2(parteMdf), ore: round2(ore), livrare, preturiVechi: [...preturiVechi.values()],
    manopera: { A: manA, B: manB, pricedBy: reguli.labourPricedBy, ...compareAB(manA, manB), oreEchipa, ajustareEchipa }
  };
}

/* ============================ NECESAR APROVIZIONARE ============================
   Agregă pe toată oferta: plăci pe decor (cu plăci întregi de comandat), MDF la vopsitorie, sticlă, cant, blaturi (ml + plăci),
   feronerie și consumabile grupate pe furnizor (cu coduri de articol), inclusiv elementele de cameră. Fără HTML — app.js randează. */
export function necesarAprovizionare(oferta, cat, optiuniCalcul = {}) {
  const reguli = rezolva(cat, optiuniCalcul).rules;
  /* aceleași plăci de blat ca la preț: numărate pe ofertă, nu pe cameră */
  const optNecesar = cuPoolBlat(oferta, cat, optiuniCalcul);
  const optNecesarCorp = optiuniPeCamera(oferta, optiuniCalcul);
  const placi = {};       // idMaterial -> {id, nume, cod, furnizor, arie, ariePlaca}
  const mdfM2 = {};       // idMdf -> {id, nume, furnizor, arie}
  let pflArie = 0, sticlaArie = 0, cant04 = 0, cant2 = 0;
  const ferTotal = {}, consTotal = {}, produseTotal = {};
  const blaturiMl = {};   // idBlat -> {id, nume, cod, furnizor, ml, contrablatMl, placi, imbinari}
  /* offer-warning-cap-drops-room-and-nesting-lines (runda 6): corpurile si camerele, fiecare cu limita ei */
  const avCorpuri = colectorAvertizari(MAX_OFFER_WARNINGS), avCamere = colectorAvertizari(MAX_OFFER_WARNINGS);

  /* agregare pe identitate (id + lungime), nu pe denumire — două articole cu același nume rămân linii separate */
  /* o linie cu pret 0 din alta lista (sourceList) are intrarea ei: altfel, ajunsa prima, ar lua furnizorul si pretul
     articolului cu acelasi id folosit normal (runda 7) */
  const agrega = (dest, l, q = 1) => {
    const k = `${l.id}@${l.lungime || ""}${l.sourceList ? `@${l.sourceList}` : ""}`;
    if (!dest[k]) dest[k] = { id: l.id, lungime: l.lungime || null, nume: l.nume, cod: l.cod || "", furnizor: l.furnizor || "", buc: 0, um: l.um, pret: l.pret, ...(l.sourceList ? { sourceList: l.sourceList } : {}) };
    dest[k].buc += (l.buc !== undefined ? l.buc : l.cant) * q;
  };

  /* adună o arie la materialul (PAL sau MDF) cu id-ul dat; creează intrarea dacă lipsește */
  const adunaMaterial = (mat, arie, q = 1) => {
    if (!arie || !mat) return;
    if (mat.fel === "pal") {
      if (!placi[mat.id]) placi[mat.id] = { id: mat.id, nume: mat.nume, cod: mat.cod || "", furnizor: mat.furnizor || "", arie: 0, ariePlaca: dimPlaca(mat.latime, 2800) * dimPlaca(mat.inaltime, 2070) / 1e6 };
      placi[mat.id].arie += arie * q;
    } else {
      if (!mdfM2[mat.id]) mdfM2[mat.id] = { id: mat.id, nume: mat.nume, furnizor: mat.furnizor || "", arie: 0 };
      mdfM2[mat.id].arie += arie * q;
    }
  };
  (oferta.corpuri || []).forEach(corp => {
    const r = calculeazaCorp(corp, cat, optNecesarCorp(corp));
    const q = Math.max(1, Math.round(num(corp.cantitate, 1)));
    /* un corp fără nume (venit prin API) nu mai produce avertizări „undefined: ..." */
    const etichetaCorp = corp.nume || corp.id || (tipDef(corp.tip) || {}).nume || "Corp";
    r.avertizari.forEach(a => avCorpuri.push(`${etichetaCorp}: ${a}`));
    const aduna = (mat, arie) => adunaMaterial(mat, arie, q);
    aduna(r.matCorp, r.arii.corp);
    for (const f of Object.values(r.frontPeMaterial)) aduna(f.material, f.arie);
    pflArie += r.arii.pfl * q;
    sticlaArie += r.arii.sticla * q;
    cant04 += r.cant04 * q;
    cant2 += r.cant2 * q;
    r.liniiFeronerie.forEach(l => agrega(ferTotal, l, q));
    r.liniiConsumabile.forEach(l => agrega(consTotal, l, q));
    /* OR-P: produsele cumparate se comanda cu elementele suplimentare, pe furnizor */
    (r.liniiProduse || []).forEach(l => agrega(produseTotal, l, q));
    if (r.mlBlat > 0 && r.blatItem) {
      const b = r.blatItem;
      if (!blaturiMl[b.id]) blaturiMl[b.id] = { id: b.id, nume: b.nume, cod: b.cod || "", furnizor: b.furnizor || "", ml: 0, contrablatMl: 0, placi: 0, imbinari: 0 };
      blaturiMl[b.id].ml += r.mlBlat * q;
      if (r.optiuni.contrablat) blaturiMl[b.id].contrablatMl += num(r.mlContrablat, r.mlBlat) * q;
    }
  });

  /* elementele de cameră: plăci întregi de blat, îmbinări, cornișă (material), LED */
  const camere = [];
  (oferta.camere || []).forEach(cam => {
    const rc = calculeazaCamera(cam, (oferta.corpuri || []).filter(c => c.cameraId === cam.id), cat, optNecesar);
    const etichetaCamera = cam.nume || cam.id || "Cameră";
    rc.avertizari.forEach(a => avCamere.push(`${etichetaCamera}: ${a}`));
    rc.blat.detalii.forEach(d => { if (blaturiMl[d.id]) { blaturiMl[d.id].placi += d.placi; blaturiMl[d.id].imbinari += d.imbinari; } });
    rc.linii.forEach(l => {
      if (l.fel === "feronerie") agrega(ferTotal, { ...l, buc: l.cant });
      else if (l.fel === "consumabile") agrega(consTotal, { ...l, buc: l.cant });
    });
    camere.push({ id: cam.id, nume: cam.nume, cornisaMl: rc.cornisaMl, ledMl: rc.ledMl, blat: rc.blat, linii: rc.linii });
    /* cornișa: materialul (după id) intră la plăci / MDF, cantul ei la cant 2 mm */
    const cornisa = rc.linii.find(l => l.id === "cornisa");
    if (cornisa && cornisa.matId) {
      const mat = gasesteMaterial(cornisa.matId, cat);
      if (!mat.lipsa) adunaMaterial(mat, cornisa.cant, 1);
    }
    const cornisaCant = rc.linii.find(l => l.id === "cornisa_cant");
    if (cornisaCant) cant2 += num(cornisaCant.mlBrut, 0);
  });

  const pfl = primulActiv(cat.pfl);
  const pierderiPal = reguli.wasteSheet;
  const fCant = 1 + reguli.wasteEdge;
  /* numărul de plăci = maximul dintre estimarea procentuală și plăcile chiar așezate de nesting (planul de tăiere):
     altfel lista de comandă cere mai puține plăci decât consumă atelierul. */
  const dinNesting = (optiuniCalcul.placiNesting || {});
  const placiPentru = (id, estimat) => {
    const n = Math.max(0, Math.round(num((dinNesting[id] || {}).nrPlaci, 0)));
    return n > estimat ? n : estimat;
  };
  const listaPlaci = Object.values(placi).map(p => {
    const estimat = Math.ceil(p.arie * (1 + pierderiPal) / p.ariePlaca);
    return { ...p, cuPierderi: p.arie * (1 + pierderiPal), placi: placiPentru(p.id, estimat), placiEstimate: estimat, placiNesting: num((dinNesting[p.id] || {}).nrPlaci, null) };
  });
  if (pflArie > 0 && pfl) {
    const ariePlaca = dimPlaca(pfl.latime, 2850) * dimPlaca(pfl.inaltime, 2070) / 1e6;
    const estimatPfl = Math.ceil(pflArie * (1 + pierderiPal) / ariePlaca);
    listaPlaci.push({ id: pfl.id, nume: pfl.nume, cod: pfl.cod || "", furnizor: pfl.furnizor || "", arie: pflArie, ariePlaca, cuPierderi: pflArie * (1 + pierderiPal), placi: placiPentru(pfl.id, estimatPfl), placiEstimate: estimatPfl, placiNesting: num((dinNesting[pfl.id] || {}).nrPlaci, null) });
  }
  /* articolele de cant din catalog (nume / cod / furnizor) pentru lista de comandă */
  /* cantul subțire și cel gros: articolele rolurilor (implicitul firmei) */
  const rolProiect = createRecipeRunner(rezolva(cat, optiuniCalcul), { hardware() {}, consumable() {}, warn() {} }, { project: optiuniCalcul.projectRoleOverrides });
  const idCant04 = rolProiect.itemFor("EDGE_BAND_THIN"), idCant2 = rolProiect.itemFor("EDGE_BAND_THICK");
  const articolCant = id => { const c = (cat.cant || []).find(x => x.id === id) || {}; return { id, nume: c.nume || id, cod: c.cod || "", furnizor: c.furnizor || "" }; };
  /* grupare pe furnizor: { "Furnizor A": [linii...], "Diverse": [...] } */
  const peFurnizor = (obiect) => {
    const g = {};
    Object.values(obiect).forEach(l => { const f = l.furnizor || "Fără furnizor"; (g[f] = g[f] || []).push({ ...l, val: l.buc * l.pret }); });
    return g;
  };
  /* elementele suplimentare (chiuvetă, plită, hotă, accesorii) — se comandă și ele, grupate pe furnizor */
  const extraTotal = {};
  (oferta.extra || []).forEach((x, i) => {
    const buc = num(x.cant, 0);
    if (!(buc > 0)) return;
    extraTotal["extra" + i] = { id: "extra" + i, nume: x.nume || "Element suplimentar", cod: x.cod || "", furnizor: x.furnizor || "", buc, um: x.um || "buc", pret: num(x.pret, 0) };
  });
  for (const [k, l] of Object.entries(produseTotal)) extraTotal["produs:" + k] = l;
  return {
    placi: listaPlaci,
    mdf: Object.values(mdfM2),
    sticlaArie,
    cant: { cant04, cant2, comanda04: Math.ceil(cant04 * fCant), comanda2: Math.ceil(cant2 * fCant), factor: fCant, articole: Object.fromEntries([idCant04, idCant2].filter(id => id !== null && id !== undefined).map(id => [id, articolCant(id)])),
      /* OR-4 2b: ce articol e cantul subtire / gros (pentru lista de comanda), fara sa depinda de ordinea cheilor */
      articol04: idCant04 === null || idCant04 === undefined ? null : articolCant(idCant04), articol2: idCant2 === null || idCant2 === undefined ? null : articolCant(idCant2) },
    blaturi: Object.values(blaturiMl),
    feronerie: peFurnizor(ferTotal),
    consumabile: peFurnizor(consTotal),
    extra: peFurnizor(extraTotal),
    camere,
    pierderiPal, avertizari: [...avCorpuri.gata(), ...avCamere.gata()]
  };
}
