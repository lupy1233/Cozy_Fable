/* Productie: placa intreaga pentru router (nesting), un DXF pe fiecare placa din plan: conturul pieselor la cota de TAIERE,
   gaurile si canalele de pe fata de sus. Straturile sunt aceleasi ca la fisierul unei piese (dxf.ts), deci regula facuta o data
   in programul CAM merge la amandoua. Conturul placii e doar informativ (INFO_SHEET): coltul din stanga jos e in (0, 0).

   Ce nu poate face routerul dintr-o trecere se spune in avertizari: gaurile din muchii si fata a doua.
   Piesa se aseaza pe placa doar prin rotatie cu 90 de grade si mutare, niciodata in oglinda (testul reface fiecare gaura). */
import { DEFAULT_CUT_SETTINGS, optimizeCutting } from '../optimizer';
import { firstPlacement, programsFor, type CncProgram, type ProgramOptions } from '../programs';
import type { CutMaterialPlan, CutPlacement, CutPlan, CutSheet, ProductionModel, ProductionPart } from '../types';
import { blockedParts } from '../validate';
import { programProblems } from './cnc';
import { drawProgram, DXF_COLOR, DxfDrawing, dxfOptions, type DxfInput, type DxfPlace } from './dxf';
import { asciiText, num } from './mpr';
import { safeFileName } from './zip';

export interface RouterOptions {
  /* diametrul frezei care taie conturul = distanta dintre piese; planul se reface cu ea. Lipsa = planul de debitare, neschimbat */
  cutterMm?: number;
  flipAxis?: ProgramOptions['flipAxis'];
  /* masina firmei da ambele fete dintr-o trecere: piesa are un singur program, deci nu exista „_2” */
  onePass?: ProgramOptions['onePass'];
  dxf?: DxfInput;
}
export interface RouterFile { name: string; content: string; materialId: string; sheet: number; repeat: number; pieces: number }
export interface RouterResult { files: RouterFile[]; plan: CutPlan; warnings: string[] }
export const DEFAULT_CUTTER_MM = 12;

/* placa piesei fara prelucrari: doar conturul, cu lungimea pe X */
const blank = (part: ProductionPart): CncProgram => ({
  partId: part.id, name: part.id, side: 1, sides: 1, faceUp: 'A', lx: part.cutLength, ly: part.cutWidth, lz: part.thickness, rotated: false, flip: null,
  edges: { LEFT: 'W1', RIGHT: 'W2', BOTTOM: 'L1', TOP: 'L2' }, drills: [], sideDrills: [], grooves: [],
});

/* programul are latura lunga pe X; pe placa, X e fibra. Cand cele doua nu se potrivesc, piesa se roteste cu 90 de grade */
export function sheetPlace(program: Pick<CncProgram, 'rotated' | 'ly'>, at: CutPlacement): DxfPlace {
  if (program.rotated === at.rotated) return (x, y) => [at.x + x, at.y + y];
  return (x, y) => [at.x + program.ly - y, at.y + x];
}

function sheetDrawing(sheet: CutSheet, material: string, thickness: number, find: (id: string) => { part: ProductionPart; program: CncProgram; machining: boolean }, input: DxfInput): string {
  const o = dxfOptions(input), drawing = new DxfDrawing();
  const { length: L, width: W } = sheet;
  drawing.closed(drawing.layer('INFO_SHEET', '', DXF_COLOR.text), [[0, 0], [L, 0], [L, W], [0, W]], 0);
  for (const at of sheet.pieces) {
    const { program, machining } = find(at.partId);
    drawProgram(drawing, program, o, sheetPlace(program, at), machining);
  }
  if (o.labels) {
    const layer = drawing.layer(o.prefixes.text, '', DXF_COLOR.text);
    const write = (x: number, y: number, room: number, tall: number, text: string, most: number) => {
      const height = Math.round(Math.max(3, Math.min(most, room / Math.max(1, text.length), tall * 0.4)) * 10) / 10;
      drawing.text(layer, x, y, height, text.replace(/%/g, ' '));
    };
    for (const at of sheet.pieces) write(at.x + at.l * 0.05, at.y + at.w * 0.3, at.l * 0.9, at.w, asciiText(`${at.partId} ${num(at.l, 1)}x${num(at.w, 1)}`, 40), 24);
    /* titlul sta in marginea de jos a placii, unde nu e nicio piesa */
    const low = Math.min(W, ...sheet.pieces.map((p) => p.y));
    if (low >= 6) write(20, low * 0.3, L * 0.9, low, asciiText(`${material} ${num(thickness, 1)} mm, placa ${sheet.index}${sheet.repeat > 1 ? `, ${sheet.repeat} bucati la fel` : ''}`, 120), Math.min(12, low * 0.5));
  }
  return drawing.render();
}

