import { production } from '@marketplace/pricing';

// Date inventate pentru testele paginii Productie: trei corpuri mici, scrise de mana, ca fiecare stare sa fie sigur acolo
// (motorul adevarat nu da erori pe proiectul-exemplu). C1 = in regula, usa cu balamale; C2 = o piesa cu eroare; C3 = o
// eroare a corpului, fara piesa.
type Part = production.ProductionPart;
const NO_EDGES: production.EdgeBands = { L1: '', L2: '', W1: '', W2: '' };
// placa in picioare, cu fata A spre interiorul corpului (ca o laterala stanga)
const FRAME: production.PartFrame = { origin: [0, 0, 0], u: '+Y', v: '+Z', n: '+X' };
const hole = (face: production.HoleOp['face'], p: number, q: number, d: number, depth: number, purpose: production.HolePurpose, jointId?: string): production.HoleOp => ({ kind: 'HOLE', face, p, q, d, depth, purpose, ...(jointId ? { jointId } : {}) });

function part(no: string, n: number, over: Partial<Part>): Part {
  const id = `${no}-${String(n).padStart(2, '0')}`;
  const length = over.length ?? 720;
  const width = over.width ?? 560;
  return {
    id, cabinetId: `cab-${no}`, cabinetNo: no, reperId: null, name: 'Laterală', kind: 'SIDE', mat: 'corp', materialId: 'm-alb', materialName: 'PAL alb de probă 18', materialCode: 'P-01', materialKind: 'pal',
    thickness: 18, length, width, cutLength: length, cutWidth: width, grain: false, edges: { ...NO_EDGES, L1: '0.4' }, perCabinet: 1, quantity: 1, boardKeys: [`${id}:0`], frames: [FRAME], ops: [], ...over,
  };
}
const cabinet = (no: string, name: string, parts: Part[], over: Partial<production.ProductionCabinet> = {}): production.ProductionCabinet => ({
  id: `cab-${no}`, no, name, type: 'jos_usi', shape: 'standard', roomId: 'r1', roomName: 'Bucătărie', quantity: 1, W: 600, H: 720, D: 560, G: 18, plinth: 0, suspended: false,
  partIds: parts.map((p) => p.id), hardware: [], motions: [], doors: [], drawers: [], support: 'FULL', ...over,
});

/** o suma de bani sau doar moneda ei („12 lei”, „RON 12.00”, „3,900 EUR”): productia nu arata preturi nimanui. Se cauta element cu
    element, cu `queryAllByText`: `textContent` lipeste vecinii („12 lei” langa „4” da „12 lei4”), iar suma nu se mai vede */
export const MONEY = /(\b|\d)(lei|ron|euro?)(\b|\d)|€/i;

