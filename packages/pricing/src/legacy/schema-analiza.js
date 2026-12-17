/* =====================================================================
   schema-analiza.js — schema și promptul pentru analiza schițelor cu AI.
   Tipurile de corpuri, camerele și opțiunile vin din tipuri-corpuri.js, deci modelul cere exact
   ce știe aplicația să calculeze. Fără DOM: importabil și de server.js și de teste.
   ===================================================================== */
import { CAMERE_TIPURI, OPTIUNI_DESCHIDERE, OPTIUNI_SERTAR, OPTIUNI_SOCLU, TIPURI_CORPURI } from "./tipuri-corpuri.js";

export const TIPURI_VIZIBILE = Object.entries(TIPURI_CORPURI).filter(([, d]) => !d.ascuns);
export const ID_TIPURI = TIPURI_VIZIBILE.map(([id]) => id);
export const ID_CAMERE = [...CAMERE_TIPURI.map(c => c.tip), "general"];

export function listaTipuriText() {
  return TIPURI_VIZIBILE.map(([id, d]) => {
    const camera = d.camera === "*" ? "orice cameră" : (d.camera || "general");
    const imp = d.implicite || {};
    const detalii = [
      `implicit ${d.dims.latime}×${d.dims.inaltime}×${d.dims.adancime} mm`,
      imp.usi ? `${imp.usi} uși` : null,
      imp.sertare ? `${imp.sertare} sertare` : null,
      imp.polite ? `${imp.polite} polițe` : null,
      imp.subBlat ? "sub blat" : null,
      imp.nisa ? `nișă ${imp.nisa} mm` : null,
      d.suspendat ? "se prinde pe perete" : null
    ].filter(Boolean).join(", ");
    return `- ${id} [${camera}] ${d.nume}: ${d.descriere || d.nume}. ${detalii}`;
  }).join("\n");
}

/* Construiește schema în forma cerută de furnizor: „json" (Anthropic, tipuri mici + additionalProperties)
   sau „gemini" (subset OpenAPI, tipuri majuscule, fără additionalProperties). */
