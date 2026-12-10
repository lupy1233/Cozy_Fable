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
import { TIPURI_CORPURI, OPTIUNI_IMPLICITE, CAMERE_TIPURI, tipDef, optiuniPermise } from "./tipuri-corpuri.js";

export const G = 18; // grosime PAL (mm)
export const LUNGIMI_GLISIERE = [550, 500, 450, 400, 350, 300, 250];   // glisiere cu bile
export const LUNGIMI_TANDEMBOX = [550, 500, 450, 400, 350, 300, 270];  // tandembox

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

/* prețul unui articol în RON: articolele cu moneda EUR se convertesc la cursul din catalog (setari.cursEur) */
export function pretRon(valoare, articol, setari) {
  const v = num(valoare, 0);
  if (articol && articol.moneda === "EUR") {
    const curs = num(setari && setari.cursEur, 0);
    return curs > 0 ? v * curs : 0; // fără curs valid (lipsă / 0 / negativ) → 0, iar motorul avertizează
  }
  return v;
}

/* ajustările implicite ale unei oferte noi — procentul de montaj vine din Catalog → „Montaj implicit (%)" */
export function ajustariImplicite(cat) {
  const set = (cat && cat.setari) || {};
  return { montajActiv: false, montajProcent: Math.round(num(set.montajProcent, 0.0683) * 100), transport: 0, discountVal: 0, discountTip: "procent" };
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

export function gasesteMaterial(id, cat) {
  const set = cat.setari || {};
  const pretM2Pal = p => pretRon(p.pretPlaca, p, set) / (dimPlaca(p.latime, 2800) * dimPlaca(p.inaltime, 2070) / 1e6);
  const pal = cat.pal.find(p => p.id === id);
  if (pal) return { ...pal, fel: "pal", pretM2: pretM2Pal(pal) };
  const mdf = (cat.mdf || []).find(m => m.id === id);
  if (mdf) return { ...mdf, fel: "mdf", pretM2: pretRon(mdf.pretM2, mdf, set) };
  /* id necunoscut (material șters/redenumit în catalog): calculăm cu primul PAL activ, dar marcăm `lipsa` ca să apară avertizare */
  const p0 = primulActiv(cat.pal);
  return { ...p0, fel: "pal", pretM2: pretM2Pal(p0), lipsa: id || "(nesetat)" };
}

/* preț valid = număr finit ≥ 0 */
const pretValid = v => { const n = num(v, NaN); return Number.isFinite(n) && n >= 0; };

/* prețul unei feronerii pentru o anumită lungime (glisiere / tandembox): varianta exactă (validă), altfel prețul de bază.
   pret = NaN înseamnă „nu există preț valid" — apelantul avertizează și exclude linia. */
function pretFeronerie(art, lungime, set) {
  const variante = Array.isArray(art.variante) ? art.variante : [];
  const baza = { pret: pretValid(art.pret) ? pretRon(art.pret, art, set) : NaN, cod: art.cod || "", varianta: false };
  if (lungime && variante.length) {
    const v = variante.find(x => num(x.lungime, 0) === lungime);
    if (v && pretValid(v.pret)) return { pret: pretRon(v.pret, art, set), cod: v.cod || art.cod || "", varianta: true };
    /* fără variantă pentru lungimea cerută: prețul de bază, dar NU codul altei lungimi (ar ajunge greșit în comandă) */
    return { ...baza, cod: "", lipsaVarianta: true, variantaInvalida: !!v };
  }
  return baza;
}

/* ============================ CALCUL CORP ============================ */
/* Tariful de manoperă în lei: poate fi dat în euro (setari.manoperaMoneda = "EUR"), convertit cu cursul EUR din catalog.
   NaN dacă tariful sau cursul nu sunt valide (apelantul avertizează și calculează cu 0). */
export function tarifManopera(set) {
  const s = set || {};
  const t = num(s.manoperaOra, NaN);
  if (!(t >= 0)) return NaN;
  if ((s.manoperaMoneda || "RON") === "EUR") {
    const curs = num(s.cursEur, 0);
    return curs > 0 ? t * curs : NaN;
  }
  return t;
}

/* Înălțimea plintei: 120 mm în bucătărie, 80 mm în rest (practica atelierului).
   Un catalog vechi, cu o singură valoare, o folosește peste tot. */
export function inaltimePlintaPentru(set, tipCamera) {
  const s = set || {};
  if (tipCamera === "bucatarie" && num(s.inaltimePlintaBucatarie, NaN) >= 0) return num(s.inaltimePlintaBucatarie, 120);
  return num(s.inaltimePlinta, 100);
}

/* Opțiunile de calcul pentru un corp, completate cu tipul camerei lui (plinta depinde de cameră). */
export function optiuniPeCamera(oferta, optiuniCalcul = {}) {
  const tipuri = new Map((((oferta || {}).camere) || []).filter(c => c && c.id !== undefined).map(c => [c.id, c.tip]));
  return corp => (corp && tipuri.has(corp.cameraId) ? { ...optiuniCalcul, tipCamera: tipuri.get(corp.cameraId) } : optiuniCalcul);
}

export function calculeazaCorp(corp, cat, optiuniCalcul = {}) {
  const def = tipDef(corp.tip) || TIPURI_CORPURI.custom;
  /* tipul camerei pentru regulile care depind de ea (plinta): „general" sau un tip necunoscut nu spune nimic despre corp,
     deci contează camera tipului — un corp de bucătărie pus în camera „General" rămâne corp de bucătărie */
  const tipCameraCorp = (optiuniCalcul.tipCamera && optiuniCalcul.tipCamera !== "general" && CAMERE_TIPURI.some(x => x.tip === optiuniCalcul.tipCamera))
    ? optiuniCalcul.tipCamera : def.camera;
  const o = { ...OPTIUNI_IMPLICITE, ...(corp.optiuni || {}) };
  o.decupaje = Math.max(0, Math.round(num(o.decupaje, 0)));
  /* O opțiune pe care tipul NU o are nu are voie să schimbe nimic: altfel un corp suspendat cu subBlat
     (venit de la AI, dintr-un șablon, dintr-un spec sau dintr-o ofertă veche) primește blat fantomă, iar un
     decupaj pe un tip fără decupaje ar anula panoul median. Filtrul e aici, în singurul loc prin care trec toate căile. */
  const permiseTip = new Set(optiuniPermise(corp.tip));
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
  const set = cat.setari || {};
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
  /* fiecare balamă (standard, cu amortizare, de unghi) are nevoie de plăcuța ei de montaj, vândută separat de furnizor;
     se taxează doar dacă articolul există în catalog (un catalog vechi nu primește o avertizare de articol lipsă) */
  const arePlacuta = (cat.feronerie || []).some(f => f && f.id === "placuta_balama" && f.activ !== false);
  const adF = (id, n, lungime) => {
    if (!(n > 0)) return;
    if (arePlacuta && /^balama_/.test(id)) adF("placuta_balama", n);
    const k = lungime ? `${id}@${lungime}` : id;
    const e = fer[k] || (fer[k] = { id, lungime: lungime || null, buc: 0 });
    e.buc += n;
  };
  const adC = (id, n) => { if (!(n > 0)) return; cons[id] = (cons[id] || 0) + n; };
  /* Îmbinarea carcasei: „demontabil" (excentric + bolț + capac pe fiecare punct — cum lucrează atelierul la majoritatea
     mobilierului) sau „confirmat" (euroșurub + capac). Alegerea vine de pe corp (opțiunea imbinare) sau din catalog
     (setari.imbinare); un catalog vechi, fără setare, rămâne pe confirmat. */
  const imbinare = (o.imbinare === "demontabil" || o.imbinare === "confirmat") ? o.imbinare : (set.imbinare === "demontabil" ? "demontabil" : "confirmat");
  let nrConectori = 0;
  const adImbinare = n => {
    if (!(n > 0)) return;
    nrConectori += n;
    if (imbinare === "demontabil") { adC("minifix_excentric", n); adC("minifix_bolt", n); adC("capac_minifix", n); }
    else { adC("surub_confirmat", n); adC("capac_surub", n); }
  };
  let cant04 = 0, cant2 = 0, mlBlat = 0, areSpate = true;
  let mlFata = W / 1000;        // lungimea frontală (pentru plintă) — la colț se corectează mai jos
  let mlContrablat = 0;          // lungimea pe perete (contrablat) — la colț e mai mare decât linia de blat
  let mlPlintaExtra = 0;   // retururi de plintă pe laturile văzute
  let usiReale = 0;        // uși puse efectiv în corp (manopera pe ușă se plătește doar pentru ele)
  let sertareReale = 0;    // sertare puse efectiv (o nișă prea mare le poate elimina)
  let compartimente = 1;   // corpurile late se împart în compartimente cu despărțitor vertical
  let ore = def.oreBaza || 1.2;
  const matCorp = gasesteMaterial(corp.palId, cat);
  /* fronturile fără material propriu (sau cu un id dispărut din catalog) iau materialul corpului, nu primul PAL din catalog */
  const mfBrut = gasesteMaterial(corp.palFrontId || corp.palId, cat);
  const matFront = (mfBrut.lipsa && !matCorp.lipsa) ? { ...matCorp } : mfBrut;
  if (matCorp.lipsa) avertizari.push(`Materialul corpului „${matCorp.lipsa}" nu există în catalog — s-a calculat cu „${matCorp.nume}".`);
  if (mfBrut.lipsa) avertizari.push(`Materialul fronturilor „${mfBrut.lipsa}" nu există în catalog — s-a calculat cu ${matCorp.lipsa ? `„${matFront.nume}"` : "materialul corpului"}.`);
  if (!(Number.isFinite(matCorp.pretM2) && matCorp.pretM2 > 0)) avertizari.push(`Materialul corpului „${matCorp.nume}" nu are preț valid în catalog.`);
  if (!(Number.isFinite(matFront.pretM2) && matFront.pretM2 > 0)) avertizari.push(`Materialul fronturilor „${matFront.nume}" nu are preț valid în catalog.`);
  foloseste(matCorp); foloseste(matFront);
  const matFrontFel = o.sticla ? "sticla" : "front";

  /* balamale pe ușă după înălțime: ≤900 → 2, ≤1500 → 3, ≤2000 → 4, peste → 5 */
  const nrBalamale = h => (h > 2000 ? 5 : h > 1500 ? 4 : h > 900 ? 3 : 2);

  /* cutia unui grup de n sertare, într-un compartiment cu lățimea interioară wInt, fiecare sertar înalt de hSertar */
  const cutieSertar = (n, wInt, hSertar) => {
    const spatiu = D - 30;
    /* lungimile disponibile depind de sistem: tandembox-ul nu există sub 270 mm */
    const lungimi = o.tipSertar === "tandembox" ? LUNGIMI_TANDEMBOX : LUNGIMI_GLISIERE;
    const minL = lungimi[lungimi.length - 1];
    const L = lungimi.find(l => l <= spatiu) || minL;
    if (spatiu < minL) avertizari.push(`Adâncime prea mică pentru sertare (${D} mm) — cele mai scurte ${o.tipSertar === "tandembox" ? "tandembox-uri" : "glisiere"} au ${minL} mm; măriți adâncimea la minim ${minL + 30} mm.`);
    if (o.tipSertar === "tandembox") {
      const lInt = Math.max(wInt - 42, 100);
      /* spatele tandembox urmează înălțimea sertarului (max 160, cu ~30 mm sub front) */
      /* sub o nișă, polița fixă a electrocasnicului mănâncă încă o grosime de placă din înălțimea sertarului */
      const hSpate = Math.min(160, Math.max(Math.round(num(hSertar, 190)) - 30 - (o.nisa > 0 ? G : 0), 60));
      panouri.push({ nume: "Fund sertar (tandembox)", l1: lInt, l2: L, buc: n, mat: "pfl" });
      panouri.push({ nume: "Spate sertar (tandembox)", l1: lInt, l2: hSpate, buc: n, mat: "corp" });
      adF("tandembox", n, L);
      adC("holzsurub_4x16", 6 * n);
      if (matCorp.fel === "pal") cant04 += n * lInt / 1000; // muchia de sus a spatelui, vizibilă cu sertarul deschis
    } else {
      panouri.push({ nume: "Laterală cutie sertar", l1: L, l2: 150, buc: 2 * n, mat: "corp" });
      panouri.push({ nume: "Față/spate cutie sertar", l1: Math.max(wInt - 26, 100), l2: 150, buc: 2 * n, mat: "corp" });
      panouri.push({ nume: "Fund sertar PFL", l1: Math.max(wInt - 20, 100), l2: L, buc: n, mat: "pfl" });
      adF("glisiera_bile", n, L);
      adC("holzsurub_4x16", 8 * n);
      if (matCorp.fel === "pal") cant04 += n * (2 * L + 2 * Math.max(wInt - 26, 100)) / 1000;
    }
    return L;
  };

  const balamaleUsa = (nrUsi, hUsa) => {
    const n = nrBalamale(hUsa) * nrUsi;
    if (deschidere === "push") { adF("balama_standard", n); adF("push_opener", nrUsi); ore += 0.1 * nrUsi; }
    else { adF("balama_amortizare", n); }
    adC("holzsurub_4x16", 4 * n);
  };

  /* ------------------------------ FORME ------------------------------ */
  if (forma === "panou") {
    /* Cuier: panou de perete + agățătoare (fibra pe verticală: l1 = înălțimea) */
    panouri.push({ nume: "Panou cuier", l1: H, l2: W, buc: 1, mat: "corp" });
    if (matCorp.fel === "pal") cant04 += 2 * (W + H) / 1000;
    adF("agatatoare_cuier", P);
    adC("diblu_lemn", 4);
    adC("holzsurub_4x16", 2 * P + 4);
    areSpate = false;
    P = 0; // nu sunt polițe reale

  } else if (forma === "front") {
    /* Front(uri) pentru electrocasnice, panouri de capăt / umplere de sine stătătoare: doar panouri din materialul fronturilor.
       U = numărul de panouri suprapuse pe înălțimea H (ex. frigider încorporabil: 2), lățimea = W. */
    const n = Math.max(1, U);
    const hF = (H - (n - 1) * 3) / n;
    /* panourile de capăt / umplere de sine stătătoare au aceleași muchii ca variantele atașate (3, respectiv 1) */
    panouri.push({ nume: n > 1 ? `Front (${n} suprapuse)` : "Front / panou", l1: hF, l2: W, buc: n, mat: matFrontFel, ...(def.muchiiPanou ? { muchii: { ...def.muchiiPanou } } : {}) });
    /* frontul stă pe ușa electrocasnicului: doar mânerul (push-to-open = fără mâner, fără mecanism) */
    if (areFronturi && def.cuManer !== false && deschidere !== "push") adF("maner", n);
    adC("holzsurub_4x16", 4 * n);
    ore += 0.15 * n;
    usiReale = areFronturi ? n : 0;
    areSpate = false;
    P = 0;

  } else if (forma === "masa") {
    /* Birou / masă de lucru */
    panouri.push({ nume: "Blat birou", l1: W, l2: D, buc: 1, mat: "corp" });
    panouri.push({ nume: "Laterală (picior)", l1: H - G, l2: D, buc: 2, mat: "corp" });
    panouri.push({ nume: "Traversă spate", l1: W - 2 * G, l2: 300, buc: 1, mat: "corp" });
    if (matCorp.fel === "pal") cant04 += (2 * (W + D) + 2 * (H - G) + (W - 2 * G)) / 1000;
    adImbinare(8);
    adC("diblu_lemn", 4);
    areSpate = false;
    if (W > 1600) avertizari.push("Blat mai lung de 1600 mm — recomandat picior/traversă suplimentară la mijloc.");

  } else if (forma === "colt") {
    /* Corp de colț în L */
    const B = W2 > 0 ? W2 : (def.dims.latime2 || D + 100);
    if (W <= D || B <= D) avertizari.push(`Corp de colț: ambele lățimi (${W} / ${B} mm) trebuie să fie mai mari decât adâncimea (${D} mm).`);
    panouri.push({ nume: "Laterală", l1: H, l2: D, buc: 2, mat: "corp" });
    /* brațul 1 are o singură laterală (celălalt capăt e planul spatelui de pe brațul 2): piesa 1 = W − G */
    panouri.push({ nume: "Fund (jos) — piesa 1", l1: W - G, l2: D, buc: 1, mat: "corp" });
    panouri.push({ nume: "Fund (jos) — piesa 2", l1: Math.max(B - D - G, 100), l2: D, buc: 1, mat: "corp" });
    panouri.push({ nume: "Capac (sus) — piesa 1", l1: W - G, l2: D, buc: 1, mat: "corp" });
    panouri.push({ nume: "Capac (sus) — piesa 2", l1: Math.max(B - D - G, 100), l2: D, buc: 1, mat: "corp" });
    if (P > 0) {
      panouri.push({ nume: "Poliță — piesa 1", l1: W - G, l2: Math.max(D - 30, 100), buc: P, mat: "corp" });
      panouri.push({ nume: "Poliță — piesa 2", l1: Math.max(B - D - G, 100), l2: Math.max(D - 30, 100), buc: P, mat: "corp" });
    }
    panouri.push({ nume: "Spate PFL — perete 1", l1: W - 4, l2: H - 4, buc: 1, mat: "pfl" });
    /* spatele de pe brațul 2 merge pe toată lungimea brațului: fundul și capacul acoperă pătratul din colț,
       deci carcasa trebuie închisă pe tot B (înainte se comanda cu o adâncime mai puțin și rămânea o gaură în colț) */
    panouri.push({ nume: "Spate PFL — perete 2", l1: Math.max(B - 4, 100), l2: H - 4, buc: 1, mat: "pfl" });
    if (areFronturi) {
      const f1 = Math.max(W - D - 4, 120), f2 = Math.max(B - D - 4, 120);
      panouri.push({ nume: "Front bifold — foaia 1", l1: H - 4, l2: f1, buc: 1, mat: matFrontFel });
      panouri.push({ nume: "Front bifold — foaia 2", l1: H - 4, l2: f2, buc: 1, mat: matFrontFel });
      usiReale = 2; // două foi de front (bifold)
      const n = nrBalamale(H - 4);
      adF(deschidere === "push" ? "balama_standard" : "balama_amortizare", n);
      adF("balama_unghi", n);
      if (deschidere === "push") { adF("push_opener", 1); ore += 0.1; }
      else adF("maner", 1);
      adC("holzsurub_4x16", 8 * n);
    }
    if (o.politaRotativa) { adF("polita_rotativa", 1); ore += 0.3; }
    if (matCorp.fel === "pal") cant04 += (2 * H + 2 * (W - G) + 2 * Math.max(B - D - G, 100) + P * (W - G + Math.max(B - D - G, 100))) / 1000;
    adImbinare(12);
    adC("diblu_lemn", 6);
    adC("holzsurub_3x16", Math.ceil(2 * (W + B + 2 * H) / 150));
    /* Un corp de colț în L are trei lungimi diferite: placa de blat merge pe W + B − D (colțul se taie o dată),
       linia frontală (plinta) e (W − D) + (B − D), iar contrablatul urmează cei doi pereți întregi (W + B). */
    mlBlat = Math.max(0, (W + B - D) / 1000);
    mlFata = Math.max(0, (W + B - 2 * D) / 1000);
    mlContrablat = Math.max(0, (W + B) / 1000);

  } else if (forma === "clapeta") {
    /* Suspendat cu front orizontal pe pistoane */
    panouri.push({ nume: "Laterală", l1: H, l2: D, buc: 2, mat: "corp" });
    panouri.push({ nume: "Fund (jos)", l1: W - 2 * G, l2: D, buc: 1, mat: "corp" });
    panouri.push({ nume: "Capac (sus)", l1: W - 2 * G, l2: D, buc: 1, mat: "corp" });
    if (P > 0) panouri.push({ nume: "Poliță", l1: W - 2 * G, l2: Math.max(D - 30, 100), buc: P, mat: "corp" });
    panouri.push({ nume: "Spate PFL", l1: W - 4, l2: H - 4, buc: 1, mat: "pfl" });
    if (areFronturi) {
      panouri.push({ nume: "Front clapetă", l1: H - 4, l2: W - 4, buc: 1, mat: matFrontFel });
      usiReale = 1;
      adF(deschidere === "push" ? "balama_standard" : "balama_amortizare", 2);
      adF("pistoane_clapeta", 1);
      if (deschidere === "push") { adF("push_opener", 1); ore += 0.1; }
      else adF("maner", 1);
      adC("holzsurub_4x16", 12);
    }
    if (matCorp.fel === "pal") cant04 += (2 * H + 2 * (W - 2 * G) + P * (W - 2 * G)) / 1000;
    adImbinare(8);
    adC("diblu_lemn", 4);
    adC("holzsurub_3x16", Math.ceil(2 * (W + H) / 150));
    if (H > 500) avertizari.push("Clapetă mai înaltă de 500 mm — folosiți pistoane mai puternice sau sistem cu braț.");

  } else {
    /* ---------------- standard + jolly ---------------- */
    /* compartimente: peste lățimea maximă (implicit 900 mm) corpul primește despărțitoare verticale; polițele, bara și
       sertarele se calculează pe compartiment (regula atelierului: peste 900 e nevoie de perete median de susținere) */
    /* compartimentăm doar când e ceva de susținut (polițe, bară, sertare) și nu există nișă; lățimea comparată e cea interioară,
       plafonată la 10 compartimente; un maxim sub 200 mm e tratat ca dezactivat */
    const maxComp = num(set.compartimentMax, 900);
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
    panouri.push({ nume: "Laterală", l1: H, l2: D, buc: 2, mat: "corp" });
    panouri.push({ nume: "Fund (jos)", l1: W - 2 * G, l2: D, buc: 1, mat: "corp" });
    /* corpurile de bucătărie de sub blat au două traverse în loc de capac plin (practica atelierului), dacă e activată setarea;
       doar traversa din față are muchia vizibilă (canturită) */
    const traverse = (forma === "standard" || forma === "jolly") && o.subBlat && set.traverseSubBlat !== false;
    if (traverse) {
      panouri.push({ nume: "Traversă sus față", l1: W - 2 * G, l2: 100, buc: 1, mat: "corp" });
      panouri.push({ nume: "Traversă sus spate", l1: W - 2 * G, l2: 100, buc: 1, mat: "corp", muchii: { l1: "", l2: "", w1: "", w2: "" } });
    } else panouri.push({ nume: "Capac (sus)", l1: W - 2 * G, l2: D, buc: 1, mat: "corp" });
    if (P > 0) panouri.push({ nume: nc > 1 ? `Poliță (${P} pe compartiment)` : "Poliță", l1: wInt, l2: Math.max(D - 30, 100), buc: P * nc, mat: "corp" });
    /* spatele văzut din PAL se taie cu fibra pe verticală (ca laterale și uși): l1 = înălțimea */
    /* spatele văzut se vede din lateral pe tot conturul: cant 0,4 pe toate cele 4 muchii (confirmat de atelier) */
    if (o.spateVazut) panouri.push({ nume: "Spate PAL (văzut)", l1: H - 4, l2: W - 4, buc: 1, mat: "corp", muchii: { l1: "0.4", l2: "0.4", w1: "0.4", w2: "0.4" } });
    else panouri.push({ nume: "Spate PFL", l1: W - 4, l2: H - 4, buc: 1, mat: "pfl" });

    /* zona cu fronturi: toată înălțimea, sau doar partea de jos (inaltimeUsi), minus nișa deschisă pentru electrocasnic (nisa) */
    const inaltimeUsiCorp = num(corp.inaltimeUsi, 0);
    const zonaMax = (inaltimeUsiCorp > 0 ? Math.min(inaltimeUsiCorp, H) : H) - o.nisa;
    if (o.nisa > 0 && zonaMax < 0) avertizari.push(`Nișa (${o.nisa} mm) depășește înălțimea corpului.`);
    if (o.nisa > 0 && forma === "standard") {
      /* electrocasnicul stă pe un panou fix (nu pe polițe cu pini); la coloană nișa e închisă și deasupra —
         dacă nișa pornește de la fund (frigider, def.nisaJos), doar panoul de deasupra */
      const nrFixe = (H > 1500 && !def.nisaJos) ? 2 : 1;
      panouri.push({ nume: "Poliță fixă nișă", l1: W - 2 * G, l2: D, buc: nrFixe, mat: "corp" });
      adImbinare(4 * nrFixe);
      ore += 0.2 * nrFixe;
      if (matCorp.fel === "pal") cant04 += nrFixe * Math.max(0, W - 2 * G) / 1000;
    }
    const areUsi = U > 0 && areFronturi;
    if (o.usiStivuite && deschidere === "glisante") avertizari.push("Uși suprapuse cu sistem glisant nu există — s-au calculat cu balamale.");
    const deschidereUsi = deschidereEfectiva;
    /* ÄDOOR EASY (regula atelierului, provizorie): șinele stau în interiorul carcasei — ușile sunt cu două grosimi mai scunde
       decât zona de uși (H − 36), se suprapun cu o grosime (18 mm) și medianele pierd 50 mm în adâncime ca să nu lovească ușile.
       Fără articolele ÄDOOR în catalog (catalog vechi) ușile rămân dimensionate ca cele batante, cu setul glisant generic. */
    const areAdoor = deschidereUsi === "glisante" && !o.usiStivuite
      && ["adoor_role", "adoor_sina_sus", "adoor_sina_jos"].every(id => (cat.feronerie || []).some(f => f && f.id === id && f.activ !== false));
    const REDUCERE_MEDIAN_ADOOR = 50;
    if (areUsi && nc > 1 && deschidereUsi !== "glisante" && U % nc !== 0) avertizari.push(`${U} uși pe ${nc} compartimente — ușile batante nu se aliniază cu despărțitoarele; folosiți un multiplu de ${nc}.`);

    if (forma === "jolly") {
      /* un singur front pe toată înălțimea */
      if (areFronturi) {
        panouri.push({ nume: o.flacon ? "Front coș extractibil" : "Front jolly", l1: H - 4, l2: W - 4, buc: 1, mat: matFrontFel });
        if (o.flacon) {
          adF("flacon_jolly", 1);
          adC("holzsurub_4x16", 8);
          ore += 0.3;
        } else {
          balamaleUsa(1, H - 4);
          if (deschidere !== "push") adF("maner", 1);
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
        /* sertarul de sub uși are înălțimea obișnuită a atelierului (setari.inaltimeSertarCuUsi, 200 mm; 180 la un catalog vechi) */
        inaltimeSertar = zonaFixa > 0 ? Math.min(zonaFixa, zonaMax) / maxS : Math.max(60, num(set.inaltimeSertarCuUsi, 180));
        inaltimeZonaUsi = zonaMax - maxS * inaltimeSertar;
      }
      else if (S > 0 && P > 0 && !areFronturi) { inaltimeSertar = 200; inaltimeZonaUsi = 0; } // sertare interioare + polițe într-un modul deschis (dressing): sertarele NU umplu tot modulul
      else if (S > 0) { inaltimeSertar = zonaMax / maxS; inaltimeZonaUsi = 0; }             // corp integral cu sertare (comodă): sertarele împart înălțimea

      /* despărțitoarele: pe toată înălțimea, sau doar sub un rând de sertare pe toată lățimea (coloane === 1 cu nc > 1) */
      if (nc > 1) {
        const hMedian = (S > 0 && coloane === 1) ? (H - 2 * G - maxS * inaltimeSertar) : (H - 2 * G);
        if (hMedian >= 150) {
          panouri.push({ nume: "Despărțitor vertical (median)", l1: hMedian, l2: areAdoor ? Math.max(D - REDUCERE_MEDIAN_ADOOR, 100) : D, buc: nc - 1, mat: "corp" });
          adImbinare(4 * (nc - 1));
          ore += 0.4 * (nc - 1);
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
          panouri.push({ nume: o.usiStivuite && U > 1 ? `Ușă (${U} suprapuse)` : "Ușă", l1: hUsa, l2: wUsa, buc: U, mat: matFrontFel });
          if (deschidereUsi === "glisante") {
            /* ÄDOOR EASY (sistemul atelierului): pe fiecare ușă un set de role și o amortizare Premium, câte 2 profile mâner U-18
               (bare de 2,7 m, pe ambele laterale ale ușii), iar șinele dublă sus și jos pe lățimea corpului.
               Fără articolele ÄDOOR în catalog (catalog vechi) rămâne setul glisant generic. */
            const are = id => (cat.feronerie || []).some(f => f && f.id === id && f.activ !== false);
            if (areAdoor) {
              /* profilul mâner U-18 îmbracă ambele laterale ale ușii: cant doar sus și jos; fără profil în catalog ușa se cantuiește pe 4 laturi */
              const cuProfil = are("adoor_profil_maner");
              if (cuProfil) panouri[panouri.length - 1].muchii = { l1: "", l2: "", w1: "2", w2: "2" };
              else avertizari.push("Profilul mâner ÄDOOR EASY U-18 lipsește din catalog — ușile s-au canturit pe 4 laturi, fără profil.");
              /* role, amortizare și 2 profile se montează pe fiecare ușă */
              ore += 0.35 * U;
              adF("adoor_role", U);
              const cuAmortizare = are("adoor_amortizor");
              if (cuAmortizare) adF("adoor_amortizor", U);
              adF("adoor_sina_sus", round2(W / 1000));
              adF("adoor_sina_jos", round2(W / 1000));
              if (cuProfil) adF("adoor_profil_maner", 2 * U);
              if (hUsa > 2700) avertizari.push(`Uși glisante de ${Math.round(hUsa)} mm — profilul mâner ÄDOOR EASY U-18 are bare de 2700 mm.`);
              const latMin = cuAmortizare ? 650 : 500;
              if (wUsa < latMin) avertizari.push(`Uși glisante de ${Math.round(wUsa)} mm — ÄDOOR EASY cere minim ${latMin} mm pe ușă${cuAmortizare ? " cu amortizare dublă" : ""}.`);
            } else {
              adF("glisante_set", Math.max(1, Math.ceil(U / 2)));
            }
            ore += 1.0;
          } else {
            balamaleUsa(U, hUsa);
            if (deschidereUsi !== "push") adF("maner", U);
          }
          if (wUsa < 200) avertizari.push(`Uși înguste (${Math.round(wUsa)} mm) — verificați numărul de uși.`);
          if (wUsa > 600 && deschidereUsi !== "glisante") avertizari.push(`Uși late de ${Math.round(wUsa)} mm — peste 600 mm brațul e mare, risc de lăsare în balamale.`);
          if (hUsa > 2350 && deschidereUsi !== "glisante") avertizari.push("Fronturi peste 2350 mm — necesită 5 balamale și PAL perfect drept.");
          if (o.sticla) ore += 0.2 * U;
        }
      }
      if (S > 0) {
        const hFront = inaltimeSertar - 4;
        /* cutia de sertar din PAL are 150 mm; sub ~165 mm pe sertar nu mai încape (tandembox-ul are cutii joase, ~100 mm) */
        const minSertar = o.tipSertar === "tandembox" ? 100 : 165;
        const incapSertare = inaltimeSertar >= 60 && maxS * inaltimeSertar <= zonaMax + 1;
        if (inaltimeSertar - (o.nisa > 0 ? G : 0) < minSertar) {
          avertizari.push(`Sertare prea joase (${Math.round(inaltimeSertar)} mm fiecare, minim ${minSertar} mm pentru ${o.tipSertar === "tandembox" ? "tandembox" : "cutie PAL de 150 mm"}) — reduceți numărul de sertare${!incapSertare ? "; sertarele NU au fost incluse în preț" : ""}.`);
        } else if (!incapSertare) {
          avertizari.push(`Cele ${S} sertare (${maxS} × ${Math.round(inaltimeSertar)} mm) nu încap în zona disponibilă (${Math.round(zonaMax)} mm) — sertarele NU au fost incluse în preț.`);
        }
        if (incapSertare) {
          if (inaltimeSertar > 450) avertizari.push(`Sertare foarte înalte (${Math.round(inaltimeSertar)} mm) — verificați dacă nu lipsesc polițe sau uși.`);
          /* fronturile de sertar sunt mereu din materialul fronturilor (nu sticlă) */
          panouri.push({ nume: coloane > 1 ? `Front sertar (${coloane} coloane)` : "Front sertar", l1: hFront, l2: wFrontSertar, buc: S, mat: "front" });
          sertarePeColoana.forEach(n => { if (n > 0) cutieSertar(n, wSertar, inaltimeSertar); });
          if (deschidereUsi === "push") adF("push_opener", S);
          else if (deschidereUsi !== "glisante") adF("maner", S);
          if (wFrontSertar > 1200) avertizari.push("Sertare mai late de 1200 mm — obligatoriu tandembox sau glisiere heavy-duty.");
          sertareReale = S;
        }
      }
    }

    if (corp.bara) { adF("bara_haine", nc); ore += 0.2 * nc; }

    if (matCorp.fel === "pal") {
      cant04 += 2 * H / 1000;
      cant04 += 2 * (W - 2 * G) / 1000;
      cant04 += P * nc * wInt / 1000;
      cant04 += (nc - 1) * (H - 2 * G) / 1000;
    }
    let confirmat = 8;
    if (H > 1500) confirmat += 4;
    adImbinare(confirmat);
    adC("diblu_lemn", 4);
    /* spatele PAL văzut (18 mm) nu se prinde cu holzșuruburi 3×16 ca PFL-ul: se îmbină ca restul carcasei */
    if (o.spateVazut) adImbinare(Math.max(4, Math.ceil(2 * (W + H) / 500)));
    else adC("holzsurub_3x16", Math.ceil(2 * (W + H) / 150));

    if (wInt > 900 && P > 0) avertizari.push(`Polițe late de ${Math.round(wInt)} mm — peste 900 mm se încovoaie; activați compartimentarea (Catalog → Parametri) sau adăugați rigidizare.`);
    mlBlat = W / 1000;
    mlContrablat = mlBlat;
  }

  /* --------------------- comune tuturor formelor --------------------- */
  const areCarcasa = !["panou", "masa", "front"].includes(forma);
  /* la colț fiecare nivel de poliță are 2 piese → 8 suporți; la corpurile compartimentate, 4 pe fiecare poliță */
  if (P > 0 && areCarcasa) adF("suport_polita", (forma === "colt" ? 8 : 4 * compartimente) * P);

  /* laturi văzute (panou de capăt din materialul fronturilor) și umpleri până la perete — practica atelierului: capăt = panou, nu cant gros */
  if (areCarcasa) {
    const inaltimePlinta = inaltimePlintaPentru(set, tipCameraCorp);
    const laFloor = !def.suspendat && o.soclu === "plinta";
    const hCapat = H + (laFloor ? inaltimePlinta : 0);
    /* panoul de capăt acoperă și grosimea frontului (D + 18 + 2 mm) — un capăt tăiat la adâncimea carcasei lasă frontul să iasă în afară */
    const adCapat = num(set.adaosPanouCapat, 20);
    for (const [latura, vazuta, umplere] of [["stânga", o.lateralaVazutaSt, o.umplereSt], ["dreapta", o.lateralaVazutaDr, o.umplereDr]]) {
      if (vazuta) {
        /* cant 2 mm pe 3 muchii vizibile: față + sus + jos (nu pe muchia lipită de perete) */
        panouri.push({ nume: `Panou de capăt ${latura}`, l1: hCapat, l2: D + adCapat, buc: 1, mat: "front", muchii: { l1: "2", l2: "", w1: "2", w2: "2" } });
        adC("holzsurub_4x16", 6);
        ore += 0.3;
        /* panoul de capăt coboară până la pardoseală (hCapat), deci plinta se oprește în el: fără retur de plintă */
        if (umplere > 0) avertizari.push(`Latura ${latura} e marcată văzută și are și umplere — de obicei e una sau alta (perete sau capăt liber).`);
      }
      if (umplere > 0) {
        /* umplerea are o singură muchie vizibilă (cea din față) */
        panouri.push({ nume: `Umplere ${latura} (${Math.round(umplere)} mm)`, l1: hCapat, l2: umplere, buc: 1, mat: "front", muchii: { l1: "2", l2: "", w1: "", w2: "" } });
        adC("holzsurub_4x16", 4);
        adC("diblu_lemn", 2);
        ore += 0.2;
        if (umplere > num(set.latimeMaxUmplere, 150)) avertizari.push(`Umplere ${latura} de ${Math.round(umplere)} mm — peste ${num(set.latimeMaxUmplere, 150)} mm e mai bine un corp mai lat sau un corp suplimentar.`);
      }
    }
  }

  /* prindere: suspendat / picioare / plintă */
  if (def.suspendat) {
    if (forma !== "panou") adF("agatator_suspendat", 1);
    if (W > 1000) avertizari.push("Corp suspendat lat — prindeți în minim 3 puncte pe perete.");
  } else if (areCarcasa && o.soclu !== "fara") {
    const nrPicioare = (W > 1000 || forma === "colt") ? 6 : 4;
    /* piciorul se alege după înălțimea plintei: varianta cu „lungime" = înălțimea (ex. 120 / 80) dacă există în catalog,
       altfel prețul de bază (fără avertizare când articolul nu are variante) */
    const hPlinta = Math.round(inaltimePlintaPentru(set, tipCameraCorp));
    adF("picior_reglabil", nrPicioare, hPlinta);
    /* suportul care prinde piciorul AXILO de corp și clipsul care prinde plinta de picior se vând separat la furnizor;
       se taxează doar dacă articolele există în catalog. Clipsurile merg pe picioarele din față (jumătate). */
    const areArticol = id => (cat.feronerie || []).some(f => f && f.id === id && f.activ !== false);
    if (areArticol("suport_picior")) adF("suport_picior", nrPicioare);
    if (o.soclu === "plinta" && areArticol("clips_plinta")) adF("clips_plinta", Math.ceil(nrPicioare / 2));
    if (o.soclu === "plinta") {
      if (tipCameraCorp !== "bucatarie" && set.plintaAlteCamere === "front") {
        /* în afara bucătăriei atelierul taie plinta din materialul fronturilor (PAL sau MDF, ca ușile):
           reper în lista de debitare (fibra pe lungime), plus câte un retur pe fiecare latură văzută */
        const fara = { l1: "", l2: "", w1: "", w2: "" };
        if (forma === "colt") {
          /* la corpul de colț linia frontală e în L: două bucăți de plintă, câte una pe braț */
          const bratB = W2 > 0 ? W2 : (def.dims.latime2 || D + 100);
          for (const [nume, l] of [["Plintă braț 1 (material front)", W - D], ["Plintă braț 2 (material front)", bratB - D]]) {
            if (l > 0) panouri.push({ nume, l1: Math.round(l), l2: hPlinta, buc: 1, mat: "front", muchii: { ...fara } });
          }
        } else {
          const lFata = Math.round(mlFata * 1000);
          if (lFata > 0) panouri.push({ nume: "Plintă (material front)", l1: lFata, l2: hPlinta, buc: 1, mat: "front", muchii: { ...fara } });
        }
      } else {
        /* bucătărie (sau catalog vechi): plinta PVC pe înălțime — plinta_pvc_<înălțime> dacă există, altfel plinta generică */
        const idPlinta = (cat.consumabile || []).some(c => c && c.id === `plinta_pvc_${hPlinta}` && c.activ !== false) ? `plinta_pvc_${hPlinta}` : "plinta_pvc";
        adC(idPlinta, round2(mlFata + mlPlintaExtra));
      }
    }
  }

  if (o.led) { adF("kit_led", 1); ore += 0.3; }

  /* blat + contrablat */
  let costBlat = 0, costContrablat = 0, blatItem = null;
  if (o.subBlat && mlBlat > 0) {
    const listaBlaturi = cat.blaturi || [];
    const blatGasit = listaBlaturi.find(b => b.id === corp.blatId);
    blatItem = blatGasit || primulActiv(listaBlaturi);
    if (!blatItem) avertizari.push(`Nu există blaturi în catalog — blatul (${round2(mlBlat)} ml) NU a fost inclus în preț.`);
    else if (!blatGasit) avertizari.push(`Blatul „${corp.blatId || "(nesetat)"}" nu există în catalog — s-a calculat cu „${blatItem.nume}".`);
    if (blatItem) {
      foloseste(blatItem);
      if (!pretValid(blatItem.pretMl)) avertizari.push(`Blatul „${blatItem.nume}" nu are preț valid în catalog.`);
      costBlat = mlBlat * pretRon(blatItem.pretMl, blatItem, set);
      if (o.contrablat) {
        if (!pretValid(blatItem.pretContrablatMl)) avertizari.push(`Blatul „${blatItem.nume}" nu are preț valid pentru contrablat în catalog — contrablatul s-a calculat cu 0.`);
        costContrablat = (mlContrablat > 0 ? mlContrablat : mlBlat) * pretRon(blatItem.pretContrablatMl, blatItem, set);
        /* un contrablat (fâșie) mai scump pe ml decât blatul întreg e aproape sigur o valoare greșită în catalog */
        if (num(blatItem.pretContrablatMl, 0) > num(blatItem.pretMl, 0) && num(blatItem.pretMl, 0) > 0) {
          avertizari.push(`Blatul „${blatItem.nume}": contrablatul e mai scump pe ml decât blatul — verificați prețul din catalog.`);
        }
      }
      ore += 0.3;
    }
  }
  /* decupajele (chiuvetă / plită / sifon) se taxează și fără blat în ofertă — ex. masca de lavoar are decupaj de sifon în fund;
     doar la tipurile care oferă opțiunea (o valoare rămasă ascunsă într-un corp vechi nu se taxează) */
  if (o.decupaje > 0 && (def.optiuni || []).includes("decupaje")) adC("decupaj_blat", o.decupaje);

  /* ------------------------------ muchii canturite pe fiecare reper ------------------------------
     muchii = { l1, l2, w1, w2 } cu "0.4" | "2" | "" (l = muchiile lungi, w = cele scurte); le folosesc lista de debitare, etichetele și CSV-ul.
     Reperele care nu au muchii setate explicit le primesc după rol (aceeași logică cu totalurile cant04 / cant2). */
  const fataPal = matFront.fel === "pal", corpPal = matCorp.fel === "pal";
  for (const p of panouri) {
    if (p.muchii) {
      /* muchiile explicite se anulează dacă materialul nu primește cant ABS (front sau carcasă din MDF vopsit) */
      if ((p.mat === "front" && !fataPal) || (p.mat === "corp" && !corpPal)) p.muchii = { l1: "", l2: "", w1: "", w2: "" };
      continue;
    }
    const nimic = { l1: "", l2: "", w1: "", w2: "" };
    if (p.mat === "pfl" || p.mat === "sticla") p.muchii = nimic;
    else if (p.mat === "front") p.muchii = fataPal ? { l1: "2", l2: "2", w1: "2", w2: "2" } : nimic;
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
  panouri.forEach(p => { if (p.l1 > 0 && p.l2 > 0) arii[p.mat] += (p.l1 * p.l2 * p.buc) / 1e6; });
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
  ore += 0.15 * P * compartimente;
  /* manoperă pe ușă doar pentru ușile puse efectiv la forma standard/jolly; la colț/clapetă e în oreBaza, la „front" mai sus */
  if (deschidereEfectiva !== "glisante" && !["front", "colt", "clapeta"].includes(forma)) ore += 0.35 * usiReale;
  ore += (o.tipSertar === "tandembox" ? 0.45 : 0.6) * (areCarcasa ? sertareReale : 0);
  if (H > 1800 && areCarcasa) ore += 0.3;

  /* ------------------------------ costuri ------------------------------ */
  /* spatele: primul PFL/HDF activ din catalog (registry-ul și configuratorul arată doar articolele active) */
  const pfl = primulActiv(cat.pfl);
  if (arii.pfl > 0) foloseste(pfl);
  const pretM2Pfl = pfl ? pretRon(pfl.pretPlaca, pfl, set) / (dimPlaca(pfl.latime, 2850) * dimPlaca(pfl.inaltime, 2070) / 1e6) : 0;
  if (!(Number.isFinite(pretM2Pfl) && pretM2Pfl > 0) && arii.pfl > 0) avertizari.push("PFL/HDF-ul de spate nu are preț valid în catalog.");
  const pierderiPal = num(set.pierderiPal, 0.1397);
  const costPalCorp = arii.corp * matCorp.pretM2 * (matCorp.fel === "pal" ? 1 + pierderiPal : 1);
  const costPalFront = arii.front * matFront.pretM2 * (matFront.fel === "pal" ? 1 + pierderiPal : 1);
  const costPfl = arii.pfl * pretM2Pfl * (1 + pierderiPal);
  /* sticlă: preț per m² din parametri; 0 / lipsă → 482.92 (ca înainte), cu avertizare dacă chiar se folosește sticlă */
  const pretSticlaSetat = num(set.pretFrontSticla, 482.92);
  const pretSticla = pretSticlaSetat > 0 ? pretSticlaSetat : 482.92;
  if (arii.sticla > 0 && !(pretSticlaSetat > 0)) avertizari.push("Prețul fronturilor de sticlă (Catalog → Parametri) lipsește — s-a folosit 482.92 RON/m².");
  const costSticla = arii.sticla * pretSticla;

  const pretCant = id => {
    const c = cat.cant.find(x => x.id === id);
    if (!c) { avertizari.push(`Cantul „${id}" lipsește din catalog — s-a calculat cu 0 lei.`); return 0; }
    foloseste(c);
    if (c.activ === false) avertizari.push(`Cantul „${c.nume}" este marcat inactiv în catalog, dar e necesar la calcul — verificați catalogul.`);
    if (!pretValid(c.pretMl)) avertizari.push(`Cantul „${c.nume}" nu are preț valid în catalog.`);
    return pretRon(c.pretMl, c, set);
  };
  /* pierderile la cant (capete, reglaje) se aplică și în cost, la fel ca în necesarul de aprovizionare; prețul se caută doar dacă se folosește cantul */
  const pierderiCant = num(set.pierderiCant, 0.132);
  const costCant = ((cant04 > 0 ? cant04 * pretCant("cant_04") : 0) + (cant2 > 0 ? cant2 * pretCant("cant_2") : 0)) * (1 + pierderiCant);

  let costFeronerie = 0;
  const liniiFeronerie = [];
  for (const e of Object.values(fer)) {
    const art = cat.feronerie.find(f => f.id === e.id);
    if (!art) { avertizari.push(`Feroneria „${e.id}" lipsește din catalog — ${e.buc} buc NU au fost incluse în preț.`); continue; }
    const pf = pretFeronerie(art, e.lungime, set);
    if (!Number.isFinite(pf.pret)) { avertizari.push(`Feroneria „${art.nume}" nu are preț valid în catalog — ${e.buc} buc NU au fost incluse în preț.`); continue; }
    foloseste(art);
    if (pf.lipsaVarianta) avertizari.push(pf.variantaInvalida
      ? `„${art.nume}": prețul pentru lungimea ${e.lungime} mm nu este valid în catalog — s-a folosit prețul de bază.`
      : `„${art.nume}": nu există preț pentru lungimea ${e.lungime} mm în catalog — s-a folosit prețul de bază.`);
    const val = pf.pret * e.buc;
    costFeronerie += val;
    liniiFeronerie.push({
      id: art.id, lungime: e.lungime, nume: pf.varianta ? `${art.nume} — ${e.lungime} mm` : art.nume,
      cod: pf.cod, furnizor: art.furnizor || "", buc: e.buc, um: art.um, pret: pf.pret, val
    });
  }
  let costConsumabile = 0;
  const liniiConsumabile = [];
  for (const [id, buc] of Object.entries(cons)) {
    const art = cat.consumabile.find(c => c.id === id);
    if (!art) { avertizari.push(`Consumabilul „${id}" lipsește din catalog — cantitatea ${buc} NU a fost inclusă în preț.`); continue; }
    if (!pretValid(art.pret)) { avertizari.push(`Consumabilul „${art.nume}" nu are preț valid în catalog — cantitatea ${buc} NU a fost inclusă în preț.`); continue; }
    foloseste(art);
    const pret = pretRon(art.pret, art, set);
    const val = pret * buc;
    costConsumabile += val;
    liniiConsumabile.push({ id: art.id, nume: art.nume, cod: art.cod || "", furnizor: art.furnizor || "", buc, um: art.um, pret, val });
  }

  const costMateriale = costPalCorp + costPalFront + costPfl + costCant + costSticla + costBlat + costContrablat;
  const tarifBrut = tarifManopera(set);
  const manoperaOra = Number.isFinite(tarifBrut) ? tarifBrut : 0;
  if (!Number.isFinite(tarifBrut)) {
    avertizari.push(set.manoperaMoneda === "EUR" && num(set.manoperaOra, NaN) >= 0
      ? "Tariful de manoperă e în EUR, dar cursul EUR din catalog nu e valid — manopera s-a calculat cu 0."
      : "Tariful de manoperă nu este valid în catalog — manopera s-a calculat cu 0.");
  }

  /* ---- manoperă pe operații (alternativă la orele „pe corp"): minute pe reper debitat, pe ml de cant, pe reper găurit, pe element asamblat ---- */
  const op = (k, d) => Math.max(0, num(set[k], d));
  const nrRepere = panouri.reduce((s, p) => s + (p.l1 > 0 && p.l2 > 0 ? p.buc : 0), 0);
  const nrRepereCorp = panouri.reduce((s, p) => s + (p.mat === "corp" && p.l1 > 0 && p.l2 > 0 ? p.buc : 0), 0);
  /* despărțitoarele puse efectiv (un rând de sertare pe toată lățimea le poate elimina) */
  const nrMediane = panouri.filter(p => /^Despărțitor vertical/.test(p.nume)).reduce((s, p) => s + p.buc, 0);
  /* îmbinarea demontabilă cere o gaură de excentric și bolțul în plus față de confirmat, pe fiecare punct */
  const minuteDemontabil = imbinare === "demontabil" ? nrConectori * op("opDemontabilMin", 0.5) : 0;
  ore += minuteDemontabil / 60;
  const minuteOperatii =
    nrRepere * op("opDebitareMin", 2.5) +
    cant04 * op("opCant04MinMl", 1) + cant2 * op("opCant2MinMl", 1.5) +
    nrRepereCorp * op("opGaurireMin", 2) +
    ((areCarcasa || forma === "masa") ? op("opAsamblareMin", 45) : op("opPanouMin", 15)) +
    (forma === "panou" ? Math.max(0, Math.round(num(corp.polite, 0))) * op("opAgatatorMin", 4) : 0) +
    P * compartimente * op("opPolitaMin", 5) + usiReale * op("opUsaMin", 20) +
    sertareReale * (o.tipSertar === "tandembox" ? op("opSertarTandemboxMin", 18) : op("opSertarBileMin", 24)) +
    nrMediane * op("opMedianMin", 20) +
    (mlBlat > 0 && o.subBlat ? mlBlat * op("opBlatMinMl", 18) : 0) +
    (areCarcasa ? ((o.lateralaVazutaSt ? 1 : 0) + (o.lateralaVazutaDr ? 1 : 0) + (o.umplereSt > 0 ? 1 : 0) + (o.umplereDr > 0 ? 1 : 0)) * op("opCapatMin", 15) : 0) +
    (o.led ? op("opLedMin", 20) : 0) + (areCarcasa && corp.bara ? compartimente * op("opBaraMin", 8) : 0) +
    (deschidereEfectiva === "glisante" && usiReale > 0 ? op("opGlisanteMin", 60) : 0) +
    (o.nisa > 0 ? op("opNisaMin", 12) : 0) +
    (o.flacon ? op("opFlaconMin", 18) : 0) + (o.politaRotativa ? op("opCaruselMin", 18) : 0) +
    (o.sticla ? usiReale * op("opSticlaMin", 12) : 0) +
    minuteDemontabil;
  const oreOperatii = round2(minuteOperatii / 60);
  const oreCorp = ore;
  if ((set.manoperaMod || "corp") === "operatii") ore = oreOperatii;
  const costManopera = ore * manoperaOra;
  const total = costMateriale + costFeronerie + costConsumabile + costManopera;

  /* ---- preț de vânzare pe corp: adaos diferit pe materiale / feronerie / manoperă, rotunjit la lei (setari.rotunjire) ---- */
  const adaosBaza = num(set.adaos, 0);
  const aM = num(set.adaosMateriale, adaosBaza), aF = num(set.adaosFeronerie, adaosBaza), aMan = num(set.adaosManopera, adaosBaza);
  const vanzareBrut = costMateriale * (1 + aM) + (costFeronerie + costConsumabile) * (1 + aF) + costManopera * (1 + aMan);
  const vanzare = rotunjeste(vanzareBrut, set);

  /* articole în EUR folosite de acest corp fără curs valid → s-au calculat cu 0 */
  if (folositEur && !(num(set.cursEur, 0) > 0)) avertizari.push("Corpul folosește articole cu preț în EUR, dar cursul EUR (Catalog → Parametri) lipsește sau e invalid — acele articole s-au calculat cu 0 lei.");

  /* prețuri neactualizate: articolele folosite a căror dată de preț e mai veche decât setari.zileVechime (implicit 60 de zile) */
  const azi = optiuniCalcul.azi ? new Date(optiuniCalcul.azi) : new Date();
  const zileVechime = num(set.zileVechime, 60);
  const preturiVechi = [];
  for (const a of folosite) {
    const z = zileDeLa(a.actualizat, azi);
    if (z !== null && z > zileVechime) preturiVechi.push({ id: a.id, nume: a.nume, zile: z });
  }
  if (folositEur) {
    const z = zileDeLa(set.cursActualizat, azi);
    if (z !== null && z > zileVechime) preturiVechi.push({ id: "cursEur", nume: "Cursul EUR", zile: z });
  }
  if (preturiVechi.length) {
    const nume = preturiVechi.slice(0, 3).map(p => p.nume).join(", ") + (preturiVechi.length > 3 ? "…" : "");
    avertizari.push(`${preturiVechi.length} ${preturiVechi.length === 1 ? "preț neactualizat" : "prețuri neactualizate"} de peste ${zileVechime} de zile (${nume}) — verificați catalogul înainte de a trimite oferta.`);
  }

  return {
    panouri, arii, cant04, cant2, ore, oreCorp, oreOperatii, avertizari, forma, usiReale, sertareReale, compartimente, preturiVechi,
    liniiFeronerie, liniiConsumabile,
    tarifOra: manoperaOra, imbinare, nrConectori,
    matCorp, matFront, blatItem, mlBlat: o.subBlat ? mlBlat : 0, mlContrablat: o.subBlat ? (mlContrablat > 0 ? mlContrablat : mlBlat) : 0,
    suspendat: !!def.suspendat, superior: !!def.superior, W, H, D,
    optiuni: o, deschidere: deschidereEfectiva,
    costuri: {
      palCorp: costPalCorp, palFront: costPalFront, pfl: costPfl, cant: costCant,
      sticla: costSticla, blat: costBlat, contrablat: costContrablat,
      materiale: costMateriale, feronerie: costFeronerie, consumabile: costConsumabile,
      manopera: costManopera, total, vanzareBrut, vanzare
    }
  };
}

/* rotunjirea prețului de vânzare (setari.rotunjire: 0 = fără, 1 = la leu, 10 = la 10 lei) */
export function rotunjeste(valoare, set) {
  const pas = Math.max(0, num(set && set.rotunjire, 1));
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
export const OPTIUNI_CAMERA_IMPLICITE = { cornisa: false, bandouLed: false, blatPlacaIntreaga: null, cornisaMembri: null, ledMembri: null };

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
  const set = cat.setari || {};
  const o = { ...OPTIUNI_CAMERA_IMPLICITE, ...((camera && camera.optiuni) || {}) };
  const linii = [], avertizari = [];
  let ore = 0;
  const folosite = new Set();
  let folositEur = false;
  const foloseste = art => { if (art && !art.lipsa) { folosite.add(art); if (art.moneda === "EUR") folositEur = true; } };
  const adauga = (l) => { l.val = round2(l.cant * l.pret); linii.push(l); };
  const optCamera = camera && camera.tip ? { ...optiuniCalcul, tipCamera: camera.tip } : optiuniCalcul;
  const rez = (corpuri || []).map(c => ({ c, r: calculeazaCorp(c, cat, optCamera), q: Math.max(1, Math.round(num(c.cantitate, 1))) }));

  /* ---- blat pe plăci întregi + îmbinări (doar la blaturile vândute pe placă — lungimePlaca > 0; quartz/HPL se taxează pe ml) ----
     Implicit, taxarea pe plăci întregi se aplică doar bucătăriilor; alte camere doar dacă e bifată explicit pe cameră. */
  const tipCam = (camera && camera.tip) || "";
  const placaIntreaga = (o.blatPlacaIntreaga === null || o.blatPlacaIntreaga === undefined)
    ? (tipCam === "bucatarie" && set.blatPePlacaIntreaga !== false)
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
  const artImbinare = (cat.consumabile || []).find(x => x.id === "imbinare_blat");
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
      adauga({ id: "rest_blat:" + b.item.id, nume: `Rest de blat „${b.item.nume}" (${placi} × ${L} m − ${round2(b.ml)} ml folosiți)`, eticheta: `Blat pe placă întreagă (${placi} × ${L} m)`, cant: rest, um: "ml", pret: pretRon(b.item.pretMl, b.item, set), fel: "materiale", furnizor: b.item.furnizor || "", cod: b.item.cod || "" });
    }
    if (imbinari > 0) {
      if (artImbinare && pretValid(artImbinare.pret)) { foloseste(artImbinare); adauga({ id: "imbinare_blat", nume: artImbinare.nume, eticheta: `Îmbinare blat (${imbinari})`, cant: imbinari, um: artImbinare.um || "buc", pret: pretRon(artImbinare.pret, artImbinare, set), fel: "consumabile", furnizor: artImbinare.furnizor || "", cod: artImbinare.cod || "" }); }
      else avertizari.push(`Blatul are ${imbinari} îmbinări, dar articolul „imbinare_blat" lipsește din catalog sau nu are preț — NU a fost inclus.`);
      ore += imbinari * Math.max(0, num(set.opImbinareMin, 30)) / 60;
    }
  }

  /* ---- corpurile superioare (suspendate de bucătărie / hotă): lungimea frontală + retururi pe laturile văzute ---- */
  const adCapat = num(set.adaosPanouCapat, 20);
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
      const matF = suspCornisa[0].r.matFront;
      foloseste(matF);
      const m2 = cornisaMl * 0.1;
      const pierderi = matF.fel === "pal" ? 1 + num(set.pierderiPal, 0.1397) : 1;
      adauga({ id: "cornisa", nume: `Cornișă / bandou 100 mm din „${matF.nume}" (${cornisaMl} ml)`, eticheta: `Cornișă decorativă (${cornisaMl} ml)`, cant: round2(m2), um: "m²", pret: round2(matF.pretM2 * pierderi), fel: "materiale", furnizor: matF.furnizor || "", cod: matF.cod || "", matId: matF.id, matFel: matF.fel, ml: cornisaMl });
      if (matF.fel === "pal") {
        const c2 = (cat.cant || []).find(x => x.id === "cant_2");
        if (c2) { foloseste(c2); adauga({ id: "cornisa_cant", nume: "Cant 2 mm pe cornișă (2 muchii)", eticheta: "", cant: round2(2 * cornisaMl * (1 + num(set.pierderiCant, 0.132))), mlBrut: round2(2 * cornisaMl), um: "ml", pret: pretRon(c2.pretMl, c2, set), fel: "materiale", furnizor: c2.furnizor || "", cod: c2.cod || "" }); }
      }
      ore += (cornisaMl * Math.max(0, num(set.opCornisaMinMl, 9)) + Math.max(0, num(set.opCornisaFixMin, 18))) / 60;
    }
  }

  /* ---- bandou LED continuu sub suspendate: bandă pe ml + un driver + un întrerupător pe cameră ---- */
  let ledMl = 0;
  if (o.bandouLed) {
    if (!suspLed.length) avertizari.push("Bandoul LED e bifat, dar camera nu are corpuri superioare (suspendate de bucătărie).");
    else {
      ledMl = round2(mlSuspendateFata);
      const art = id => (cat.feronerie || []).find(x => x.id === id);
      const banda = art("led_banda");
      if (banda && pretValid(banda.pret)) {
        foloseste(banda);
        adauga({ id: "led_banda", nume: banda.nume, eticheta: `Iluminare LED sub corpurile suspendate (${ledMl} ml)`, cant: ledMl, um: banda.um || "ml", pret: pretRon(banda.pret, banda, set), fel: "feronerie", furnizor: banda.furnizor || "", cod: banda.cod || "" });
        ore += (ledMl * Math.max(0, num(set.opLedMinMl, 12)) + Math.max(0, num(set.opLedFixMin, 30))) / 60;
      } else avertizari.push(`Bandoul LED: articolul „led_banda" lipsește din catalog sau nu are preț — NU a fost inclus.`);
      for (const id of ["led_driver", "led_intrerupator"]) {
        const a = art(id);
        if (a && pretValid(a.pret)) { foloseste(a); adauga({ id: a.id, nume: a.nume, eticheta: "", cant: 1, um: a.um || "buc", pret: pretRon(a.pret, a, set), fel: "feronerie", furnizor: a.furnizor || "", cod: a.cod || "" }); }
        else avertizari.push(`Bandoul LED: articolul „${id}" lipsește din catalog sau nu are preț — NU a fost inclus.`);
      }
      suspLed.forEach(({ c, r }) => { if (r.optiuni.led) avertizari.push(`„${c.nume}" are și kit LED propriu — cu bandoul LED al camerei riscați să plătiți iluminarea de două ori.`); });
    }
  }

  if (folositEur && !(num(set.cursEur, 0) > 0)) avertizari.push("Elementele camerei folosesc articole în EUR, dar cursul EUR lipsește sau e invalid — s-au calculat cu 0 lei.");
  const azi = optiuniCalcul.azi ? new Date(optiuniCalcul.azi) : new Date();
  const zileVechime = num(set.zileVechime, 60);
  const preturiVechi = [];
  for (const a of folosite) { const z = zileDeLa(a.actualizat, azi); if (z !== null && z > zileVechime) preturiVechi.push({ id: a.id, nume: a.nume, zile: z }); }

  const cost = { materiale: 0, feronerie: 0, consumabile: 0, manopera: round2(ore * Math.max(0, num(tarifManopera(set), 0))), total: 0 };
  for (const l of linii) cost[l.fel] += l.val;
  cost.total = round2(cost.materiale + cost.feronerie + cost.consumabile + cost.manopera);
  const adaosBaza = num(set.adaos, 0);
  cost.vanzareBrut = cost.materiale * (1 + num(set.adaosMateriale, adaosBaza)) + (cost.feronerie + cost.consumabile) * (1 + num(set.adaosFeronerie, adaosBaza)) + cost.manopera * (1 + num(set.adaosManopera, adaosBaza));
  cost.vanzare = rotunjeste(cost.vanzareBrut, set);
  return { linii, cost, ore, avertizari, blat, cornisaMl, ledMl, optiuni: o, preturiVechi };
}

