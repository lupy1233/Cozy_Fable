/* =====================================================================
   nesting.js — așezarea reperelor pe plăci (nesting ghilotină), fără DOM.
   Înlocuiește pierderea fixă procentuală: numărul real de plăci, gradul de utilizare, resturile utilizabile
   și un plan de tăiere pe fiecare placă (pentru desenul din necesar / fierăstrău).

   nesting({ placa: { latime, inaltime }, repere: [{ id, l, w, buc, fibra, eticheta, rol }], kerf, margine, restMinim })
     → { placi: [{ index, latime, inaltime, plasari: [{ x, y, l, w, rotit, reper }], arie, arieFolosita, utilizare, resturi: [{x,y,l,w}] }],
         nrPlaci, utilizare, arieRepere, arieResturiUtilizabile, neplasate: [reper], strategie }

   Convenție: l = lungimea reperului pe direcția lungimii plăcii (fibra), w = lățimea. Un reper cu fibra=true nu se rotește.
   Se încearcă mai multe strategii deterministe (ghilotină „best short side fit" cu două sortări, plus așezare pe rânduri)
   și se păstrează planul cu cele mai puține plăci (la egalitate, utilizarea cea mai bună).
   ===================================================================== */

const num = (v, d = 0) => { const n = Number(v); return Number.isFinite(n) ? n : d; };

function pregateste(repere) {
  const lista = [];
  (repere || []).forEach((r, i) => {
    const l = num(r.l), w = num(r.w), buc = Math.max(0, Math.round(num(r.buc, 1)));
    if (!(l > 0 && w > 0)) return;
    for (let k = 0; k < buc; k++) lista.push({ ...r, l, w, ordine: i, copie: k });
  });
  return lista;
}

/* încape reperul în zona utilă (cu sau fără rotire, după fibră)? */
const incapePeMasa = (r, utilL, utilH) => (r.l <= utilL && r.w <= utilH) || (!r.fibra && r.w <= utilL && r.l <= utilH);

/* ---------- strategia 1: ghilotină, best short side fit ---------- */
function ghilotina(lista, PL, PH, kerf, margine) {
  const utilL = PL - 2 * margine, utilH = PH - 2 * margine;
  const placi = [], neplasate = [];
  const placaNoua = () => {
    const p = { index: placi.length + 1, latime: PL, inaltime: PH, plasari: [], libere: [{ x: margine, y: margine, l: utilL, w: utilH }], arie: PL * PH / 1e6, arieFolosita: 0 };
    placi.push(p);
    return p;
  };
  const potrivire = (r, liber) => {
    const variante = [{ l: r.l, w: r.w, rotit: false }];
    if (!r.fibra && r.l !== r.w) variante.push({ l: r.w, w: r.l, rotit: true });
    let best = null;
    for (const v of variante) {
      if (v.l <= liber.l && v.w <= liber.w) {
        const scor = Math.min(liber.l - v.l, liber.w - v.w);
        if (!best || scor < best.scor) best = { ...v, scor };
      }
    }
    return best;
  };
  for (const r of lista) {
    if (!incapePeMasa(r, utilL, utilH)) { neplasate.push(r); continue; }
    let ales = null;
    for (const p of placi) {
      for (let i = 0; i < p.libere.length; i++) {
        const pot = potrivire(r, p.libere[i]);
        if (pot && (!ales || pot.scor < ales.pot.scor)) ales = { p, i, pot, liber: p.libere[i] };
      }
    }
    if (!ales) {
      /* verificăm potrivirea pe o placă goală ÎNAINTE de a o crea — altfel rămân plăci fantomă */
      const liberNou = { x: margine, y: margine, l: utilL, w: utilH };
      const pot = potrivire(r, liberNou);
      if (!pot) { neplasate.push(r); continue; }
      const p = placaNoua();
      ales = { p, i: 0, pot, liber: p.libere[0] };
    }
    const { p, i, pot, liber } = ales;
    p.plasari.push({ x: liber.x, y: liber.y, l: pot.l, w: pot.w, rotit: pot.rotit, reper: r });
    p.arieFolosita += pot.l * pot.w / 1e6;
    p.libere.splice(i, 1);
    const restL = liber.l - pot.l - kerf, restW = liber.w - pot.w - kerf;
    const varA = [{ x: liber.x + pot.l + kerf, y: liber.y, l: restL, w: liber.w }, { x: liber.x, y: liber.y + pot.w + kerf, l: pot.l, w: restW }];
    const varB = [{ x: liber.x + pot.l + kerf, y: liber.y, l: restL, w: pot.w }, { x: liber.x, y: liber.y + pot.w + kerf, l: liber.l, w: restW }];
    const arieMax = v => Math.max(...v.map(d => Math.max(0, d.l) * Math.max(0, d.w)));
    const alese = arieMax(varA) >= arieMax(varB) ? varA : varB;
    for (const d of alese) if (d.l > 0 && d.w > 0) p.libere.push(d);
    p.libere.sort((a, b) => a.y - b.y || a.x - b.x);
  }
  return { placi, neplasate };
}

