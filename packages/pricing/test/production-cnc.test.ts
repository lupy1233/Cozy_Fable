/* Productie: fisierele pentru utilaje. Trei feluri de verificare:
   1. textul exact pentru placa de proba comuna, scris de mana dupa documentatia fiecarui format (docs/23);
   2. cititoare mici, scrise separat de scriitori: fiecare fisier e citit inapoi in sistemul mesei (originea stanga jos, X
      dreapta, Y in sus, z de la fata de jos) si comparat gaura cu gaura cu programul, pe piese la intamplare. Fetele se
      descriu prin coltul de origine si doua axe, iar axele se verifica cu regula mainii drepte, deci o oglindire nu trece;
   3. corpuri intregi refacute doar din fisiere: gaurile din muchii trebuie sa se intalneasca in spatiu cu cele din placa vecina;
   4. octetii: ASCII, CR LF, fara „NaN”, fara exponent, fara „-0”. */
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { sampleKitchenL } from '../src/index';
import * as tipuri from '../src/legacy/tipuri-corpuri.js';
import { cncFile, CNC_FORMATS, placementText, programProblems, type CncFormatId, type CncMeta, type CncOptions } from '../src/production/export/cnc';
import { cixProgram } from '../src/production/export/cix';
import { dxfForProgram } from '../src/production/export/dxf';
import { kdtProgram } from '../src/production/export/kdt';
import { asciiText, mprProgram, num } from '../src/production/export/mpr';
import { tcnProgram } from '../src/production/export/tcn';
import { xxlProgram } from '../src/production/export/xxl';
import { buildProduction } from '../src/production/model';
import { programsFor, type CncProgram, type SideDrill, type TableEdge } from '../src/production/programs';
import type { ProductionRulesInput } from '../src/production/rules';
import type { EdgeBands, EdgeId, FaceId, MachiningOp, ProductionPart } from '../src/production/types';
import { AZI, clona, corpDin } from './harness.mjs';
import { ownBody } from './own-bodies';

const crlf = (s: string): string => s.replace(/^\n/, '').replace(/\r?\n/g, '\r\n');

/* ------------------------------ placa de proba comuna ------------------------------ */
/* 564 × 520 × 18: o gaura de sus, cate una in fiecare muchie, un canal pe toata lungimea */
const side = (edge: TableEdge, x: number, y: number, z = 9, d = 8, depth = 30): SideDrill => ({ edge, x, y, z, d, depth, purpose: 'DOWEL_EDGE' });
const PANEL: CncProgram = {
  partId: '', name: 'P01', side: 1, sides: 1, faceUp: 'A', lx: 564, ly: 520, lz: 18, rotated: false, flip: null,
  edges: { LEFT: 'W1', RIGHT: 'W2', BOTTOM: 'L1', TOP: 'L2' },
  drills: [{ x: 50, y: 37, d: 5, depth: 12, through: false, purpose: 'SHELF_PIN' }],
  sideDrills: [side('LEFT', 0, 37), side('RIGHT', 564, 37), side('BOTTOM', 100, 0), side('TOP', 100, 520)],
  grooves: [{ x0: 0, y0: 510, x1: 564, y1: 510, width: 4, depth: 8, purpose: 'BACK' }],
};
const META: CncMeta = { partName: 'Placă jos', material: '', quantity: 1 };

const MPR_PANEL = crlf(`
[H
VERSION="4.0 Alpha"
INCH="0"
OP="0"
FM="1"
FW="700"
VIEW="NOMIRROR"
_BSX=564.000000
_BSY=520.000000
_BSZ=18.000000

<100 \\WerkStck\\
LA="564"
BR="520"
DI="18"
FNX="0"
FNY="0"
AX="0"
AY="0"

<101 \\Kommentar\\
KM="Placa jos, fata 1 din 1"

<102 \\BohrVert\\
XA="50"
YA="37"
TI="12"
DU="5"
BM="LS"
S_="2"
AN="1"
AB="0"
WI="0"

<103 \\BohrHoriz\\
XA="0"
YA="37"
ZA="9"
DU="8"
TI="30"
BM="XP"
AN="1"
AB="0"

<103 \\BohrHoriz\\
XA="564"
YA="37"
ZA="9"
DU="8"
TI="30"
BM="XM"
AN="1"
AB="0"

<103 \\BohrHoriz\\
XA="100"
YA="0"
ZA="9"
DU="8"
TI="30"
BM="YP"
AN="1"
AB="0"

<103 \\BohrHoriz\\
XA="100"
YA="520"
ZA="9"
DU="8"
TI="30"
BM="YM"
AN="1"
AB="0"

<109 \\Nuten\\
XA="0"
YA="510"
WI="0"
XE="564"
YE="510"
NB="4"
RK="NOWRK"
EM="MOD0"
AD="0"
TI="8"
TV="0"
MV="GL"
XY="80"
MN="GL"
BL="0"
OP="0"
AN="0"
S_="STANDARD"
F_="STANDARD"
!
`);

const bg = (sideNo: number, x: number, y: number, dp: number, dia: number) => `BEGIN MACRO
	NAME=BG
	PARAM,NAME=SIDE,VALUE=${sideNo}
	PARAM,NAME=CRN,VALUE="1"
	PARAM,NAME=X,VALUE=${x}
	PARAM,NAME=Y,VALUE=${y}
	PARAM,NAME=Z,VALUE=0
	PARAM,NAME=DP,VALUE=${dp}
	PARAM,NAME=DIA,VALUE=${dia}
	PARAM,NAME=THR,VALUE=NO
	PARAM,NAME=RTY,VALUE=rpNO
	PARAM,NAME=AZ,VALUE=0
	PARAM,NAME=AR,VALUE=0
	PARAM,NAME=CKA,VALUE=azrNO
	PARAM,NAME=TTP,VALUE=0
	PARAM,NAME=TCL,VALUE=0
	PARAM,NAME=LAY,VALUE="Drilling"
END MACRO

`;
/* Y = 520 − 37 = 483 pe fata; 1: X = 520 − 37; 2: X = 100; 3: X = 37; 4: X = 564 − 100 = 464; canalul la 520 − 510 = 10 */
const CIX_PANEL = crlf(`
BEGIN ID CID3
	REL= 5.0
END ID

BEGIN MAINDATA
	LPX=564
	LPY=520
	LPZ=18
	ORLST="1"
END MAINDATA

BEGIN VB
	VBLINE=""
END VB

${bg(0, 50, 483, 12, 5)}${bg(1, 483, 9, 30, 8)}${bg(2, 100, 9, 30, 8)}${bg(3, 37, 9, 30, 8)}${bg(4, 464, 9, 30, 8)}BEGIN MACRO
	NAME=ROUT
	PARAM,NAME=SIDE,VALUE=0
	PARAM,NAME=Z,VALUE=0
	PARAM,NAME=DP,VALUE=8
	PARAM,NAME=DIA,VALUE=4
	PARAM,NAME=ZS,VALUE=0
	PARAM,NAME=ZE,VALUE=0
	PARAM,NAME=THR,VALUE=NO
	PARAM,NAME=TTP,VALUE=103
	PARAM,NAME=TCL,VALUE=1
	PARAM,NAME=CRC,VALUE=0
	PARAM,NAME=LAY,VALUE="Groove"
END MACRO

BEGIN MACRO
	NAME=START_POINT
	PARAM,NAME=X,VALUE=0
	PARAM,NAME=Y,VALUE=10
	PARAM,NAME=Z,VALUE=0
END MACRO

BEGIN MACRO
	NAME=LINE_EP
	PARAM,NAME=XE,VALUE=564
	PARAM,NAME=YE,VALUE=10
	PARAM,NAME=ZS,VALUE=0
	PARAM,NAME=ZE,VALUE=0
END MACRO

BEGIN MACRO
	NAME=ENDPATH
END MACRO

`);

const XXL_PANEL = crlf(`
H DX=564 DY=520 DZ=18 -A C=0 T=0 R=1 *MM /"def"
; Placa jos, fata 1 din 1
; Masina cu originea in fata, adancime pozitiva
F=1
XBO X=50 Y=37 Z=12 D=5 N="P" R=1 F=1
F=3
XBO X=9 Y=37 Z=30 D=8 N="P" R=1 F=3
F=2
XBO X=9 Y=37 Z=30 D=8 N="P" R=1 F=2
F=4
XBO X=100 Y=9 Z=30 D=8 N="P" R=1 F=4
F=5
XBO X=100 Y=9 Z=30 D=8 N="P" R=1 F=5
F=1
C=0
XG0 X=564 Y=510 Z=8 T=81
XL2P X=0 Y=510
N X=764 Y=0 Q=1
`);

const TCN_PANEL = crlf(`
TPA\\ALBATROS\\EDICAD\\02.00:4:r0w0h0
$=Placa jos, fata 1 din 1; Fata A in sus; la stanga muchia W1, jos muchia L1
::SIDE=1;3;4;5;6;
::UNm DL=564 DH=520 DS=18
OFFS{
#0=0|0
#1=0|0
#2=0|0
}OFFS
VARV{
#0=0
#1=0
}VARV
VAR{
}VAR
SIDE#1{
W#81{ ::WTp WS=1 #8015=0 #201=1 #203=1 #1=50 #2=37 #3=-12 #1002=5 #1001=0 }W
}SIDE
SIDE#3{
W#81{ ::WTp WS=2 #8015=0 #201=1 #203=1 #1=100 #2=9 #3=-30 #1002=8 #1001=0 }W
}SIDE
SIDE#4{
W#81{ ::WTp WS=3 #8015=0 #201=1 #203=1 #1=37 #2=9 #3=-30 #1002=8 #1001=0 }W
}SIDE
SIDE#5{
W#81{ ::WTp WS=4 #8015=0 #201=1 #203=1 #1=100 #2=9 #3=-30 #1002=8 #1001=0 }W
}SIDE
SIDE#6{
W#81{ ::WTp WS=5 #8015=0 #201=1 #203=1 #1=37 #2=9 #3=-30 #1002=8 #1001=0 }W
}SIDE
`);

