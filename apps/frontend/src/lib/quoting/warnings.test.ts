import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { CABINET_TYPES, DEFAULT_CABINET_OPTIONS, priceOfferV2 } from '@marketplace/pricing';
import baseCatalog from '../../../../../packages/pricing/test/fixtures/catalog.snapshot.json';
import { affectsPrice, plainWarning, sortWarnings } from './warnings';

// R9: avertizarile care schimba pretul primele in rezumatul panoului — pe textele reale ale motorului
type AnyRec = Record<string, unknown>;
const types = CABINET_TYPES as unknown as Record<string, { nume: string; dims: Record<string, number>; implicite?: AnyRec }>;
const defaults = DEFAULT_CABINET_OPTIONS as unknown as AnyRec;
const catalog = JSON.parse(JSON.stringify(baseCatalog)) as AnyRec & { pal: { id: string }[] };
function warningsOf(tip: string, over: AnyRec = {}): string[] {
  const def = types[tip];
  const imp = def.implicite ?? {};
  const optiuni: AnyRec = {};
  for (const k of Object.keys(defaults)) optiuni[k] = k in imp ? imp[k] : defaults[k];
  const { optiuni: os, ...rest } = over as { optiuni?: AnyRec };
  const corp = { id: 'c1', tip, nume: def.nume, latime: def.dims.latime, inaltime: def.dims.inaltime, adancime: def.dims.adancime, polite: imp.polite ?? 0, usi: imp.usi ?? 0, sertare: imp.sertare ?? 0, optiuni: { ...optiuni, ...(os ?? {}) }, palId: catalog.pal[0].id, palFrontId: catalog.pal[0].id, cantitate: 1, ...rest };
  const totals = priceOfferV2({ camere: [], corpuri: [corp], extra: [], ajustari: {} } as never, catalog as never, { today: '2026-07-22' }) as unknown as { rezultate: { r: { avertizari: string[] } }[] };
  return totals.rezultate[0].r.avertizari;
}

/* ---------- runda 3 (R3-6): sabloanele de avertizare citite din sursa motorului ----------
   Fiecare text pus intr-o lista `avertizari` (corp sau camera, engine.js) sau trimis prin `warn(...)` (retetele,
   recipes.ts) devine un tipar: textul fix ramane, `${...}` devine „orice”; un `a ? b : c` cu texte da cate o varianta
   pe ramura (aceeasi conditie, aceeasi ramura in tot textul). Lista ofertei (`avertizariOferta`: pierdere, discount
   negativ) nu ajunge in panoul corpului si nu e citita. Un loc pe care cititorul nu-l intelege pica testul, nu trece. */
const V2 = path.resolve(__dirname, '../../../../../packages/pricing/src/v2');
const WILD = '[\\s\\S]*?';
const esc = (x: string) => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const norm = (x: string) => x.replace(/\s+/g, ' ').trim();