/* ---------- strategia 2: rânduri (shelf packing) — repere așezate pe rânduri de-a lungul plăcii, rândul are înălțimea celui mai înalt reper ---------- */
function randuri(lista, PL, PH, kerf, margine) {
  const utilL = PL - 2 * margine, utilH = PH - 2 * margine;
  const placi = [], neplasate = [];
  /* orientarea „culcată" (latura mică pe înălțimea rândului) când fibra permite */
  const orienteaza = r => (!r.fibra && r.w > r.l && r.w <= utilL && r.l <= utilH) ? { l: r.w, w: r.l, rotit: true } : { l: r.l, w: r.w, rotit: false };
  const sortate = [...lista].map(r => ({ r, o: orienteaza(r) })).sort((a, b) => b.o.w - a.o.w || b.o.l - a.o.l || a.r.ordine - b.r.ordine || a.r.copie - b.r.copie);
  let placa = null, randY = 0, randH = 0, cursorX = 0;
  const placaNoua = () => {
    placa = { index: placi.length + 1, latime: PL, inaltime: PH, plasari: [], libere: [], arie: PL * PH / 1e6, arieFolosita: 0 };
    placi.push(placa); randY = margine; randH = 0; cursorX = margine;
  };
  for (const { r, o } of sortate) {
    if (!incapePeMasa(r, utilL, utilH) || !(o.l <= utilL && o.w <= utilH)) { neplasate.push(r); continue; }
    if (!placa) placaNoua();
    let incapeInRand = cursorX + o.l <= margine + utilL && (randH === 0 ? randY + o.w <= margine + utilH : true);
    if (!incapeInRand) {
      /* rând nou */
      randY = randY + randH + (randH ? kerf : 0); randH = 0; cursorX = margine;
      if (randY + o.w > margine + utilH) { placaNoua(); }
    }
    if (randH === 0) randH = o.w;
    placa.plasari.push({ x: cursorX, y: randY, l: o.l, w: o.w, rotit: o.rotit, reper: r });
    placa.arieFolosita += o.l * o.w / 1e6;
    cursorX += o.l + kerf;
  }
  /* resturi: zona de sub ultimul rând pe fiecare placă + dreapta fiecărui rând (aproximare simplă, doar restul mare de jos) */
  for (const p of placi) {
    const ultim = p.plasari.reduce((m, pl) => Math.max(m, pl.y + pl.w), margine);
    const restJos = { x: margine, y: ultim + kerf, l: utilL, w: margine + utilH - ultim - kerf };
    p.libere = restJos.w > 0 ? [restJos] : [];
  }
  return { placi, neplasate };
}

function finalizeaza(rezultat, restMinim, strategie) {
  let arieRepere = 0, arieResturi = 0;
  for (const p of rezultat.placi) {
    p.utilizare = p.arie > 0 ? p.arieFolosita / p.arie : 0;
    p.resturi = (p.libere || []).filter(d => Math.max(d.l, d.w) >= restMinim && Math.min(d.l, d.w) >= 100).map(d => ({ x: d.x, y: d.y, l: d.l, w: d.w }));
    arieRepere += p.arieFolosita;
    arieResturi += p.resturi.reduce((s, d) => s + d.l * d.w / 1e6, 0);
    delete p.libere;
  }
  const arieTotala = rezultat.placi.reduce((s, p) => s + p.arie, 0);
  return {
    placi: rezultat.placi, nrPlaci: rezultat.placi.length,
    utilizare: arieTotala > 0 ? arieRepere / arieTotala : 0,
    arieRepere, arieResturiUtilizabile: arieResturi, neplasate: rezultat.neplasate, strategie
  };
}