const kdtSide = (quadrant: number, x: number, y: number) => `  <CAD>
    <TypeNo>2</TypeNo>
    <TypeName>Horizontal Hole</TypeName>
    <Depth>30</Depth>
    <Quadrant>${quadrant}</Quadrant>
    <X1>${x}</X1>
    <Y1>${y}</Y1>
    <Z1>9</Z1>
    <Diameter>8</Diameter>
    <HoleNo>1</HoleNo>
    <IntervalX>0</IntervalX>
    <IntervalY>0</IntervalY>
    <IntervalZ>0</IntervalZ>
  </CAD>
`;
const kdtCorner = (x: number, y: number, last = false) => `      <Vertex>
        <X1>${x}</X1>
        <Y1>${y}</Y1>
        <Bulge>0</Bulge>
        <Banding>${last ? 2 : 1}</Banding>
${last ? '        <Description>AlignmentFace</Description>\n        <BandingColor>rgb(255,0,0)</BandingColor>\n        <DescriptionColor>rgb(255,0,0)</DescriptionColor>\n' : ''}      </Vertex>
`;
const KDT_PANEL = crlf(`
<KDTPanelFormat>
  <PANEL>
    <PanelLength>564</PanelLength>
    <PanelWidth>520</PanelWidth>
    <PanelThickness>18</PanelThickness>
    <PanelName>Placa jos</PanelName>
    <PanelOutline>
${kdtCorner(564, 520)}${kdtCorner(564, 0)}${kdtCorner(0, 0)}${kdtCorner(0, 520, true)}    </PanelOutline>
  </PANEL>
  <CAD>
    <TypeNo>1</TypeNo>
    <TypeName>Vertical Hole</TypeName>
    <Depth>12</Depth>
    <X1>50</X1>
    <Y1>37</Y1>
    <Diameter>5</Diameter>
    <HoleNo>1</HoleNo>
    <IntervalX>0</IntervalX>
    <IntervalY>0</IntervalY>
  </CAD>
${kdtSide(2, 0, 37)}${kdtSide(1, 564, 37)}${kdtSide(4, 100, 0)}${kdtSide(3, 100, 520)}  <CAD>
    <TypeNo>3</TypeNo>
    <TypeName>Line</TypeName>
    <PlaneID>0</PlaneID>
    <BeginX>-4</BeginX>
    <BeginY>510</BeginY>
    <EndX>568</EndX>
    <EndY>510</EndY>
    <Correction>0</Correction>
    <Width>4</Width>
    <Depth>8</Depth>
  </CAD>
</KDTPanelFormat>
`);

/* perechi „cod valoare” pe un rand, despartite de |, in forma DXF: codul pe 3 locuri, apoi valoarea pe randul ei */
const dxf = (...rows: string[]): string => rows.flatMap((r) => r.split('|')).map((p) => { const i = p.indexOf(' '); return `${p.slice(0, i).padStart(3)}\r\n${p.slice(i + 1)}\r\n`; }).join('');
const at = (x: number, y: number) => `10 ${x}|20 ${y}|30 0`;
const poly = (layer: string, thickness: number, points: [number, number][]) => [`0 POLYLINE|8 ${layer}|66 1|${at(0, 0)}|39 ${thickness}|70 1`, ...points.map(([x, y]) => `0 VERTEX|8 ${layer}|${at(x, y)}`), `0 SEQEND|8 ${layer}`];
const layerRow = (name: string, color: number) => `0 LAYER|2 ${name}|70 0|62 ${color}|6 CONTINUOUS`;
const bored = (layer: string, x: number, y: number, x1: number, y1: number) => [`0 POINT|8 ${layer}|${at(x, y)}`, `0 LINE|8 ${layer}|${at(x, y)}|11 ${x1}|21 ${y1}|31 0`];
const DXF_PANEL = dxf(
  '0 SECTION|2 HEADER|9 $ACADVER|1 AC1009', `9 $EXTMIN|${at(0, 0)}|9 $EXTMAX|${at(564, 520)}|0 ENDSEC`,
  '0 SECTION|2 TABLES|0 TABLE|2 LTYPE|70 1|0 LTYPE|2 CONTINUOUS|70 0|3 Solid line|72 65|73 0|40 0|0 ENDTAB',
  '0 TABLE|2 LAYER|70 8', layerRow('0', 7), layerRow('PANEL_T18', 7), layerRow('VDRILL_D5_P12_F1', 3), layerRow('GROOVE_W4_P8_F1', 5),
  layerRow('HDRILL_D8_P30_Z9_XP', 6), layerRow('HDRILL_D8_P30_Z9_XM', 6), layerRow('HDRILL_D8_P30_Z9_YP', 6), layerRow('HDRILL_D8_P30_Z9_YM', 6), '0 ENDTAB|0 ENDSEC',
  '0 SECTION|2 BLOCKS|0 ENDSEC|0 SECTION|2 ENTITIES',
  ...poly('PANEL_T18', -18, [[0, 0], [564, 0], [564, 520], [0, 520]]),
  `0 CIRCLE|8 VDRILL_D5_P12_F1|39 -12|${at(50, 37)}|40 2.5`,
  ...poly('GROOVE_W4_P8_F1', -8, [[0, 508], [564, 508], [564, 512], [0, 512]]),
  ...bored('HDRILL_D8_P30_Z9_XP', 0, 37, 30, 37), ...bored('HDRILL_D8_P30_Z9_XM', 564, 37, 534, 37), ...bored('HDRILL_D8_P30_Z9_YP', 100, 0, 100, 30), ...bored('HDRILL_D8_P30_Z9_YM', 100, 520, 100, 490),
  '0 ENDSEC|0 EOF',
);

describe('fisiere de masina — textul exact al placii de proba', () => {
  it('woodWOP (.mpr)', () => { expect(mprProgram(PANEL, META)).toBe(MPR_PANEL); });
  it('Biesse (.cix)', () => { expect(cixProgram(PANEL, META)).toBe(CIX_PANEL); });
  it('SCM Xilog (.xxl), originea in fata', () => { expect(xxlProgram(PANEL, META, { grooveTool: 81 })).toBe(XXL_PANEL); });
  it('SCM Xilog, originea in spate si adancime negativa: doar Y-ul de pe fetele 1, 2, 3 se intoarce', () => {
    expect(xxlProgram(PANEL, META, { origin: 'REAR', zSign: -1, area: 'AB', tooling: 'def.tlg' }).split('\r\n').filter((l) => /^(H|F|XBO)/.test(l))).toEqual([
      'H DX=564 DY=520 DZ=18 -AB C=0 T=0 R=1 *MM /"def.tlg"',
      'F=1', 'XBO X=50 Y=483 Z=-12 D=5 N="P" R=1 F=1', 'F=3', 'XBO X=9 Y=483 Z=-30 D=8 N="P" R=1 F=3', 'F=2', 'XBO X=9 Y=483 Z=-30 D=8 N="P" R=1 F=2',
      'F=4', 'XBO X=100 Y=9 Z=-30 D=8 N="P" R=1 F=4', 'F=5', 'XBO X=100 Y=9 Z=-30 D=8 N="P" R=1 F=5',
    ]);
  });
  it('TPA (.tcn); canalul doar cu numarul sculei', () => {
    expect(tcnProgram(PANEL, META)).toBe(TCN_PANEL);
    const milled = tcnProgram(PANEL, META, { grooveTool: 1008, p201: 2, counter: 'WO' }).split('\r\n');
    expect(milled.slice(milled.indexOf('SIDE#1{'), milled.indexOf('SIDE#3{'))).toEqual([
      'SIDE#1{', 'W#81{ ::WTp WO=1 #8015=0 #201=2 #203=1 #1=50 #2=37 #3=-12 #1002=5 #1001=0 }W',
      'W#89{ ::WTs WS=6 #8015=0 #1001=100 #201=2 #203=1 #1=0 #2=510 #3=-8 #205=1008 #40=0 }W', 'W#2201{ ::WTl #8015=0 #1=564 #2=510 }W', '}SIDE',
    ]);
  });
  it('KDT (.xml)', () => { expect(kdtProgram(PANEL, META)).toBe(KDT_PANEL); });
  it('DXF R12 pe straturi', () => { expect(dxfForProgram(PANEL, META, { labels: false })).toBe(DXF_PANEL); });
});

/* ------------------------------ mostrele woodWOP din docs/23, text exact ------------------------------ */
const mprHead = (l: number, w: number, t: number) => `
[H
VERSION="4.0 Alpha"
INCH="0"
OP="0"
FM="1"
FW="700"
VIEW="NOMIRROR"
_BSX=${l}.000000
_BSY=${w}.000000
_BSZ=${t}.000000

<100 \\WerkStck\\
LA="${l}"
BR="${w}"
DI="${t}"
FNX="0"
FNY="0"
AX="0"
AY="0"
`;
const mprText = (...lines: string[]) => `
<101 \\Kommentar\\
${lines.map((l) => `KM="${l}"\n`).join('')}`;
const mprVertical = (x: number, y: number, d: number, depth: number, bm = 'LS') => `
<102 \\BohrVert\\
XA="${x}"
YA="${y}"
TI="${depth}"
DU="${d}"
BM="${bm}"
S_="2"
AN="1"
AB="0"
WI="0"
`;
const mprSide = (x: number, y: number, d: number, depth: number, bm: string) => `
<103 \\BohrHoriz\\
XA="${x}"
YA="${y}"
ZA="9"
DU="${d}"
TI="${depth}"
BM="${bm}"
AN="1"
AB="0"
`;
type Sample = Pick<CncProgram, 'partId' | 'lx' | 'ly' | 'lz' | 'drills' | 'sideDrills' | 'grooves'>;
const single = (p: Sample): CncProgram => ({ ...PANEL, ...p, name: p.partId });
const top = (x: number, y: number, d: number, depth: number, through = false) => ({ x, y, d, depth, through, purpose: 'OTHER' as const });