export function construiesteSchema(dialect) {
  const G = dialect === "gemini";
  const T = t => (G ? t.toUpperCase() : t);
  const obj = (properties, required) => G
    ? { type: "OBJECT", properties, required }
    : { type: "object", properties, required, additionalProperties: false };
  const arr = items => ({ type: T("array"), items });
  const str = (description, enumVal) => {
    const s = { type: T("string") };
    if (enumVal) s.enum = enumVal;
    if (description && !G) s.description = description;
    return s;
  };
  const int = description => (G ? { type: "INTEGER" } : { type: "integer", description });
  const bool = description => (G ? { type: "BOOLEAN" } : { type: "boolean", description });

  const optiuni = obj({
    deschidere: str("balamale | push | glisante | fara (front lipsă)", Object.keys(OPTIUNI_DESCHIDERE)),
    tip_sertar: str("bile | tandembox", Object.keys(OPTIUNI_SERTAR)),
    soclu: str("picioare | plinta | fara", Object.keys(OPTIUNI_SOCLU)),
    sub_blat: bool("corpul stă sub blat de bucătărie (blatul intră în ofertă)"),
    contrablat: bool("contrablat (spate de blat) pe perete"),
    decupaje: int("decupaje în blat/fund: chiuvetă, plită, sifon"),
    led: bool("kit LED în corp"),
    sticla: bool("fronturi din sticlă sau oglindă"),
    spate_vazut: bool("spatele se vede (PAL în loc de HDF)"),
    usi_stivuite: bool("uși suprapuse pe verticală (coloane)"),
    laterala_vazuta_st: bool("latura stângă e vizibilă (panou de capăt)"),
    laterala_vazuta_dr: bool("latura dreaptă e vizibilă (panou de capăt)")
  }, ["deschidere", "soclu", "sub_blat"]);

  const corp = obj({
    tip: str(`unul din id-urile de tip cunoscute de aplicație: ${ID_TIPURI.join(", ")}`, ID_TIPURI),
    nume: str("denumire scurtă, ex: Corp bază chiuvetă 800"),
    latime_mm: int("lățimea corpului"),
    latime2_mm: int("a doua lățime, doar la corpurile de colț (0 altfel)"),
    inaltime_mm: int("înălțimea corpului, fără blat"),
    adancime_mm: int("adâncimea corpului"),
    nr_polite: int("polițe reglabile pe compartiment"),
    nr_usi: int("uși (fronturi verticale)"),
    nr_sertare: int("sertare"),
    bara_haine: bool("bară de haine"),
    inaltime_usi_mm: int("înălțimea zonei cu fronturi, dacă doar o parte a corpului are uși (0 = tot corpul)"),
    nisa_mm: int("înălțimea nișei deschise pentru electrocasnic (cuptor, frigider); 0 dacă nu există"),
    cantitate: int("câte corpuri identice"),
    optiuni,
    material_hint: str("indiciu de material/decor din schiță, ex: stejar, alb mat, MDF vopsit"),
    incredere: str("cât de sigur e corpul: mare | medie | mica", ["mare", "medie", "mica"]),
    observatii: str("ce trebuie știut la producție")
  }, ["tip", "nume", "latime_mm", "inaltime_mm", "adancime_mm", "nr_polite", "nr_usi", "nr_sertare", "bara_haine", "cantitate", "optiuni", "incredere", "observatii"]);

  const perete = obj({
    eticheta: str("numele peretelui din schiță, ex: perete stânga, perete cu fereastra"),
    lungime_mm: int("lungimea peretelui, dacă se poate citi din schiță (0 dacă nu)"),
    corpuri: arr(corp)
  }, ["eticheta", "lungime_mm", "corpuri"]);

  const camera = obj({
    tip: str(`tipul camerei: ${ID_CAMERE.join(", ")}`, ID_CAMERE),
    nume: str("numele camerei, ex: Bucătărie"),
    pereti: arr(perete)
  }, ["tip", "nume", "pereti"]);

  const extra = obj({
    nume: str("element care nu e corp de mobilier: chiuvetă, plită, hotă, mașină de spălat vase, accesoriu"),
    cantitate: int("câte bucăți"),
    um: str("unitatea de măsură: buc, ml, m²")
  }, ["nume", "cantitate", "um"]);

  return obj({
    descriere_generala: str("descriere pe scurt a mobilierului din schiță"),
    camere: arr(camera),
    extra: arr(extra),
    ipoteze: arr(str("presupunere făcută unde schița nu e clară")),
    intrebari_client: arr(str("întrebare de clarificat cu clientul"))
  }, ["descriere_generala", "camere", "extra", "ipoteze", "intrebari_client"]);
}

export const SCHEMA_ANALIZA = construiesteSchema("json");
export const SCHEMA_GEMINI = construiesteSchema("gemini");

