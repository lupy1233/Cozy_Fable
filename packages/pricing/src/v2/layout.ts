/* layoutCabinet (docs/19 §9.12): piesele motorului asezate in spatiu, in mm, din aceleasi cifre ca pretul.
   Sistem de coordonate (ca Panel3d): origine la mijlocul corpului pe X, podea la y = 0, fata la z = +D/2.
   Corpurile suspendate pornesc de la y = 0 (inaltimea pe perete o pune planul camerei).
   Testat: dimensiunile si materialul fiecarei piese = cele platite; fronturile (usi, sertare, electrocasnice) stau in fata
   corpului si sertarele nu se suprapun. Pozitiile pieselor de carcasa si ale cutiilor de sertar sunt o asezare
   rezonabila, nevazuta inca intr-un desen (OR-4 / OR-7a o verifica); coltul (L) e marcat approximate: true.
   Coltul, laturile vazute, umplerile si panourile fara corp stau unde le pune productia (production-picture.test.ts). */

export type LayoutRole =
  | 'SIDE' | 'TOP' | 'BOTTOM' | 'BACK' | 'SHELF' | 'DIVIDER' | 'DRAWER_BOX'
  | 'DOOR' | 'DRAWER_FRONT' | 'APPLIANCE_FRONT' | 'END_PANEL' | 'FILLER' | 'PLINTH' | 'WORKTOP'
  /* OR-P: piesele de desen ale mobilierului (fara pret): picioarele, sticla oglinzii, conturul produsului cumparat */
  | 'LEG' | 'MIRROR' | 'PRODUCT';

export type Vec3 = [number, number, number];

export interface PanelMotion { key: string; type: 'SLIDE' | 'ROTATE_X' | 'ROTATE_Y'; travel?: Vec3; pivot?: Vec3; angle?: number }

export interface PanelLayout {
  role: LayoutRole;
  name: string;
  component?: string;                 // componenta de front (§9.6), doar la fronturi
  mat: 'corp' | 'front' | 'pfl' | 'sticla' | 'blat';
  materialId: string | null;
  x: number; y: number; z: number;    // centrul piesei, mm
  w: number; h: number; d: number;    // dimensiunile complete pe X / Y / Z, mm
  normal: 'X' | 'Y' | 'Z';            // axa grosimii
  hinge?: 'LEFT' | 'RIGHT' | 'TOP';
  motion?: PanelMotion;               // mm si grade
}

/* OR-Z: zonele corpului (doar cand au intrat in pret), in coordonatele desenului: x fata de mijloc, y de la podea; interiorul liber */
export interface LayoutZoneCell { y0: number; y1: number; type: string; fill?: string; count: number }
export interface LayoutZoneColumn { x0: number; x1: number; cells: LayoutZoneCell[] }
export interface LayoutZones { columns: LayoutZoneColumn[] }

/* `mountMm` = la cat de podea atarna la firma lui un corp suspendat caruia nu i s-a scris inaltimea (doar cu regulile firmei) */
export interface CabinetLayout { panels: PanelLayout[]; width: number; height: number; depth: number; approximate: boolean; zones?: LayoutZones; mountMm?: number }

/* rezultatul motorului, doar campurile folosite aici */
interface EnginePiece {
  nume: string; l1: number; l2: number; buc: number; mat: string;
  role?: LayoutRole; ax?: string; arm?: number; edge?: 'FRONT' | 'BACK'; side?: 'LEFT' | 'RIGHT';
  component?: string; materialId?: string | null;
  /* OR-Z: centrul fiecarei bucati (x de la latura stanga, y de la fundul carcasei, z optional fata de mijloc) */
  at?: { x: number; y: number; z?: number; hinge?: 'LEFT' | 'RIGHT' | 'TOP' }[];
  /* corpul facut dupa regulile firmei (docs/23 §11): de unde porneste piesa si sertarele bucatilor */
  y0?: number; x0?: number; sertare?: number[];
}
interface EngineZones {
  ok: boolean;
  columns: { x0: number; x1: number; cells: { y0: number; y1: number; cell: { type: string; fill?: string }; }[] }[];
}
interface EngineMaterial { id: string; grosime?: unknown }
export interface EngineCabinetResult {
  panouri: EnginePiece[];
  W: number; H: number; D: number; grosime: number; yCarcasa: number;
  forma: string; deschidere: string; compartimente: number; suspendat: boolean;
  matCorp: EngineMaterial; matFront: EngineMaterial;
  frontPeMaterial: Record<string, { material: EngineMaterial }>;
  blatItem?: { id: string; grosime?: unknown; latime?: unknown } | null;
  costuri: { blat: number };
  zone?: EngineZones | null;
  zoneAplicate?: boolean;
  constructie?: EngineConstruction | null;
  optiuni?: { umplereSt?: unknown; umplereDr?: unknown } | null;
  /* OR-P: piesele de desen (x de la latura stanga, y de la podea, z fata de mijloc; dimensiuni complete) */
  desen?: { nume: string; role: string; mat: string; x: number; y: number; z: number; w: number; h: number; d: number }[] | null;
}