/* ============================ TOTALURI OFERTĂ ============================
   oferta = { corpuri: [...], camere: [{id, tip, nume, optiuni}], extra: [{cant, pret}], ajustari: {...} }
   Lanț: cost (corpuri + camere + extra) → preț de vânzare pe linie (adaos pe materiale / feronerie / manoperă, rotunjit)
         → produse → −discount → +montaj (din produse după discount) + transport → net → +TVA.
   optiuniCalcul.placiNesting = { [materialId]: { nrPlaci } } (din lista de debitare) — cu setari.taxarePlaci = "placiIntregi"
   diferența dintre plăcile întregi și materialul cu pierderi procentuale se adaugă ca linie separată. */
export function totaluriOferta(oferta, cat, optiuniCalcul = {}) {
  const set = cat.setari || {};
  const optTotaluri = optiuniPeCamera(oferta, optiuniCalcul);
  const aj = oferta.ajustari || {};
  let mat = 0, fer = 0, man = 0, ore = 0, produse = 0;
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
    ore += r.ore * q;
    produse += r.costuri.vanzare * q;
    peCamere[c.cameraId] = (peCamere[c.cameraId] || 0) + r.costuri.total * q;
    /* pe id-ul efectiv folosit (inclusiv materialul de rezervă când id-ul lipsește) — același sub care le grupează lista de debitare */
    costPeMaterial[r.matCorp.id] = (costPeMaterial[r.matCorp.id] || 0) + r.costuri.palCorp * q;
    costPeMaterial[r.matFront.id] = (costPeMaterial[r.matFront.id] || 0) + r.costuri.palFront * q;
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
    ore += rc.ore;
    produse += rc.cost.vanzare;
    peCamere[cam.id] = (peCamere[cam.id] || 0) + rc.cost.total;
    /* materialul cornișei e deja debitat din plăci → intră în costul pe material, ca să nu fie taxat de două ori */
    const cornisa = rc.linii.find(l => l.id === "cornisa");
    if (cornisa && cornisa.matId) costPeMaterial[cornisa.matId] = (costPeMaterial[cornisa.matId] || 0) + cornisa.val;
  });
  /* taxarea pe plăci întregi: diferența față de materialul cu pierderi procentuale (doar în plus) */
  const adaosBaza = num(set.adaos, 0);
  const aM = num(set.adaosMateriale, adaosBaza), aF = num(set.adaosFeronerie, adaosBaza), aMan = num(set.adaosManopera, adaosBaza);
  let ajustarePlaci = 0;
  const detaliiPlaci = [];
  if ((set.taxarePlaci || "procent") === "placiIntregi" && optiuniCalcul.placiNesting) {
    for (const [id, info] of Object.entries(optiuniCalcul.placiNesting)) {
      const nrPlaci = num(info && info.nrPlaci, 0);
      if (!(nrPlaci > 0)) continue;
      const art = cat.pal.find(p => p.id === id) || (cat.pfl || []).find(p => p.id === id);
      if (!art) continue;
      const costPlaci = nrPlaci * pretRon(art.pretPlaca, art, set);
      const dif = costPlaci - num(costPeMaterial[id], 0);
      if (dif > 0.005) { ajustarePlaci += dif; detaliiPlaci.push({ id, nume: art.nume, nrPlaci, costPlaci: round2(costPlaci), costProcent: round2(num(costPeMaterial[id], 0)), diferenta: round2(dif) }); }
    }
    mat += ajustarePlaci;
  }
  /* prețul de vânzare al diferenței de plăci întregi — apare ca poziție separată pe ofertă */
  const ajustarePlaciVanzare = ajustarePlaci > 0 ? rotunjeste(ajustarePlaci * (1 + aM), set) : 0;
  produse += ajustarePlaciVanzare;
  const extraCost = (oferta.extra || []).reduce((s, x) => s + num(x.cant, 0) * num(x.pret, 0), 0);
  /* la extra se rotunjește VALOAREA liniei (nu prețul unitar): altfel un articol de 2 lei ar ajunge la 0 */
  const extraLinii = (oferta.extra || []).map(x => {
    const cant = num(x.cant, 0);
    const val = rotunjeste(num(x.pret, 0) * (1 + aM) * cant, set);
    return { ...x, val, pretUnit: cant > 0 ? round2(val / cant) : rotunjeste(num(x.pret, 0) * (1 + aM), set) };
  });
  produse += extraLinii.reduce((s, x) => s + x.val, 0);
  const cost = mat + fer + man + extraCost;
  const discount = rotunjeste(aj.discountTip === "procent" ? produse * num(aj.discountVal, 0) / 100 : num(aj.discountVal, 0), set);
  const dupaDiscount = Math.max(produse - discount, 0);
  const montaj = rotunjeste(aj.montajActiv ? dupaDiscount * num(aj.montajProcent, 0) / 100 : 0, set);
  const transport = num(aj.transport, 0);
  const net = dupaDiscount + montaj + transport;
  /* TVA și totalul se rotunjesc la ban, ca sumele tipărite pe ofertă să se adune exact */
  const tva = Math.round(net * num(set.tva, 0) * 100) / 100;
  const final = Math.round((net + tva) * 100) / 100;
  /* raportul preț / materiale — regula atelierului: prețul de vânzare ≈ 1,58–1,92 × costul materialelor */
  const raportMateriale = mat > 0 ? produse / mat : 0;
  /* ținta raportului depinde de fronturi: cu PAL prețul ≈ 1,92× materialele, cu MDF vopsit ≈ 1,58× (frontul scump „mănâncă" raportul);
     la o ofertă mixtă ținta se ponderează cu valoarea corpurilor cu front MDF */
  const tP = num(set.raportTintaPal, 1.92), tM = num(set.raportTintaMdf, 1.58);
  const tintaPal = tP > 0 ? tP : 1.92, tintaMdf = tM > 0 ? tM : 1.58;
  const vanzareCorpuri = rezultate.reduce((s, x) => s + x.r.costuri.vanzare * x.q, 0);
  /* un modul deschis sau cu sticlă moștenește id-ul de front al ofertei fără să-l folosească: nu contează ca MDF */
  const areFrontMdf = r => r.matFront && r.matFront.fel !== "pal" && num(r.arii && r.arii.front, 0) > 0;
  const vanzareMdf = rezultate.reduce((s, x) => s + (areFrontMdf(x.r) ? x.r.costuri.vanzare * x.q : 0), 0);
  const parteMdf = vanzareCorpuri > 0 ? vanzareMdf / vanzareCorpuri : 0;
  const raportTinta = round2(tintaPal + (tintaMdf - tintaPal) * parteMdf);
  /* plasă de siguranță pentru ajustări: discount / montaj / transport nu au voie să ducă oferta sub costul real */
  const avertizariOferta = [];
  if (cost > 0 && net < cost) avertizariOferta.push(`Prețul net (${round2(net)} lei) e sub costul de producție (${round2(cost)} lei) — oferta ar fi pe pierdere.`);
  else if (cost > 0 && net < cost * 1.15) avertizariOferta.push(`Prețul net (${round2(net)} lei) acoperă costul (${round2(cost)} lei) cu mai puțin de 15 % — verificați discountul.`);
  if (num(aj.discountVal, 0) < 0) avertizariOferta.push("Discountul e negativ — se ignoră (folosiți adaosul din catalog dacă vreți un preț mai mare).");
  /* termen estimat: aprovizionare + ore atelier / capacitate zilnică, în zile lucrătoare (fără sărbătorile legale) */
  const oreZi = Math.max(1, num(set.oreAtelierPeZi, 16));
  const oreRotunjite = round2(ore);
  const zileLucru = Math.max(Math.ceil(num(set.zileLucruMin, 3)), Math.ceil(oreRotunjite / oreZi - 1e-9));
  const zileAprov = Math.max(0, Math.ceil(num(set.zileAprovizionare, 7)));
  /* `azi` vine din afară (server, teste, planner): dacă nu e o dată reală, folosim ziua de azi — niciodată NaN */
  const aziCerut = optiuniCalcul.azi ? new Date(optiuniCalcul.azi) : new Date();
  const azi = Number.isFinite(aziCerut.getTime()) ? aziCerut : new Date();
  const anul = azi.getFullYear();
  const zileLibere = Array.isArray(set.zileLibere) && set.zileLibere.length ? set.zileLibere : [...sarbatoriRO(anul), ...sarbatoriRO(anul + 1)];
  const livrare = { ore: oreRotunjite, oreZi, zileLucru, zileAprovizionare: zileAprov, zileTotal: zileLucru + zileAprov, data: adaugaZileLucratoare(azi, zileLucru + zileAprov, zileLibere) };
  return {
    mat, fer, man, extra: extraCost, extraLinii, cost, produse, discount, dupaDiscount, montaj, transport, net, tva, final,
    adaosuri: { materiale: aM, feronerie: aF, manopera: aMan }, ajustarePlaci, ajustarePlaciVanzare, detaliiPlaci, avertizari: avertizariOferta,
    peCamere, rezultate, camereCalc, raportMateriale, raportTinta, parteMdf: round2(parteMdf), ore: round2(ore), livrare, preturiVechi: [...preturiVechi.values()]
  };
}