describe('fisiere de masina — mostrele woodWOP din documentatie', () => {
  it('P01: fund 564 × 560 cu excentrice, bolturi, dibluri si o gaura de trecere', () => {
    const p = single({
      partId: 'P01', lx: 564, ly: 560, lz: 18, grooves: [],
      drills: [top(34, 60, 15, 13.5), top(34, 500, 15, 13.5), top(530, 60, 15, 13.5), top(530, 500, 15, 13.5), top(282, 280, 7, 18, true)],
      sideDrills: [side('LEFT', 0, 60), side('LEFT', 0, 92, 9, 8, 25), side('LEFT', 0, 500), side('RIGHT', 564, 60), side('RIGHT', 564, 92, 9, 8, 25), side('RIGHT', 564, 500)],
    });
    expect(mprProgram(p, { ...META, partName: 'fund corp' })).toBe(crlf(`${mprHead(564, 560, 18)}${mprText('P01 fund corp, fata 1 din 1')}${[[34, 60], [34, 500], [530, 60], [530, 500]].map(([x, y]) => mprVertical(x, y, 15, 13.5)).join('')}${mprVertical(282, 280, 7, 18, 'LSL')}${[[60, 30], [92, 25], [500, 30]].map(([y, t]) => mprSide(0, y, 8, t, 'XP')).join('')}${[[60, 30], [92, 25], [500, 30]].map(([y, t]) => mprSide(564, y, 8, t, 'XM')).join('')}!
`));
  });

  it('P02: latura 720 × 560 cu canal pe toata lungimea; fara niciun nume nu se scrie blocul de comentariu', () => {
    const p = single({
      partId: '', lx: 720, ly: 560, lz: 18, drills: [top(360, 50, 5, 13), top(392, 50, 5, 13), top(360, 480, 5, 13), top(392, 480, 5, 13)], sideDrills: [],
      grooves: [{ x0: 0, y0: 542, x1: 720, y1: 542, width: 4, depth: 9, purpose: 'BACK' }],
    });
    expect(mprProgram(p, { ...META, partName: '' })).toBe(crlf(`${mprHead(720, 560, 18)}${[[360, 50], [392, 50], [360, 480], [392, 480]].map(([x, y]) => mprVertical(x, y, 5, 13)).join('')}
<109 \\Nuten\\
XA="0"
YA="542"
WI="0"
XE="720"
YE="542"
NB="4"
RK="NOWRK"
EM="MOD0"
AD="0"
TI="9"
TV="0"
MV="GL"
XY="80"
MN="GL"
BL="0"
OP="0"
AN="0"
S_="STANDARD"
F_="STANDARD"
!
`));
  });

  /* de la piesa la fisier: despartitor 720 × 540 cu suporti de polita pe ambele fete */
  const NONE: EdgeBands = { L1: '', L2: '', W1: '', W2: '' };
  const pin = (face: 'A' | 'B', p: number, q: number): MachiningOp => ({ kind: 'HOLE', face, p, q, d: 5, depth: 12, purpose: 'SHELF_PIN' });
  const [first, second] = programsFor({
    id: 'P03', length: 720, width: 540, cutLength: 720, cutWidth: 540, thickness: 18, edges: NONE,
    ops: [pin('A', 200, 50), pin('A', 200, 490), pin('B', 100, 50), pin('B', 100, 490), { kind: 'HOLE', face: 'W1', p: 60, q: 9, d: 8, depth: 25, purpose: 'DOWEL_EDGE' }],
  });
  const meta: CncMeta = { partName: 'despărțitor', material: '', quantity: 1 };
  it('P03, ambele fete: x intors pe partea a doua, y la fel, gaura din muchie doar in prima', () => {
    expect(mprProgram(first, meta)).toBe(crlf(`${mprHead(720, 540, 18)}${mprText('P03 despartitor, fata 1 din 2')}${mprVertical(200, 50, 5, 12)}${mprVertical(200, 490, 5, 12)}${mprSide(0, 60, 8, 25, 'XP')}!
`));
    expect(mprProgram(second, meta)).toBe(crlf(`${mprHead(720, 540, 18)}${mprText('P03 despartitor, fata 2 din 2', 'Se intoarce stanga-dreapta, aceeasi muchie la opritor')}${mprVertical(620, 50, 5, 12)}${mprVertical(620, 490, 5, 12)}!
`));
  });
  it('fisierele celor doua fete au nume diferite in orice format', () => {
    for (const f of CNC_FORMATS) expect([cncFile(f.id, first, meta).name, cncFile(f.id, second, meta).name]).toEqual([`P03.${f.ext}`, `P03_2.${f.ext}`]);
  });
});

/* ------------------------------ cititoare independente ------------------------------ */
type V3 = [number, number, number];
interface ReadBore { mouth: V3; dir: V3; d: number; depth: number; through: boolean }
interface ReadGroove { a: [number, number]; b: [number, number]; width: number | null; depth: number }
interface ReadFile { size: V3; bores: ReadBore[]; grooves: ReadGroove[] }
interface Face { o: V3; x: V3; y: V3; into: V3 }