function skipString(src: string, i: number): number {
  const q = src[i];
  let j = i + 1;
  while (j < src.length) {
    if (src[j] === '\\') j += 2;
    else if (q === '`' && src[j] === '$' && src[j + 1] === '{') j = skipGroup(src, j + 1);
    else if (src[j] === q) return j + 1;
    else j++;
  }
  throw new Error(`literal neinchis la ${i}`);
}
function skipGroup(src: string, i: number): number {
  const close = ({ '(': ')', '[': ']', '{': '}' } as Record<string, string>)[src[i]];
  let j = i + 1;
  while (j < src.length) {
    const ch = src[j];
    if (ch === '"' || ch === "'" || ch === '`') j = skipString(src, j);
    else if (ch === '(' || ch === '[' || ch === '{') j = skipGroup(src, j);
    else if (ch === close) return j + 1;
    else j++;
  }
  throw new Error(`grup neinchis la ${i}`);
}
// pozitiile de pe nivelul de sus (in afara textelor si a parantezelor)
function topLevel(src: string): number[] {
  const out: number[] = [];
  let j = 0;
  while (j < src.length) {
    const ch = src[j];
    if (ch === '"' || ch === "'" || ch === '`') j = skipString(src, j);
    else if (ch === '(' || ch === '[' || ch === '{') j = skipGroup(src, j);
    else out.push(j++);
  }
  return out;
}
function strip(expr: string): string {
  let e = expr.trim();
  while (e.startsWith('(') && skipGroup(e, 0) === e.length) e = e.slice(1, -1).trim();
  return e;
}
function ternary(e: string): [string, string, string] | null {
  let q = -1;
  let depth = 0;
  for (const p of topLevel(e)) {
    if (e[p] === '?' && e[p + 1] !== '?' && e[p + 1] !== '.' && e[p - 1] !== '?') {
      if (q < 0) q = p;
      else depth++;
    } else if (e[p] === ':' && q >= 0) {
      if (!depth) return [e.slice(0, q), e.slice(q + 1, p), e.slice(p + 1)];
      depth--;
    }
  }
  return null;
}
// a = null: doar aduna conditiile; altfel textul (tipar) pentru ramurile alese; null = nicio avertizare
function walk(expr: string, a: Map<string, boolean> | null, conds: Set<string>): string | null {
  const e = strip(expr);
  const arrow = topLevel(e).find((p) => e[p] === '=' && e[p + 1] === '>');
  if (arrow !== undefined) return walk(e.slice(arrow + 2), a, conds);
  const t = ternary(e);
  if (t) {
    const c = norm(t[0]);
    if (!a) {
      conds.add(c);
      walk(t[1], null, conds);
      walk(t[2], null, conds);
      return WILD;
    }
    return walk(a.get(c) ? t[1] : t[2], a, conds);
  }
  if (e === 'null' || e === 'undefined') return null;
  if ((e[0] === '"' || e[0] === "'") && skipString(e, 0) === e.length) return esc(e.slice(1, -1).replace(/\\(.)/g, '$1'));
  if (e[0] !== '`' || skipString(e, 0) !== e.length) return WILD;
  let out = '';
  for (let j = 1; j < e.length - 1; ) {
    if (e[j] === '\\') {
      out += esc(e[j + 1]);
      j += 2;
    } else if (e[j] === '$' && e[j + 1] === '{') {
      const end = skipGroup(e, j + 1);
      out += walk(e.slice(j + 2, end - 1), a, conds) ?? '';
      j = end;
    } else out += esc(e[j++]);
  }
  return out;
}
function variants(expr: string): string[] {
  const conds = new Set<string>();
  walk(expr, null, conds);
  const cs = [...conds];
  if (cs.length > 6) throw new Error(`prea multe ramuri: ${expr}`);
  const out = new Set<string>();
  for (let m = 0; m < 1 << cs.length; m++) {
    const v = walk(expr, new Map(cs.map((c, i) => [c, !!(m & (1 << i))])), new Set());
    if (v !== null) out.add(v);
  }
  return [...out];
}
const readable = (re: string) => re.split(WILD).map((x) => x.replace(/\\(.)/g, '$1')).join('…');
// un text de avertizare are cel putin doua cuvinte fixe („${eticheta}: ${a}” e un ambalaj, nu un sablon)
const isText = (re: string) => (readable(re).match(/\p{L}{3,}/gu) ?? []).length >= 2;

// locurile care doar trimit mai departe un text facut in alta parte (sabloanele lor sunt citite acolo)
const PASS_THROUGH: Record<string, string> = {
  'engine.js:t': 'lista corpului / a camerei primeste textele retetelor (recipes.ts, warn)',
  'engine.js:': 'calculul rolurilor proiectului nu pastreaza avertizari (warn() {})',
  'recipes.ts:text: string': 'semnatura din LineSinks',
  'recipes.ts:text(n)': 'textele apelurilor warn(reteta, linie, motiv, n, t => ...) din acelasi fisier',
};
// texte facute de o functie, nu la un push (limiteazaAvertizari pune „… și încă N” la capatul listei corpului)
const PRODUCERS = [{ file: 'engine.js', name: 'coadaAvertizari' }];

function definition(src: string, name: string, before: number): string | null {
  const re = new RegExp(`\\bconst ${name} = `, 'g');
  let at = -1;
  for (let m = re.exec(src); m && m.index < before; m = re.exec(src)) at = m.index + m[0].length;
  if (at < 0) return null;
  let j = at;
  while (j < src.length && src[j] !== ';') {
    const ch = src[j];
    if (ch === '"' || ch === "'" || ch === '`') j = skipString(src, j);
    else if (ch === '(' || ch === '[' || ch === '{') j = skipGroup(src, j);
    else j++;
  }
  return src.slice(at, j);
}