/* ============================ NECESAR APROVIZIONARE ============================
   Agregă pe toată oferta: plăci pe decor (cu plăci întregi de comandat), MDF la vopsitorie, sticlă, cant, blaturi (ml + plăci),
   feronerie și consumabile grupate pe furnizor (cu coduri de articol), inclusiv elementele de cameră. Fără HTML — app.js randează. */
export function necesarAprovizionare(oferta, cat, optiuniCalcul = {}) {
  const set = cat.setari || {};
  /* aceleași plăci de blat ca la preț: numărate pe ofertă, nu pe cameră */
  const optNecesar = cuPoolBlat(oferta, cat, optiuniCalcul);
  const optNecesarCorp = optiuniPeCamera(oferta, optiuniCalcul);
  const placi = {};       // idMaterial -> {id, nume, cod, furnizor, arie, ariePlaca}
  const mdfM2 = {};       // idMdf -> {id, nume, furnizor, arie}
  let pflArie = 0, sticlaArie = 0, cant04 = 0, cant2 = 0;
  const ferTotal = {}, consTotal = {};
  const blaturiMl = {};   // idBlat -> {id, nume, cod, furnizor, ml, contrablatMl, placi, imbinari}
  const avertizari = [];

  /* agregare pe identitate (id + lungime), nu pe denumire — două articole cu același nume rămân linii separate */
  const agrega = (dest, l, q = 1) => {
    const k = `${l.id}@${l.lungime || ""}`;
    if (!dest[k]) dest[k] = { id: l.id, lungime: l.lungime || null, nume: l.nume, cod: l.cod || "", furnizor: l.furnizor || "", buc: 0, um: l.um, pret: l.pret };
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
    r.avertizari.forEach(a => avertizari.push(`${etichetaCorp}: ${a}`));
    const aduna = (mat, arie) => adunaMaterial(mat, arie, q);
    aduna(r.matCorp, r.arii.corp);
    aduna(r.matFront, r.arii.front);
    pflArie += r.arii.pfl * q;
    sticlaArie += r.arii.sticla * q;
    cant04 += r.cant04 * q;
    cant2 += r.cant2 * q;
    r.liniiFeronerie.forEach(l => agrega(ferTotal, l, q));
    r.liniiConsumabile.forEach(l => agrega(consTotal, l, q));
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
    rc.avertizari.forEach(a => avertizari.push(`${etichetaCamera}: ${a}`));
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
  const pierderiPal = num(set.pierderiPal, 0.1397);
  const fCant = 1 + num(set.pierderiCant, 0.132);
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
  return {
    placi: listaPlaci,
    mdf: Object.values(mdfM2),
    sticlaArie,
    cant: { cant04, cant2, comanda04: Math.ceil(cant04 * fCant), comanda2: Math.ceil(cant2 * fCant), factor: fCant, articole: { cant_04: articolCant("cant_04"), cant_2: articolCant("cant_2") } },
    blaturi: Object.values(blaturiMl),
    feronerie: peFurnizor(ferTotal),
    consumabile: peFurnizor(consTotal),
    extra: peFurnizor(extraTotal),
    camere,
    pierderiPal, avertizari
  };
}
