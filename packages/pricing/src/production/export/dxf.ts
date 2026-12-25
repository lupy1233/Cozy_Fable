/* Productie: desenul unei asezari pentru programele CAM (.dxf, AutoCAD R12 ASCII, cel mai larg citit). 1 unitate = 1 mm,
   placa vazuta de sus, coltul din stanga jos in (0, 0): acelasi sistem ca CncProgram, nimic oglindit. Fata a doua e alt fisier,
   desenata tot de sus, cu placa deja intoarsa; de aceea straturile spun mereu F1 = „se prelucreaza de sus”.

   Un strat pentru fiecare fel de prelucrare, cu cotele in nume (CAM-ul leaga scula de numele stratului):
     PANEL_T18                conturul inchis al placii
     VDRILL_D5_P12_F1         cercuri: gauri infundate, diametru 5, adancime 12       VDRILL_D5_THRU_F1 = de trecere
     GROOVE_W4_P8_F1          dreptunghi inchis: canal de latime 4, adancime 8
     HDRILL_D8_P30_Z9_XP      gaura in muchie: punctul de intrare + linia burghiului spre interior; Z = inaltimea axului de la
                              fata de jos; XP intra prin stanga si merge spre +X, XM prin dreapta, YP de jos, YM de sus
     INFO_TEXT                text pentru om, nu se prelucreaza
   Adancimea e si in grosimea negativa a entitatii (codul 39). In nume, virgula zecimala e „_” (R12 nu primeste punct), iar
   numele au cel mult 31 de caractere. Straturile HDRILL sunt conventia noastra: niciun CAM nu le citeste fara o regula.
   EXPERIMENTAL: fisierele nu au fost incarcate inca in programul CAM al unei masini. */
import type { CncProgram, ProgramGroove, TableEdge } from '../programs';
import { asciiText, CRLF, grooveEnds, grooveRun, num, operatorLines, type CncMeta } from './mpr';

export interface DxfOptions {
  /* prefixele straturilor, dupa ce asteapta programul CAM al firmei */
  prefixes: { panel: string; vertical: string; groove: string; side: string; text: string };
  decimal: '_' | '.';
  sideHoles: boolean;          // false = gaurile din muchii nu se deseneaza (freze pe 3 axe)
  /* cat iese dreptunghiul canalului din placa la capetele deschise. 0 = desenul are exact marginile placii: un CAM care il
     aseaza dupa margini nu muta gaurile. Cu depasire (6 mm in desenele reale facute pentru CAM) freza rotunda taie si colturile */
  grooveOverrunMm: number;
  labels: boolean;
}
export const DEFAULT_DXF_OPTIONS: DxfOptions = {
  prefixes: { panel: 'PANEL', vertical: 'VDRILL', groove: 'GROOVE', side: 'HDRILL', text: 'INFO_TEXT' }, decimal: '_', sideHoles: true, grooveOverrunMm: 0, labels: true,
};
export type DxfInput = Partial<Omit<DxfOptions, 'prefixes'>> & { prefixes?: Partial<DxfOptions['prefixes']> };

const NAME_MAX = 31;
const INTO: Record<TableEdge, { code: string; dx: number; dy: number }> = {
  LEFT: { code: 'XP', dx: 1, dy: 0 }, RIGHT: { code: 'XM', dx: -1, dy: 0 }, BOTTOM: { code: 'YP', dx: 0, dy: 1 }, TOP: { code: 'YM', dx: 0, dy: -1 },
};
/* culori AutoCAD: contur alb, gauri infundate verde, de trecere rosu, canale albastru, muchii magenta, text gri */
export const DXF_COLOR = { panel: 7, blind: 3, through: 1, groove: 5, side: 6, text: 8 };

const pair = (code: number, value: string): string => `${String(code).padStart(3)}${CRLF}${value}`;
const point = (x: number, y: number, first = 10): string[] => [pair(first, num(x)), pair(first + 10, num(y)), pair(first + 20, '0')];

/* unde ajunge un punct al programului pe desen: la fisierul unei piese ramane pe loc, pe placa intreaga e mutat (sheet-dxf.ts) */
export type DxfPlace = (x: number, y: number) => [number, number];
const SAME_PLACE: DxfPlace = (x, y) => [x, y];

