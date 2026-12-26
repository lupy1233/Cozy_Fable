/* Productie: fisier KDT (KDTPanelFormat, .xml) pentru masinile chinezesti de gaurit pe sase fete. Structura, ordinea campurilor
   si muchiile (Quadrant) sunt cele din 417 fisiere reale de productie: fara antet XML, CR LF, un element pe rand.
   Originea e coltul din stanga jos, X spre dreapta, Y in sus, ca in CncProgram.
     Quadrant 1 = dreapta (X1 = lungimea), 2 = stanga (X1 = 0), 3 = sus (Y1 = latimea), 4 = jos (Y1 = 0)
   Ramase nesigure: Z1 (inaltimea gaurii din muchie) nu se stie daca se masoara de la fata de jos sau de sus; in fisierele
   reale gaurile sunt practic la mijlocul grosimii, unde nu conteaza. Fata a doua e alt fisier, cu placa intoarsa.
   EXPERIMENTAL: niciun fisier scris aici nu a rulat pe o masina. */
import type { CncProgram, ProgramGroove, SideDrill, TableEdge, VerticalDrill } from '../programs';
import { CRLF, grooveEnds, grooveRun, num, offCentreSides, partTitle, stoppedNote, throughNote, type CncMeta } from './mpr';

export interface KdtProfile {
  z1From: 'BOTTOM' | 'TOP';
  /* cat iese scula din placa la capetele deschise ale canalului (4 mm in fisierele reale) */
  grooveOverrunMm: number;
  /* cat intra burghiul sub placa la gaurile de trecere. 0 = exact grosimea (dupa manualul unei masini din aceeasi familie, ea
     adauga singura restul); in fisierele reale KDT sunt 3 mm + varful burghiului de 120 de grade */
  throughExtraMm: number;
  /* muchia de aliniere (AlignmentFace). In fisierele reale difera de la piesa la piesa; cel mai des e cea de sus (y = latimea) */
  alignEdge: TableEdge;
}
export const DEFAULT_KDT_PROFILE: KdtProfile = { z1From: 'BOTTOM', grooveOverrunMm: 4, throughExtraMm: 0, alignEdge: 'TOP' };

const QUADRANT: Record<TableEdge, number> = { RIGHT: 1, LEFT: 2, TOP: 3, BOTTOM: 4 };
const n2 = (v: number) => num(v, 2);
const xmlText = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const fields = (values: Record<string, string>, indent: string): string[] => Object.entries(values).map(([k, v]) => `${indent}<${k}>${v}</${k}>`);
const cad = (typeNo: number, typeName: string, values: Record<string, string>): string[] => ['  <CAD>', ...fields({ TypeNo: String(typeNo), TypeName: typeName, ...values }, '    '), '  </CAD>'];

function vertical(h: VerticalDrill, lz: number, p: KdtProfile): string[] {
  return cad(1, 'Vertical Hole', { Depth: n2(h.through ? lz + p.throughExtraMm : h.depth), X1: n2(h.x), Y1: n2(h.y), Diameter: n2(h.d), HoleNo: '1', IntervalX: '0', IntervalY: '0' });
}
function horizontal(h: SideDrill, lz: number, p: KdtProfile): string[] {
  return cad(2, 'Horizontal Hole', {
    Depth: n2(h.depth), Quadrant: String(QUADRANT[h.edge]), X1: n2(h.x), Y1: n2(h.y), Z1: n2(p.z1From === 'TOP' ? lz - h.z : h.z), Diameter: n2(h.d),
    HoleNo: '1', IntervalX: '0', IntervalY: '0', IntervalZ: '0',
  });
}
function groove(g: ProgramGroove, program: CncProgram, p: KdtProfile): string[] {
  const r = grooveEnds(grooveRun(g, program.lx, program.ly), p.grooveOverrunMm, 0);
  return cad(3, 'Line', {
    PlaneID: '0', BeginX: n2(r.x0), BeginY: n2(r.y0), EndX: n2(r.x1), EndY: n2(r.y1), Correction: '0', Width: n2(g.width), Depth: n2(g.depth),
  });
}

export function kdtProgram(program: CncProgram, meta: CncMeta, profile: Partial<KdtProfile> = {}): string {
  const p: KdtProfile = { ...DEFAULT_KDT_PROFILE, ...profile };
  const { lx, ly, lz } = program;
  /* contur inchis; Banding 2 sta la coltul din care PLEACA muchia de aliniere (altfel ar iesi mai ales muchii scurte in fisierele reale) */
  const corners: [number, number][] = [[lx, ly], [lx, 0], [0, 0], [0, ly]];
  const aligned = { RIGHT: 0, BOTTOM: 1, LEFT: 2, TOP: 3 }[p.alignEdge];
  const outline = corners.flatMap(([x, y], i) => ['      <Vertex>', ...fields({
    X1: n2(x), Y1: n2(y), Bulge: '0', ...(i !== aligned ? { Banding: '1' } : { Banding: '2', Description: 'AlignmentFace', BandingColor: 'rgb(255,0,0)', DescriptionColor: 'rgb(255,0,0)' }),
  }, '        '), '      </Vertex>']);
  const name = partTitle(program, meta) + (program.sides > 1 ? `, fata ${program.side} din ${program.sides}` : '');
  return [
    '<KDTPanelFormat>', '  <PANEL>',
    ...fields({ PanelLength: n2(lx), PanelWidth: n2(ly), PanelThickness: n2(lz), PanelName: xmlText(name) }, '    '),
    '    <PanelOutline>', ...outline, '    </PanelOutline>', '  </PANEL>',
    ...program.drills.flatMap((h) => vertical(h, lz, p)),
    ...program.sideDrills.flatMap((h) => horizontal(h, lz, p)),
    ...program.grooves.flatMap((g) => groove(g, program, p)),
    '</KDTPanelFormat>',
  ].join(CRLF) + CRLF;
}

export function kdtWarnings(program: CncProgram, profile: Partial<KdtProfile> = {}): string[] {
  const p: KdtProfile = { ...DEFAULT_KDT_PROFILE, ...profile };
  const out = throughNote(program, p.throughExtraMm);
  if (offCentreSides(program)) out.push(`Unele găuri din muchii nu sunt la mijlocul grosimii, iar înălțimea lor (Z1) e scrisă de la fața de ${p.z1From === 'TOP' ? 'sus' : 'jos'}: verificați pe o placă de probă de unde o măsoară mașina.`);
  if (program.grooves.length) out.push('Canalul se face pe linia de centru; mașina alege scula după lățime.', ...stoppedNote(program));
  return out;
}
