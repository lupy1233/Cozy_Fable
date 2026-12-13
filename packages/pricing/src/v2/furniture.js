/* OR-P (D-OR-32): geometria pieselor fara corp facute din placi — pat, masa, banca, taburet, oglinda.
   O cheama calculeazaCorp (engine.js), inaintea formelor cu carcasa; restul calculului (cant din muchii, arii, costuri,
   feronerie din retete, manopera A si B, adaosul) e cel al corpurilor. Fiecare piesa isi stie locul (`at`: x de la latura
   stanga, y de la podea, z fata de mijloc) pentru desen; picioarele si sticla oglinzii se deseneaza din `desen`, fara pret.
   Cotele: latimea / adancimea = gabaritul piesei, inaltimea = inaltimea piesei (la pat: varful tabliei). */
import { BED_BASES, BED_STORAGES, BENCH_STYLES, FURNITURE_LEGS_MAX, FURNITURE_LEGS_MIN, TABLE_SHAPES } from "./furniture-types";

/* inaltimea cadrului de pat (fara / cu lada sau sertare), latimea sipcilor de rama (masa, taburet, oglinda) */
export const BED_FRAME_MM = 300, BED_FRAME_STORAGE_MM = 350, BED_RAIL_MM = 60, BED_BEAM_MM = 100, BED_SINGLE_BASE_MAX_MM = 1200;
export const TABLE_APRON_MM = 80, TABLE_APRON_INSET_MM = 70, STOOL_APRON_MM = 60, STOOL_APRON_INSET_MM = 40;
export const BENCH_RAIL_MM = 100, MIRROR_FRAME_MM = 50, MIRROR_OVERLAP_MM = 10, LEG_DRAW_MM = 50;

const E04 = { l1: "0.4", l2: "", w1: "", w2: "" };
const TOT04 = { l1: "0.4", l2: "0.4", w1: "0.4", w2: "0.4" };
const LUNGI04 = { l1: "0.4", l2: "0.4", w1: "", w2: "" };
const FARA = { l1: "", l2: "", w1: "", w2: "" };

/* optiunile piesei: implicitele tipului peste care vine `piesa` de pe corp; o valoare in afara listei cade pe implicit */
export function optiuniPiesa(def, corp) {
  const imp = (def.implicite && typeof def.implicite.piesa === "object" && def.implicite.piesa) || {};
  const dat = corp && corp.piesa && typeof corp.piesa === "object" && !Array.isArray(corp.piesa) ? corp.piesa : {};
  const din = (k, lista) => (lista.includes(dat[k]) ? dat[k] : imp[k]);
  const bool = k => (typeof dat[k] === "boolean" ? dat[k] : !!imp[k]);
  const nrPicioare = Number.isInteger(dat.picioare) && dat.picioare >= FURNITURE_LEGS_MIN && dat.picioare <= FURNITURE_LEGS_MAX ? dat.picioare : (imp.picioare || 4);
  return {
    depozitare: din("depozitare", BED_STORAGES) || "NONE",
    baza: din("baza", BED_BASES) || "LAMELE",
    forma: din("forma", TABLE_SHAPES) || "RECTANGULAR",
    stil: din("stil", BENCH_STYLES) || "SIMPLE",
    tablie: bool("tablie"), tapitat: bool("tapitat"), rama: bool("rama"),
    picioare: nrPicioare
  };
}

/* ctx: { forma, def, corp, W, H, D, G, reguli, inc, panouri, panouriFront, ev, adImbinare, avertizari }
   intoarce: ore in plus, usile / sertarele / politele puse (pentru manopera pe operatii) si piesele de desen */