export class DxfDrawing {
  readonly layers = new Map<string, number>();
  readonly entities: string[] = [];
  private readonly low = [0, 0];
  private readonly high = [0, 0];
  private put(kind: string, layer: string, body: string[]): void { this.entities.push(pair(0, kind), pair(8, layer), ...body); }
  /* numele stratului; daca iese prea lung se scurteaza prefixul, nu cotele */
  layer(prefix: string, tokens: string, color: number): string {
    const clean = asciiText(prefix, NAME_MAX).replace(/[^A-Za-z0-9$_.-]+/g, '_');
    const name = tokens ? `${clean.slice(0, NAME_MAX - tokens.length - 1).replace(/_+$/, '')}_${tokens}` : clean;
    if (!this.layers.has(name)) this.layers.set(name, color);
    return name;
  }
  closed(layer: string, points: [number, number][], thickness: number): void {
    this.put('POLYLINE', layer, [pair(66, '1'), ...point(0, 0), pair(39, num(thickness)), pair(70, '1')]);
    for (const p of points) {
      this.put('VERTEX', layer, point(p[0], p[1]));
      for (const k of [0, 1]) { this.low[k] = Math.min(this.low[k], p[k]); this.high[k] = Math.max(this.high[k], p[k]); }
    }
    this.put('SEQEND', layer, []);
  }
  circle(layer: string, x: number, y: number, radius: number, thickness: number): void { this.put('CIRCLE', layer, [pair(39, num(thickness)), ...point(x, y), pair(40, num(radius))]); }
  mark(layer: string, x: number, y: number): void { this.put('POINT', layer, point(x, y)); }
  line(layer: string, x0: number, y0: number, x1: number, y1: number): void { this.put('LINE', layer, [...point(x0, y0), ...point(x1, y1, 11)]); }
  text(layer: string, x: number, y: number, height: number, value: string): void { this.put('TEXT', layer, [...point(x, y), pair(40, num(height)), pair(1, value)]); }
  render(): string {
    /* stratul 0 exista in orice desen AutoCAD */
    const layerTable = [['0', DXF_COLOR.panel] as [string, number], ...this.layers].flatMap(([name, color]) => [pair(0, 'LAYER'), pair(2, name), pair(70, '0'), pair(62, String(color)), pair(6, 'CONTINUOUS')]);
    return [
      pair(0, 'SECTION'), pair(2, 'HEADER'), pair(9, '$ACADVER'), pair(1, 'AC1009'),
      pair(9, '$EXTMIN'), ...point(this.low[0], this.low[1]), pair(9, '$EXTMAX'), ...point(this.high[0], this.high[1]), pair(0, 'ENDSEC'),
      pair(0, 'SECTION'), pair(2, 'TABLES'),
      pair(0, 'TABLE'), pair(2, 'LTYPE'), pair(70, '1'), pair(0, 'LTYPE'), pair(2, 'CONTINUOUS'), pair(70, '0'), pair(3, 'Solid line'), pair(72, '65'), pair(73, '0'), pair(40, '0'), pair(0, 'ENDTAB'),
      pair(0, 'TABLE'), pair(2, 'LAYER'), pair(70, String(this.layers.size + 1)), ...layerTable, pair(0, 'ENDTAB'), pair(0, 'ENDSEC'),
      pair(0, 'SECTION'), pair(2, 'BLOCKS'), pair(0, 'ENDSEC'),
      pair(0, 'SECTION'), pair(2, 'ENTITIES'), ...this.entities, pair(0, 'ENDSEC'), pair(0, 'EOF'),
    ].join(CRLF) + CRLF;
  }
}

/* dreptunghiul canalului: linia de centru ± jumatate de latime */
function grooveCorners(g: ProgramGroove, lx: number, ly: number, overrun: number): [number, number][] {
  const r = grooveEnds(grooveRun(g, lx, ly), overrun, 0), length = Math.hypot(r.x1 - r.x0, r.y1 - r.y0) || 1;
  const nx = (-(r.y1 - r.y0) / length) * (g.width / 2), ny = ((r.x1 - r.x0) / length) * (g.width / 2);
  return [[r.x0 - nx, r.y0 - ny], [r.x1 - nx, r.y1 - ny], [r.x1 + nx, r.y1 + ny], [r.x0 + nx, r.y0 + ny]];
}

export const dxfOptions = (options: DxfInput = {}): DxfOptions => ({ ...DEFAULT_DXF_OPTIONS, ...options, prefixes: { ...DEFAULT_DXF_OPTIONS.prefixes, ...options.prefixes } });