import { arrangeStandard, frontGap, frontStart, isDividerRow, isFixedNicheRow, isFixedShelfRow, isShelfRow, isStandardCabinet, type Arrangement } from '../production/arrangement';
import { drawerBoxOf, type CabinetExtras, type EngineConstruction, type EngineResult } from '../production/engine-result';
import { zoneCount } from './zones';

const SCOATERE_LATERALA = 400;
const GROSIME_PFL = 4, GROSIME_STICLA = 4, GROSIME_BLAT = 38, RETRAGERE_PLINTA = 50;

const pozitiv = (v: unknown, implicit: number): number => {
  const n = typeof v === 'number' ? v : parseFloat(String(v ?? ''));
  return Number.isFinite(n) && n > 0 ? n : implicit;
};

/* dimensiunile dupa orientare (ax: ce inseamna l1 si l2 — W latime, H inaltime, D adancime) */
function dims(ax: string, l1: number, l2: number, t: number): Pick<PanelLayout, 'w' | 'h' | 'd' | 'normal'> {
  switch (ax) {
    case 'WD': return { w: l1, h: t, d: l2, normal: 'Y' };
    case 'WH': return { w: l1, h: l2, d: t, normal: 'Z' };
    case 'HD': return { w: t, h: l1, d: l2, normal: 'X' };
    case 'DH': return { w: t, h: l2, d: l1, normal: 'X' };
    default: return { w: l2, h: l1, d: t, normal: 'Z' };   // HW: fronturile, spatele vazut
  }
}

const FRONT_AX: Record<string, string> = { PLINTH: 'WH', END_PANEL: 'HD' };

/* `extras` = ce stie corpul din ciorna si nu ajunge in rezultat (bara, partea balamalelor, sertarele sus / jos): cu ele
   desenul e exact corpul gaurit (docs/23) */