/** toate placile unui proiect; o placa care se taie de mai multe ori la fel are un singur fisier, cu „x2” in nume */
export function routerFiles(model: ProductionModel, plan: CutPlan, options: RouterOptions = {}): RouterResult {
  const cutter = options.cutterMm ?? plan.settings.kerfMm;
  if (!Number.isFinite(cutter) || cutter < 0 || cutter > 50) throw new Error(`diametru de freza imposibil: ${String(options.cutterMm)}`);
  const used = cutter === plan.settings.kerfMm ? plan : optimizeCutting(model.parts, model.materials, { ...DEFAULT_CUT_SETTINGS, ...plan.settings, kerfMm: cutter });
  const parts = new Map(model.parts.map((p) => [p.id, p])), materials = new Map(model.materials.map((m) => [m.id, m]));
  const wrong = blockedParts(model);
  const ready = new Map<string, { part: ProductionPart; program: CncProgram; machining: boolean }>();
  const second = new Set<string>(), sides = new Set<string>(), over = new Set<string>(), problems: string[] = [];
  const find = (id: string) => {
    let hit = ready.get(id);
    if (!hit) {
      const part = parts.get(id);
      if (!part) throw new Error(`planul are o piesa necunoscuta: ${id}`);
      const machining = !wrong.has(id), programs = machining ? programsFor(part, { flipAxis: options.flipAxis, programSize: 'CUT' }) : [];
      if (programs.length > 1) second.add(id);
      /* freza nu ajunge de dedesubt: in sus sta fata cu mai multe gauri, iar eticheta arata placa asa cum o vede programul de gaurit */
      if (options.onePass && programs[0] && firstPlacement(part, options).faceUp !== programs[0].faceUp) over.add(id);
      if (programs[0]?.sideDrills.length) sides.add(id);
      for (const text of programs[0] ? programProblems(programs[0]) : []) problems.push(`${id}: ${text}`);
      hit = { part, program: programs[0] ?? blank(part), machining };
      ready.set(id, hit);
    }
    return hit;
  };

  const files: RouterFile[] = [], names = new Set<string>();
  const nameFor = (m: CutMaterialPlan, sheet: CutSheet): string => {
    const material = materials.get(m.materialId), code = safeFileName(material?.code || material?.name || m.materialId, 'material', 30);
    const base = `${code}-${num(material?.thickness ?? 0, 1).replace('.', '_')}mm_placa-${String(sheet.index).padStart(2, '0')}${sheet.repeat > 1 ? `_x${sheet.repeat}` : ''}`;
    let name = `${base}.dxf`;
    /* doua materiale cu acelasi cod nu isi calca fisierele */
    for (let k = 2; names.has(name.toLowerCase()); k++) name = `${base}-${k}.dxf`;
    names.add(name.toLowerCase());
    return name;
  };
  for (const m of used.materials) {
    const material = materials.get(m.materialId);
    for (const sheet of m.sheets) {
      files.push({
        name: nameFor(m, sheet), content: sheetDrawing(sheet, material?.name ?? m.materialId, material?.thickness ?? 0, find, options.dxf ?? {}),
        materialId: m.materialId, sheet: sheet.index, repeat: sheet.repeat, pieces: sheet.pieces.length,
      });
    }
  }

  const list = (ids: Iterable<string>): string => { const all = [...ids]; return all.length > 12 ? `${all.slice(0, 12).join(', ')} și încă ${all.length - 12}` : all.join(', '); };
  const warnings = [...problems];
  const bare = model.parts.filter((p) => p.ops.length && wrong.has(p.id) && ready.has(p.id)).map((p) => p.id);
  if (bare.length) warnings.push(`Doar conturul, fără găuri (piese cu erori): ${list(bare)}.`);
  if (used.materials.some((m) => m.unplaced.length)) warnings.push(`Nu încap pe placă: ${list(new Set(used.materials.flatMap((m) => m.unplaced.map((u) => u.partId))))}.`);
  if (sides.size) warnings.push(`Găurile din muchii nu sunt în aceste fișiere (${sides.size} ${sides.size === 1 ? 'reper' : 'repere'}): se fac după tăiere, cu programul piesei sau cu șablonul.`);
  if (second.size) warnings.push(`Mai au găuri și pe fața a doua: ${list(second)}. Se fac după întoarcere, ${options.onePass ? 'după fișa piesei' : 'cu programul „_2” al piesei'}.`);
  /* toate, oricate ar fi: in alt loc nu scrie care sunt */
  if (over.size) warnings.push(`Pe desen stă în sus fața cu mai multe găuri. La piesele acestea, pe etichetă este cealaltă: ${[...over].join(', ')}.`);
  warnings.push(`Între piese sunt ${num(cutter, 1)} mm: taie conturul pe exterior, cu o freză de cel mult atât.`);
  return { files, plan: used, warnings };
}