/* conturul, gaurile si canalele de pe fata de sus; `place` = doar rotatie si mutare, niciodata oglindire.
   machining = false: doar conturul (piesa cu o eroare se taie, dar nu se gaureste) */
export function drawProgram(drawing: DxfDrawing, program: CncProgram, o: DxfOptions, place: DxfPlace = SAME_PLACE, machining = true): void {
  const { lx, ly, lz } = program;
  const n = (v: number) => num(v, 2).replace('.', o.decimal);
  const placed = (points: [number, number][]) => points.map(([x, y]) => place(x, y));
  drawing.closed(drawing.layer(o.prefixes.panel, `T${n(lz)}`, DXF_COLOR.panel), placed([[0, 0], [lx, 0], [lx, ly], [0, ly]]), -lz);
  if (!machining) return;
  for (const h of program.drills) {
    const name = drawing.layer(o.prefixes.vertical, `D${n(h.d)}_${h.through ? 'THRU' : `P${n(h.depth)}`}_F1`, h.through ? DXF_COLOR.through : DXF_COLOR.blind);
    const [x, y] = place(h.x, h.y);
    drawing.circle(name, x, y, h.d / 2, -(h.through ? lz : h.depth));
  }
  for (const g of program.grooves) drawing.closed(drawing.layer(o.prefixes.groove, `W${n(g.width)}_P${n(g.depth)}_F1`, DXF_COLOR.groove), placed(grooveCorners(g, lx, ly, o.grooveOverrunMm)), -g.depth);
}

export function dxfForProgram(program: CncProgram, meta: CncMeta, options: DxfInput = {}): string {
  const o = dxfOptions(options), drawing = new DxfDrawing();
  const { lx, ly, lz } = program;
  const n = (v: number) => num(v, 2).replace('.', o.decimal);
  drawProgram(drawing, program, o);
  if (o.sideHoles) for (const h of program.sideDrills) {
    const into = INTO[h.edge];
    const name = drawing.layer(o.prefixes.side, `D${n(h.d)}_P${n(h.depth)}_Z${n(h.z)}_${into.code}`, DXF_COLOR.side);
    drawing.mark(name, h.x, h.y);
    drawing.line(name, h.x, h.y, h.x + into.dx * h.depth, h.y + into.dy * h.depth);
  }
  if (o.labels) {
    /* textul sta in interiorul placii: in afara ei ar muta desenul la programele care il aseaza dupa margini */
    const name = drawing.layer(o.prefixes.text, '', DXF_COLOR.text);
    const text = operatorLines(program, meta);
    const lines = [...text.slice(0, 1), `${num(lx)} x ${num(ly)} x ${num(lz)} mm`, ...text.slice(1)].map((t) => t.replace(/%/g, ' '));
    const longest = Math.max(...lines.map((t) => t.length));
    const height = Math.max(0.5, Math.min(12, (lx * 0.9) / longest, ly / (lines.length * 1.6 + 2)));
    lines.forEach((t, i) => drawing.text(name, lx * 0.05, ly / 2 + height * 1.6 * ((lines.length - 1) / 2 - i) - height / 2, Math.round(height * 10) / 10, t));
  }
  return drawing.render();
}

export function dxfWarnings(program: CncProgram, options: DxfInput = {}): string[] {
  const out: string[] = [];
  if (program.sideDrills.length) {
    out.push(options.sideHoles === false
      ? 'Găurile din muchii NU sunt în desen: faceți-le după fișa piesei.'
      : 'Găurile din muchii sunt desenate pe straturi separate (HDRILL…), pe care programul CAM nu le folosește fără o regulă proprie.');
  }
  if (program.grooves.some((g) => { const r = grooveRun(g, program.lx, program.ly); return r.openStart || r.openEnd; })) {
    const over = options.grooveOverrunMm ?? DEFAULT_DXF_OPTIONS.grooveOverrunMm;
    out.push(over > 0
      ? `Canalul iese cu ${num(over, 1)} mm din placă la capetele deschise: așezați desenul după stratul plăcii, nu după marginile desenului.`
      : 'Canalul e desenat până la muchia plăcii: dacă îl frezați ca buzunar, colțurile de la capete rămân rotunjite; lăsați freza să iasă din placă.');
  }
  return out;
}