export function layoutFromResult(r: EngineCabinetResult, extras: CabinetExtras = {}): CabinetLayout {
  const { W, H, D } = r;
  const G = pozitiv(r.grosime, 18);
  const y0 = r.suspendat ? 0 : pozitiv(r.yCarcasa, 0);
  const colt = r.forma === 'colt';
  /* corpul facut dupa regulile firmei: rostul, plinta, lateralele si cutiile lui; ROST = jumatatea rostului dintre fronturi */
  const own = r.constructie ?? null, ROST = frontGap(r) / 2;
  const glisante = r.deschidere === 'glisante';
  /* usa glisanta a firmei sta in corp, pe sina ei: prima in fata, a doua in spatele ei, ca in productie. Fara regulile firmei, ca pana acum */
  const usaZ = (k: number, t: number): number => (glisante && own?.sine ? D / 2 - (((k % 2) + 0.5) * own.sine) / 2 : D / 2 + t / 2 + (glisante ? (k % 2) * t : 0));
  const out: PanelLayout[] = [];
  const grosimeFront = (p: EnginePiece): number => {
    if (p.mat === 'sticla') return GROSIME_STICLA;
    const m = (p.materialId && r.frontPeMaterial[p.materialId]?.material) || r.matFront;
    return pozitiv(m && m.grosime, G);
  };
  const grosime = (p: EnginePiece): number =>
    p.mat === 'pfl' ? GROSIME_PFL : p.mat === 'corp' ? G : grosimeFront(p);
  const toate = r.panouri.filter(p => p.l1 > 0 && p.l2 > 0 && p.buc > 0);
  /* OR-Z: piesele zonelor isi stiu locul (`at`); restul se aseaza ca pana acum */
  const cuLoc = toate.filter(p => Array.isArray(p.at) && p.at.length === p.buc);
  const piese = toate.filter(p => !cuLoc.includes(p));
  const pune = (p: EnginePiece, role: LayoutRole, d: Pick<PanelLayout, 'w' | 'h' | 'd' | 'normal'>, pos: Vec3, extra: Partial<PanelLayout> = {}) => {
    out.push({
      role, name: p.nume, ...(p.component ? { component: p.component } : {}),
      mat: p.mat as PanelLayout['mat'], materialId: p.materialId ?? null,
      x: pos[0], y: pos[1], z: pos[2], ...d, ...extra
    });
  };

  /* asezarea pe inaltime a corpului standard: aceeasi ca la gaurire (production/arrangement.ts), deci imaginea aprobata de
     client si gaurile sunt acelasi corp. O versiune mai veche decat regulile acelea ramane desenata cum a fost trimisa */
  let asezare: Arrangement | null = null;
  if (!extras.legacyArrangement && isStandardCabinet(r as unknown as EngineResult)) { try { asezare = arrangeStandard(r as unknown as EngineResult, extras); } catch { asezare = null; } }

  /* coltul: cu cat trece bratul 2 (pe peretele din dreapta, spre fata) de adancimea corpului si unde se termina. 0 = nu e colt,
     marimi imposibile sau o versiune mai veche, care ramane desenata cum a fost trimisa */
  const spate2 = colt && !extras.legacyArrangement && W > D ? toate.find(p => p.arm === 2 && p.role === 'BACK') : undefined;
  const brat = spate2 ? Math.max(0, spate2.l1 + (own?.spate ?? 4) - D) : 0, capat = D / 2 + brat;

  /* fronturile: sertarele de jos in sus, usile de sus in jos */
  const fronturi = piese.filter(p => p.mat === 'front' || p.mat === 'sticla');
  const sloturiSertar: { yJos: number; yCentru: number; x: number; w: number }[] = [];
  const sertare = fronturi.filter(p => p.component === 'DRAWER_FRONT');
  if (sertare.length) {
    const coloane = asezare?.drawers.length ? Math.max(...asezare.drawers.map(s => s.column + 1)) : Math.max(1, Math.round(W / (sertare[0].l2 + 2 * ROST)));
    const cursor = new Array(coloane).fill(y0 + ROST);
    let k = 0;
    for (const p of sertare) {
      const t = grosimeFront(p), dm = dims('HW', p.l1, p.l2, t);
      for (let i = 0; i < p.buc; i++, k++) {
        const c = k % coloane;
        const x = own ? frontStart(r, c, coloane, p.l2) + p.l2 / 2 - W / 2 : coloane > 1 ? -W / 2 + (c + 0.5) * (W / coloane) : 0;
        const loc = asezare?.drawers[k];
        if (loc) cursor[c] = y0 + loc.y0 + ROST;
        const y = cursor[c] + dm.h / 2;
        sloturiSertar.push({ yJos: cursor[c], yCentru: y, x, w: dm.w });
        pune(p, 'DRAWER_FRONT', dm, [x, y, D / 2 + t / 2], { motion: { key: `drawer-${k}`, type: 'SLIDE', travel: [0, 0, Math.round(D * 0.8)] } });
        cursor[c] += dm.h + 2 * ROST;
      }
    }
  }
  const usi = fronturi.filter(p => p.component === 'DOOR' || p.component === 'DOOR_UPPER' || p.component === 'DOOR_LOWER');
  const nrUsi = usi.reduce((s, p) => s + p.buc, 0);
  if (brat) {
    /* foaia 1 inchide bratul 1, foaia 2 sta pe bratul 2, cu fata spre stanga; se deschid impreuna (bifold) */
    usi.forEach((p, k) => {
      const t = grosimeFront(p), y = y0 + H - ROST - p.l1 / 2;
      const motion: PanelMotion = { key: 'door-0', type: 'ROTATE_Y', pivot: [-W / 2 + ROST, y, D / 2], angle: -105 };
      if (k === 0) pune(p, 'DOOR', dims('HW', p.l1, p.l2, t), [-W / 2 + ROST + p.l2 / 2, y, D / 2 + t / 2], { hinge: 'LEFT', motion });
      else pune(p, 'DOOR', dims('HD', p.l1, p.l2, t), [W / 2 - D - t / 2, y, capat - ROST - p.l2 / 2], { motion });
    });
  } else if (nrUsi) {
    const clapeta = r.forma === 'clapeta';
    const suprapuse = nrUsi > 1 && usi.every(p => p.l2 > W * 0.6);
    const latFata = colt ? Math.max(W - D, W / 2) : W;
    let k = 0, yCursor = y0 + H - ROST;
    for (const p of usi) {
      const t = grosimeFront(p), dm = dims('HW', p.l1, p.l2, t);
      for (let i = 0; i < p.buc; i++, k++) {
        let x = 0, y: number;
        if (suprapuse) { y = yCursor - dm.h / 2; yCursor -= dm.h + 2 * ROST; }
        else { x = -W / 2 + (k + 0.5) * (latFata / nrUsi); y = y0 + H - ROST - dm.h / 2; }
        const loc = asezare?.doors[k];
        if (loc) { x = (loc.x0 + loc.x1) / 2 - W / 2; y = y0 + (loc.y0 + loc.y1) / 2; }
        else if (own && nrUsi === 1) { x = -W / 2 + ROST + dm.w / 2; y = y0 + ROST + dm.h / 2; }
        const z = usaZ(k, t);
        if (clapeta) {
          pune(p, 'DOOR', dm, [x, y, z], { hinge: 'TOP', motion: { key: `door-${k}`, type: 'ROTATE_X', pivot: [x, y + dm.h / 2, D / 2], angle: -95 } });
        } else if (glisante) {
          pune(p, 'DOOR', dm, [x, y, z], { motion: { key: `door-${k}`, type: 'SLIDE', travel: [k % 2 ? -dm.w : dm.w, 0, 0] } });
        } else {
          const stanga = loc?.hinge ? loc.hinge === 'LEFT' : nrUsi === 1 || k % 2 === 0;
          const pivotX = stanga ? x - dm.w / 2 : x + dm.w / 2;
          pune(p, 'DOOR', dm, [x, y, z], { hinge: stanga ? 'LEFT' : 'RIGHT', motion: { key: `door-${k}`, type: 'ROTATE_Y', pivot: [pivotX, y, D / 2], angle: stanga ? -105 : 105 } });
        }
      }
    }
  }
  /* panoul de sine statator / frontul de electrocasnic: stivuite de jos in sus. Panoul de capat si umplerea fara corp stau la fel,
     in linia fronturilor (nu sunt latura unui corp) */
  const faraCorp = r.forma === 'front' && !extras.legacyArrangement;
  const laturi = fronturi.filter(f => f.component === 'END_PANEL' || f.component === 'FILLER');
  let yPanou = y0;
  for (const p of fronturi.filter(f => f.component === 'APPLIANCE_FRONT' || (faraCorp && laturi.includes(f)))) {
    const t = grosimeFront(p), dm = dims('HW', p.l1, p.l2, t);
    for (let i = 0; i < p.buc; i++) { pune(p, p.component as LayoutRole, dm, [0, yPanou + dm.h / 2, D / 2 - t / 2]); yPanou += dm.h + (own ? 2 * ROST : 0); }
  }
  for (const p of faraCorp ? [] : laturi) {
    const t = grosimeFront(p), sens = p.side === 'RIGHT' ? 1 : -1;
    /* masca de perete se taie mai lata, cu rezerva pentru perete; montata are cat locul ei */
    const loc = own && p.component === 'FILLER' ? pozitiv(sens > 0 ? r.optiuni?.umplereDr : r.optiuni?.umplereSt, p.l2) : p.l2;
    const dm = dims(FRONT_AX[p.component!] || 'HW', p.l1, loc, t);
    const yTop = y0 + H;
    const y = yTop - dm.h >= 0 ? yTop - dm.h / 2 : dm.h / 2;
    /* langa un panou de capat pe aceeasi latura, umplerea vine in afara lui */
    const vecin = p.component === 'FILLER' && !extras.legacyArrangement ? laturi.find(q => q.component === 'END_PANEL' && q.side === p.side) : undefined;
    const afara = vecin ? grosimeFront(vecin) : 0;
    for (let i = 0; i < p.buc; i++) {
      if (brat && sens > 0) {
        /* la colt, „dreapta” e capatul bratului 2, cu fata spre stanga */
        if (p.component === 'END_PANEL') pune(p, 'END_PANEL', { w: p.l2, h: p.l1, d: t, normal: 'Z' }, [W / 2 - p.l2 / 2, y, capat + t / 2]);
        else pune(p, 'FILLER', { w: t, h: p.l1, d: p.l2, normal: 'X' }, [W / 2 - D - t / 2, y, capat + afara + p.l2 / 2]);
      } else if (p.component === 'END_PANEL') pune(p, 'END_PANEL', dm, [sens * (W / 2 + t / 2), y, dm.d / 2 - D / 2]);
      else pune(p, 'FILLER', dm, [sens * (W / 2 + afara + dm.w / 2), y, D / 2 + t / 2]);
    }
  }
  /* plinta firmei: pe podea, cu fibra in sus (l1 = inaltimea); la capatul liber se intoarce pana la perete */
  for (const p of own ? piese.filter(f => f.role === 'PLINTH') : []) {
    const t = p.mat === 'corp' ? G : grosimeFront(p), s = own!.retragerePlinta, y = p.l1 / 2, fata = D / 2 - s;
    for (let i = 0; i < p.buc; i++) {
      if (p.ax === 'HD') pune(p, 'PLINTH', dims('HD', p.l1, p.l2, t), [(p.side === 'RIGHT' ? 1 : -1) * (W / 2 - t / 2), y, fata - t - (i + 0.5) * p.l2]);
      else if (p.arm === 2) pune(p, 'PLINTH', { w: t, h: p.l1, d: p.l2, normal: 'X' }, [W / 2 - D + s + t / 2, y, fata - t + (i + 0.5) * p.l2]);
      else pune(p, 'PLINTH', dims('HW', p.l1, p.l2, t), [-W / 2 + (p.x0 ?? 0) + (i + 0.5) * p.l2, y, fata - t / 2]);
    }
  }
  for (const p of own ? [] : fronturi.filter(f => f.component === 'PLINTH')) {
    const t = grosimeFront(p);
    if (p.arm === 2) pune(p, 'PLINTH', { w: t, h: p.l2, d: p.l1, normal: 'X' }, [W / 2 - D + RETRAGERE_PLINTA, p.l2 / 2, D / 2 + p.l1 / 2]);
    else pune(p, 'PLINTH', dims('WH', p.l1, p.l2, t), [colt ? -W / 2 + p.l1 / 2 : 0, p.l2 / 2, D / 2 - RETRAGERE_PLINTA]);
  }

  /* carcasa */
  const nc = Math.max(1, r.compartimente || 1);
  let fixa = 0;
  for (const p of piese.filter(x => (x.mat === 'corp' && x.role !== 'PLINTH') || x.mat === 'pfl' || (own && x.mat === 'front' && x.role === 'SIDE'))) {
    const t = grosime(p), role = p.role || 'SHELF', dm = dims(p.ax || 'WD', p.l1, p.l2, t);
    for (let i = 0; i < p.buc; i++) {
      if (p.arm === 2) {
        /* bratul al doilea al coltului: de-a lungul peretelui din dreapta, spre fata */
        if (role === 'BACK') pune(p, role, { w: t, h: dm.h, d: dm.w, normal: 'X' }, [W / 2 - t / 2, y0 + H / 2, -D / 2 + dm.w / 2]);
        else {
          const y = role === 'BOTTOM' ? y0 + t / 2 : role === 'TOP' ? y0 + H - t / 2 : y0 + t + (H - 2 * t) * (i + 1) / (p.buc + 1);
          pune(p, role, { w: dm.d, h: t, d: dm.w, normal: 'Y' }, [W / 2 - dm.d / 2, y, D / 2 + dm.w / 2]);
        }
        continue;
      }
      switch (role) {
        case 'SIDE':
          /* la colt, latura 2 inchide capatul bratului 2 */
          if (brat && i === 1) pune(p, role, { w: p.l2, h: p.l1, d: t, normal: 'Z' }, [W / 2 - p.l2 / 2, y0 + p.l1 / 2, capat - t / 2]);
          else pune(p, role, dm, [((p.side ? p.side === 'LEFT' : i % 2 === 0) ? -1 : 1) * (W / 2 - t / 2), y0 + (p.y0 ?? 0) + dm.h / 2, D / 2 - dm.d / 2]);
          break;
        case 'BOTTOM': pune(p, role, dm, [p.x0 !== undefined ? -W / 2 + p.x0 + dm.w / 2 : colt ? -W / 2 + G + dm.w / 2 : 0, y0 + t / 2, D / 2 - dm.d / 2]); break;
        case 'TOP': {
          const z = p.edge === 'BACK' ? -D / 2 + dm.d / 2 : D / 2 - dm.d / 2;
          pune(p, role, dm, [p.x0 !== undefined ? -W / 2 + p.x0 + dm.w / 2 : colt ? -W / 2 + G + dm.w / 2 : 0, y0 + H - t / 2, z]); break;
        }
        case 'SHELF': {
          const cols = nc > 1 && p.buc % nc === 0 && dm.w < W / 2 ? nc : 1;
          const k = p.buc / cols, c = Math.floor(i / k), j = i % k;
          let x = cols > 1 ? -W / 2 + G + (c + 0.5) * ((W - 2 * G) / cols) : (colt ? -W / 2 + G + dm.w / 2 : 0);
          let y = y0 + t + (H - 2 * t) * (j + 1) / (k + 1);
          const locuri = !asezare ? [] : isShelfRow(p as never) ? asezare.shelfCentres : isFixedShelfRow(p as never) ? asezare.fixedCentres : [];
          if (asezare && locuri.length) {
            y = y0 + locuri[Math.min(j, locuri.length - 1)];
            if (cols > 1) x = (asezare.columns[c].x0 + asezare.columns[c].x1) / 2 - W / 2;
          } else if (asezare && isFixedNicheRow(p as never) && asezare.fixedShelves.length) y = y0 + asezare.fixedShelves[Math.min(fixa++, asezare.fixedShelves.length - 1)] + G / 2;
          pune(p, role, dm, [x, y, -D / 2 + dm.d / 2]); break;
        }
        case 'DIVIDER': {
          const col = asezare && isDividerRow(p as never) && p.buc === asezare.columns.length - 1 ? asezare.columns[i] : null;
          pune(p, role, dm, [col ? col.x1 + G / 2 - W / 2 : -W / 2 + G + (i + 1) * ((W - 2 * G) / (p.buc + 1)), y0 + (col ? asezare!.dividerY0 : G) + dm.h / 2, own?.sine ? -D / 2 + dm.d / 2 : D / 2 - dm.d / 2]); break;
        }
        case 'BACK': {
          const traversa = dm.h < H / 2;   // traversa din spate a mesei
          pune(p, role, dm, [colt ? -W / 2 + dm.w / 2 : 0, p.y0 !== undefined ? y0 + p.y0 + dm.h / 2 : traversa ? y0 + H - G - dm.h / 2 : y0 + H / 2, -D / 2 + t / 2]); break;
        }
        case 'DRAWER_BOX': {
          /* cutia pe glisiere ascunse: locul ei vine din motor */
          const sertar = p.sertare?.[Math.floor((i * p.sertare.length) / p.buc)], cutie = sertar === undefined ? undefined : drawerBoxOf(r, sertar);
          const fataCutie = cutie && piese.find(q => q.role === 'DRAWER_BOX' && q.ax === 'WH' && q.sertare?.includes(cutie.sertar));
          if (cutie && fataCutie) {
            /* fata si spatele stau pe fund, cu 1 mm sub marginea de sus a lateralelor */
            const mijloc = -W / 2 + cutie.x0 + cutie.gol / 2, sus = y0 + cutie.y + cutie.h - 1, fata = D / 2;
            if (dm.normal === 'X') pune(p, role, dm, [mijloc + (i % 2 === 0 ? -1 : 1) * (fataCutie.l1 / 2 + t / 2), y0 + cutie.y + dm.h / 2, fata - dm.d / 2]);
            else if (dm.normal === 'Y') pune(p, role, dm, [mijloc, sus - fataCutie.l2 - t / 2, fata - cutie.lungime + dm.d / 2]);
            else pune(p, role, dm, [mijloc, sus - dm.h / 2, i % 2 === 0 ? fata - t / 2 : fata - cutie.lungime + t / 2]);
            break;
          }
          /* piesele cutiei, in dreptul sertarului lor */
          const per = p.sertare ? Math.max(1, Math.round(p.buc / p.sertare.length)) : sloturiSertar.length ? Math.max(1, Math.round(p.buc / sloturiSertar.length)) : 1;
          const slot = (sertar === undefined ? undefined : sloturiSertar[sertar]) ?? sloturiSertar[Math.min(sloturiSertar.length - 1, Math.floor(i / per))];
          const yJos = slot ? slot.yJos + 15 : y0 + G;
          const xs = slot ? slot.x : 0, latime = slot ? slot.w : W - 2 * G;
          if (dm.normal === 'X') pune(p, role, dm, [xs + (i % 2 === 0 ? -1 : 1) * (latime / 2 - 20), yJos + dm.h / 2, D / 2 - G - dm.d / 2]);
          else if (dm.normal === 'Y') pune(p, role, dm, [xs, yJos, D / 2 - G - dm.d / 2]);
          else pune(p, role, dm, [xs, yJos + dm.h / 2, per > 1 && i % 2 === 0 ? D / 2 - G - 10 : -D / 2 + 40]);
          break;
        }
        default: pune(p, role, dm, [0, y0 + H / 2, 0]);
      }
    }
  }

  /* OR-Z: piesele zonelor, fiecare bucata la locul ei */
  let zUsa = 0, zSertar = 0;
  for (const p of cuLoc) {
    const front = p.mat === 'front' || p.mat === 'sticla';
    const t = front ? grosimeFront(p) : grosime(p);
    const dm = dims(p.ax || (front ? 'HW' : 'WD'), p.l1, p.l2, t);
    p.at!.forEach((a, i) => {
      const x = a.x - W / 2, y = y0 + a.y;
      if (!front) {
        const role = p.role || 'SHELF';
        const z = a.z ?? ((role === 'SHELF' || (role === 'DIVIDER' && own?.sine)) && dm.d < D - 1 ? -D / 2 + dm.d / 2 : D / 2 - dm.d / 2);
        pune(p, role, dm, [x, y, z]);
        return;
      }
      /* OR-P: sertarele patului stau pe laterale (z dat) si ies spre lateral */
      if (p.component === 'DRAWER_FRONT' && a.z !== undefined) {
        pune(p, 'DRAWER_FRONT', dm, [x, y, a.z], { motion: { key: `drawer-z${zSertar++}`, type: 'SLIDE', travel: [x < 0 ? -SCOATERE_LATERALA : SCOATERE_LATERALA, 0, 0] } });
        return;
      }
      if (p.component === 'DRAWER_FRONT') {
        pune(p, 'DRAWER_FRONT', dm, [x, y, D / 2 + t / 2], { motion: { key: `drawer-z${zSertar++}`, type: 'SLIDE', travel: [0, 0, Math.round(D * 0.8)] } });
        return;
      }
      const k = zUsa++;
      const z = usaZ(i, t);
      if (a.hinge === 'TOP') pune(p, 'DOOR', dm, [x, y, z], { hinge: 'TOP', motion: { key: `door-z${k}`, type: 'ROTATE_X', pivot: [x, y + dm.h / 2, D / 2], angle: -95 } });
      else if (glisante || !a.hinge) pune(p, 'DOOR', dm, [x, y, z], { motion: { key: `door-z${k}`, type: 'SLIDE', travel: [i % 2 ? -dm.w : dm.w, 0, 0] } });
      else {
        const stanga = a.hinge === 'LEFT';
        pune(p, 'DOOR', dm, [x, y, z], { hinge: a.hinge, motion: { key: `door-z${k}`, type: 'ROTATE_Y', pivot: [stanga ? x - dm.w / 2 : x + dm.w / 2, y, D / 2], angle: stanga ? -105 : 105 } });
      }
    });
  }
  const zones: LayoutZones | undefined = r.zone && r.zone.ok && r.zoneAplicate !== false
    ? { columns: r.zone.columns.map(c => ({ x0: c.x0 - W / 2, x1: c.x1 - W / 2, cells: c.cells.map(z => ({ y0: y0 + z.y0, y1: y0 + z.y1, type: z.cell.type, ...(z.cell.fill ? { fill: z.cell.fill } : {}), count: zoneCount(z.cell as never) })) })) }
    : undefined;

  /* blatul corpului; la colt continua peste bratul 2, pana la capatul lui (pretul il numara tot asa: W + B − D) */
  if (r.blatItem && r.costuri.blat > 0) {
    const id = r.blatItem.id, t = pozitiv(r.blatItem.grosime, GROSIME_BLAT), adanc = pozitiv(r.blatItem.latime, D + 20), fata = D / 2 + 20;
    const blat = (x: number, z: number, w: number, d: number) => out.push({ role: 'WORKTOP', name: 'Blat', mat: 'blat', materialId: id, x, y: y0 + H + t / 2, z, w, h: t, d, normal: 'Y' });
    blat(0, fata - adanc / 2, W, adanc);
    if (capat > fata) blat(W / 2 - D - 20 + adanc / 2, (fata + capat) / 2, adanc, capat - fata);
  }

  /* OR-P: piesele de desen ale mobilierului */
  for (const p of r.desen || []) {
    if (!(p.w > 0 && p.h > 0 && p.d > 0)) continue;
    const role: LayoutRole = p.role === 'LEG' || p.role === 'MIRROR' ? p.role : 'PRODUCT';
    const mic = Math.min(p.w, p.h, p.d);
    const normal: PanelLayout['normal'] = mic === p.d ? 'Z' : mic === p.h ? 'Y' : 'X';
    out.push({ role, name: p.nume, mat: (p.mat === 'sticla' ? 'sticla' : 'corp'), materialId: role === 'PRODUCT' ? null : r.matCorp?.id ?? null, x: p.x - W / 2, y: y0 + p.y, z: p.z, w: p.w, h: p.h, d: p.d, normal });
  }
  /* produsul cumparat e doar un contur; sertarele patului au cutiile asezate aproximativ */
  const aproximativ = colt || r.forma === 'produs' || (r.forma === 'pat' && r.panouri.some(p => p.role === 'DRAWER_BOX'));
  return { panels: out, width: W, height: y0 + H, depth: D, approximate: aproximativ, ...(zones ? { zones } : {}), ...(typeof own?.montaj === 'number' ? { mountMm: own.montaj } : {}) };
}