const plus = (a: V3, b: V3, k: number): V3 => [a[0] + k * b[0], a[1] + k * b[1], a[2] + k * b[2]];
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const same = (a: V3, b: V3) => a.every((v, i) => v === b[i] || (v === 0 && b[i] === 0));
const X: V3 = [1, 0, 0], Y: V3 = [0, 1, 0], Z: V3 = [0, 0, 1], x_: V3 = [-1, 0, 0], y_: V3 = [0, -1, 0], z_: V3 = [0, 0, -1];
const onFace = (f: Face, a: number, b: number): V3 => plus(plus(f.o, f.x, a), f.y, b);
const numbers = (s: string): Record<string, number> => Object.fromEntries([...s.matchAll(/([#A-Za-z0-9]+)=(-?\d+(?:\.\d+)?)(?=\s|$)/g)].map((m) => [m[1], Number(m[2])]));

function readMpr(text: string): ReadFile {
  const macros: { id: number; values: Record<string, string> }[] = [];
  for (const line of text.split('\r\n')) {
    const head = /^<(\d+) \\([^\\]+)\\$/.exec(line), value = /^([A-Z_?0-9]+)="([^"]*)"$/.exec(line);
    if (head) macros.push({ id: Number(head[1]), values: {} });
    else if (value && macros.length) macros[macros.length - 1].values[value[1]] = value[2];
  }
  const of = (id: number) => macros.filter((m) => m.id === id).map((m) => m.values);
  const [part] = of(100), n = (v: Record<string, string>, k: string) => Number(v[k]);
  const size: V3 = [n(part, 'LA'), n(part, 'BR'), n(part, 'DI')];
  const travel: Record<string, V3> = { XP: X, XM: x_, YP: Y, YM: y_ };
  return {
    size,
    bores: [
      ...of(102).map((v): ReadBore => ({ mouth: [n(v, 'XA'), n(v, 'YA'), size[2]], dir: z_, d: n(v, 'DU'), depth: n(v, 'TI'), through: v.BM === 'LSL' })),
      ...of(103).map((v): ReadBore => ({ mouth: [n(v, 'XA'), n(v, 'YA'), n(v, 'ZA')], dir: travel[v.BM], d: n(v, 'DU'), depth: n(v, 'TI'), through: false })),
    ],
    grooves: of(109).map((v) => ({ a: [n(v, 'XA'), n(v, 'YA')], b: [n(v, 'XE'), n(v, 'YE')], width: n(v, 'NB'), depth: n(v, 'TI') })),
  };
}

/* Biesse: fiecare latura vazuta din afara, originea in coltul din stanga sus, X spre dreapta, Y in jos → X × Y intra in placa */
function biesseFaces([lx, ly, lz]: V3): Record<number, Face> {
  return {
    0: { o: [0, ly, lz], x: X, y: y_, into: z_ }, 1: { o: [0, ly, lz], x: y_, y: z_, into: X }, 2: { o: [0, 0, lz], x: X, y: z_, into: Y },
    3: { o: [lx, 0, lz], x: Y, y: z_, into: x_ }, 4: { o: [lx, ly, lz], x: x_, y: z_, into: y_ },
  };
}
function readCix(text: string): ReadFile {
  const macros = [...text.matchAll(/BEGIN MACRO\r\n([\s\S]*?)END MACRO\r\n/g)].map((m) => ({
    name: /NAME=(\w+)/.exec(m[1])?.[1] ?? '', values: Object.fromEntries([...m[1].matchAll(/PARAM,NAME=(\w+),VALUE=(.*?)\r\n/g)].map((p) => [p[1], p[2]])),
  }));
  const size = ['LPX', 'LPY', 'LPZ'].map((k) => Number(new RegExp(`\\t${k}=(.*?)\\r\\n`).exec(text)?.[1])) as V3;
  const faces = biesseFaces(size), out: ReadFile = { size, bores: [], grooves: [] };
  macros.forEach(({ name, values: v }, i) => {
    if (name === 'BG') {
      const f = faces[Number(v.SIDE)];
      expect(v.CRN).toBe('"1"');
      out.bores.push({ mouth: onFace(f, Number(v.X), Number(v.Y)), dir: f.into, d: Number(v.DIA), depth: Number(v.DP), through: v.TTP === '1' });
    }
    if (name === 'ROUT') {
      const [s, e, end] = [macros[i + 1], macros[i + 2], macros[i + 3]];
      expect([s.name, e.name, end.name]).toEqual(['START_POINT', 'LINE_EP', 'ENDPATH']);
      const a = onFace(faces[0], Number(s.values.X), Number(s.values.Y)), b = onFace(faces[0], Number(e.values.XE), Number(e.values.YE));
      out.grooves.push({ a: [a[0], a[1]], b: [b[0], b[1]], width: Number(v.DIA), depth: Number(v.DP) });
    }
  });
  return out;
}

/* Xilog: figurile din manual; stanga / dreapta si jos / sus au aceleasi axe („placa transparenta”) */
function xilogFaces([lx, ly, lz]: V3, origin: 'FRONT' | 'REAR'): Record<number, Face> {
  const rear = origin === 'REAR', y0 = rear ? ly : 0, y = rear ? y_ : Y;
  return {
    1: { o: [0, y0, lz], x: X, y, into: z_ }, 2: { o: [lx, y0, 0], x: Z, y, into: x_ }, 3: { o: [0, y0, 0], x: Z, y, into: X },
    4: { o: [0, 0, 0], x: X, y: Z, into: Y }, 5: { o: [0, ly, 0], x: X, y: Z, into: y_ },
  };
}
function readXxl(text: string, origin: 'FRONT' | 'REAR', sign: number): ReadFile {
  const lines = text.split('\r\n'), h = numbers(lines[0]);
  expect(lines[0].startsWith('H DX=')).toBe(true);
  const size: V3 = [h.DX, h.DY, h.DZ], faces = xilogFaces(size, origin), out: ReadFile = { size, bores: [], grooves: [] };
  let face = 0, from: { p: V3; depth: number } | null = null;
  for (const line of lines.slice(1)) {
    const v = numbers(line);
    if (/^F=\d$/.test(line)) face = v.F;
    if (line.startsWith('XBO ')) expect(v.F, line).toBe(face);
    if (line.startsWith('XBO ')) out.bores.push({ mouth: onFace(faces[face], v.X, v.Y), dir: faces[face].into, d: v.D, depth: sign * v.Z, through: line.includes('N="L"') });
    if (line.startsWith('XG0 ')) from = { p: onFace(faces[face], v.X, v.Y), depth: sign * v.Z };
    if (line.startsWith('XL2P ') && from) { const p = onFace(faces[face], v.X, v.Y); out.grooves.push({ a: [from.p[0], from.p[1]], b: [p[0], p[1]], width: null, depth: from.depth }); }
  }
  return out;
}

/* TpaCAD: figurile din manual */
function tpaFaces([lx, ly, lz]: V3): Record<number, Face> {
  return {
    1: { o: [0, 0, lz], x: X, y: Y, into: z_ }, 3: { o: [0, 0, 0], x: X, y: Z, into: Y }, 5: { o: [0, ly, 0], x: X, y: Z, into: y_ },
    4: { o: [lx, 0, 0], x: Y, y: Z, into: x_ }, 6: { o: [0, 0, 0], x: Y, y: Z, into: X },
  };
}
function readTcn(text: string, sign: number): ReadFile {
  const dims = numbers(/::UNm (.*)/.exec(text)?.[1].trim() ?? '');
  const size: V3 = [dims.DL, dims.DH, dims.DS], faces = tpaFaces(size), out: ReadFile = { size, bores: [], grooves: [] };
  const listed = (/::SIDE=(.*?)\r\n/.exec(text)?.[1] ?? '').split(';').filter(Boolean).map(Number);
  const blocks = [...text.matchAll(/SIDE#(\d+)\{\r\n([\s\S]*?)\}SIDE\r\n/g)];
  expect(blocks.map((b) => Number(b[1]))).toEqual(listed);
  const counters: number[] = [];
  for (const b of blocks) {
    const f = faces[Number(b[1])];
    let from: { p: V3; depth: number } | null = null;
    for (const line of b[2].split('\r\n').filter(Boolean)) {
      const v = numbers(line);
      if (v.WS ?? v.WO) counters.push(v.WS ?? v.WO);
      if (line.startsWith('W#81{')) out.bores.push({ mouth: onFace(f, v['#1'], v['#2']), dir: f.into, d: v['#1002'], depth: sign * v['#3'], through: v['#1001'] === 1 });
      if (line.startsWith('W#89{')) from = { p: onFace(f, v['#1'], v['#2']), depth: sign * v['#3'] };
      if (line.startsWith('W#2201{') && from) { const p = onFace(f, v['#1'], v['#2']); out.grooves.push({ a: [from.p[0], from.p[1]], b: [p[0], p[1]], width: null, depth: from.depth }); }
    }
  }
  expect(new Set(counters).size).toBe(counters.length);
  return out;
}

function readKdt(text: string, z1From: 'BOTTOM' | 'TOP', overrun: number): ReadFile {
  const tag = (s: string, k: string) => Number(new RegExp(`<${k}>(-?\\d+(?:\\.\\d{1,2})?)</${k}>`).exec(s)?.[1] ?? NaN);
  const size: V3 = [tag(text, 'PanelLength'), tag(text, 'PanelWidth'), tag(text, 'PanelThickness')], out: ReadFile = { size, bores: [], grooves: [] };
  const into: Record<number, V3> = { 1: x_, 2: X, 3: y_, 4: Y };
  for (const [, c] of text.matchAll(/<CAD>\r\n([\s\S]*?)<\/CAD>/g)) {
    const type = tag(c, 'TypeNo');
    if (type === 1) out.bores.push({ mouth: [tag(c, 'X1'), tag(c, 'Y1'), size[2]], dir: z_, d: tag(c, 'Diameter'), depth: tag(c, 'Depth'), through: tag(c, 'Depth') >= size[2] });
    if (type === 2) out.bores.push({ mouth: [tag(c, 'X1'), tag(c, 'Y1'), z1From === 'TOP' ? size[2] - tag(c, 'Z1') : tag(c, 'Z1')], dir: into[tag(c, 'Quadrant')], d: tag(c, 'Diameter'), depth: tag(c, 'Depth'), through: false });
    if (type === 3) {
      /* capetele iesite din placa se taie la marginea ei */
      const clip = (v: number, max: number) => (v === -overrun ? 0 : v === max + overrun ? max : v);
      out.grooves.push({ a: [clip(tag(c, 'BeginX'), size[0]), clip(tag(c, 'BeginY'), size[1])], b: [clip(tag(c, 'EndX'), size[0]), clip(tag(c, 'EndY'), size[1])], width: tag(c, 'Width'), depth: tag(c, 'Depth') });
    }
  }
  return out;
}

interface DxfEntity { kind: string; layer: string; codes: [number, string][]; vertices: [number, number][] }
function dxfEntities(text: string): { layers: string[]; entities: DxfEntity[] } {
  const rows = text.split('\r\n');
  expect(rows.pop()).toBe('');
  expect(rows.length % 2).toBe(0);
  const pairs: [number, string][] = [];
  for (let i = 0; i < rows.length; i += 2) { expect(rows[i]).toMatch(/^[ \d]{2}\d$/); pairs.push([Number(rows[i]), rows[i + 1]]); }
  expect(pairs[pairs.length - 1]).toEqual([0, 'EOF']);
  const sections: Record<string, [number, string][]> = {};
  let current: [number, string][] | null = null;
  pairs.forEach((p, i) => {
    if (p[0] === 0 && p[1] === 'SECTION') { expect(current).toBeNull(); current = sections[pairs[i + 1][1]] = []; }
    else if (p[0] === 0 && p[1] === 'ENDSEC') { expect(current).not.toBeNull(); current = null; }
    else current?.push(p);
  });
  expect(Object.keys(sections)).toEqual(['HEADER', 'TABLES', 'BLOCKS', 'ENTITIES']);
  const layers: string[] = [];
  sections.TABLES.forEach((p, i, all) => { if (p[0] === 0 && p[1] === 'LAYER') layers.push(all[i + 1][1]); });
  const entities: DxfEntity[] = [];
  let open: DxfEntity | null = null;
  for (const [code, value] of sections.ENTITIES.slice(1)) {
    if (code === 0) {
      if (value === 'VERTEX') { open?.vertices.push([NaN, NaN]); continue; }
      open = value === 'SEQEND' ? null : { kind: value, layer: '', codes: [], vertices: [] };
      if (open) entities.push(open);
      continue;
    }
    if (!open) continue;
    const v = open.vertices[open.vertices.length - 1];
    if (v) { if (code === 10) v[0] = Number(value); if (code === 20) v[1] = Number(value); if (code === 8) expect(value).toBe(open.layer); continue; }
    if (code === 8) open.layer = value; else open.codes.push([code, value]);
  }
  for (const e of entities) expect(layers).toContain(e.layer);
  return { layers, entities };
}
function readDxf(text: string, overrun = 0): ReadFile {
  const { layers, entities } = dxfEntities(text);
  for (const l of layers) expect(l).toMatch(/^[A-Z0-9_$-]{1,31}$/);
  const get = (e: DxfEntity, code: number) => Number(e.codes.find((c) => c[0] === code)?.[1]);
  const token = (layer: string, letter: string) => Number(new RegExp(`_${letter}(\\d+(?:_\\d+)?)(?=_[A-Z]|$)`).exec(layer)?.[1].replace('_', '.') ?? NaN);
  const outline = entities.filter((e) => e.layer.startsWith('PANEL_'));
  expect(outline.length).toBe(1);
  expect(get(outline[0], 70)).toBe(1);
  const xs = outline[0].vertices.map((v) => v[0]), ys = outline[0].vertices.map((v) => v[1]);
  expect([Math.min(...xs), Math.min(...ys), outline[0].vertices.length]).toEqual([0, 0, 4]);
  const size: V3 = [Math.max(...xs), Math.max(...ys), token(outline[0].layer, 'T')], out: ReadFile = { size, bores: [], grooves: [] };
  const into: Record<string, V3> = { XP: X, XM: x_, YP: Y, YM: y_ };
  entities.forEach((e, i) => {
    if (e.layer.startsWith('VDRILL_')) {
      const through = e.layer.includes('_THRU_'), depth = through ? size[2] : token(e.layer, 'P');
      expect([e.kind, get(e, 40) * 2, get(e, 39)]).toEqual(['CIRCLE', token(e.layer, 'D'), -depth]);
      out.bores.push({ mouth: [get(e, 10), get(e, 20), size[2]], dir: z_, d: get(e, 40) * 2, depth, through });
    }
    if (e.layer.startsWith('HDRILL_') && e.kind === 'LINE') {
      const dir = into[e.layer.slice(-2)], depth = token(e.layer, 'P'), mark = entities[i - 1];
      expect([mark.kind, mark.layer, get(mark, 10), get(mark, 20)]).toEqual(['POINT', e.layer, get(e, 10), get(e, 20)]);
      /* linia pleaca de pe muchie si merge in placa, cat adancimea */
      expect(Math.abs(get(e, 11) - get(e, 10) - dir[0] * depth) + Math.abs(get(e, 21) - get(e, 20) - dir[1] * depth)).toBeLessThan(0.011);
      out.bores.push({ mouth: [get(e, 10), get(e, 20), token(e.layer, 'Z')], dir, d: token(e.layer, 'D'), depth, through: false });
    }
    if (e.layer.startsWith('GROOVE_')) {
      const span = (k: 0 | 1) => { const c = e.vertices.map((v) => v[k]); return { from: Math.min(...c), to: Math.max(...c), mid: (Math.min(...c) + Math.max(...c)) / 2, size: Math.max(...c) - Math.min(...c) }; };
      const gx = span(0), gy = span(1), w = token(e.layer, 'W'), depth = token(e.layer, 'P'), alongX = gx.size >= gy.size;
      /* dreptunghiul desenat chiar are latimea si adancimea din numele stratului */
      expect([e.vertices.length, get(e, 70), get(e, 39)]).toEqual([4, 1, -depth]);
      expect(Math.abs((alongX ? gy : gx).size - w)).toBeLessThan(0.0021);
      const end = (v: number, max: number) => (v === -overrun ? 0 : v === max + overrun ? max : v);
      out.grooves.push(alongX ? { a: [end(gx.from, size[0]), gy.mid], b: [end(gx.to, size[0]), gy.mid], width: w, depth } : { a: [gx.mid, end(gy.from, size[1])], b: [gx.mid, end(gy.to, size[1])], width: w, depth });
    }
  });
  return out;
}

const r2 = (v: number) => { const r = Math.round(v * 100) / 100; return r === 0 ? 0 : r; };
const boreKeys = (bores: ReadBore[]) => bores.map((b) => `${b.mouth.map(r2).join(',')}|${b.dir.map(r2).join(',')}|${r2(b.d)}|${r2(b.depth)}|${b.through ? 'T' : ''}`).sort();
const grooveKeys = (gs: ReadGroove[], width = true) => gs.map((g) => `${[g.a, g.b].map((p) => p.map(r2).join(',')).sort().join('>')}|${width ? r2(g.width ?? NaN) : ''}|${r2(g.depth)}`).sort();
const INTO: Record<TableEdge, V3> = { LEFT: X, RIGHT: x_, BOTTOM: Y, TOP: y_ };
function fromProgram(p: CncProgram): ReadFile {
  return {
    size: [p.lx, p.ly, p.lz],
    bores: [
      ...p.drills.map((h): ReadBore => ({ mouth: [h.x, h.y, p.lz], dir: z_, d: h.d, depth: h.depth, through: h.through })),
      ...p.sideDrills.map((h): ReadBore => ({ mouth: [h.x, h.y, h.z], dir: INTO[h.edge], d: h.d, depth: h.depth, through: false })),
    ],
    grooves: p.grooves.map((g) => ({ a: [g.x0, g.y0], b: [g.x1, g.y1], width: g.width, depth: g.depth })),
  };
}

/* ce taie o freza cat latimea canalului: drumul centrului ei plus raza la capete, cat e pe placa */
function milled(g: ReadGroove, width: number, size: V3): ReadGroove {
  const k = Math.abs(g.b[0] - g.a[0]) >= Math.abs(g.b[1] - g.a[1]) ? 0 : 1, a: [number, number] = [...g.a], b: [number, number] = [...g.b];
  a[k] = Math.max(0, Math.min(g.a[k], g.b[k]) - width / 2);
  b[k] = Math.min(size[k], Math.max(g.a[k], g.b[k]) + width / 2);
  return { ...g, a, b };
}

/* fiecare varianta de masina: cum se scrie si cum se citeste; mill = canalul e scris ca drum de freza */
const VARIANTS: { name: string; write: (p: CncProgram, m: CncMeta) => string; read: (t: string) => ReadFile; width?: false; mill?: true }[] = [
  { name: 'MPR', write: (p, m) => mprProgram(p, m), read: readMpr },
  { name: 'CIX', write: (p, m) => cixProgram(p, m), read: readCix, mill: true },
  { name: 'XXL fata +', write: (p, m) => xxlProgram(p, m, { grooveTool: 81 }), read: (t) => readXxl(t, 'FRONT', 1), width: false },
  { name: 'XXL spate −', write: (p, m) => xxlProgram(p, m, { grooveTool: 81, origin: 'REAR', zSign: -1 }), read: (t) => readXxl(t, 'REAR', -1), width: false },
  { name: 'TCN', write: (p, m) => tcnProgram(p, m, { grooveTool: 1008 }), read: (t) => readTcn(t, -1), width: false, mill: true },
  { name: 'TCN +', write: (p, m) => tcnProgram(p, m, { grooveTool: 1008, zSign: 1, counter: 'WO' }), read: (t) => readTcn(t, 1), width: false, mill: true },
  { name: 'KDT', write: (p, m) => kdtProgram(p, m), read: (t) => readKdt(t, 'BOTTOM', 4) },
  { name: 'KDT Z1 de sus', write: (p, m) => kdtProgram(p, m, { z1From: 'TOP', grooveOverrunMm: 10 }), read: (t) => readKdt(t, 'TOP', 10) },
  { name: 'DXF', write: (p, m) => dxfForProgram(p, m), read: (t) => readDxf(t) },
  { name: 'DXF cu depasire', write: (p, m) => dxfForProgram(p, m, { grooveOverrunMm: 6 }), read: (t) => readDxf(t, 6) },
];

/* ------------------------------ piese la intamplare ------------------------------ */
function randomParts(count: number, seed: number): CncProgram[] {
  let a = seed >>> 0;
  const rand = () => { a = (Math.imul(a, 1664525) + 1013904223) >>> 0; return a / 4294967296; };
  const between = (lo: number, hi: number, step = 0.1) => Math.round((lo + rand() * (hi - lo)) / step) * step;
  const pick = <T,>(xs: readonly T[]): T => xs[Math.floor(rand() * xs.length)];
  const out: CncProgram[] = [];
  for (let i = 0; i < count; i += 1) {
    const [length, width, thickness] = [pick([720, 564, 2070, 396.5, 300]), pick([560, 100, 300, 597.5, 1200]), pick([16, 18, 19, 25])];
    const edges = Object.fromEntries((['L1', 'L2', 'W1', 'W2'] as EdgeId[]).map((e) => [e, pick(['', '0.4', '2'] as const)])) as EdgeBands;
    const ops: MachiningOp[] = [];
    const hole = (face: FaceId, p: number, q: number, depth: number, through = false) => { ops.push({ kind: 'HOLE', face, p, q, d: pick([5, 7, 8, 15, 35, 2.5]), depth, purpose: 'OTHER', ...(through ? { through } : {}) }); };
    for (const face of ['A', 'B'] as const) {
      for (let k = Math.floor(rand() * 4); k > 0; k -= 1) hole(face, between(20, length - 20), between(20, width - 20), between(3, thickness - 2, 0.5));
      if (rand() < 0.35) {
        const along = rand() < 0.6, end = along ? length : width, c = along ? between(20, width - 20) : between(20, length - 20), [s, e] = pick([[0, end], [0, end - 40], [40, end], [40, end - 40]]);
        ops.push({ kind: 'GROOVE', face, u0: along ? s : c, v0: along ? c : s, u1: along ? e : c, v1: along ? c : e, width: pick([3.2, 4, 8.5]), depth: between(4, 9, 0.5), purpose: 'BACK' });
      }
    }
    for (let k = Math.floor(rand() * 3); k > 0; k -= 1) hole(pick(['A', 'B'] as const), between(20, length - 20), between(20, width - 20), thickness, true);
    for (const face of ['L1', 'L2', 'W1', 'W2'] as const) for (let k = Math.floor(rand() * 3); k > 0; k -= 1) hole(face, between(10, (face[0] === 'L' ? length : width) - 10), between(5, thickness - 5), between(10, 38));
    const band = (e: EdgeId) => (edges[e] === '2' ? 2 : 0);
    out.push(...programsFor({ id: `C${i + 1}-01`, length, width, thickness, edges, ops, cutLength: length - band('W1') - band('W2'), cutWidth: width - band('L1') - band('L2') }, { flipAxis: pick(['SHORT', 'LONG'] as const) }));
  }
  return out;
}
const RANDOM = randomParts(150, 20261225);
const NAMES: CncMeta = { partName: 'Laterală „stânga” <ușă & sertar> țșŢŞ', material: 'PAL 18 alb perlă – Ø5 × 32°', quantity: 4, project: 'Bucătărie\r\nîn "L"', comment: 'cu \\cant\\ 2 mm' };

describe('fisiere de masina — citite inapoi cu alte reguli decat cele cu care s-au scris', () => {
  it('fetele Biesse, Xilog si TPA sunt drepte: axele lor respecta regula mainii drepte din documentatie', () => {
    const size: V3 = [564, 520, 18];
    /* Biesse: din afara, X dreapta si Y in jos → X × Y intra in placa, pe toate laturile */
    for (const f of Object.values(biesseFaces(size))) expect(same(cross(f.x, f.y), f.into)).toBe(true);
    /* TPA: X × Y iese din placa pe 1, 3, 4 si intra pe 5, 6 (axele lui 5 si 6 sunt cele ale lui 3 si 4) */
    const tpa = tpaFaces(size);
    expect([1, 3, 4, 5, 6].map((k) => (same(cross(tpa[k].x, tpa[k].y), tpa[k].into) ? 'intra' : 'iese'))).toEqual(['iese', 'iese', 'iese', 'intra', 'intra']);
    /* Xilog: fetele 1–5 au toate axa Y a placii spre acelasi capat; originea in spate intoarce doar 1, 2 si 3 */
    const front = xilogFaces(size, 'FRONT'), rear = xilogFaces(size, 'REAR');
    expect([1, 2, 3, 4, 5].map((k) => same(front[k].y, rear[k].y))).toEqual([false, false, false, true, true]);
  });

  it('piesele la intamplare acopera tot: rotite, ambele fete, treceri, canale, muchii', () => {
    expect(RANDOM.length).toBeGreaterThan(180);
    expect(RANDOM.some((p) => p.rotated) && RANDOM.some((p) => p.side === 2 && p.flip === 'LONG') && RANDOM.some((p) => p.side === 2 && p.flip === 'SHORT')).toBe(true);
    for (const e of ['LEFT', 'RIGHT', 'BOTTOM', 'TOP'] as const) expect(RANDOM.flatMap((p) => p.sideDrills).filter((h) => h.edge === e).length).toBeGreaterThan(50);
    expect(RANDOM.flatMap((p) => p.drills).filter((h) => h.through).length).toBeGreaterThan(50);
    expect(RANDOM.flatMap((p) => p.grooves).length).toBeGreaterThan(50);
    /* gaurile din muchii nu sunt la mijlocul grosimii: altfel un z intors nu s-ar vedea */
    expect(RANDOM.flatMap((p) => p.sideDrills.map((h) => Math.abs(h.z - p.lz / 2))).filter((d) => d > 1).length).toBeGreaterThan(200);
  });

  for (const v of VARIANTS) {
    it(`${v.name}: fiecare gaura si fiecare canal la locul lor`, () => {
      for (const p of [PANEL, ...RANDOM]) {
        const want = fromProgram(p), got = v.read(v.write(p, NAMES)), label = `${v.name} ${p.name}`;
        expect(got.size, label).toEqual(want.size);
        expect(boreKeys(got.bores), label).toEqual(boreKeys(want.bores));
        const cut = v.mill ? got.grooves.map((g, i) => milled(g, want.grooves[i].width ?? 0, want.size)) : got.grooves;
        expect(grooveKeys(cut, v.width !== false), label).toEqual(grooveKeys(want.grooves, v.width !== false));
      }
    });
  }

  it('o oglindire in fisier ar fi prinsa: placa de proba intoarsa pe X sau pe Y da alte gauri', () => {
    const { lx, ly } = PANEL, swap: Record<string, TableEdge> = { LEFT: 'RIGHT', RIGHT: 'LEFT', BOTTOM: 'BOTTOM', TOP: 'TOP' }, swapY: Record<string, TableEdge> = { LEFT: 'LEFT', RIGHT: 'RIGHT', BOTTOM: 'TOP', TOP: 'BOTTOM' };
    const mx: CncProgram = { ...PANEL, drills: PANEL.drills.map((h) => ({ ...h, x: lx - h.x })), sideDrills: PANEL.sideDrills.map((h) => ({ ...h, x: lx - h.x, edge: swap[h.edge] })) };
    const my: CncProgram = { ...PANEL, drills: PANEL.drills.map((h) => ({ ...h, y: ly - h.y })), sideDrills: PANEL.sideDrills.map((h) => ({ ...h, y: ly - h.y, edge: swapY[h.edge] })) };
    for (const v of VARIANTS) for (const m of [mx, my]) expect(boreKeys(v.read(v.write(m, META)).bores), v.name).not.toEqual(boreKeys(fromProgram(PANEL).bores));
  });
});

/* ------------------------------ corpul refacut din fisiere ------------------------------ */
const AXIS: Record<string, V3> = { '+X': X, '-X': x_, '+Y': Y, '-Y': y_, '+Z': Z, '-Z': z_ };
/* incotro se intra in placa de la fiecare muchie, in axele ei (u, v, w) */
const INWARD: Record<EdgeId, V3> = { W1: X, W2: x_, L1: Y, L2: y_ };
const turn = (axes: V3[], p: V3): V3 => plus(plus(plus([0, 0, 0], axes[0], p[0]), axes[1], p[1]), axes[2], p[2]);
const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

interface WorldBore { board: string; mouth: V3; exit: V3 | null; dir: V3; d: number; depth: number; edge: boolean }
const bandCut = (part: ProductionPart, e: EdgeId, cut: boolean) => (cut && part.edges[e] === '2' ? 2 : 0);
/* un punct si o directie din axele placii, la locul fiecarui exemplar in corp */
function placed(part: ProductionPart, bores: { mouth: V3; dir: V3; d: number; depth: number; through: boolean; edge: boolean }[]): WorldBore[] {
  return part.frames.flatMap((f, i) => {
    const frame = [AXIS[f.u], AXIS[f.v], AXIS[f.n]], world = (p: V3) => plus(f.origin, turn(frame, p), 1);
    return bores.map((b) => ({ board: part.boardKeys[i], mouth: world(b.mouth), exit: b.through ? world(plus(b.mouth, b.dir, part.thickness)) : null, dir: turn(frame, b.dir), d: b.d, depth: b.through ? part.thickness : b.depth, edge: b.edge }));
  });
}
/* din fisier: masa → placa, doar din ce vede omul care o aseaza (fata de sus, muchiile de pe masa) */
function fromFile(part: ProductionPart, program: CncProgram, file: ReadFile, cut: boolean): WorldBore[] {
  const axes = [INWARD[program.edges.LEFT], INWARD[program.edges.BOTTOM], program.faceUp === 'A' ? Z : z_];
  const low: V3 = [bandCut(part, 'W1', cut), bandCut(part, 'L1', cut), 0], high: V3 = [part.length - bandCut(part, 'W2', cut), part.width - bandCut(part, 'L2', cut), part.thickness];
  const corner = low.map((v, k) => (axes.some((x) => x[k] < 0) ? high[k] : v)) as V3;
  return placed(part, file.bores.map((b) => ({ ...b, mouth: plus(corner, turn(axes, b.mouth), 1), dir: turn(axes, b.dir), edge: b.dir[2] === 0 })));
}
/* ce cere piesa, dupa contractul din types.ts; la programele pe cota de taiere gaura din muchie incepe sub cant */
function fromPart(part: ProductionPart, cut: boolean): WorldBore[] {
  const { length: L, width: W, thickness: T } = part;
  return placed(part, part.ops.flatMap((o) => {
    if (o.kind !== 'HOLE') return [];
    const base = { d: o.d, depth: o.depth, through: !!o.through, edge: false };
    if (o.face === 'A') return [{ ...base, mouth: [o.p, o.q, T] as V3, dir: z_ }];
    if (o.face === 'B') return [{ ...base, mouth: [o.p, o.q, 0] as V3, dir: Z }];
    const band = bandCut(part, o.face, cut), dir = INWARD[o.face];
    const mouth: V3 = o.face === 'L1' ? [o.p, 0, o.q] : o.face === 'L2' ? [o.p, W, o.q] : o.face === 'W1' ? [0, o.p, o.q] : [L, o.p, o.q];
    return [{ ...base, mouth: plus(mouth, dir, band), dir, depth: o.depth - band, edge: true }];
  }));
}
const placeKey = (b: WorldBore): string => {
  const at3 = (p: V3) => p.map(r2).join(',');
  return `${b.board}|${b.exit ? [at3(b.mouth), at3(b.exit)].sort().join('<>') : `${at3(b.mouth)}>${at3(b.dir)}`}|${r2(b.d)}|${r2(b.depth)}`;
};
/* gaura din muchie continua in placa vecina: aceeasi axa, gurile lipite (rosturile de asamblare sunt sub 1,2 mm) */
function meets(e: WorldBore, f: WorldBore, gap: number): boolean {
  const facing = dot(e.dir, f.dir);
  if (f.exit ? Math.abs(facing) < 0.999 : facing > -0.999) return false;
  return [f.mouth, f.exit].some((p) => {
    if (!p) return false;
    const d = plus(p, e.mouth, -1), along = dot(d, e.dir);
    return Math.abs(along) <= gap && Math.hypot(...plus(d, e.dir, -along)) < 0.15;
  });
}

describe('fisiere de masina — corpuri intregi refacute doar din fisiere', () => {
  const catalog = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'catalog.snapshot.json'), 'utf8'));
  const offer = clona(sampleKitchenL()) as any;
  const add = (id: string, tip: string, supra: Record<string, unknown>) => offer.corpuri.push({ ...(corpDin(tipuri, tip, supra, catalog) as object), id, cameraId: offer.camere[0]?.id });
  add('d1', 'dor_dulap', { latime: 1500, inaltime: 2300, adancime: 600, usi: 3, polite: 4, sertare: 2, bara: true });
  add('d3', 'dor_comoda', { latime: 1000, inaltime: 800, adancime: 450, sertare: 6 });
  const RULES: [string, ProductionRulesInput][] = [
    ['excentrice, intoarcere peste latura scurta', {}],
    ['confirmat, programe pe cota de taiere', { joinery: { system: 'CONFIRMAT' }, files: { flipAxis: 'LONG', programSize: 'CUT' } }],
    ['toate gaurile pornite, intoarcere peste latura lunga', {
      joinery: { boxJoint: 'CONFIRMAT', camFace: 'INSIDE', dowels: 'ALL' }, shelves: { holes: 'ROWS' }, hinges: { screwPattern: 'P48_6' }, runners: { ball: 'BALL_45', box: 'MATRIX_BOX_S35' },
      handles: { holes: 'BAR' }, rails: { holes: 'PINS32' }, legs: { holes: 'AXILO_PRESS' }, files: { flipAxis: 'LONG' },
    }],
  ];
  const models = new Map<ProductionRulesInput, ProductionPart[]>();
  const partsFor = (rules: ProductionRulesInput): ProductionPart[] => {
    const known = models.get(rules) ?? buildProduction(clona(offer), clona(catalog), { azi: AZI }, rules).parts;
    models.set(rules, known);
    return known;
  };
  /* wrong = gauri din fisiere care nu sunt unde le cere piesa, plus cele care lipsesc; alone = gauri din muchii care nu dau in
     nicio gaura din placa vecina (un corp oglindit cu totul s-ar potrivi cu el insusi: de aceea se cere si locul absolut) */
  function rebuildAll(rules: ProductionRulesInput, v: (typeof VARIANTS)[number], spoil: (f: ReadFile) => ReadFile = (f) => f) {
    const cut = rules.files?.programSize === 'CUT', cabinets = new Map<string, WorldBore[]>();
    let holes = 0, wrong = 0;
    for (const part of partsFor(rules)) {
      const got = programsFor(part, rules.files).flatMap((program) => fromFile(part, program, spoil(v.read(v.write(program, { ...META, partName: part.name }))), cut));
      const want = new Set(fromPart(part, cut).map(placeKey)), have = new Set(got.map(placeKey));
      holes += got.length;
      wrong += [...have].filter((k) => !want.has(k)).length + [...want].filter((k) => !have.has(k)).length + (got.length - have.size);
      cabinets.set(part.cabinetId, [...(cabinets.get(part.cabinetId) ?? []), ...got]);
    }
    const edges = [...cabinets.values()].flatMap((all) => all.filter((e) => e.edge).map((e) => all.some((f) => !f.edge && f.board !== e.board && meets(e, f, cut ? 3.3 : 1.3))));
    return { holes, wrong, edges: edges.length, alone: edges.filter((ok) => !ok).length };
  }

  for (const [label, rules] of RULES) {
    it(`${label}: fiecare gaura e la locul ei in corp si se intalneste cu placa vecina, in toate formatele`, () => {
      for (const v of VARIANTS) {
        const { holes, wrong, edges, alone } = rebuildAll(rules, v);
        expect(holes, v.name).toBeGreaterThan(700);
        expect(edges, v.name).toBeGreaterThan(120);
        expect([wrong, alone], v.name).toEqual([0, 0]);
      }
    });
  }

  it('polita fixa cu Rafix: locasul deschis e in fiecare fisier, chiar la locul lui, si programul nu e oprit', () => {
    const r = ownBody('zones'), shelves = r.model.parts.filter((p) => p.kind === 'FIXED_SHELF');
    let opened = 0;
    for (const v of VARIANTS) for (const part of shelves) for (const program of programsFor(part, r.rules.files)) {
      const file = v.read(v.write(program, { ...META, partName: part.name }));
      expect(fromFile(part, program, file, false).map(placeKey).sort(), `${v.name} ${part.id}`).toEqual(fromPart(part, false).map(placeKey).sort());
      opened += program.drills.filter((h) => h.open).length;
    }
    /* doua polite, cate doua locasuri la fiecare capat */
    expect(opened).toBe(8 * VARIANTS.length);
    for (const programSize of ['FINISHED', 'CUT'] as const) expect(shelves.flatMap((p) => programsFor(p, { ...r.rules.files, programSize }).flatMap(programProblems)), programSize).toEqual([]);
    /* in DXF cercul iese din conturul placii: se spune, ca desenul sa nu fie asezat dupa margini */
    const [program] = programsFor(shelves[0], r.rules.files);
    expect(cncFile('DXF', program, META).warnings[0]).toBe('Un locaș deschis iese cu 0.5 mm din placă: așezați desenul după stratul plăcii, nu după marginile desenului.');
    expect(cncFile('DXF', PANEL, META).warnings.join(' ')).not.toContain('locaș deschis');
  });

  it('verificarea chiar prinde o placa oglindita', () => {
    const mirror = (k: 0 | 1) => (f: ReadFile): ReadFile => ({
      ...f, bores: f.bores.map((b) => ({ ...b, mouth: b.mouth.map((c, i) => (i === k ? f.size[k] - c : c)) as V3, dir: b.dir.map((c, i) => (i === k ? 0 - c : c)) as V3 })),
    });
    for (const k of [0, 1] as const) expect(rebuildAll(RULES[0][1], VARIANTS[0], mirror(k)).wrong).toBeGreaterThan(500);
  });

  it('proiectul real nu are nimic oprit la ultima verificare', () => {
    for (const [, rules] of RULES) {
      const programs = partsFor(rules).flatMap((p) => programsFor(p, rules.files));
      expect(programs.length).toBeGreaterThan(60);
      expect(programs.flatMap(programProblems)).toEqual([]);
    }
  });
});

/* ------------------------------ octetii si cazurile de margine ------------------------------ */
describe('fisiere de masina — octeti si cazuri de margine', () => {
  it('ASCII, CR LF pe fiecare rand, fara NaN, exponent sau „-0”, aceiasi octeti la fiecare scriere', () => {
    for (const v of VARIANTS) for (const p of [PANEL, ...RANDOM.slice(0, 60)]) {
      const text = v.write(p, NAMES), label = `${v.name} ${p.name}`;
      expect(text, label).toMatch(/^[\t\r\n\x20-\x7e]*$/);
      expect(text.replace(/\r\n/g, ''), label).not.toMatch(/[\r\n]/);
      expect(text.endsWith('\r\n'), label).toBe(true);
      expect(text, label).not.toMatch(/NaN|undefined|null|Infinity|\[object/);
      /* orice numar: punct zecimal, cel mult 3 zecimale (antetul woodWOP are 6), fara „-0” */
      for (const [token] of text.matchAll(/(?<![\w.#:])-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?(?![\w.:])/g)) {
        expect(token, label).toMatch(/^-?\d+(\.\d{1,3})?$|^\d+\.\d{6}$/);
        expect(token, label).not.toMatch(/^-0(\.0+)?$/);
      }
      expect(v.write(p, NAMES), label).toBe(text);
    }
  });

  it('numerele si textul: fara zerouri la coada, fara diacritice, fara ghilimele sau bara inversa', () => {
    expect([13.5, 34, 0.1 + 0.2, -0.0001, 1e-9, 883.04321, 100, 12.3456].map((v) => num(v))).toEqual(['13.5', '34', '0.3', '0', '0', '883.043', '100', '12.346']);
    expect(num(7.755, 2)).toBe('7.76');
    for (const bad of [NaN, Infinity, -Infinity]) expect(() => num(bad)).toThrow(/cota invalida/);
    expect(asciiText('Ușă „dreaptă” \\ "x" – Ø5')).toBe('Usa dreapta x - D5');
    expect(asciiText('ăâîșțĂÂÎȘȚşţŞŢ')).toBe('aaistAAISTstST');
    expect(asciiText('a'.repeat(200)).length).toBe(80);
  });

  it('o cota care nu e numar opreste exportul in orice format', () => {
    const broken: CncProgram = { ...PANEL, drills: [{ ...PANEL.drills[0], x: NaN }] };
    for (const f of CNC_FORMATS) expect(() => cncFile(f.id, broken, META), f.id).toThrow(/cota invalida/);
  });

  it('gaura de trecere, pe fiecare format', () => {
    const p: CncProgram = { ...PANEL, drills: [{ x: 60, y: 70, d: 7, depth: 18, through: true, purpose: 'CONFIRMAT_FACE' }], sideDrills: [], grooves: [] };
    expect(mprProgram(p, META)).toContain(crlf('\n<102 \\BohrVert\\\nXA="60"\nYA="70"\nTI="18"\nDU="7"\nBM="LSL"\n'));
    expect(cixProgram(p, META)).toContain('\tPARAM,NAME=DP,VALUE=18\r\n\tPARAM,NAME=DIA,VALUE=7\r\n\tPARAM,NAME=THR,VALUE=NO\r\n');
    expect(cixProgram(p, META)).toContain('\tPARAM,NAME=TTP,VALUE=1\r\n');
    expect(xxlProgram(p, META)).toContain('\r\nXBO X=60 Y=70 Z=18 D=7 N="L" R=1 F=1\r\n');
    expect(tcnProgram(p, META)).toContain('#1=60 #2=70 #3=-18 #1002=7 #1001=1 }W\r\n');
    expect(kdtProgram(p, META)).toContain('<Depth>18</Depth>');
    /* fisierele reale KDT: 16,5 mm si Ø8 → 21,81 = grosimea + 3 + varful de 120° */
    expect(kdtProgram({ ...p, lz: 16.5, drills: [{ ...p.drills[0], d: 8, depth: 16.5 }] }, META, { throughExtraMm: 3 + 4 * Math.tan(Math.PI / 6) })).toContain('<Depth>21.81</Depth>');
    expect(dxfForProgram(p, META)).toContain('VDRILL_D7_THRU_F1');
    /* depasirea se cere din setari, doar la gaurile de trecere; fara ea, omul e trimis la o placa de proba */
    const extra = { throughExtraMm: 2.5 }, both = { ...p, drills: [...PANEL.drills, ...p.drills] };
    const options: CncOptions = { cix: extra, xxl: { ...extra, zSign: -1 }, tcn: extra, kdt: extra };
    for (const [id, deep, blind] of [['CIX', 'NAME=DP,VALUE=20.5\r\n', 'NAME=DP,VALUE=12\r\n'], ['XXL', 'Z=-20.5 D=7 N="L"', 'Z=-12 D=5 N="P"'], ['TCN', '#3=-20.5 #1002=7 #1001=1', '#3=-12 #1002=5 #1001=0'], ['KDT', '<Depth>20.5</Depth>', '<Depth>12</Depth>']] as const) {
      const file = cncFile(id, both, META, options);
      expect(file.content, id).toContain(deep);
      expect(file.content, id).toContain(blind);
      expect(file.warnings.join(' '), id).not.toMatch(/exact cât placa/);
      expect(cncFile(id, both, META).warnings.join(' '), id).toMatch(/exact cât placa/);
      expect(cncFile(id, PANEL, META).warnings.join(' '), id).not.toMatch(/trecere/);
    }
    for (const id of ['CIX', 'XXL'] as const) expect(cncFile(id, p, META).warnings.join(' ')).toMatch(/burghiu lance/);
    for (const id of ['MPR', 'DXF'] as const) expect(cncFile(id, p, META).warnings).toEqual([]);
  });

  it('piesa fara gauri in fata sau fara gauri in muchii', () => {
    const only: CncProgram = { ...PANEL, drills: [], grooves: [] }, empty: CncProgram = { ...only, sideDrills: [] };
    expect(tcnProgram(only, META)).toContain('::SIDE=3;4;5;6;\r\n');
    expect(tcnProgram(empty, META)).toContain('::SIDE=1;\r\n');
    expect(xxlProgram(only, META)).not.toContain('F=1');
    for (const v of VARIANTS) { expect(v.read(v.write(only, META)).bores.length, v.name).toBe(4); expect(v.read(v.write(empty, META)).bores, v.name).toEqual([]); }
  });

  it('canalul: oprit in placa, pe latime, fara numarul sculei', () => {
    const stopped: CncProgram = { ...PANEL, grooves: [{ x0: 564, y0: 510, x1: 50, y1: 510, width: 4, depth: 8, purpose: 'BACK' }] };
    expect(mprProgram(stopped, META)).toContain('XE="564"\r\nYE="510"\r\nNB="4"\r\nRK="NOWRK"\r\nEM="MOD1"\r\n');
    expect(kdtProgram(stopped, META)).toContain('<BeginX>50</BeginX>\r\n    <BeginY>510</BeginY>\r\n    <EndX>568</EndX>');
    /* freza se opreste cu raza ei inainte de capatul inchis; la capatul deschis merge pana la muchie */
    expect(cixProgram(stopped, META)).toContain('\tNAME=START_POINT\r\n\tPARAM,NAME=X,VALUE=52\r\n\tPARAM,NAME=Y,VALUE=10\r\n');
    expect(cixProgram(stopped, META)).toContain('\tPARAM,NAME=XE,VALUE=564\r\n');
    expect(tcnProgram(stopped, META, { grooveTool: 7 })).toContain('#1=52 #2=510 #3=-8 #205=7 #40=0 }W\r\nW#2201{ ::WTl #8015=0 #1=564 #2=510 }W');
    expect(xxlProgram(stopped, META, { grooveTool: 81 })).toContain('XG0 X=564 Y=510 Z=8 T=81\r\nXL2P X=50 Y=510\r\n');
    /* desenul are implicit exact marginile placii; depasirea se cere si se spune, fiindca muta marginile desenului */
    const drawn = dxfForProgram(stopped, META, { labels: false }), wider = dxfForProgram(stopped, META, { labels: false, grooveOverrunMm: 6 });
    expect(drawn).toContain(dxf(...poly('GROOVE_W4_P8_F1', -8, [[50, 508], [564, 508], [564, 512], [50, 512]])));
    expect(drawn).toContain(dxf(`9 $EXTMIN|${at(0, 0)}|9 $EXTMAX|${at(564, 520)}`));
    expect(wider).toContain(dxf(...poly('GROOVE_W4_P8_F1', -8, [[50, 508], [570, 508], [570, 512], [50, 512]])));
    expect(wider).toContain(dxf(`9 $EXTMIN|${at(0, 0)}|9 $EXTMAX|${at(570, 520)}`));
    expect(cncFile('DXF', stopped, META).warnings.join(' ')).toMatch(/colțurile de la capete rămân rotunjite/);
    expect(cncFile('DXF', stopped, META, { dxf: { grooveOverrunMm: 6 } }).warnings.join(' ')).toMatch(/iese cu 6 mm din placă.*nu după marginile desenului/);
    for (const [id, p, want] of [['XXL', stopped, true], ['XXL', PANEL, false], ['KDT', stopped, true], ['KDT', PANEL, false], ['CIX', stopped, false]] as const) {
      expect(/cât trece scula dincolo de capăt/.test(cncFile(id, p, META, { xxl: { grooveTool: 81 } }).warnings.join(' ')), id).toBe(want);
    }
    const across: CncProgram = { ...PANEL, grooves: [{ x0: 40, y0: 520, x1: 40, y1: 0, width: 4, depth: 8, purpose: 'BACK' }] };
    expect(mprProgram(across, META)).toContain('XA="40"\r\nYA="0"\r\nWI="0"\r\nXE="40"\r\nYE="520"\r\n');
    expect(kdtProgram(across, META)).toContain('<BeginY>-4</BeginY>\r\n    <EndX>40</EndX>\r\n    <EndY>524</EndY>');
    expect(cncFile('MPR', stopped, META).warnings.join(' ')).toMatch(/nu are adâncimea întreagă la capete/);
    expect(cncFile('MPR', across, META).warnings.join(' ')).toMatch(/numai pe lungime/);
    for (const id of ['XXL', 'TCN'] as const) {
      expect(cncFile(id, PANEL, META).content).not.toMatch(/XG0|W#89/);
      expect(cncFile(id, PANEL, META).warnings.join(' ')).toMatch(/Canalul NU este în fișier/);
      expect(cncFile(id, PANEL, META, { xxl: { grooveTool: 81 }, tcn: { grooveTool: 1008 } }).warnings.join(' ')).not.toMatch(/NU este în fișier/);
    }
  });

  it('DXF: prefixele se aleg, numele raman sub 32 de caractere, textul sta in placa', () => {
    const text = dxfForProgram({ ...PANEL, drills: [{ ...PANEL.drills[0], d: 2.5, depth: 13.5 }] }, NAMES, { prefixes: { vertical: 'V.DRILL', side: 'GAURI IN MUCHIILE PLACII DE JOS' }, decimal: '.' });
    const { layers, entities } = dxfEntities(text);
    expect(layers).toContain('V.DRILL_D2.5_P13.5_F1');
    expect(layers.filter((l) => l.endsWith('_D8_P30_Z9_XP'))).toEqual(['GAURI_IN_MUCHIILE_D8_P30_Z9_XP']);
    expect(Math.max(...layers.map((l) => l.length))).toBeLessThanOrEqual(31);
    /* si stratul fara cote in nume (textul) se opreste la 31 de caractere, cat primeste R12 */
    const long = dxfEntities(dxfForProgram(PANEL, META, { prefixes: { text: 'NOTE PENTRU OPERATORUL DE LA MASINA CNC' } }));
    expect(long.layers.filter((l) => l.startsWith('NOTE'))).toEqual(['NOTE_PENTRU_OPERATORUL_DE_LA_MA']);
    expect(long.entities.filter((e) => e.kind === 'TEXT').every((e) => e.layer === 'NOTE_PENTRU_OPERATORUL_DE_LA_MA')).toBe(true);
    const labels = entities.filter((e) => e.kind === 'TEXT');
    expect(labels[0].codes.find((c) => c[0] === 1)?.[1]).toBe('Laterala stanga <usa & sertar> tsTS, fata 1 din 1');
    for (const e of labels) {
      const [x, y, h] = [10, 20, 40].map((k) => Number(e.codes.find((c) => c[0] === k)?.[1]));
      expect(x > 0 && y > 0 && y + h < PANEL.ly && x + h * (e.codes.find((c) => c[0] === 1)?.[1].length ?? 0) <= PANEL.lx).toBe(true);
    }
    expect(dxfForProgram(PANEL, META, { sideHoles: false })).not.toContain('HDRILL');
    /* textul nu se prelucreaza: niciun cerc si nicio linie pe stratul lui */
    expect(entities.filter((e) => e.layer === 'INFO_TEXT').every((e) => e.kind === 'TEXT')).toBe(true);
  });

  it('KDT: muchia de aliniere aleasa e cea care pleaca din coltul marcat', () => {
    const ends: Record<TableEdge, string> = { RIGHT: '564,520>564,0', BOTTOM: '564,0>0,0', LEFT: '0,0>0,520', TOP: '0,520>564,520' };
    for (const alignEdge of ['LEFT', 'RIGHT', 'BOTTOM', 'TOP'] as const) {
      const corners = [...kdtProgram(PANEL, META, { alignEdge }).matchAll(/<Vertex>\s*<X1>(.*?)<\/X1>\s*<Y1>(.*?)<\/Y1>\s*<Bulge>0<\/Bulge>\s*<Banding>(\d)</g)];
      const marked = corners.findIndex((c) => c[3] === '2'), next = corners[(marked + 1) % 4];
      expect(corners.map((c) => c[3]).sort()).toEqual(['1', '1', '1', '2']);
      expect(`${corners[marked][1]},${corners[marked][2]}>${next[1]},${next[2]}`).toBe(ends[alignEdge]);
    }
  });

  it('KDT: numele cu „&” si „<” nu strica fisierul', () => {
    expect(kdtProgram({ ...PANEL, partId: 'C1-05', sides: 2 }, NAMES)).toContain('<PanelName>C1-05 Laterala stanga &lt;usa &amp; sertar&gt; tsTS, fata 1 din 2</PanelName>');
  });
});

describe('fisiere de masina — lista formatelor', () => {
  it('fiecare format scrie, are nume ASCII si spune ca nu a fost incercat pe o masina', () => {
    expect(CNC_FORMATS.map((f) => f.id)).toEqual(['MPR', 'CIX', 'XXL', 'TCN', 'KDT', 'DXF']);
    for (const f of CNC_FORMATS) {
      expect([f.tested, f.eol]).toEqual([false, 'CRLF']);
      const file = cncFile(f.id, { ...PANEL, partId: 'C1-05', name: 'C1-05' }, META);
      expect(file.name).toBe(`C1-05.${f.ext}`);
      expect(file.content.length).toBeGreaterThan(200);
      for (const text of [f.notes, f.label, f.machine, ...file.warnings]) expect(text).not.toMatch(/ateli.r|preț|cost/i);
      /* un om citeste avertizarile: propozitii intregi, cu diacritice, fara aceeasi propozitie de doua ori */
      expect(new Set(file.warnings).size).toBe(file.warnings.length);
    }
    expect(() => cncFile('PGMX' as CncFormatId, PANEL, META)).toThrow(/format necunoscut/);
  });

  it('randul de asezare se scrie mereu, chiar si cand omul are o observatie', () => {
    expect(placementText(PANEL)).toBe('Fata A in sus; la stanga muchia W1, jos muchia L1');
    expect(cncFile('MPR', PANEL, META).content).toContain('KM="Fata A in sus; la stanga muchia W1, jos muchia L1"');
    const full: CncMeta = { ...META, material: 'PAL alb', quantity: 3, project: 'Bucătărie', comment: 'Atenție la fibră\n\nO singură {bucată}' };
    expect(cncFile('XXL', PANEL, full).content.split('\r\n').slice(1, 8)).toEqual([
      '; Placa jos, fata 1 din 1', '; Fata A in sus; la stanga muchia W1, jos muchia L1', '; Atentie la fibra', '; O singura {bucata}', '; PAL alb, 3 buc', '; Bucatarie',
      '; Masina cu originea in fata, adancime pozitiva',
    ]);
    /* TPA are un singur rand: asezarea are loc inaintea materialului; acoladele ar strica sectiunile */
    expect(cncFile('TCN', PANEL, full).content.split('\r\n')[1]).toBe('$=Placa jos, fata 1 din 1; Fata A in sus; la stanga muchia W1, jos muchia L1; Atentie la fibra');
    expect(tcnProgram(PANEL, { ...META, partName: 'a {b} c' }).split('\r\n')[1]).toBe('$=a  b  c, fata 1 din 1; Fata A in sus; la stanga muchia W1, jos muchia L1');
    /* un nume lung se scurteaza el; asezarea ramane intreaga, iar randul nu trece de 100 de semne */
    const long = tcnProgram(PANEL, { ...META, partName: 'Panou lateral foarte lung pentru dulapul din hol, cu decupaj' }).split('\r\n')[1];
    expect(long.endsWith(', fata 1 din 1; Fata A in sus; la stanga muchia W1, jos muchia L1')).toBe(true);
    expect(long.length).toBeLessThanOrEqual(102);
    /* pe a doua fata scrie si cum se intoarce placa */
    const [, second] = programsFor({
      id: 'C1-05', length: 720, width: 540, cutLength: 720, cutWidth: 540, thickness: 18, edges: { L1: '', L2: '', W1: '', W2: '' },
      ops: (['A', 'B'] as const).map((face): MachiningOp => ({ kind: 'HOLE', face, p: 100, q: 50, d: 5, depth: 12, purpose: 'SHELF_PIN' })),
    }, { flipAxis: 'LONG' });
    expect(cncFile('XXL', second, META).content.split('\r\n').slice(1, 4)).toEqual([
      '; C1-05 Placa jos, fata 2 din 2', '; Se intoarce peste latura lunga, stanga ramane stanga', '; Fata B in sus; la stanga muchia W1, jos muchia L2',
    ]);
  });

  it('setarile masinii ajung la formatul lor si numai la el', () => {
    const options: CncOptions = { mpr: { grooveTool: '40' }, cix: { grooveToolType: 2 }, xxl: { origin: 'REAR' }, tcn: { p201: 2 }, kdt: { z1From: 'TOP' }, dxf: { labels: false } };
    expect(cncFile('MPR', PANEL, META, options).content).toContain('T_="40"');
    expect(cncFile('CIX', PANEL, META, options).content).toContain('NAME=TTP,VALUE=2');
    expect(cncFile('XXL', PANEL, META, options).content).toContain('XBO X=50 Y=483');
    expect(cncFile('XXL', PANEL, META, options).warnings[0]).toMatch(/numai pentru mașini cu originea în spate .*cu originea în față, placa ar ieși oglindită/);
    expect(cncFile('TCN', PANEL, META, options).content).toContain('#201=2');
    expect(cncFile('DXF', PANEL, META, options).content).not.toContain('INFO_TEXT');
    const off: CncProgram = { ...PANEL, sideDrills: [side('LEFT', 0, 37, 6)] };
    expect(cncFile('KDT', off, META, options).content).toContain('<Z1>12</Z1>');
    for (const id of ['KDT', 'CIX'] as const) {
      expect(cncFile(id, off, META, options).warnings.join(' '), id).toMatch(/nu sunt la mijlocul grosimii/);
      expect(cncFile(id, PANEL, META, options).warnings.join(' '), id).not.toMatch(/nu sunt la mijlocul grosimii/);
    }
  });

  it('ultima verificare: ce nu are voie sa ajunga pe masina se spune primul', () => {
    expect(programProblems(PANEL)).toEqual([]);
    expect(RANDOM.flatMap(programProblems).filter((t) => !/iese din grosimea|iese din conturul/.test(t))).toEqual([]);
    const bad: CncProgram = {
      ...PANEL,
      drills: [{ x: 1, y: 37, d: 5, depth: 12, through: false, purpose: 'OTHER' }, { x: 50, y: 37, d: 5, depth: 18, through: false, purpose: 'OTHER' }],
      sideDrills: [side('LEFT', 3, 37), side('RIGHT', 564, 37, 2), side('TOP', 100, 520, 9, 8, 520)], grooves: [{ x0: 10, y0: 10, x1: 10, y1: 10, width: 4, depth: 8, purpose: 'OTHER' }, { x0: 10, y0: 10, x1: 300, y1: 90, width: 4, depth: 8, purpose: 'OTHER' }],
    };
    expect(programProblems(bad)).toEqual([
      'Gaura Ø5 de la 1 × 37 iese din conturul plăcii.', 'Gaura Ø5 de la 50 × 37 e înfundată, dar lasă mai puțin de 2 mm din placă.',
      'Gaura Ø8 din muchie, de la 3 × 37 nu pornește de pe muchie.', 'Gaura Ø8 din muchie, de la 564 × 37 iese din grosimea sau din lungimea muchiei.',
      'Gaura Ø8 din muchie, de la 100 × 520 are o adâncime imposibilă.', 'Un canal are cote imposibile.', 'Un canal nu e paralel cu muchiile plăcii: fișierele presupun că este.',
    ]);
    expect(cncFile('DXF', bad, META).warnings[0]).toMatch(/iese din conturul/);
  });

  it('locasul deschis trece de o singura latura, cu centrul pe placa; orice altceva ramane oprit', () => {
    const at = (over: Partial<CncProgram['drills'][number]>) => programProblems({ ...PANEL, drills: [{ x: 9.5, y: 100, d: 20, depth: 15, through: false, purpose: 'RAFIX_HOUSING', open: true, ...over }] });
    for (const over of [{}, { x: 554.5 }, { x: 100, y: 9.5 }, { x: 100, y: 510.5 }, { x: 40, open: undefined }]) expect(at(over), JSON.stringify(over)).toEqual([]);
    /* fara semnul lui, la colt (doua laturi), cu centrul pe muchie sau in afara placii */
    for (const over of [{ open: undefined }, { y: 8 }, { x: 554.5, y: 515 }, { x: 0 }, { x: -3 }, { x: 565 }]) expect(at(over), JSON.stringify(over)).toEqual([expect.stringMatching(/iese din conturul plăcii/)]);
    /* celelalte verificari raman */
    expect(at({ depth: 17 })).toEqual([expect.stringMatching(/lasă mai puțin de 2 mm/)]);
  });
});