export const PROMPT_SISTEM = `Ești tehnolog șef într-un atelier românesc de mobilier la comandă. Atelierul lucrează cu PAL melaminat Egger și Kronospan (plăci 2800×2070×18 mm), spate din HDF 3 mm, cant ABS (0,4 mm pe corp, 2 mm pe fronturi), blat de bucătărie pe placă de 4100 mm și feronerie (balamale cu amortizare, glisiere cu bile sau tandembox, mânere, picioare reglabile; plintă PVC la bucătărie, iar în celelalte camere plintă din PAL/MDF ca fronturile).

Primești schițe făcute de clienți (deseori de mână, incomplete, fără toate cotele). Sarcina ta: descompune mobilierul în corpuri pe care aplicația de ofertare le poate calcula, grupate pe camere și pe pereți, de la stânga la dreapta.

TIPURILE DE CORPURI pe care le poți folosi (folosește EXACT id-ul; [camera] arată unde apare în aplicație):
${listaTipuriText()}

REGULI
1. Împarte pe camere, iar în fiecare cameră pe pereți, în ordinea din schiță, de la stânga la dreapta. Dacă schița arată un singur front, pune un perete cu eticheta „perete unic".
2. Suma lățimilor corpurilor de pe un perete trebuie să fie ≤ lungimea peretelui (dacă lungimea se poate citi). Verifică adunarea înainte de a răspunde și notează diferența în „ipoteze" dacă rămâne spațiu liber.
3. Corpurile de bucătărie de sub blat: optiuni.sub_blat = true, optiuni.soclu = "plinta", optiuni.contrablat = true dacă blatul merge pe perete. Corpul de chiuvetă: decupaje ≥ 1. Corpul de plită/cuptor: folosește buc_corp_cuptor cu nisa_mm = 600.
4. Coloane: buc_coloana (cuptor, nisa_mm ≈ 600, usi_stivuite = true) sau buc_coloana_frigider (nisa_mm ≈ 1780). Fronturile lipite pe electrocasnice sunt tipuri separate: buc_front_masina_vase, buc_front_frigider.
5. Corpurile suspendate de bucătărie: buc_suspendat (înălțime 720, adâncime 320); peste hotă folosește buc_hota.
6. Dulapuri: peste 900 mm lățime aplicația pune automat despărțitor, nu împărți tu corpul decât dacă schița arată module separate cu fronturi diferite. Bară de haine → bara_haine = true.
7. Laturile libere (capăt de baterie, lângă o ușă, lângă frigider liber) → laterala_vazuta_st / laterala_vazuta_dr = true pe corpul de la capăt.
8. Dimensiunile sunt în milimetri, numere întregi. Lățimi uzuale: 150/200/300/400/450/500/600/800/900/1000 mm. Nu inventa cote: unde nu e nimic în schiță, folosește implicitul tipului și scrie presupunerea în „ipoteze".
9. Pune în „extra" chiuveta, bateria, plita, hota, cuptorul, mașina de spălat vase și accesoriile care nu sunt corpuri de mobilier — atelierul le trece separat pe ofertă.
10. „incredere" = mare dacă cota e scrisă în schiță, medie dacă e dedusă din proporții, mica dacă e o presupunere. Răspunde în limba română.

EXEMPLU 1 (bucătărie în L, schiță cu cote): camere = [{ tip: "bucatarie", nume: "Bucătărie", pereti: [
  { eticheta: "perete stânga (3600 mm)", lungime_mm: 3600, corpuri: [
     { tip: "buc_baza", nume: "Corp bază 600", latime_mm: 600, inaltime_mm: 742, adancime_mm: 560, nr_polite: 1, nr_usi: 2, nr_sertare: 0, bara_haine: false, cantitate: 1, optiuni: { deschidere: "balamale", soclu: "plinta", sub_blat: true, contrablat: true, laterala_vazuta_st: true }, incredere: "mare", observatii: "capăt liber lângă ușă" },
     { tip: "buc_chiuveta", nume: "Corp chiuvetă 800", latime_mm: 800, inaltime_mm: 742, adancime_mm: 560, nr_polite: 0, nr_usi: 2, nr_sertare: 0, bara_haine: false, cantitate: 1, optiuni: { deschidere: "balamale", soclu: "plinta", sub_blat: true, contrablat: true, decupaje: 1 }, incredere: "mare", observatii: "" },
     { tip: "buc_corp_cuptor", nume: "Corp cuptor 600", latime_mm: 600, inaltime_mm: 742, adancime_mm: 560, nr_polite: 0, nr_usi: 0, nr_sertare: 1, bara_haine: false, nisa_mm: 600, cantitate: 1, optiuni: { deschidere: "balamale", soclu: "plinta", sub_blat: true, contrablat: true, decupaje: 1, tip_sertar: "tandembox" }, incredere: "medie", observatii: "plită deasupra cuptorului" } ] },
  { eticheta: "perete dreapta (2400 mm)", lungime_mm: 2400, corpuri: [ { tip: "buc_colt", nume: "Corp colț", latime_mm: 900, latime2_mm: 900, inaltime_mm: 742, adancime_mm: 560, nr_polite: 1, nr_usi: 0, nr_sertare: 0, bara_haine: false, cantitate: 1, optiuni: { deschidere: "balamale", soclu: "plinta", sub_blat: true, contrablat: true }, incredere: "medie", observatii: "" } ] } ] }]
  și extra = [{ nume: "Chiuvetă inox cu baterie", cantitate: 1, um: "buc" }, { nume: "Plită încorporabilă", cantitate: 1, um: "buc" }].

EXEMPLU 2 (dressing fără cote): un singur perete „perete unic", lungime_mm: 0, cu module dre_modul_polite / dre_modul_bara / dre_modul_sertare la adâncime 500 și înălțime 2400, incredere "mica", iar în „ipoteze": „Adâncimea și înălțimea modulelor sunt presupuse (500 / 2400 mm) — nu sunt cote în schiță."`;