export function sampleProduction(over: Partial<production.ProductionDto> = {}): production.ProductionDto {
  const c1 = [
    part('C1', 1, { position: 'LEFT', ops: [hole('A', 37, 9, 5, 13, 'CAM_BOLT_FACE', 'j1'), hole('A', 500, 37, 5, 13, 'SHELF_PIN'), hole('B', 60, 60, 5, 10, 'OTHER')] }),
    part('C1', 2, { position: 'RIGHT', ops: [hole('A', 37, 9, 5, 13, 'CAM_BOLT_FACE', 'j2')] }),
    part('C1', 3, { name: 'Poliță', kind: 'SHELF', length: 564, width: 540, cutLength: 564, cutWidth: 540 }),
    part('C1', 4, { name: 'Ușă', kind: 'DOOR', mat: 'front', hinge: 'LEFT', materialId: 'm-stejar', materialName: 'PAL stejar de probă 18', grain: true, length: 716, width: 596, cutLength: 712, cutWidth: 592, edges: { L1: '2', L2: '2', W1: '2', W2: '2' }, ops: [hole('B', 100, 22.5, 35, 13, 'HINGE_CUP')] }),
  ];
  const c2 = [
    part('C2', 1, { position: 'LEFT', ops: [hole('A', 37, 9, 5, 13, 'CAM_BOLT_FACE')] }),
    // gaura iese din placa: piesa are eroare
    part('C2', 2, { position: 'RIGHT', ops: [hole('A', 719, 9, 5, 13, 'CAM_BOLT_FACE')] }),
  ];
  const c3 = [part('C3', 1, { name: '=Panou', kind: 'END_PANEL', ops: [hole('A', 100, 100, 8, 12, 'DOWEL_FACE')] })];
  const parts = [...c1, ...c2, ...c3];
  const piece = (p: Part, x: number, y: number): production.CutPlacement => ({ partId: p.id, x, y, l: p.cutLength, w: p.cutWidth, rotated: false });
  return {
    model: {
      version: 1,
      cabinets: [
        cabinet('C1', 'Corp bază cu uși', c1, { doors: [{ index: 0, x0: 2, x1: 598, y0: 2, y1: 718, hinge: 'LEFT' }] }),
        cabinet('C2', 'Corp suspendat', c2, { roomId: 'r2', roomName: 'Hol', suspended: true, H: 700 }),
        cabinet('C3', 'Panou', c3, { roomId: 'r2', roomName: 'Hol', support: 'CUT_ONLY', quantity: 2 }),
      ],
      parts,
      materials: [
        { id: 'm-alb', name: 'PAL alb de probă 18', code: 'P-01', supplier: '', kind: 'pal', thickness: 18, grain: false, sheet: { length: 2800, width: 2070 } },
        { id: 'm-stejar', name: 'PAL stejar de probă 18', code: 'P-02', supplier: '', kind: 'pal', thickness: 18, grain: true, sheet: { length: 2800, width: 2070 } },
      ],
      issues: [
        { code: 'HANDLE_TEMPLATE', severity: 'INFO', cabinetId: 'cab-C1', cabinetNo: 'C1', message: 'Mânerele nu au găuri în program.' },
        { code: 'HOLE_OUTSIDE', severity: 'ERROR', cabinetId: 'cab-C2', cabinetNo: 'C2', partId: 'C2-02', params: { d: 5, board: 'Laterală' }, message: 'O gaură de Ø5 mm iese din placa „Laterală”.' },
        { code: 'UNKNOWN_PIECE', severity: 'ERROR', cabinetId: 'cab-C3', cabinetNo: 'C3', params: { name: 'Panou' }, message: 'Piesa „Panou” nu are o regulă de așezare.' },
        { code: 'HOLES_CLOSE', severity: 'WARN', cabinetId: 'cab-C1', cabinetNo: 'C1', partId: 'C1-02', params: { board: 'Laterală', wall: 1.5 }, message: 'Între două găuri din placa „Laterală” rămân doar 1.5 mm.' },
      ],
    },
    plan: {
      version: 1,
      settings: { kerfMm: 4, marginMm: 10, minOffcutMm: 250 },
      materials: [
        {
          materialId: 'm-alb',
          sheets: [{ index: 1, length: 2800, width: 2070, repeat: 3, pieces: [piece(c1[0], 10, 10), piece(c1[1], 734, 10), piece(c2[0], 1458, 10)], offcuts: [{ x: 10, y: 580, l: 2780, w: 1480 }], cuts: [], usage: 0.21 }],
          sheetCount: 3, pieceCount: 9, usage: 0.21, cutLengthM: 12.4, unplaced: [{ partId: 'C3-01', count: 1 }],
        },
        { materialId: 'm-stejar', sheets: [{ index: 1, length: 2800, width: 2070, repeat: 1, pieces: [piece(c1[3], 10, 10)], offcuts: [], cuts: [], usage: 0.07 }], sheetCount: 1, pieceCount: 1, usage: 0.07, cutLengthM: 4, unplaced: [] },
      ],
    },
    rules: production.DEFAULT_PRODUCTION_RULES,
    fingerprint: 'AB12CD34',
    source: 'DRAFT',
    versionNo: null,
    rulesSource: 'COMPANY',
    projectNumber: 'OF-0007',
    projectTitle: 'Proiect de probă',
    ...over,
  };
}