/* suprafata fetei unei piese (fara grosime), mm² */
export const faceArea = (p: PanelLayout): number => (p.normal === 'X' ? p.h * p.d : p.normal === 'Y' ? p.w * p.d : p.w * p.h);

/* conversia in Panel3d (metri), pentru componenta 3D din shared; piesele interioare ale sertarelor raman afara */
const ROL_3D: Partial<Record<LayoutRole, string>> = {
  SIDE: 'SIDE', TOP: 'TOP', BOTTOM: 'BOTTOM', BACK: 'BACK', SHELF: 'SHELF', DIVIDER: 'DIVIDER',
  DRAWER_FRONT: 'DRAWER_FRONT', DOOR: 'DOOR_FRONT', APPLIANCE_FRONT: 'DOOR_FRONT',
  END_PANEL: 'SIDE', FILLER: 'SIDE', PLINTH: 'PLINTH', WORKTOP: 'DESK_TOP',
  LEG: 'LEG', MIRROR: 'BACK', PRODUCT: 'FURNITURE'
};

export interface Panel3dLike {
  role: string; x: number; y: number; z: number; w: number; h: number; d: number;
  motion?: { key: string; type: PanelMotion['type']; travel?: Vec3; pivot?: Vec3; angle?: number };
  materialId?: string | null;
  surface?: 'MIRROR' | 'FABRIC';
}

export function toPanel3d(layout: CabinetLayout): Panel3dLike[] {
  const m = (v: number) => v / 1000;
  const v3 = (v?: Vec3): Vec3 | undefined => (v ? [m(v[0]), m(v[1]), m(v[2])] : undefined);
  return layout.panels.filter(p => ROL_3D[p.role]).map(p => {
    let role = ROL_3D[p.role]!;
    if (p.role === 'DOOR' && p.hinge === 'TOP') role = 'TILT_FRONT';
    else if (p.role === 'DOOR' && p.motion?.type === 'SLIDE') role = 'SLIDING_FRONT';
    return {
      role, x: m(p.x), y: m(p.y), z: m(p.z), w: m(p.w), h: m(p.h), d: m(p.d), materialId: p.materialId,
      ...(p.role === 'MIRROR' ? { surface: 'MIRROR' as const } : p.role === 'PRODUCT' ? { surface: 'FABRIC' as const } : {}),
      ...(p.motion ? { motion: { key: p.motion.key, type: p.motion.type, travel: v3(p.motion.travel), pivot: v3(p.motion.pivot), angle: p.motion.angle } } : {})
    };
  });
}