export function geometrieMobilier(ctx) {
  const { forma, def, corp, W, H, D, G, reguli, inc, panouri, panouriFront, ev, adImbinare, avertizari } = ctx;
  const ps = optiuniPiesa(def, corp);
  const desen = [];
  let ore = 0, usi = 0, sertare = 0, polite = 0;
  const piesa = (nume, l1, l2, buc, ax, role, at, muchii, mat = "corp") =>
    panouri.push({ nume, l1: Math.round(l1), l2: Math.round(l2), buc, mat, role, ax, at, muchii: { ...muchii } });
  const picioare = (n, hPicior, site) => {
    ev("FURNITURE_LEG", n, { site });
    /* desenul: picioarele in colturi (si la mijlocul laturilor lungi peste 4) */
    const xs = [LEG_DRAW_MM, W - LEG_DRAW_MM], zs = [D / 2 - LEG_DRAW_MM, -(D / 2 - LEG_DRAW_MM)];
    const puncte = [];
    for (const x of xs) for (const z of zs) puncte.push({ x, z });
    for (let i = 4; i < n; i++) puncte.push({ x: W / 2, z: (i % 2 ? -1 : 1) * (D / 2 - LEG_DRAW_MM) });
    puncte.slice(0, n).forEach(p => desen.push({ nume: "Picior", role: "LEG", mat: "corp", x: p.x, y: hPicior / 2, z: p.z, w: LEG_DRAW_MM, h: hPicior, d: LEG_DRAW_MM }));
  };

  if (forma === "pat") {
    const hc = ps.depozitare === "NONE" ? BED_FRAME_MM : BED_FRAME_STORAGE_MM;
    const lLat = ps.tablie ? D - G : D;
    const zLat = ps.tablie ? G / 2 : 0;
    const lInt = D - 2 * G, wInt = W - 2 * G;
    piesa("Laterală pat", lLat, hc, 2, "DH", "SIDE", [{ x: G / 2, y: hc / 2, z: zLat }, { x: W - G / 2, y: hc / 2, z: zLat }], { l1: "0.4", l2: "", w1: "0.4", w2: "" });
    piesa("Capăt pat (picioare)", wInt, hc, 1, "WH", "BACK", [{ x: W / 2, y: hc / 2, z: D / 2 - G / 2 }], E04);
    if (ps.tablie) piesa("Tăblie", W, H, 1, "WH", "BACK", [{ x: W / 2, y: H / 2, z: -D / 2 + G / 2 }], { l1: "0.4", l2: "", w1: "0.4", w2: "0.4" });
    else piesa("Capăt pat (cap)", wInt, hc, 1, "WH", "BACK", [{ x: W / 2, y: hc / 2, z: -D / 2 + G / 2 }], E04);
    const ySprijin = hc - 100;
    piesa("Riglă sprijin somieră", lInt, BED_RAIL_MM, 2, "DH", "DIVIDER", [{ x: G + G / 2, y: ySprijin, z: 0 }, { x: W - G - G / 2, y: ySprijin, z: 0 }], FARA);
    const dublu = wInt > BED_SINGLE_BASE_MAX_MM;
    if (dublu) {
      piesa("Traversă centrală pat", lInt, BED_BEAM_MM, 1, "DH", "DIVIDER", [{ x: W / 2, y: ySprijin - BED_BEAM_MM / 2 + BED_RAIL_MM / 2, z: 0 }], FARA);
      /* picioarele de sprijin ale traversei: picioarele reglabile ale corpurilor, la pretul de baza (inaltimea lor nu e o
         inaltime de soclu din catalog: fara varianta pe inaltime, deci fara avertizarea „nu exista pret pentru lungimea …”) */
      ev("LEG", 2, { socle: "picioare" });
    }
    ev("BED_BASE", dublu ? 2 : 1, { site: ps.baza });
    if (ps.depozitare === "LIFT_UP") {
      piesa("Fund ladă pat", wInt, lInt, 1, "WD", "BOTTOM", [{ x: W / 2, y: 40, z: 0 }], FARA, "pfl");
      ev("BED_LIFT", 1);
    } else if (ps.depozitare === "DRAWERS") {
      /* 4 sertare, cate 2 pe fiecare latura lunga; glisierele pe jumatatea latimii patului */
      const lFront = lInt / 2 - 4, hFront = hc - 60;
      const at = [];
      for (const x of [0, W]) for (const z of [lInt / 4, -lInt / 4]) at.push({ x, y: hc / 2, z });
      panouriFront({ nume: "Front sertar pat", l1: lFront, l2: hFront, mat: "front", ax: "DH", at }, "DRAWER_FRONT", 4);
      const lungimi = reguli.ballSlideLengths;
      const L = lungimi.find(l => l <= W / 2 - G - 50) || lungimi[lungimi.length - 1];
      const hCutie = reguli.drawerBoxHeightMm;
      piesa("Laterală cutie sertar pat", L, hCutie, 8, "WH", "DRAWER_BOX", undefined, E04);
      piesa("Față/spate cutie sertar pat", Math.max(lFront - 30, 100), hCutie, 8, "DH", "DRAWER_BOX", undefined, E04);
      piesa("Fund sertar pat", Math.max(lFront - 30, 100), L, 4, "WD", "DRAWER_BOX", undefined, FARA, "pfl");
      ev("DRAWER", 4, { drawerSystem: "BALL_SLIDE", slideLengthMm: L });
      ev("HANDLE", 4);
      ore += inc.DRAWER_BALL * 4;
      sertare = 4;
    }
    adImbinare((ps.tablie ? 12 : 8) + (dublu ? 4 : 0));
    if (ps.tapitat) avertizari.push("Patul e tapițat: tapițeria NU e calculată — adăugați-o ca produs sau ca linie extra.");

  } else if (forma === "masa_libera") {
    piesa("Blat masă", W, D, 1, "WD", "TOP", [{ x: W / 2, y: H - G / 2, z: 0 }], TOT04);
    if (ps.rama) {
      const yR = H - G - TABLE_APRON_MM / 2, o = TABLE_APRON_INSET_MM;
      piesa("Ramă masă (lungă)", W - 2 * o, TABLE_APRON_MM, 2, "WH", "BACK", [{ x: W / 2, y: yR, z: D / 2 - o }, { x: W / 2, y: yR, z: -(D / 2 - o) }], E04);
      piesa("Ramă masă (scurtă)", D - 2 * o - 2 * G, TABLE_APRON_MM, 2, "DH", "SIDE", [{ x: o + G / 2, y: yR, z: 0 }, { x: W - o - G / 2, y: yR, z: 0 }], E04);
      adImbinare(8);
    }
    picioare(ps.picioare, H - G, "TABLE");
    if (ps.forma === "ROUND") avertizari.push("Masă rotundă: placa și cantul s-au calculat pe dreptunghiul blatului — de verificat.");
    if (ps.forma === "EXTENDABLE") avertizari.push("Masă extensibilă: mecanismul de extensie și blatul suplimentar NU sunt incluse — adăugați-le ca linie extra.");

  } else if (forma === "banca") {
    piesa("Șezut bancă", W, D, 1, "WD", "TOP", [{ x: W / 2, y: H - G / 2, z: 0 }], TOT04);
    piesa("Laterală bancă", H - G, D, 2, "HD", "SIDE", [{ x: G / 2, y: (H - G) / 2, z: 0 }, { x: W - G / 2, y: (H - G) / 2, z: 0 }], LUNGI04);
    if (ps.stil === "WITH_STORAGE") {
      const hL = H - G - 20;
      piesa("Față / spate ladă bancă", W - 2 * G, hL, 2, "WH", "BACK", [{ x: W / 2, y: hL / 2 + 20, z: D / 2 - G / 2 }, { x: W / 2, y: hL / 2 + 20, z: -(D / 2 - G / 2) }], E04);
      piesa("Fund ladă bancă", W - 2 * G, D - 2 * G, 1, "WD", "BOTTOM", [{ x: W / 2, y: 60, z: 0 }], FARA);
      /* sezutul e capacul lazii: doua balamale */
      ev("HINGE", 2);
      usi = 1;
      adImbinare(12);
    } else {
      piesa("Traversă bancă", W - 2 * G, BENCH_RAIL_MM, 1, "WH", "BACK", [{ x: W / 2, y: H - G - BENCH_RAIL_MM / 2, z: -D / 2 + G / 2 }], E04);
      if (ps.stil === "WITH_SHOE_SPACE") {
        piesa("Poliță pantofi", W - 2 * G, Math.max(D - 30, 100), 1, "WD", "SHELF", [{ x: W / 2, y: 120, z: -15 }], E04);
        ev("SHELF", 1, { site: "SHELF" });
        polite = 1;
      }
      adImbinare(8);
    }
    if (ps.tapitat) avertizari.push("Șezutul băncii e tapițat: tapițeria NU e calculată — adăugați-o ca produs sau ca linie extra.");

  } else if (forma === "taburet") {
    piesa("Șezut taburet", W, D, 1, "WD", "TOP", [{ x: W / 2, y: H - G / 2, z: 0 }], TOT04);
    if (ps.rama) {
      const yR = H - G - STOOL_APRON_MM / 2, o = STOOL_APRON_INSET_MM;
      piesa("Ramă taburet (lungă)", W - 2 * o, STOOL_APRON_MM, 2, "WH", "BACK", [{ x: W / 2, y: yR, z: D / 2 - o }, { x: W / 2, y: yR, z: -(D / 2 - o) }], E04);
      piesa("Ramă taburet (scurtă)", D - 2 * o - 2 * G, STOOL_APRON_MM, 2, "DH", "SIDE", [{ x: o + G / 2, y: yR, z: 0 }, { x: W - o - G / 2, y: yR, z: 0 }], E04);
      adImbinare(8);
    }
    picioare(ps.picioare, H - G, "STOOL");

  } else if (forma === "oglinda") {
    const lr = MIRROR_FRAME_MM;
    let gw = W, gh = H;
    if (ps.rama) {
      piesa("Ramă oglindă (verticală)", H, lr, 2, "HW", "SIDE", [{ x: lr / 2, y: H / 2, z: D / 2 - G / 2 }, { x: W - lr / 2, y: H / 2, z: D / 2 - G / 2 }], TOT04);
      piesa("Ramă oglindă (orizontală)", W - 2 * lr, lr, 2, "WH", "BACK", [{ x: W / 2, y: lr / 2, z: D / 2 - G / 2 }, { x: W / 2, y: H - lr / 2, z: D / 2 - G / 2 }], TOT04);
      piesa("Spate oglindă", H, W, 1, "HW", "BACK", [{ x: W / 2, y: H / 2, z: -D / 2 + 2 }], FARA, "pfl");
      gw = W - 2 * lr + 2 * MIRROR_OVERLAP_MM;
      gh = H - 2 * lr + 2 * MIRROR_OVERLAP_MM;
      adImbinare(4);
    }
    const m2 = Math.round(gw * gh / 1e6 * 1e4) / 1e4;
    ev("MIRROR", 1, {}, { GLASS_AREA: m2 });
    desen.push({ nume: "Oglindă", role: "MIRROR", mat: "sticla", x: W / 2, y: H / 2, z: ps.rama ? D / 2 - G - 2 : 0, w: gw, h: gh, d: 4 });
  }
  return { ore, usi, sertare, polite, desen, optiuni: ps };
}