function engineTemplates() {
  const templates: { where: string; re: string }[] = [];
  const unread: string[] = [];
  const used = new Set<string>();
  for (const file of ['engine.js', 'recipes.ts', 'furniture.js']) {
    const src = fs.readFileSync(path.join(V2, file), 'utf8');
    const lineOf = (i: number) => src.slice(0, i).split('\n').length;
    const exprs: { where: string; expr: string }[] = [];
    const call = /\b(?:avertizari\.push|warn)\(/g;
    for (let m = call.exec(src); m; m = call.exec(src)) {
      const open = m.index + m[0].length - 1;
      const inner = src.slice(open + 1, skipGroup(src, open) - 1);
      const commas = topLevel(inner).filter((p) => inner[p] === ',');
      // textul e ultimul argument (warn al retetelor: reteta, linie, motiv, n, text)
      const arg = norm(commas.length ? inner.slice(commas[commas.length - 1] + 1) : inner);
      const where = `${file}:${lineOf(m.index)}`;
      const key = `${file}:${arg}`;
      if (key in PASS_THROUGH) {
        used.add(key);
        continue;
      }
      const name = /^([A-Za-z_$][\w$]*)(\(.*\))?$/.exec(arg)?.[1];
      const expr = name ? definition(src, name, m.index) : arg;
      if (expr === null) unread.push(`${where} ${arg}`);
      else exprs.push({ where, expr });
    }
    for (const p of PRODUCERS.filter((x) => x.file === file)) {
      const expr = definition(src, p.name, src.length);
      if (expr === null) unread.push(`${file} ${p.name}`);
      else exprs.push({ where: `${file}:${p.name}`, expr });
    }
    for (const { where, expr } of exprs) {
      const vs = variants(expr).filter(isText);
      if (!vs.length) unread.push(`${where} ${norm(expr).slice(0, 80)}`);
      for (const re of vs) templates.push({ where, re });
    }
  }
  return { templates, unread, unusedPassThrough: Object.keys(PASS_THROUGH).filter((k) => !used.has(k)) };
}

describe('avertizarile care schimba pretul (R9)', () => {
  it('motorul real: sertarele care nu incap si blatul inlocuit = schimba pretul; sfaturile de montaj nu', () => {
    const low = warningsOf('buc_baza', { sertare: 9, usi: 0, inaltime: 400 });
    const drawers = low.find((w) => /sertarele NU au fost incluse/.test(w));
    expect(drawers).toBeDefined();
    expect(affectsPrice(drawers!)).toBe(true);
    // blatul nesetat: s-a calculat cu altul din catalog
    const worktop = low.find((w) => /s-a calculat cu „/.test(w));
    expect(worktop).toBeDefined();
    expect(affectsPrice(worktop!)).toBe(true);
    const wall = warningsOf('buc_suspendat', { latime: 1300 });
    expect(wall.length).toBeGreaterThan(1);
    expect(wall.filter(affectsPrice)).toEqual([]);
    // ordinea din panou pe un corp real: sertarele (pret) inaintea oricarui sfat
    expect(affectsPrice(sortWarnings([...wall, ...low])[0])).toBe(true);
  });

  it('textele de pret ale motorului (catalog incomplet) sunt recunoscute; sfaturile nu', () => {
    for (const w of [
      'Feroneria „x” lipsește din catalog — 4 buc NU au fost incluse în preț.',
      'Consumabilul „y” nu are preț valid în catalog — cantitatea 2 NU a fost inclusă în preț.',
      'Bandoul LED: articolul „z” lipsește din catalog sau nu are preț — NU a fost inclus.',
      'Cantul „k” lipsește din catalog — s-a calculat cu 0 lei.',
      'Blatul „b” nu are preț valid pentru contrablat în catalog — contrablatul s-a calculat cu 0.',
      'Materialul corpului „m” nu există în catalog — s-a calculat cu „PAL alb”.',
      'Uși suprapuse cu sistem glisant nu există — s-au calculat cu balamale.',
      'Prețul fronturilor de sticlă (Catalog → Parametri) lipsește — s-a folosit 482.92 RON/m².',
      'Există repere cu dimensiuni ≤ 0 mm — verificați dimensiunile corpului; reperele invalide nu au fost adunate la preț.',
    ])
      expect([w, affectsPrice(w)]).toEqual([w, true]);
    for (const w of ['Corp suspendat lat — prindeți în minim 3 puncte pe perete.', 'Fronturi peste 2350 mm — necesită 5 balamale și PAL perfect drept.', 'Corp jolly: lățimea uzuală este 150–350 mm.'])
      expect([w, affectsPrice(w)]).toEqual([w, false]);
  });

  it('ordinea: cele de pret primele, restul in ordinea motorului', () => {
    const a = 'Corp suspendat lat — prindeți în minim 3 puncte pe perete.';
    const b = 'Corp prea îngust (150 mm) pentru 3 uși — ușile NU au fost incluse în preț.';
    const c = 'Fronturi peste 2350 mm — necesită 5 balamale și PAL perfect drept.';
    const d = 'Cantul „k” lipsește din catalog — s-a calculat cu 0 lei.';
    expect(sortWarnings([a, b, c, d])).toEqual([b, d, a, c]);
  });
});

// fiecare sablon de avertizare al motorului (packages/pricing/src/v2: engine.js, recipes.ts), cu valori de exemplu: un
// text care schimba pretul si scapa clasificarii ar cobori sub sfaturi fara sa se vada
describe('toate sabloanele motorului (R9)', () => {
  const price = [
    'Bandoul LED: articolul „LED_X" lipsește din catalog sau nu are preț — NU a fost inclus.',
    'Blatul are 2 îmbinări, dar articolul „JOINT_X" lipsește din catalog sau nu are preț — NU a fost inclus.',
    'Blatul „Blat X" nu are preț valid pentru contrablat în catalog — contrablatul s-a calculat cu 0.',
    'Blatul „Blat X" nu are preț valid în catalog.',
    'Blatul „blat_lipsa" nu există în catalog — s-a calculat cu „Blat X".',
    'Cantul „Cant X" nu are preț valid în catalog.',
    'Cantul „cant_lipsa" lipsește din catalog — s-a calculat cu 0 lei.',
    'Cele 9 sertare (3 × 120 mm) nu încap în zona disponibilă (300 mm) — sertarele NU au fost incluse în preț.',
    'Consumabilul „Surub" e inactiv în catalog — cantitatea 12 NU a fost inclusă în preț.',
    'Consumabilul „Surub" nu are preț valid în catalog — cantitatea 12 NU a fost inclusă în preț.',
    'Consumabilul „surub_x" lipsește din catalog — cantitatea 12 NU a fost inclusă în preț.',
    'Corp prea îngust (150 mm) pentru 3 uși — ușile NU au fost incluse în preț.',
    'Feroneria „Balama" e inactivă în catalog — 4 buc NU au fost incluse în preț.',
    'Feroneria „Balama" nu are preț valid în catalog — 4 buc NU au fost incluse în preț.',
    'Feroneria „balama_x" lipsește din catalog — 4 buc NU au fost incluse în preț.',
    'Materialul corpului „pal_lipsa" nu există în catalog — s-a calculat cu „PAL alb".',
    'Materialul corpului „PAL alb" nu are preț valid în catalog.',
    'Materialul fronturilor „MDF X" nu are preț valid în catalog.',
    'Materialul fronturilor „mdf_lipsa" nu există în catalog — s-a calculat cu materialul corpului.',
    'Materialul fronturilor „mdf_lipsa" nu există în catalog — s-a calculat cu „PAL alb".',
    'Materialul „mat_lipsa" ales pentru cornișă nu există în catalog — s-a folosit materialul fronturilor.',
    'Materialul „mat_lipsa" ales pentru panou lateral nu există în catalog — s-a calculat cu materialul fronturilor.',
    'Materialul „PAL alb" (soclu) nu are preț valid în catalog.',
    'Nu există blaturi în catalog — blatul (2.4 ml) NU a fost inclus în preț.',
    'Opțiuni care nu se aplică tipului „Corp bază" — ignorate: bara, nisa.',
    'Rolul „HINGE" nu are articol ales — 4 buc NU au fost incluse în preț.',
    'Rolul „HINGE" nu e definit — 4 buc NU au fost incluse în preț.',
    'Rolul „HINGE": articolul „balama_x" lipsește sau e inactiv și nu există altul activ cu același rol — 4 buc NU au fost incluse în preț.',
    'Rolul „HINGE": articolul „balama_x" lipsește sau e inactiv — s-a folosit „Balama Y".',
    'Rolul „HINGE": articolul „balama_x" nu e activ în lista rolului (A) — 4 buc NU au fost incluse în preț.',
    'Rolul „EDGE" nu are articol de cant ales — s-a calculat cu 0 lei.',
    'Sertare prea joase (90 mm fiecare, minim 150 mm pentru cutie PAL de 150 mm) — reduceți numărul de sertare; sertarele NU au fost incluse în preț.',
    '„surub_x" lipsește din catalog — inclus cu preț 0 (de verificat).',
    '„Surub" e inactiv — inclus cu preț 0 (de verificat).',
    '… și încă 3 articole din rețetele camerei lipsesc sau sunt inactive (peste primele 20) — NU au fost incluse.',
    // runda 3 (R3-6): sabloanele care nu aveau exemplu (gasite de testul de acoperire de mai jos)
    'Profilul mâner ÄDOOR EASY U-18 lipsește din catalog — ușile s-au canturit pe 4 laturi, fără profil.',
    'Dimensiuni invalide (lipsă sau ≤ 0) — s-au folosit dimensiunile implicite ale tipului; verificați corpul.',
    'Corpul de colț / cu clapetă nu are uși glisante — s-a calculat cu balamale.',
    'Uși suprapuse cu sistem glisant nu există — s-au calculat cu balamale.',
    'Nu rămâne loc pentru uși sub cele 3 sertare (zonă uși 80 mm) — reduceți sertarele sau eliminați ușile. Ușile NU au fost incluse în preț.',
    'Zona de uși are doar 120 mm (minim 150) — măriți zona de fronturi sau reduceți nișa. Ușile NU au fost incluse în preț.',
    'Zona de uși are doar 240 mm (minim 150 pe ușă, sunt 2 suprapuse) — măriți zona de fronturi sau reduceți nișa. Ușile NU au fost incluse în preț.',
    'Sertare prea joase (100 mm fiecare, minim 150 mm pentru tandembox) — reduceți numărul de sertare; sertarele NU au fost incluse în preț.',
    'Sertare prea joase (100 mm fiecare, minim 158 mm pentru cutia pe glisiere ascunse) — reduceți numărul de sertare; sertarele NU au fost incluse în preț.',
    'Există repere cu dimensiuni ≤ 0 mm — verificați dimensiunile corpului; reperele invalide nu au fost adunate la preț.',
    'PFL/HDF-ul de spate nu are preț valid în catalog.',
    'Prețul fronturilor de sticlă (Catalog → Parametri) lipsește — s-a folosit 482.92 RON/m².',
    '„Balama": prețul pentru lungimea 900 mm nu este valid în catalog — s-a folosit prețul de bază.',
    '„Balama": nu există preț pentru lungimea 900 mm în catalog — s-a folosit prețul de bază.',
    'Tariful de manoperă nu este valid în catalog — manopera s-a calculat cu 0.',
    // OR-P: piesele fara corp si produsele cumparate
    'Tariful de manoperă nu este valid în catalog — montajul produsului s-a calculat cu 0.',
    'Canapea: produsul „Canapea X" nu are preț în catalog — preț de completat; oferta nu poate fi trimisă clientului până nu completați prețul.',
    'Patul e tapițat: tapițeria NU e calculată — adăugați-o ca produs sau ca linie extra.',
    'Șezutul băncii e tapițat: tapițeria NU e calculată — adăugați-o ca produs sau ca linie extra.',
    'Masă extensibilă: mecanismul de extensie și blatul suplimentar NU sunt incluse — adăugați-le ca linie extra.',
    'Tariful de manoperă e în EUR, dar cursul EUR din catalog nu e valid — manopera s-a calculat cu 0.',
    'Corpul folosește articole cu preț în EUR, dar cursul EUR (Catalog → Parametri) lipsește sau e invalid — acele articole s-au calculat cu 0 lei.',
    'Articolul „led_x" (LED_STRIP) lipsește din catalog sau nu are preț — NU a fost inclus.',
    'Articolul „Bandou" e inactiv în catalog — NU a fost inclus.',
    'Elementele camerei folosesc articole în EUR, dar cursul EUR lipsește sau e invalid — s-au calculat cu 0 lei.',
    '… și încă 1 articol din rețetele camerei lipsește sau e inactiv (peste primele 20) — NU au fost incluse.',
    // OR-Z: zonele corpului
    'Zonele se aplică doar corpurilor cu carcasă standard (tipul „Corp colț" nu are) — zonele NU au fost incluse în preț.',
    'Corpul are zone (ușile, sertarele și polițele se iau din ele) — ignorate: uși, polițe.',
    'Zonele corpului nu încap (coloana 1 are 100 mm (minim 150 mm)) — interiorul și fronturile NU au fost incluse în preț.',
    'Zonele corpului nu încap (coloana 1 are 100 mm (minim 150 mm); coloana 2 are 90 mm (minim 150 mm); coloana 3 are 80 mm (minim 150 mm); …) — interiorul și fronturile NU au fost incluse în preț.',
    'Clapeta din coloana 1, compartimentul 1 are doar 120 mm — clapeta NU a fost inclusă în preț.',
    'Tipul „Modul deschis cu polițe" nu are fronturi — ușa din coloana 1, compartimentul 2 NU a fost inclusă în preț.',
    'Tipul „Modul deschis cu polițe" nu are fronturi — clapeta din coloana 1, compartimentul 1 NU a fost inclusă în preț.',
    'Clapeta din coloana 1, compartimentul 1 stă în spatele ușilor glisante — clapeta NU a fost inclusă în preț.',
    'Sertare prea joase (90 mm fiecare, minim 165 mm pentru cutie PAL de 150 mm; coloana 1, compartimentul 2) — sertarele NU au fost incluse în preț.',
    'Sertare prea joase (90 mm fiecare, minim 100 mm pentru tandembox; coloana 1, compartimentul 2) — sertarele NU au fost incluse în preț.',
    'Sertare prea joase (90 mm fiecare, minim 158 mm pentru cutia pe glisiere ascunse; coloana 1, compartimentul 2) — sertarele NU au fost incluse în preț.',
    'Ușa din coloana 1, compartimentul 1 are doar 120 mm (minim 150) — ușa NU a fost inclusă în preț.',
    'Coloana 2 e prea îngustă pentru 2 uși — ușile NU au fost incluse în preț.',
    // docs/23 §11: sertarul de sub cuptor, dupa regulile firmei
    'Sertarul de sub cuptor are doar 74 mm loc pentru cutie, iar cutia pe glisiere ascunse cere minim 90 mm — plăcile cutiei NU au fost incluse în preț; glisiera din preț e cea obișnuită și trebuie înlocuită.',
    'Cele 2 sertare de sub cuptor au doar 60 mm loc pentru cutie, iar cutia pe glisiere ascunse cere minim 90 mm — plăcile cutiei NU au fost incluse în preț; glisiera din preț e cea obișnuită și trebuie înlocuită.',
    'Sertar prea jos (50 mm, minim 134 mm pentru cutia pe glisiere cu bile) — măriți locul lui sau alegeți alt fel de cutie; sertarul NU a fost inclus în preț.',
  ];
  const advice = [
    // OR-P: masa rotunda (placa si cantul pe dreptunghiul blatului)
    'Masă rotundă: placa și cantul s-au calculat pe dreptunghiul blatului — de verificat.',
    '6 uși pe 4 compartimente — ușile batante nu se aliniază cu despărțitoarele; folosiți un multiplu de 4.',
    'Adâncime prea mică pentru sertare (300 mm) — cele mai scurte glisiere au 350 mm; măriți adâncimea la minim 380 mm.',
    'Blatul „Blat X" e folosit și în altă cameră — plăcile, îmbinările și restul de placă sunt taxate o singură dată, la „Bucătărie".',
    'Blatul „Blat X": contrablatul e mai scump pe ml decât blatul — verificați prețul din catalog.',
    'Cantul „Cant X" este marcat inactiv în catalog, dar e necesar la calcul — verificați catalogul.',
    'Corp de 1200 mm cu decupaj (chiuvetă/plită): nu s-a pus panou median — verificați sprijinul peste 900 mm.',
    'Corp de colț: ambele lățimi (900 / 900 mm) trebuie să fie mai mari decât adâncimea (560 mm).',
    'Latura stânga e marcată văzută și are și umplere — de obicei e una sau alta (perete sau capăt liber).',
    'Nișa (900 mm) depășește înălțimea corpului.',
    'Polițe late de 1100 mm — peste 900 mm se încovoaie; activați compartimentarea (Catalog → Parametri) sau adăugați rigidizare.',
    'Sertare foarte înalte (450 mm) — verificați dacă nu lipsesc polițe sau uși.',
    'Sertare prea joase (120 mm fiecare, minim 150 mm pentru tandembox) — reduceți numărul de sertare.',
    'Umplere stânga de 150 mm — peste 100 mm e mai bine un corp mai lat sau un corp suplimentar.',
    'Uși glisante de 2800 mm — profilul mâner ÄDOOR EASY U-18 are bare de 2700 mm.',
    'Uși glisante de 400 mm — ÄDOOR EASY cere minim 500 mm pe ușă.',
    'Uși late de 650 mm — peste 600 mm brațul e mare, risc de lăsare în balamale.',
    'Uși înguste (200 mm) — verificați numărul de uși.',
    'Înălțimile cerute pe fronturile de sertar (800 mm cu rosturi) depășesc zona disponibilă (700 mm) — s-a împărțit egal.',
    '„Dulap" are și kit LED propriu — cu bandoul LED al camerei riscați să plătiți iluminarea de două ori.',
    '… și încă 2 avertizări nu sunt afișate.',
    '… și încă 2 avertizări de la rețete (peste primele 20) nu sunt afișate.',
    // runda 3 (R3-6)
    'Adâncime prea mică pentru sertare (300 mm) — cele mai scurte tandembox-uri au 350 mm; măriți adâncimea la minim 380 mm.',
    'Blat mai lung de 1600 mm — recomandat picior/traversă suplimentară la mijloc.',
    'Clapetă mai înaltă de 500 mm — folosiți pistoane mai puternice sau sistem cu braț.',
    'Corp de 1200 mm cu nișă: nu s-a pus panou median — verificați sprijinul peste 900 mm.',
    'Corp jolly: lățimea uzuală este 150–350 mm.',
    'Sertarele pe toată lățimea nu lasă loc de despărțitor — corpul rămâne fără median; verificați rigidizarea.',
    'O singură ușă glisantă acoperă tot golul și nu are unde să gliseze — folosiți minim 2 uși sau balamale.',
    'Uși glisante de 400 mm — ÄDOOR EASY cere minim 500 mm pe ușă cu amortizare dublă.',
    'Fronturi peste 2350 mm — necesită 5 balamale și PAL perfect drept.',
    'Sertare prea joase (120 mm fiecare, minim 150 mm pentru cutie PAL de 150 mm) — reduceți numărul de sertare.',
    'Sertare mai late de 1200 mm — obligatoriu tandembox sau glisiere heavy-duty.',
    'Corp suspendat lat — prindeți în minim 3 puncte pe perete.',
    // pretul vechi intra in calcul asa cum e in catalog (si nu se arata in panou: e avertizare de catalog)
    '3 prețuri neactualizate de peste 180 de zile (Balama, Surub, Cant) — verificați catalogul înainte de a trimite oferta.',
    '1 preț neactualizat de peste 180 de zile (Balama) — verificați catalogul înainte de a trimite oferta.',
    // camera: optiunea nu are pe ce sa se aplice (nu e un pret calculat altfel)
    'Cornișa e bifată, dar camera nu are corpuri superioare (suspendate de bucătărie).',
    'Bandoul LED e bifat, dar camera nu are corpuri superioare (suspendate de bucătărie).',
    '… și încă 1 avertizare nu este afișată.',
    '… și încă 1 avertizare de la rețete (peste primele 20) nu este afișată.',
    // OR-Z: zonele corpului (sfaturi; pretul ramane calculat)
    'Polițe late de 950 mm (coloana 1, compartimentul 1) — peste 900 mm se încovoaie; împărțiți coloana sau adăugați rigidizare.',
    '8 polițe în 700 mm (coloana 1, compartimentul 1) — rămân mai puțin de 100 mm între ele.',
    'Bară de haine într-un corp adânc de 450 mm (coloana 1, compartimentul 1) — umerașele cer minim 550 mm.',
    '2 bare de haine în 1200 mm (coloana 1, compartimentul 1) — e nevoie de minim 1600 mm.',
    'Bara de haine în 600 mm (coloana 1, compartimentul 1) — e nevoie de minim 800 mm.',
    'Ușa comună (coloana 1, compartimentul 2) nu are ușă deasupra — s-a pus ușă proprie.',
    'Clapetă mai înaltă de 500 mm (coloana 1, compartimentul 1) — folosiți pistoane mai puternice sau sistem cu braț.',
    'Sertare foarte înalte (480 mm; coloana 1, compartimentul 1) — verificați dacă nu lipsesc polițe sau uși.',
    // docs/23 §11: limitele din regulile firmei (sfaturi; pretul ramane calculat)
    'Uși mai înalte de 2700 mm — ușa din PAL se poate îndoi; împărțiți-o în două sau puneți tijă de îndreptare.',
    'Sertare mai late de 1000 mm — împărțiți-le în două sau puneți glisiere pentru sarcini mari.',
    'Polițe late de 764 mm — peste 700 mm se încovoaie; puneți un perete despărțitor, o placă mai groasă sau un sprijin la mijloc.',
    'Sertare prea joase (120 mm fiecare, minim 158 mm pentru cutia pe glisiere ascunse) — reduceți numărul de sertare.',
    'Latura văzută nu se poate face din placa ușilor: „MDF X” nu e PAL de 18 mm — s-a pus o mască separată, din același material.',
    'Ușa de sub cuptor nu se poate opri la nivelul corpurilor de jos (750 mm): deasupra cuptorului ar rămâne 131 mm de ușă, minim 150 — ușile s-au împărțit egal.',
    'Ușa de sub cuptor nu se poate opri la nivelul corpurilor de jos (750 mm): sub cuptor ar rămâne 90 mm de ușă, minim 150 — ușile s-au împărțit egal.',
    'Sertar prea jos (120 mm, minim 134 mm pentru cutia pe glisiere cu bile) — măriți locul lui sau alegeți alt fel de cutie.',
    'Traversele de sub blat au 160 mm, nu 200 mm: într-un corp adânc de 320 mm, două mai late s-ar suprapune.',
    'Raftul nu are uși, deci spatele lui subțire rămâne la vedere — alegeți „Spate la vedere”, ca să fie din placa corpului.',
  ];
  it.each(price)('schimba pretul: %s', (w) => expect(affectsPrice(w)).toBe(true));
  it.each(advice)('sfat, nu schimba pretul: %s', (w) => expect(affectsPrice(w)).toBe(false));

  // runda 3 (R3-6): un sablon nou in motor, fara exemplu aici, pica testul — exemplul il obliga sa fie clasificat
  describe('acoperirea, citita din sursa motorului (R3-6)', () => {
    const { templates, unread, unusedPassThrough } = engineTemplates();
    const samples = [...price, ...advice];
    const matches = (re: string, w: string) => new RegExp(`^${re}$`, 'u').test(w);

    it('cititorul intelege fiecare loc; lista locurilor de trecere nu are intrari moarte', () => {
      expect(unread).toEqual([]);
      expect(unusedPassThrough).toEqual([]);
      expect(templates.length).toBeGreaterThan(90);
    });
    it('fiecare sablon (si fiecare ramura a lui) are un exemplu, de pret sau de sfat', () => {
      const missing = templates.filter((t) => !samples.some((w) => matches(t.re, w))).map((t) => `${t.where}: ${readable(t.re)}`);
      expect(missing).toEqual([]);
    });
    it('fiecare exemplu e textul unui sablon real (nu ramane un exemplu vechi dupa o schimbare de text)', () => {
      expect(samples.filter((w) => !templates.some((t) => matches(t.re, w)))).toEqual([]);
    });
  });
});

describe('runda 1 2a (G): materialul neales, in cuvinte simple', () => {
  it('motorul real: corpul fara materiale — „nu e ales”, cu acelasi inlocuitor; tot avertizare de pret', () => {
    const raw = warningsOf('buc_baza', { palId: undefined, palFrontId: undefined });
    const unset = raw.filter((w) => w.includes('(nesetat)'));
    expect(unset.length).toBeGreaterThanOrEqual(2);
    const shown = sortWarnings(raw);
    expect(shown.filter((w) => w.includes('(nesetat)'))).toEqual([]);
    const plain = shown.filter((w) => / nu e ales — s-a calculat cu /.test(w));
    expect(plain).toHaveLength(unset.length);
    for (const w of plain) expect([w, affectsPrice(w)]).toEqual([w, true]);
  });

  it('textele: fronturile, corpul, blatul; un id ales care lipseste ramane cu textul motorului', () => {
    expect(plainWarning('Materialul fronturilor „(nesetat)" nu există în catalog — s-a calculat cu materialul corpului.')).toBe('Materialul fronturilor nu e ales — s-a calculat cu materialul corpului.');
    expect(plainWarning('Materialul corpului „(nesetat)” nu există în catalog — s-a calculat cu „PAL alb”.')).toBe('Materialul corpului nu e ales — s-a calculat cu „PAL alb”.');
    expect(plainWarning('Blatul „(nesetat)" nu există în catalog — s-a calculat cu „Blat X".')).toBe('Blatul nu e ales — s-a calculat cu „Blat X".');
    const missing = 'Materialul corpului „m" nu există în catalog — s-a calculat cu „PAL alb".';
    expect(plainWarning(missing)).toBe(missing);
  });
});
