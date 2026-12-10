/* Regenereaza setul de aur al motorului de pret (OR-1), pe fotografia de catalog anonimizata din acest folder.
     node genereaza-fixtures.mjs [--motor <folderul cu motor.js>] [--eticheta <text>]
   Implicit motorul e copia din ../../src/legacy. Setul din depozit a fost generat pe motorul aplicatiei vechi
   (commitul dff43fe), inainte de mutare. Rulati din nou DOAR dupa o schimbare intentionata a motorului
   sau a fotografiei de catalog: testele de aur pica daca un pret se schimba fara regenerare.
   Fisierele scrise: galerie.json, kitchen-L.quote.json, corpuri-extins.json, oferte-extins.json. */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import {
  AZI, VARIANTE, AJUSTARI, OFERTE, aplicaVarianta, corpDin, proiectCorp, cazuriCorpuri,
  cazuriOferte, construiesteOferta, proiectOferta, placiNestingDin
} from "../harness.mjs";

const DIR = path.dirname(fileURLToPath(import.meta.url));
const arg = nume => { const i = process.argv.indexOf(nume); return i > 0 ? process.argv[i + 1] : undefined; };
const dirMotor = path.resolve(arg("--motor") ?? path.join(DIR, "..", "..", "src", "legacy"));
const eticheta = arg("--eticheta") ?? "src/legacy";
const incarca = f => import(pathToFileURL(path.join(dirMotor, f)).href);
const [motor, tipuri, debitare, spec] = await Promise.all(["motor.js", "tipuri-corpuri.js", "debitare.js", "spec.js"].map(incarca));

const citeste = f => JSON.parse(fs.readFileSync(path.join(DIR, f), "utf8"));
const scrie = (f, v) => fs.writeFileSync(path.join(DIR, f), JSON.stringify(v, null, 2) + "\n");
/* fisierele mari: antetul formatat, apoi cate un caz pe rand (diferente citibile, fisier mic) */
const scrieCompact = (f, { cazuri, ...antet }) => fs.writeFileSync(path.join(DIR, f),
  JSON.stringify(antet, null, 2).replace(/\n}$/, ",\n  \"cazuri\": [\n") + cazuri.map(c => "    " + JSON.stringify(c)).join(",\n") + "\n  ]\n}\n");
const catalog = citeste("catalog.snapshot.json");
const calc = (corp, cat) => motor.calculeazaCorp(corp, cat, { azi: AZI });
const rot2 = v => Math.round(v * 100) / 100;

/* 1. galeria: valorile implicite ale fiecarui tip vizibil (formatul fisierului vechi) */
const galerie = {};
for (const [tip, def] of Object.entries(tipuri.TIPURI_CORPURI)) {
  if (def.ascuns) continue;
  const r = calc(corpDin(tipuri, tip, {}, catalog), catalog);
  galerie[tip] = { total: rot2(r.costuri.total), ore: r.ore, ariePal: r.arii.corp + r.arii.front, repere: r.panouri.length };
}
scrie("galerie.json", galerie);

/* 2. bucataria in L din spec-ul exemplu (formatul fisierului vechi); id-ul schemei se ia din motorul rulat */
const s = citeste("furniture-spec.v1.example.json");
s.schema = spec.SPEC_SCHEMA;
const conv = spec.specToOferta(s, catalog);
if (!conv.ok) throw new Error("spec-ul exemplu nu e valid: " + conv.erori.join("; "));
const oferta = { camere: conv.camere, corpuri: conv.corpuri, extra: conv.extra, ajustari: conv.ajustari || {} };
const optFix = { azi: AZI, placiNesting: placiNestingDin(debitare.listaDebitare(oferta, catalog, { azi: AZI })) };
const t = motor.totaluriOferta(oferta, catalog, optFix);
const deb = debitare.listaDebitare(oferta, catalog, optFix);
scrie("kitchen-L.quote.json", {
  motor: eticheta,
  azi: AZI,
  corpuri: conv.corpuri.map(c => {
    const r = calc(c, catalog);
    return { id: c.id, tip: c.tip, latime: c.latime, cost: rot2(r.costuri.total), vanzare: r.costuri.vanzare, ore: r.ore, repere: r.panouri.length };
  }),
  camere: Object.entries(t.camereCalc).map(([id, rc]) => ({ id, cost: rot2(rc.cost.total), vanzare: rc.cost.vanzare, blatPlaci: rc.blat.placi, blatMl: rot2(rc.blat.ml), imbinari: rc.blat.imbinari, cornisaMl: rc.cornisaMl, ledMl: rc.ledMl })),
  totaluri: { cost: rot2(t.cost), materiale: rot2(t.mat), feronerie: rot2(t.fer), manopera: rot2(t.man), produse: rot2(t.produse), net: rot2(t.net), tva: rot2(t.tva), final: rot2(t.final), ore: t.ore },
  debitare: { repere: deb.repere.length, peMaterial: Object.values(deb.peMaterial).map(g => ({ id: g.id, arie: rot2(g.arie), placiEstimate: g.placiEstimate, placiNesting: g.nesting ? g.nesting.nrPlaci : null })) }
});

/* 3. corpurile: matricea de optiuni x variante de catalog */
const cataloage = Object.fromEntries(Object.entries(VARIANTE).map(([k, v]) => [k, aplicaVarianta(catalog, v)]));
const cazuri = cazuriCorpuri(tipuri).map(c => {
  const cat = cataloage[c.varianta];
  return { ...c, rezultat: proiectCorp(calc(corpDin(tipuri, c.tip, c.supra, cat), cat)) };
});
const implicit = Object.fromEntries(cazuri.filter(c => c.varianta === "baza" && !Object.keys(c.supra).length).map(c => [c.tip, c.rezultat]));
const diferite = cazuri.filter(c => JSON.stringify(c.rezultat) !== JSON.stringify(implicit[c.tip])).length;
scrieCompact("corpuri-extins.json", { motor: eticheta, azi: AZI, variante: VARIANTE, cazuri });

/* 4. ofertele: taxarea placilor x manopera x ajustari */
const fn = { totaluri: motor.totaluriOferta, debitare: debitare.listaDebitare, necesar: motor.necesarAprovizionare };
const oferte = cazuriOferte().map(c => {
  const cat = cataloage[c.varianta];
  return { ...c, rezultat: proiectOferta(fn, construiesteOferta(tipuri, OFERTE[c.oferta], cat, AJUSTARI[c.ajustari]), cat, AZI) };
});
scrieCompact("oferte-extins.json", { motor: eticheta, azi: AZI, variante: VARIANTE, oferte: OFERTE, ajustari: AJUSTARI, cazuri: oferte });

const finale = new Set(oferte.map(o => o.rezultat.totaluri.final)).size;
console.log(`galerie.json: ${Object.keys(galerie).length} tipuri`);
console.log(`kitchen-L.quote.json: ${conv.corpuri.length} corpuri, final ${rot2(t.final)}`);
console.log(`corpuri-extins.json: ${cazuri.length} cazuri, ${diferite} diferite de implicitul tipului`);
console.log(`oferte-extins.json: ${oferte.length} cazuri, ${finale} totaluri finale distincte`);