export function nesting({ placa, repere, kerf = 4, margine = 10, restMinim = 250 } = {}) {
  const PL = num(placa && placa.latime, 2800), PH = num(placa && placa.inaltime, 2070);
  kerf = Math.max(0, num(kerf, 4)); margine = Math.max(0, num(margine, 10)); restMinim = Math.max(0, num(restMinim, 250));
  const lista = pregateste(repere);
  if (!(PL - 2 * margine > 0 && PH - 2 * margine > 0)) return finalizeaza({ placi: [], neplasate: lista }, restMinim, "niciuna");
  const sortLatura = [...lista].sort((a, b) => Math.max(b.l, b.w) - Math.max(a.l, a.w) || b.l * b.w - a.l * a.w || a.ordine - b.ordine || a.copie - b.copie);
  const sortArie = [...lista].sort((a, b) => b.l * b.w - a.l * a.w || Math.max(b.l, b.w) - Math.max(a.l, a.w) || a.ordine - b.ordine || a.copie - b.copie);
  const candidati = [
    ["ghilotină / latura mare", ghilotina(sortLatura, PL, PH, kerf, margine)],
    ["ghilotină / arie", ghilotina(sortArie, PL, PH, kerf, margine)],
    ["rânduri", randuri(lista, PL, PH, kerf, margine)]
  ].map(([nume, rez]) => finalizeaza(rez, restMinim, nume));
  /* cel mai bun: cele mai puține repere neplasate, apoi cele mai puține plăci, apoi utilizarea cea mai mare */
  candidati.sort((a, b) => a.neplasate.length - b.neplasate.length || a.nrPlaci - b.nrPlaci || b.utilizare - a.utilizare);
  return candidati[0];
}

/* SVG simplu cu planul de tăiere al unei plăci (pentru print / previzualizare), fără dependențe.
   Fronturile (rol „front") sunt colorate diferit; reperele rotite sunt marcate cu ↻, cele cu fibră cu ↕. */
export function svgPlaca(p, optiuni = {}) {
  const scala = num(optiuni.latimePx, 560) / p.latime;
  const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const W = Math.round(p.latime * scala), H = Math.round(p.inaltime * scala);
  let s = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" style="border:1px solid #8a5a2b;background:#fdf9f2;max-width:100%">`;
  for (const pl of p.plasari) {
    const x = pl.x * scala, y = pl.y * scala, l = pl.l * scala, w = pl.w * scala;
    const r = pl.reper || {};
    const eticheta = `${r.nr ? r.nr + " " : ""}${r.eticheta || r.id || ""} ${Math.round(pl.l)}×${Math.round(pl.w)}${pl.rotit ? " ↻" : ""}${r.fibra ? " ↕" : ""}`;
    s += `<rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${l.toFixed(1)}" height="${w.toFixed(1)}" fill="${r.rol === "front" ? "#e8d5b5" : "#d9c6a5"}" stroke="#6d451f" stroke-width="0.8"/>`;
    if (l > 34 && w > 12) s += `<text x="${(x + 2).toFixed(1)}" y="${(y + Math.min(w - 2, 9)).toFixed(1)}" font-size="${Math.min(8, Math.max(5, w / 2)).toFixed(1)}" font-family="sans-serif" fill="#3b2a14">${esc(eticheta)}</text>`;
  }
  for (const r of p.resturi || []) {
    s += `<rect x="${(r.x * scala).toFixed(1)}" y="${(r.y * scala).toFixed(1)}" width="${(r.l * scala).toFixed(1)}" height="${(r.w * scala).toFixed(1)}" fill="none" stroke="#9aa" stroke-dasharray="3 2" stroke-width="0.6"/>`;
  }
  s += `</svg>`;
  return s;
}
