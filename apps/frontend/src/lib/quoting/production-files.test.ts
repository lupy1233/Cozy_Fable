import { production } from '@marketplace/pricing';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  bandFirstParts, boardCodes, chosenCut, CNC_FORMATS, CUT_FORMATS, cutChoice, cutFormats, cutListFile, handDrilled, isSizeError, machineChoices, machineMissing, namesThickness, ownCutFormat, packageBundle, packName, packParts, packSkip, partNumbers, programBundle, programPlan,
  readFileChoices, routerBundle, saveFileChoices, sheetList, solidCabinets, stepCabinetFile, stepCabinetsZip, stepProjectFile, takesThroughExtra, withBoardCode, type CncFormatId, type MachineChoices, type PackChoice,
} from './production-files';
import ro from '../../messages/ro.json';
import { ownIndex, ownProduction, SAID_SMALL } from './own-production-fixture';
import { sampleProduction } from './production-fixture';
import { cabinetChoices, cabinetRooms, holeCounts, issueGroups, nameTellsPlace, productionIndex, type ProductionIndex } from './production-model';

// docs/23: ce ajunge in fisiere si ce nu. Regula: o piesa cu eroare (a ei sau a corpului ei) nu primeste fisier de masina.
const index = () => productionIndex(sampleProduction());
const DATE = new Date('2026-12-25T10:00:00Z');

// jsdom nu are Blob.arrayBuffer / text
const bytesOf = (blob: Blob): Promise<Uint8Array> =>
  new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(new Uint8Array(r.result as ArrayBuffer));
    r.onerror = () => reject(r.error);
    r.readAsArrayBuffer(blob);
  });
const textOf = async (blob: Blob): Promise<string> => new TextDecoder().decode(await bytesOf(blob));
// cu semnul de la inceput, daca fisierul il are
const textWithMark = async (blob: Blob): Promise<string> => new TextDecoder('utf-8', { ignoreBOM: true }).decode(await bytesOf(blob));

/** arhiva citita inapoi din octeti: numele si continutul (metoda STORE sau DEFLATE nu conteaza pentru nume) */
async function unzip(blob: Blob): Promise<Map<string, string>> {
  const b = await bytesOf(blob);
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const out = new Map<string, string>();
  let at = 0;
  while (v.getUint32(at, true) === 0x04034b50) {
    expect(v.getUint16(at + 8, true)).toBe(0); // fara compresie: continutul se citeste direct
    const size = v.getUint32(at + 18, true);
    const name = v.getUint16(at + 26, true);
    const extra = v.getUint16(at + 28, true);
    const start = at + 30 + name + extra;
    // ignoreBOM: semnul de la inceput ramane, ca testul sa-l vada
    out.set(new TextDecoder().decode(b.subarray(at + 30, at + 30 + name)), new TextDecoder('utf-8', { ignoreBOM: true }).decode(b.subarray(start, start + size)));
    at = start + size;
  }
  return out;
}

describe('starea corpurilor si piesele oprite', () => {
  it('eroarea piesei opreste piesa; eroarea corpului fara piesa opreste tot corpul', () => {
    const i = index();
    expect(i.stateOf('cab-C1')).toBe('WARN');
    expect(i.stateOf('cab-C2')).toBe('ERROR');
    expect(i.stateOf('cab-C3')).toBe('ERROR');
    expect(i.blockers('C2-01')).toEqual([]);
    expect(i.blockers('C2-02').map((x) => x.code)).toEqual(['HOLE_OUTSIDE']);
    expect(i.blockers('C3-01').map((x) => x.code)).toEqual(['UNKNOWN_PIECE']);
  });

  it('o eroare a proiectului (fara corp si fara piesa) opreste toate piesele', () => {
    const dto = sampleProduction();
    dto.model.issues = [{ code: 'X', severity: 'ERROR', message: 'eroare' }];
    const plan = programPlan(productionIndex(dto));
    expect(plan.ready).toEqual([]);
    // toate cele sase piese cu gauri; polita fara gauri nu apare
    expect(plan.left).toHaveLength(6);
  });

  it('totalurile: corpuri si piese cu bucati; fara plan de debitare numarul placilor lipseste (nu 0)', () => {
    expect(index().totals).toMatchObject({ cabinets: 4, pieces: 7, holes: 8, boards: 4, errors: 2, warnings: 1 });
    const dto = sampleProduction();
    dto.plan.materials = [];
    expect(productionIndex(dto).totals.boards).toBeNull();
  });

  it('corpul facut doar in parte (PARTIAL) nu apare ca gata, nici fara avertizari', () => {
    const dto = sampleProduction();
    dto.model.issues = [];
    dto.model.cabinets[0].support = 'PARTIAL';
    const i = productionIndex(dto);
    expect(i.stateOf('cab-C1')).toBe('WARN');
    expect(i.stateOf('cab-C2')).toBe('READY');
    expect(i.stateOf('cab-C3')).toBe('CUT_ONLY');
  });

  it('partea piesei nu se repeta cand o spune deja numele', () => {
    expect(nameTellsPlace('Traversă sus față', 'față')).toBe(true);
    expect(nameTellsPlace('Fund (jos) — piesa 2', 'brațul 2')).toBe(true);
    expect(nameTellsPlace('Laterală', 'stânga')).toBe(false);
  });

  it('cautarea merge fara diacritice; filtrul lasa doar corpurile cu probleme', () => {
    const i = index();
    expect(cabinetRooms(i, 'baza', false).flatMap((g) => g.cabinets.map((c) => c.no))).toEqual(['C1']);
    expect(cabinetRooms(i, 'HOL', false).flatMap((g) => g.cabinets.map((c) => c.no))).toEqual(['C2', 'C3']);
    expect(cabinetRooms(i, '', true).map((g) => g.name)).toEqual(['Bucătărie', 'Hol']);
    expect(holeCounts(i.parts.get('C1-01')!)).toEqual({ total: 3, face: 3, edge: 0, grooves: 0 });
  });

  it('verificarile: erorile intai; acelasi mesaj la mai multe corpuri e un singur rand', () => {
    const dto = sampleProduction();
    dto.model.issues.push({ code: 'HANDLE_TEMPLATE', severity: 'INFO', cabinetId: 'cab-C2', cabinetNo: 'C2', message: 'Mânerele nu au găuri în program.' });
    const groups = issueGroups(dto.model.issues);
    expect(groups.map((g) => g.severity)).toEqual(['ERROR', 'ERROR', 'WARN', 'INFO']);
    expect(groups[3].rows).toHaveLength(1);
    expect(groups[3].rows[0].places.map((p) => p.cabinetNo)).toEqual(['C1', 'C2']);
  });

  it('alegerile de gaurire: usa cu balamale; sertarele doar la corpul fara zone, fara nisa si nesuspendat', () => {
    const [c1] = sampleProduction().model.cabinets;
    expect(cabinetChoices(c1, {})).toEqual({ hinges: [{ door: 0, side: 'LEFT' }], drawersAt: null });
    const mixed = { ...c1, doors: [{ ...c1.doors[0], y0: 2, y1: 540 }], drawers: [{ index: 0, column: 0, y0: 544, y1: 716 }] as typeof c1.drawers };
    expect(cabinetChoices(mixed, {})?.drawersAt).toBe('TOP');
    expect(cabinetChoices(mixed, { zones: {} })?.drawersAt).toBeNull();
    expect(cabinetChoices(mixed, { optiuni: { nisa: 600 } })?.drawersAt).toBeNull();
    expect(cabinetChoices({ ...mixed, suspended: true }, {})?.drawersAt).toBeNull();
    expect(cabinetChoices({ ...c1, support: 'CUT_ONLY' }, {})).toBeNull();
    expect(cabinetChoices({ ...c1, doors: [{ ...c1.doors[0], hinge: null }] }, {})).toBeNull();
  });
});

// masina SCM aleasa in teste; celelalte formate nu se uita la ea
const MACHINE: MachineChoices = { xxlOrigin: 'FRONT', xxlDepth: 'POSITIVE' };

describe('alegerile dupa masina', () => {
  it('SCM (.xxl) nu se scrie niciodata fara origine si semnul adancimii', async () => {
    const wanted = [undefined, {}, { xxlOrigin: 'REAR' }, { xxlDepth: 'NEGATIVE' }] as (MachineChoices | undefined)[];
    for (const machine of wanted) await expect(programBundle(index(), 'XXL', { date: DATE, machine }), JSON.stringify(machine)).rejects.toThrow(/originea/);
    // o valoare stricata din stocare e ca si lipsa
    expect(machineChoices({ xxlOrigin: 'SIDE', xxlDepth: '', throughExtra: 40 })).toEqual({});
    expect(machineMissing('XXL', machineChoices({ xxlOrigin: 'REAR' }))).toBe(true);
    expect(machineMissing('XXL', { xxlOrigin: 'REAR', xxlDepth: 'NEGATIVE' })).toBe(false);
    expect(CNC_FORMATS.filter((f) => machineMissing(f.id, {})).map((f) => f.id)).toEqual(['XXL']);
  });

  it('originea din spate si adancimea negativa ajung in fiecare fisier si in CITESTE', async () => {
    const made = async (machine: MachineChoices) => unzip((await programBundle(index(), 'XXL', { date: DATE, machine })).blob);
    const front = await made(MACHINE);
    const rear = await made({ xxlOrigin: 'REAR', xxlDepth: 'NEGATIVE' });
    const programs = [...rear.keys()].filter((n) => n.endsWith('.xxl'));
    expect(programs).toHaveLength(5);
    for (const n of programs) {
      expect(rear.get(n), n).toContain('originea in spate, adancime negativa');
      expect(front.get(n), n).toContain('originea in fata, adancime pozitiva');
    }
    // aceeasi gaura, masurata de la muchia din spate: Y = latimea placii − y
    const holes = (text: string) => [...text.matchAll(/XBO X=(\S+) Y=(\S+) Z=(\S+) .*F=1/g)].map((m) => m.slice(1, 4).map(Number));
    const width = Number(/ DY=(\S+)/.exec(front.get('XXL_OF-0007_AB12CD34/C1-02.xxl')!)![1]);
    const [a, b] = [holes(front.get('XXL_OF-0007_AB12CD34/C1-02.xxl')!), holes(rear.get('XXL_OF-0007_AB12CD34/C1-02.xxl')!)];
    expect(a.length).toBeGreaterThan(0);
    expect(b).toEqual(a.map(([x, y, z]) => [x, width - y, -z]));
    expect(rear.get('CITESTE.txt')).toContain('Mașina aleasă: originea în spate, adâncimea negativă.');
    expect(front.get('CITESTE.txt')).toContain('Mașina aleasă: originea în față, adâncimea pozitivă.');
    // aceeasi asezare a placii; doar coltul de unde masoara fisierul se schimba
    const placed = (files: Map<string, string>) => files.get('lista-programe.csv')!.split('\r\n').map((l) => l.split(';').slice(0, -1).join(';'));
    expect(placed(front)).toEqual(placed(rear));
  });

  it('CITESTE spune din ce colt masoara fisierul fiecarui format si ce muchie sta la opritoare', async () => {
    const readMe = async (id: (typeof CNC_FORMATS)[number]['id'], machine: MachineChoices = MACHINE) => (await unzip((await programBundle(index(), id, { date: DATE, machine })).blob)).get('CITESTE.txt')!;
    const [low, high] = ['colțul din stânga jos al plăcii (spre operator)', 'colțul din stânga sus al plăcii (spre spatele mesei)'];
    for (const { id } of CNC_FORMATS) {
      const text = await readMe(id);
      expect([text.includes(low), text.includes(high)], id).toEqual(id === 'CIX' ? [false, true] : [true, false]);
      expect(text, id).toContain('Dacă opritoarele sunt în spatele mesei, aceea este „Muchia de sus”.');
      expect(text.includes('AlignmentFace'), id).toBe(id === 'KDT');
    }
    const rear = await readMe('XXL', { xxlOrigin: 'REAR', xxlDepth: 'POSITIVE' });
    expect([rear.includes(low), rear.includes(high)]).toEqual([false, true]);
  });

  it('cat trece burghiul sub placa: doar la gaurile de trecere si doar in formatele care o primesc', async () => {
    const dto = sampleProduction();
    const part = dto.model.parts.find((p) => p.id === 'C1-02')!;
    part.ops = [{ kind: 'HOLE', face: 'A', p: 100, q: 100, d: 8, depth: part.thickness, through: true, purpose: 'OTHER' }];
    for (const { id, ext } of CNC_FORMATS) {
      const made = async (throughExtra?: number) => unzip((await programBundle(productionIndex(dto), id, { date: DATE, machine: { ...MACHINE, throughExtra } })).blob);
      const [plain, deep] = [await made(), await made(1.5)];
      const folder = `${id}_OF-0007_AB12CD34`;
      expect(plain.get(`${folder}/C1-02.${ext}`), id).toBeTruthy();
      expect(deep.get(`${folder}/C1-02.${ext}`) !== plain.get(`${folder}/C1-02.${ext}`), id).toBe(takesThroughExtra(id));
      // gaurile infundate raman la adancimea lor
      expect(deep.get(`${folder}/C1-04.${ext}`), id).toBe(plain.get(`${folder}/C1-04.${ext}`));
      expect(deep.get('CITESTE.txt')!.includes('coboară 1,5 mm sub placă'), id).toBe(takesThroughExtra(id));
    }
  });
});

describe('arhiva programelor de gaurire', () => {
  it('fiecare format: un fisier pe asezare, lista si CITESTE; piesele cu erori lipsesc si sunt numite cu motivul', async () => {
    for (const format of CNC_FORMATS) {
      const bundle = await programBundle(index(), format.id, { date: DATE, machine: MACHINE });
      const files = await unzip(bundle.blob);
      const names = [...files.keys()];
      // C1-01 are gauri pe ambele fete (doua programe); C2-02 si C3-01 au erori; C1-03 nu are gauri
      // dosarul are proiectul si amprenta: codurile incep de la C1-01 in fiecare proiect
      expect(names, format.id).toEqual(['CITESTE.txt', 'lista-programe.csv', ...['C1-01', 'C1-01_2', 'C1-02', 'C1-04', 'C2-01'].map((n) => `${format.id}_OF-0007_AB12CD34/${n}.${format.ext}`)]);
      expect(bundle.left.map((l) => l.part.id)).toEqual(['C2-02', 'C3-01']);
      expect(bundle.programs).toBe(5);
      for (const n of names.slice(2)) expect(files.get(n)!.length, n).toBeGreaterThan(50);
      const readMe = files.get('CITESTE.txt')!;
      expect(readMe).toContain('OF-0007');
      expect(readMe).toContain('AB12CD34');
      expect(readMe).toContain('panou de test');
      expect(readMe).toContain('PIESE CU GĂURI, FĂRĂ PROGRAM (2 coduri)');
      expect(readMe).toContain('Fără nicio gaură în calcul, deci fără program (1 cod): C1-03.');
      expect(readMe).toMatch(/Burghie necesare: de sus Ø[^;]+; din muchie [^.]+\./);
      expect(readMe).toMatch(/C2-02 .*iese din placa/);
      expect(readMe).toMatch(/C3-01 .*regulă de așezare/);
      // titlul proiectului poate avea numele clientului: nu ajunge in fisiere (D-OR-37)
      for (const [n, text] of files) expect(text, n).not.toContain('Proiect de probă');
      expect(bundle.name).toBe(`OF-0007_AB12CD34_gaurire-${format.id}.zip`);
    }
  });

  it('lista programelor: separator ;, virgula la zecimale, randul pieselor fara program, formule dezarmate', async () => {
    const files = await unzip((await programBundle(index(), 'MPR', { date: DATE })).blob);
    const csv = files.get('lista-programe.csv')!;
    expect(csv.startsWith('\ufeff')).toBe(true);
    const lines = csv.slice(1).trimEnd().split('\r\n');
    expect(lines).toHaveLength(1 + 5 + 2);
    expect(new Set(lines.map((l) => l.split(';').length)).size).toBe(1);
    expect(lines[1]).toMatch(/^C1-01\.mpr;C1-01;Laterală, stânga;C1;1;1 din 2;[AB] \(fața (interioară|exterioară)\);/);
    // muchiile au codul din fisier si cuvantul de pe desen
    const at = lines[0].split(';').indexOf('Muchia de jos');
    expect(lines[1].split(';').slice(at - 1, at + 2)).toEqual([expect.stringMatching(/^W[12] \(/), expect.stringMatching(/^L[12] \(/), expect.stringMatching(/^L[12] \(/)]);
    const left = lines.filter((l) => l.startsWith('FĂRĂ PROGRAM'));
    expect(left.map((l) => l.split(';')[1])).toEqual(['C2-02', 'C3-01']);
    expect(left[1].split(';')[2]).toBe("'=Panou");
  });

  it('un program respins de ultima verificare nu se scrie, chiar daca motorul nu a dat eroare', async () => {
    const dto = sampleProduction();
    dto.model.issues = dto.model.issues.filter((i) => i.partId !== 'C2-02');
    const i = productionIndex(dto);
    expect(i.blockers('C2-02')).toEqual([]);
    const plan = programPlan(i);
    expect(plan.left.map((l) => l.part.id)).toEqual(['C2-02', 'C3-01']);
    expect(plan.left[0].problems.join(' ')).toContain('iese din conturul plăcii');
    expect([...(await unzip((await programBundle(i, 'DXF', { date: DATE })).blob)).keys()].some((n) => n.includes('C2-02'))).toBe(false);
  });

  it('o fata care nu se poate scrie scoate toata piesa, cu motivul; celelalte raman', async () => {
    const real = production.cncFile;
    vi.spyOn(production, 'cncFile').mockImplementation((format, program, meta, options) => {
      if (program.name === 'C1-01_2') throw new Error('cota imposibilă');
      return real(format, program, meta, options);
    });
    const bundle = await programBundle(index(), 'MPR', { date: DATE }).catch((e: unknown) => e);
    // spionul poate sa nu prinda un export ES (legatura fixa): atunci testul nu spune nimic, deci cere sa fi mers
    if (bundle instanceof Error) throw bundle;
    const names = [...(await unzip((bundle as Awaited<ReturnType<typeof programBundle>>).blob)).keys()];
    expect(names.some((n) => n.includes('C1-01'))).toBe(false);
    expect((bundle as Awaited<ReturnType<typeof programBundle>>).left.find((l) => l.part.id === 'C1-01')?.problems).toEqual(['cota imposibilă']);
  });

  it('oprirea la mijloc nu lasa niciun fisier; progresul ajunge la capat cand nu se opreste', async () => {
    const control = new AbortController();
    control.abort();
    await expect(programBundle(index(), 'MPR', { date: DATE, signal: control.signal })).rejects.toMatchObject({ name: 'AbortError' });
    const seen: [number, number][] = [];
    await programBundle(index(), 'MPR', { date: DATE, onProgress: (d, t) => seen.push([d, t]) });
    expect(seen[0]).toEqual([0, 4]);
    expect(seen.at(-1)).toEqual([4, 4]);
  });
});

describe('ce spun fisierele despre piesele taiate altfel si despre gaurile facute de mana', () => {
  /** fronturile cutiei pe care glisiera le cere mai scurte + sabloanele a doua corpuri */
  const warned = () => {
    const dto = sampleProduction();
    const like = dto.model.parts.find((p) => p.id === 'C1-02')!;
    dto.model.parts.push({ ...like, id: 'C1-05', name: 'Față/spate cutie sertar', kind: 'BOX_FRONT', position: undefined, length: 553, width: 350, cutLength: 553, cutWidth: 350, quantity: 2, ops: [] });
    dto.model.cabinets[0].partIds.push('C1-05');
    dto.model.issues.push(
      { code: 'RUNNER_BOX_WIDTH', severity: 'WARN', cabinetId: 'cab-C1', cabinetNo: 'C1', params: { box: 553, need: 547 }, message: 'Glisiera cere o cutie de 547 mm lățime.' },
      { code: 'HANDLE_TEMPLATE', severity: 'INFO', cabinetId: 'cab-C2', cabinetNo: 'C2', message: 'Mânerele nu au găuri în program.' },
      { code: 'CONNECTORS_DIFFER', severity: 'INFO', cabinetId: 'cab-C2', cabinetNo: 'C2', message: 'Numărul de îmbinări diferă de ofertă.' },
    );
    return productionIndex(dto);
  };

  it('CITESTE de la gaurire: „GĂURI CARE NU SUNT ÎN PROGRAM”, un rand pe nota, cu corpurile; celelalte informari nu intra', async () => {
    const readMe = (await unzip((await programBundle(warned(), 'MPR', { date: DATE })).blob)).get('CITESTE.txt')!;
    const section = readMe.split('GĂURI CARE NU SUNT ÎN PROGRAM')[1].split(/\r?\n\r?\n/)[0];
    expect(section.trim()).toBe('- C1, C2: Mânerele nu au găuri în program.');
    expect(readMe).not.toContain('Numărul de îmbinări diferă');
    expect(readMe).toContain('AVERTIZĂRILE PROIECTULUI');
    // fara nicio nota de felul acesta, sectiunea lipseste
    const dto = sampleProduction();
    dto.model.issues = dto.model.issues.filter((i) => i.severity !== 'INFO');
    expect((await unzip((await programBundle(productionIndex(dto), 'MPR', { date: DATE })).blob)).get('CITESTE.txt')).not.toContain('GĂURI CARE NU SUNT');
  });

  it('CITESTE de la freza CNC: avertizarile proiectului, ca la gaurire, si piesele taiate la alta cota decat in desen', async () => {
    const i = warned();
    // piesa e pe o placa, deci si in desene
    i.dto.plan.materials[0].sheets[0].pieces.push({ partId: 'C1-05', x: 10, y: 600, l: 553, w: 350, rotated: false });
    const readMe = (await unzip((await routerBundle(i, 12, { date: DATE })).blob)).get('CITESTE.txt')!;
    const warnings = readMe.split('AVERTIZĂRILE PROIECTULUI')[1];
    expect(warnings).toContain('- C1: Glisiera cere o cutie de 547 mm lățime.');
    expect(warnings).toContain('- C1-02: Între două găuri din placa „Laterală” rămân doar 1,5 mm.');
    expect(readMe).toMatch(/^- C1-05 Față\/spate cutie sertar \(2 buc\.\): Se taie la 547 mm lungime finită, nu la cota din listă: așa cere glisiera\r?$/m);
  });

  it('lista programelor si lista furnizorului au acelasi text la piesa', async () => {
    const dto = sampleProduction();
    dto.model.parts.find((p) => p.id === 'C1-02')!.kind = 'BOX_SIDE';
    dto.model.issues.push({ code: 'RUNNER_BOX_SIDES', severity: 'WARN', cabinetId: 'cab-C1', cabinetNo: 'C1', params: { max: 16, t: 18 }, message: '…' });
    const i = productionIndex(dto);
    const note = 'Din altă placă: glisiera primește laterale de cel mult 16 mm grosime';
    expect((await unzip((await programBundle(i, 'MPR', { date: DATE })).blob)).get('lista-programe.csv')!.split('\r\n').find((l) => l.includes('C1-02'))).toContain(note);
    expect(await textOf(cutListFile(i, 'supplier-csv', 'FINISHED').blob)).toContain(note);
  });

  it('refuzul formatului pentru o cota se deosebeste de o greseala a aplicatiei', () => {
    for (const m of ['cut-files: numar nevalid (NaN)', 'xls: numar nevalid (NaN)', 'cota invalida in programul de masina: NaN', 'desen: coordonata nevalida', 'STEP: dimensiuni gresite']) expect(isSizeError(new Error(m)), m).toBe(true);
    for (const e of [new TypeError('x is not a function'), new Error('Failed to fetch'), 'text', null]) expect(isSizeError(e), String(e)).toBe(false);
  });
});

describe('placile intregi pentru router', () => {
  it('piesele cu erori nu ajung pe nicio placa, nici macar cu conturul; lista si CITESTE le numesc', async () => {
    const bundle = await routerBundle(index(), 12, { date: DATE });
    const files = await unzip(bundle.blob);
    const names = [...files.keys()];
    expect(names.slice(0, 2)).toEqual(['CITESTE.txt', 'lista-placi.csv']);
    expect(names.length).toBeGreaterThan(2);
    expect(names.slice(2).every((n) => /^ROUTER-DXF_OF-0007_AB12CD34\/.*\.dxf$/.test(n))).toBe(true);
    expect(bundle.left.map((l) => l.part.id)).toEqual(['C2-02', 'C3-01']);
    const drawings = names.slice(2).map((n) => files.get(n)!).join('');
    for (const id of ['C1-01', 'C1-02', 'C1-03', 'C1-04', 'C2-01']) expect(drawings, id).toContain(id);
    for (const id of ['C2-02', 'C3-01']) {
      expect(drawings, id).not.toContain(id);
      expect(files.get('lista-placi.csv'), id).not.toContain(id);
      expect(files.get('CITESTE.txt'), id).toContain(id);
    }
    const readMe = files.get('CITESTE.txt')!;
    expect(readMe).toContain('OF-0007');
    expect(readMe).toContain('AB12CD34');
    expect(readMe).toContain('Între piese: 12 mm');
    expect(readMe).toContain('panou de test');
    // nu spune ca piesele scoase ar avea conturul in fisier
    expect(readMe).not.toContain('Doar conturul');
    for (const [n, text] of files) expect(text, n).not.toContain('Proiect de probă');
    expect(bundle.name).toBe('OF-0007_AB12CD34_router-DXF.zip');
  });

  it('piesele din materiale fara format de placa nu sunt in desene: CITESTE si pagina o spun', async () => {
    const dto = sampleProduction();
    const material = dto.model.materials.find((m) => m.id === dto.model.parts.find((p) => p.id === 'C2-01')!.materialId)!;
    const own = dto.model.parts.filter((p) => p.materialId === material.id).map((p) => p.id);
    material.sheet = null;
    dto.plan.materials = dto.plan.materials.filter((m) => m.materialId !== material.id);
    // o piesa ramane pe placa, ca sa existe un plan
    const kept = dto.model.parts.find((p) => p.id === 'C1-02')!;
    dto.model.materials.push({ ...material, id: 'm-alta', name: 'Alt PAL', sheet: { length: 2800, width: 2070 } });
    kept.materialId = 'm-alta';
    // un cod poate insemna mai multe bucati: pagina numara bucatile, titlul din CITESTE codurile
    dto.model.parts.find((p) => p.id === 'C2-01')!.quantity = 20;
    const bundle = await routerBundle(productionIndex(dto), 12, { date: DATE });
    const readMe = (await unzip(bundle.blob)).get('CITESTE.txt')!;
    const missing = own.filter((id) => id !== 'C1-02');
    expect(readMe).toContain(`PIESE CARE NU SUNT ÎN DESENE (${missing.length} coduri)`);
    expect(bundle.warnings[0]).toContain(`${missing.length + 19} de piese nu sunt în desene`);
    for (const id of missing) expect(readMe, id).toMatch(new RegExp(`^- ${id} `, 'm'));
    expect(bundle.warnings[0]).toContain('format de placă');
    expect((await routerBundle(index(), 12, { date: DATE })).warnings.join(' ')).not.toContain('format de placă');
  });

  it('acelasi diametru ca panza: planul tot fara piesele cu erori se face (generatorul ar refuza altfel)', async () => {
    const bundle = await routerBundle(index(), 4, { date: DATE });
    expect(bundle.sheets).toBeGreaterThan(0);
    const control = new AbortController();
    control.abort();
    await expect(routerBundle(index(), 12, { date: DATE, signal: control.signal })).rejects.toMatchObject({ name: 'AbortError' });
  });
});

describe('lista de debitare si STEP', () => {
  it('fiecare format de debitare se scrie, cu numele care spune cotele', () => {
    const i = index();
    for (const f of CUT_FORMATS) {
      const file = cutListFile(i, f.id, f.size);
      expect(file.blob.size, f.id).toBeGreaterThan(40);
      if (f.id !== 'cutrite-ptx') expect(file.name, f.id).toMatch(f.size === 'CUT' ? /^OF-0007_AB12CD34_.*cote-de-taiere\./ : /^OF-0007_AB12CD34_.*cote-finite\./);
    }
    const dto = sampleProduction();
    dto.plan.materials = [];
    expect(() => cutListFile(productionIndex(dto), 'cutrite-ptx', 'CUT')).toThrow();
  });

  it('cota finita ramasa din alegerea dinainte nu ajunge intr-un format fara coloane de cant: nici in fisier, nici in nume, nici in CITESTE', async () => {
    const i = index();
    for (const id of ['opticut', 'cutrite-pnx'] as const) {
      const [asked, cut] = [cutListFile(i, id, 'FINISHED'), cutListFile(i, id, 'CUT')];
      expect(asked.name, id).toBe(cut.name);
      expect(await textOf(asked.blob), id).toBe(await textOf(cut.blob));
      const pack = await unzip((await packageBundle(i, { parts: ['cut'], cut: id, size: 'FINISHED', cnc: 'KDT', machine: {}, colors: {} }, { date: DATE })).blob);
      expect(pack.get('CITESTE.txt'), id).toContain('cote de tăiere (cantul gros este scăzut)');
      expect([...pack.keys()], id).toContain(`1-debitare/${cut.name}`);
    }
  });

  it('planul pentru fierastrau: nume si cod de cel mult 8 semne, cu coada numarului; amprenta e in titlu', async () => {
    for (const [number, name] of [['OF-0007', 'OF0007'], ['OF-2026-0001', '20260001'], ['MOBILAPROBA-2026-0001', '20260001']]) {
      const file = cutListFile(productionIndex(sampleProduction({ projectNumber: number })), 'cutrite-ptx', 'CUT');
      expect(file.name).toBe(`${name}.ptx`);
      const lines = (await textOf(file.blob)).split(/\r?\n/);
      expect(lines.find((l) => l.startsWith('HEADER'))).toContain(`AB12CD34 ${number}`.slice(0, 25));
      expect(lines.find((l) => l.startsWith('JOBS'))!.split(',')).toContain(name);
    }
  });

  it('STEP: corpul fara nicio placa asezata nu are fisier (nu s-ar deschide nicaieri)', async () => {
    const dto = sampleProduction();
    for (const p of dto.model.parts) if (p.cabinetId === 'cab-C2') p.frames = [];
    const i = productionIndex(dto);
    expect(solidCabinets(i).map((c) => c.no)).toEqual(['C1', 'C3']);
    const files = await unzip((await stepCabinetsZip(i, {}, { date: DATE })).blob);
    expect([...files.keys()].map((n) => n.split('_')[0])).toEqual(['C1', 'C3']);
  });

  it('STEP pe corp, pe proiect si arhiva cu un fisier pe corp', async () => {
    const i = index();
    const one = stepCabinetFile(i, 'cab-C1', { 'm-alb': '#f4f1ea' });
    expect(one.name).toBe('OF-0007_AB12CD34_C1.step');
    expect(await textOf(one.blob)).toMatch(/^ISO-10303-21;/);
    const all = await stepProjectFile(i, {}, {});
    expect(all.name).toBe('OF-0007_AB12CD34_proiect.step');
    const zip = await stepCabinetsZip(i, {}, { date: DATE });
    const files = await unzip(zip.blob);
    expect([...files.keys()].map((n) => n.split('_')[0])).toEqual(['C1', 'C2', 'C3']);
    for (const text of [await textOf(all.blob), ...files.values()]) expect(text).not.toContain('Proiect de prob');
  });
});

describe('pachetul de productie', () => {
  const choice = (over: Partial<PackChoice> = {}): PackChoice => ({ parts: ['cut', 'drill', 'step'], cut: 'supplier-csv', size: 'FINISHED', cnc: 'KDT', machine: {}, colors: { 'm-alb': '#f4f1ea' }, ...over });
  const inFolder = (files: Map<string, string>, folder: string) => new Map([...files].filter(([n]) => n.startsWith(`${folder}/`)).map(([n, text]) => [n.slice(folder.length + 1), text] as const));

  it('fiecare fisier din pachet e cel descarcat separat, neschimbat; in plus e doar CITESTE', async () => {
    const i = index();
    for (const c of [choice(), choice({ cut: 'cutrite-pnx', size: 'CUT', cnc: 'XXL', machine: { ...MACHINE, throughExtra: 1 } }), choice({ cut: 'optimik', cnc: 'DXF' })]) {
      const made = await packageBundle(i, c, { date: DATE });
      const files = await unzip(made.blob);
      const cut = cutListFile(i, c.cut, c.size);
      expect(inFolder(files, '1-debitare'), c.cut).toEqual(new Map([[cut.name, await textWithMark(cut.blob)]]));
      expect(inFolder(files, '2-gaurire'), c.cnc).toEqual(await unzip((await programBundle(i, c.cnc, { date: DATE, machine: c.machine })).blob));
      const project = await stepProjectFile(i, c.colors, {});
      expect(inFolder(files, '3-modele-3D')).toEqual(new Map([...(await unzip((await stepCabinetsZip(i, c.colors, { date: DATE })).blob)), [project.name, await textOf(project.blob)]]));
      expect([...files.keys()].filter((n) => !n.includes('/'))).toEqual(['CITESTE.txt']);
      expect(made).toMatchObject({ inside: ['cut', 'drill', 'step'], skipped: [], name: 'OF-0007_AB12CD34_pachet-productie.zip' });
      expect(made.name).toBe(packName(i));
    }
  });

  it('ce nu se poate face lipseste, cu motivul, si nu opreste restul; fara nimic ales nu se face arhiva', async () => {
    const i = index();
    // planul pentru fierastrau are piese cu erori, iar masina SCM nu e aleasa
    const wanted = choice({ cut: 'cutrite-ptx', size: 'CUT', cnc: 'XXL', machine: { xxlOrigin: 'REAR' } });
    const made = await packageBundle(i, wanted, { date: DATE });
    expect(made.inside).toEqual(['step']);
    expect(made.skipped).toEqual([{ part: 'cut', why: 'ERRORS' }, { part: 'drill', why: 'NO_MACHINE' }]);
    const files = await unzip(made.blob);
    expect([...files.keys()].some((n) => n.startsWith('1-debitare') || n.startsWith('2-gaurire'))).toBe(false);
    const readMe = files.get('CITESTE.txt')!;
    expect(readMe).toContain('- lista de debitare: formatul ales nu se scrie cât timp planul are piese cu erori.');
    expect(readMe).toContain('- programele de găurire: originea mașinii și semnul adâncimii nu sunt alese.');
    // nici ordinea lucrului, nici randul pieselor cu erori nu trimit la ce lipseste
    expect(readMe).not.toMatch(/1-debitare|2-gaurire|Sunt în lista de debitare/);
    expect(readMe).toMatch(/^\d\. Tăiați: după planul din fișele de producție \(lista nu este în arhivă\)\. Lipiți eticheta pe fiecare piesă, înainte de cant și de găurire\.\r?$/m);
    expect(readMe).toMatch(/^\d\. Găuriți: după desenele din fișele de producție \(programele nu sunt în arhivă\)\.\r?$/m);
    expect(readMe).toMatch(/^\d\. Montați: fișele de producție și modelele 3D\.\r?$/m);
    expect(readMe).toContain('nu le tăiați încă. Nu au fișier pentru mașină.');
    expect(packSkip(i, 'step', choice({ parts: ['cut'] }))).toBe('OFF');
    const bare = sampleProduction();
    bare.plan.materials = [];
    for (const p of bare.model.parts) Object.assign(p, { ops: [], frames: [] });
    expect(['cut', 'drill', 'step'].map((p) => packSkip(productionIndex(bare), p as 'cut', choice({ cut: 'cutrite-ptx' })))).toEqual(['NO_PLAN', 'NO_HOLES', 'NO_MODEL']);
    await expect(packageBundle(i, choice({ parts: [] }), { date: DATE })).rejects.toThrow(/nimic/);
  });

  it('CITESTE: codul, sursa, ordinea lucrului, piesele oprite si cele taiate altfel; niciodata titlul proiectului', async () => {
    const readMe = async (dto: ReturnType<typeof sampleProduction>) => (await unzip((await packageBundle(productionIndex(dto), choice(), { date: DATE })).blob)).get('CITESTE.txt')!;
    const dto = sampleProduction({ versionNo: null });
    dto.model.parts.find((p) => p.id === 'C1-02')!.kind = 'BOX_SIDE';
    dto.model.issues.push({ code: 'RUNNER_BOX_SIDES', severity: 'WARN', cabinetId: 'cab-C1', cabinetNo: 'C1', params: { max: 16, t: 18 }, message: '…' });
    const draft = await readMe(dto);
    expect(draft).toContain('PACHETUL DE PRODUCȚIE: OF-0007');
    expect(draft).toContain('Codul calculului (amprenta): AB12CD34');
    expect(draft).toContain('CIORNĂ, NU PENTRU PRODUCȚIE');
    expect(draft).toContain('PIESE CU ERORI (2 coduri): nu le tăiați încă.');
    expect(draft).toMatch(/^- C2-02 .*iese din placa/m);
    expect(draft).toMatch(/^- C1-02 .*glisiera primește laterale de cel mult 16 mm grosime/m);
    expect(draft).toContain('etichetele (PDF): se fac dintr-o versiune înghețată');
    expect(draft).not.toContain('Proiect de probă');
    const frozen = await readMe(sampleProduction({ versionNo: 3 }));
    expect(frozen).toContain('Calculat din: versiunea 3');
    expect(frozen).not.toContain('CIORNĂ');
    expect(frozen).not.toContain('Înghețați versiunea');
    // cantul inainte de gaurire, sau dupa ea cand programele sunt pentru placi fara cant
    const order = (text: string) => [text.indexOf('Puneți cantul'), text.indexOf('Găuriți')];
    const cutFirst = sampleProduction();
    cutFirst.rules.files.programSize = 'CUT';
    const [edge, drill] = order(frozen);
    const [edgeLate, drillFirst] = order(await readMe(cutFirst));
    expect(edge).toBeGreaterThan(0);
    expect(edge).toBeLessThan(drill);
    expect(drillFirst).toBeLessThan(edgeLate);
  });

  it('CITESTE: ordinea lucrului numeste doar dosarele din arhiva; fara gauri de facut, gaurirea lipseste', async () => {
    const order = async (dto: ReturnType<typeof sampleProduction>, parts: PackChoice['parts']) => {
      const readMe = (await unzip((await packageBundle(productionIndex(dto), choice({ parts }), { date: DATE })).blob)).get('CITESTE.txt')!;
      const rows = readMe.split('ORDINEA LUCRULUI')[1].split('Înainte de prima placă')[0].trim().split(/\r?\n/);
      // numerotate la rand, fara goluri
      expect(rows.map((r) => r.split('. ')[0])).toEqual(rows.map((_, i) => String(i + 1)));
      return rows.map((r) => r.slice(3));
    };
    const all = await order(sampleProduction(), ['cut', 'drill', 'step']);
    expect(all).toContain('Tăiați: dosarul „1-debitare”. Lipiți eticheta pe fiecare piesă, înainte de cant și de găurire.');
    expect(all).toContain('Găuriți: dosarul „2-gaurire”.');
    expect(all).toContain('Montați: fișele de producție și modelele 3D.');
    const cutOnly = await order(sampleProduction(), ['cut']);
    expect(cutOnly).toHaveLength(all.length);
    expect(cutOnly).toContain('Găuriți: după desenele din fișele de producție (programele nu sunt în arhivă).');
    expect(cutOnly).toContain('Montați: fișele de producție.');
    const bare = sampleProduction();
    for (const p of bare.model.parts) p.ops = [];
    const noHoles = await order(bare, ['cut', 'drill', 'step']);
    expect(noHoles).toHaveLength(all.length - 1);
    expect(noHoles.join()).not.toContain('Găuriți');
  });

  it('CITESTE: piesa oprita sau cu alta cota are si randul ei din lista, cel scris in fisier; planul pentru fierastrau are codul piesei', async () => {
    const dto = sampleProduction();
    // o usa de sticla, tot cu eroare: se cere gata facuta, deci nu are rand in fisierele de debitare
    dto.model.materials.push({ ...dto.model.materials[0], id: 'm-sticla', name: 'Sticlă de probă 4', kind: 'sticla', thickness: 4, sheet: null } as never);
    dto.model.parts.push({ ...dto.model.parts[3], id: 'C2-03', cabinetId: 'cab-C2', cabinetNo: 'C2', name: 'Ușă sticlă', materialId: 'm-sticla', materialName: 'Sticlă de probă 4' });
    dto.model.parts.find((p) => p.id === 'C1-02')!.kind = 'BOX_SIDE';
    dto.model.issues.push(
      { code: 'RUNNER_BOX_SIDES', severity: 'WARN', cabinetId: 'cab-C1', cabinetNo: 'C1', params: { max: 16, t: 18 }, message: '…' },
      { code: 'HOLE_OUTSIDE', severity: 'ERROR', cabinetId: 'cab-C2', cabinetNo: 'C2', partId: 'C2-03', params: { d: 5, board: 'Ușă' }, message: '…' },
    );
    const i = productionIndex(dto);
    const rows = production.cutLines(dto.model);
    const row = (id: string) => rows.find((l) => l.parts.some((p) => p.id === id))!.code;
    for (const f of CUT_FORMATS.filter((x) => !x.needsPlan)) {
      const files = await unzip((await packageBundle(i, choice({ parts: ['cut'], cut: f.id, size: f.size }), { date: DATE })).blob);
      const readMe = files.get('CITESTE.txt')!;
      const list = [...files].find(([n]) => n.startsWith('1-debitare/'))![1];
      for (const id of ['C2-02', 'C3-01', 'C1-02']) {
        expect(readMe, `${f.id} ${id}`).toMatch(new RegExp(`^- ${id} .*\\(1 buc\\., rândul ${row(id)} din listă\\): `, 'm'));
        expect(list, `${f.id} ${id}`).toContain(row(id));
      }
      expect(readMe, f.id).toMatch(/^- C2-03 .*\(1 buc\.\): /m);
    }
    // fara lista in arhiva nu e niciun rand de cautat
    const without = (await unzip((await packageBundle(i, choice({ parts: ['step'] }), { date: DATE })).blob)).get('CITESTE.txt')!;
    expect(without).not.toMatch(/rândul P\d/);
    const plan = sampleProduction();
    plan.model.issues = [{ code: 'RUNNER_BOX_SIDES', severity: 'WARN', cabinetId: 'cab-C1', cabinetNo: 'C1', params: { max: 16, t: 18 }, message: '…' }];
    plan.model.parts.find((p) => p.id === 'C1-02')!.kind = 'BOX_SIDE';
    const saw = (await unzip((await packageBundle(productionIndex(plan), choice({ parts: ['cut'], cut: 'cutrite-ptx', size: 'CUT' }), { date: DATE })).blob)).get('CITESTE.txt')!;
    expect(saw).toMatch(/^- C1-02 .*\(1 buc\.\): /m);
  });

  it('CITESTE numeste piesele care nu incap pe placa: planul nu le are, iar motorul nu scrie nimic despre ele', async () => {
    const dto = sampleProduction();
    dto.model.issues = [];
    const readMe = async () => (await unzip((await packageBundle(productionIndex(dto), choice(), { date: DATE })).blob)).get('CITESTE.txt')!;
    // „planul de debitare”, ca pe pagina: „Planul de tăiere din ofertă” e alt document
    expect(await readMe()).toMatch(/PIESE CARE NU ÎNCAP PE PLACĂ \(1 cod\): lipsesc din planul de debitare\. Împărțiți corpul sau alegeți altă placă\.\r?\n- C3-01 [^\n]*: 720 × 560 mm/);
    for (const m of dto.plan.materials) m.unplaced = [];
    expect(await readMe()).not.toContain('NU ÎNCAP PE PLACĂ');
  });

  it('CITESTE trimite la filele si butoanele cu numele lor de pe pagina', async () => {
    const readMe = (await unzip((await packageBundle(productionIndex(sampleProduction()), choice(), { date: DATE })).blob)).get('CITESTE.txt')!;
    const T = ro.Quoting.production;
    for (const name of [T.tabs.flow, T.tabs.checks, T.tabs.files, T.files.print.title, T.flow.station.order, T.flow.station.deliver, T.order.supplier]) expect(readMe, name).toContain(`„${name}”`);
  });

  it('CITESTE nu incurca lista de debitare din arhiva cu documentul din care se cumpara', async () => {
    const T = ro.Quoting.production;
    const readMe = (await unzip((await packageBundle(productionIndex(sampleProduction()), choice(), { date: DATE })).blob)).get('CITESTE.txt')!;
    // in arhiva, „Listă pentru furnizor (Excel)” e un format al listei de debitare: nu are feronerie, blaturi si plinta
    expect(readMe).toMatch(new RegExp(`^- 1-debitare: lista de debitare, ${T.files.cutLabels['supplier-csv'].replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}, `, 'm'));
    expect(readMe).not.toMatch(/lista pentru furnizori/i);
    expect(readMe).toMatch(/^\d\. Cumpărați materialele: lista se face din fila „Flux”, la „Cumpără materiale”\.\r?$/m);
    const missing = readMe.split('CE NU ESTE ÎN ARHIVĂ')[1];
    expect(missing).toContain('- „Necesarul pe furnizor” (articolele cu codurile lor): se face din fila „Flux”, la „Cumpără materiale”.');
    // documentul are acelasi nume pe pagina si la „Documente”
    expect(ro.Quoting.documents.kinds.supplier_needs_csv.startsWith(T.order.supplier)).toBe(true);
  });

  it('CITESTE: ce nu s-a bifat spune asta, la fel pentru o lista si pentru programe', async () => {
    const readMe = (await unzip((await packageBundle(index(), choice({ parts: ['step'] }), { date: DATE })).blob)).get('CITESTE.txt')!;
    for (const part of ['lista de debitare', 'programele de găurire']) expect(readMe).toMatch(new RegExp(`^- ${part}: dosarul nu a fost bifat la descărcare\\.\\r?$`, 'm'));
  });

  it('partea de fise tiparita singura se numeste ca bifa ei de pe pagina', () => {
    const info = { projectNumber: 'OF-0007', versionNo: 1, day: '2026-12-25', companyName: 'Firmă de probă' };
    for (const x of production.PRODUCTION_SECTIONS) {
      const html = production.productionSheetsHtml(sampleProduction(), info, [x]);
      expect(html, x).toContain(`<title>${ro.Quoting.production.files.print.part[x]} OF-0007</title>`);
    }
  });

  it('progresul merge o singura data, pana la capat; oprirea nu lasa nimic', async () => {
    const seen: [number, number][] = [];
    await packageBundle(index(), choice(), { date: DATE, onProgress: (d, t) => seen.push([d, t]) });
    const done = seen.map(([d]) => d);
    expect(done).toEqual([...done].sort((a, b) => a - b));
    expect(new Set(seen.map(([, t]) => t)).size).toBe(1);
    expect(seen.at(-1)![0]).toBe(seen.at(-1)![1]);
    const control = new AbortController();
    control.abort();
    await expect(packageBundle(index(), choice({ parts: ['step'] }), { date: DATE, signal: control.signal })).rejects.toMatchObject({ name: 'AbortError' });
  });

  it('ce scoate omul din pachet se tine minte la alegerile masinii; o valoare stricata nu scoate nimic', () => {
    expect(packParts({})).toEqual(['cut', 'drill', 'step']);
    expect(packParts({ packWithout: ['drill', 'altceva'] })).toEqual(['cut', 'step']);
    expect(packParts({ packWithout: 'drill' as never })).toEqual(['cut', 'drill', 'step']);
  });
});

describe('formatul ales', () => {
  beforeEach(() => window.localStorage.clear());
  it('se tine minte; o valoare stricata sau stocarea oprita nu strica pagina', () => {
    saveFileChoices({ cnc: 'KDT' });
    saveFileChoices({ cut: 'opticut' });
    expect(readFileChoices()).toEqual({ cnc: 'KDT', cut: 'opticut' });
    window.localStorage.setItem('mm_production_files', '{');
    expect(readFileChoices()).toEqual({});
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('oprit');
    });
    expect(readFileChoices()).toEqual({});
    expect(() => saveFileChoices({ cnc: 'MPR' })).not.toThrow();
  });
});

// docs/23 §11: corpurile facute dupa regulile de constructie ale firmei, trecute prin motorul adevarat (own-production-fixture.ts)
describe('fisierele firmei cu regulile ei', () => {
  /* la pornire: forma programelor de pe Weeke si Excitech, ambele fete dintr-o trecere; picioarele se gauresc de dedesubt */
  const LEGS = { machine: SAID_SMALL, legs: { holes: 'AXILO_PRESS' } };
  const PLAIN = { machine: { dialect: 'STANDARD' } };
  const bundle = async (i: ProductionIndex, id: CncFormatId = 'MPR', machine: MachineChoices = MACHINE) => {
    const made = await programBundle(i, id, { date: DATE, machine });
    const files = await unzip(made.blob);
    return { made, readMe: files.get('CITESTE.txt')!, csv: files.get('lista-programe.csv')!.slice(1).trimEnd().split('\r\n').map((l) => l.split(';')), programs: new Map([...files].filter(([n]) => n.includes('/')).map(([n, text]) => [n.split('/')[1], text] as const)) };
  };

  it('fisierele au numele programelor, iar CITESTE spune cum se citeste numele si cere intai o proba pe un rest', async () => {
    const { made, readMe, csv, programs } = await bundle(ownIndex());
    expect([...programs.keys()].slice(0, 7)).toEqual(['PL_ST0101', 'PL_DR0102', 'FNA__0103', 'LEG_F0104', 'LEG_S0105', 'UA_ST0107', 'PL_ST0201'].map((n) => `${n}.mpr`));
    expect([made.programs, programs.size]).toEqual([17, 17]);
    expect(readMe).toContain('Numele fișierului este numele programului, același cu BARCODE din lista de debitare: PL_ST0101 = Laterală, stânga (PL_ST), corpul 1, piesa 1. Pe fișă piesa este C1-01.');
    expect(readMe).toContain('1. Dați întâi fiecare program nou pe un rest de placă și comparați piesa cu fișa ei.');
    expect(readMe).toContain('numele se repetă de la un proiect la altul');
    // propozitiile celuilalt fel de nume nu raman langa ele
    expect(readMe).not.toMatch(/codul de bare de pe etichetă are doar codul piesei|panou de test|codurile încep de la C1-01/);
    expect(csv[1].slice(0, 4)).toEqual(['PL_ST0101.mpr', 'C1-01', 'Laterală, stânga', 'C1']);
    // fisierul fiecarei piese e chiar cel din BARCODE
    const barcodes = sheetList(ownIndex())!.rows.map((r) => r.cells[13]).filter(Boolean);
    expect([...programs.keys()].map((n) => n.replace(/\.mpr$/, '')).sort()).toEqual([...barcodes].sort());
    expect(partNumbers({ id: 'C12-105' })).toEqual({ cabinet: 12, piece: 105 });
  });

  it('numele dupa corp si piesa, cand firma le-a ales pe acelea: CITESTE ramane cel de pana acum', async () => {
    const { readMe, programs } = await bundle(ownIndex({ lists: { programName: 'PART' } }));
    expect([...programs.keys()].slice(0, 2)).toEqual(['C1-01.mpr', 'C1-02.mpr']);
    expect(readMe).toContain('Numele fișierului este codul piesei de pe etichetă și de pe fișă (C1-05 = corpul 1, piesa 5).');
  });

  it('dialectul obisnuit: CITESTE spune ca scrie XM si ca nu adauga milimetrii din regula', async () => {
    const { readMe, programs } = await bundle(ownIndex(PLAIN));
    expect([...programs.values()].some((text) => text.includes('BM="XM"'))).toBe(true);
    expect([...programs.values()].join('')).not.toMatch(/MAT="WEEKE"|KO=/);
    expect(readMe).toContain('au BM="XM", iar găurile de trecere au adâncimea exact cât placa, fără cei 2 mm în plus din regulile firmei.');
    expect(readMe).not.toContain('celor de pe Weeke și Excitech');
    expect((await bundle(ownIndex({ machine: { ...PLAIN.machine, throughMm: 0 } }))).readMe).not.toContain('în plus din regulile firmei');
    // fara regulile masinii nu se spune nimic nou
    expect((await bundle(index())).readMe).not.toMatch(/BM=|rest de placă/);
  });

  it('la pornire, forma de pe Weeke si Excitech, cu depasirea din regula; CITESTE spune cum vede programul placa si ca nu a rulat pe o masina', async () => {
    const dto = ownProduction({ machine: { throughMm: 3.5 }, legs: { holes: 'AXILO_PRESS' } });
    const base = dto.model.parts.find((p) => p.id === 'C1-03')!;
    base.ops.push({ kind: 'HOLE', face: 'A', p: 300, q: 265, d: 8, depth: 18, through: true, purpose: 'OTHER' });
    const { readMe, csv, programs } = await bundle(productionIndex(dto));
    expect(readMe).toContain('în regulile firmei, apoi descărcați din nou.');
    expect((await bundle(productionIndex({ ...dto, source: 'VERSION', versionNo: 1, rulesSource: 'VERSION' }))).readMe).toContain('în regulile firmei, apoi înghețați o versiune nouă și descărcați din ea.');
    for (const [name, text] of programs) {
      expect(text, name).toContain('MAT="WEEKE"');
      expect(text, name).not.toMatch(/BM="[XY]M"/);
    }
    const [through] = programs.get('FNA__0103.mpr')!.split('\r\n\r\n').filter((block) => block.includes('BM="LSL"'));
    expect(through).toContain('TI="21.5"');
    expect(readMe).toContain('Niciun program făcut aici nu a rulat încă pe o mașină.');
    expect(readMe).toContain('KO="01", cele din muchia de sus cu KO="03". Găurile de trecere coboară 3,5 mm sub placă.');
    expect(readMe).toContain('Programul vede placa dinspre interiorul corpului, cu fața A în sus; doar fața și spatele cutiei de sertar, din exterior, cu fața B în sus.');
    expect(readMe).toContain('Placa nu se întoarce.');
    /* „de dedesubt” e si numele unei fete a politei: gaurile spun fata dinspre masa */
    expect(readMe).toContain('Găurile de pe fața dinspre masă sunt în același program');
    expect(readMe).toContain('la clapetă, cea din dreapta; la fronturile de sertar, cea din stânga; la pereții cutiei, cea de sus');
    /* cum se asaza placa stie firma, de la programele ei: fisierul nu trimite pe nimeni sa o puna altfel */
    expect(readMe).toContain('Puneți placa pe mașină la fel ca la programele pe care le folosiți deja și comparați-i muchiile cu eticheta.');
    expect(readMe).toContain('Nu schimbați l, w sau t în program: găurile au cote fixe și nu se mută odată cu placa.');
    expect(readMe).not.toContain('Puneți placa cu fața din coloana');
    // gaurile date de dedesubt au coloana lor, ca omul sa stie ce nu se vede de sus
    const at = csv[0].indexOf('Găuri dinspre masă');
    expect([at, csv[0].indexOf('Găuri de sus')]).toEqual([12, 11]);
    expect(new Set(csv.map((r) => r.length)).size).toBe(1);
    const side = csv.find((r) => r[1] === 'C1-03')!.slice(11, 14).map(Number);
    const holes = holeCounts(dto.model.parts.find((p) => p.id === 'C1-03')!);
    expect([side[0] + side[1], side[2]]).toEqual([holes.face, holes.edge]);
    expect(side[1]).toBeGreaterThan(0);
    expect(readMe).toMatch(/Burghie necesare: de sus [^;]+; de dedesubt Ø[^;]+; din muchie /);
    expect((await bundle(ownIndex())).csv[0]).not.toContain('Găuri dinspre masă');
  });

  it('formatele care nu pot scrie gauri de dedesubt lasa piesele fara fisier, cu motivul; niciodata cu gaurile pe fata gresita', async () => {
    const i = ownIndex(LEGS);
    expect(programPlan(i, 'MPR').left.map((l) => l.part.id)).toEqual(['C2-04', 'C2-05']);
    /* arhiva pentru freza stie ca masina da ambele fete dintr-o trecere */
    expect((await routerBundle(i, 12, { date: DATE })).warnings.join(' ')).toContain('pe etichetă este cealaltă');
    for (const { id } of CNC_FORMATS.filter((f) => f.id !== 'MPR')) {
      const { made, readMe, csv, programs } = await bundle(i, id);
      const below = made.left.filter((l) => l.stops.some((s) => s.code === 'BELOW_FORMAT')).map((l) => l.part.id);
      expect(below, id).toEqual(['C1-03', 'C2-03', 'C3-03']);
      expect(programs.size, id).toBe(15 - below.length);
      expect(readMe, id).toMatch(/^- C1-03 Fund \(jos\) \(1 buc\.\): .*alegeți MPR sau, în regulile firmei, răspundeți „Nu” la „Ambele fețe dintr-o trecere”\.\r?$/m);
      /* eticheta lor are cod de bare, dar fisierul lipseste */
      expect(readMe, id).toContain('Nu îl scanați la mașină: fișierul lui nu este în arhivă.');
      /* gaurile lor se numara pe fata lor, ca pe fisa si ca in fisierul MPR */
      const at = csv[0].indexOf('Găuri de sus'), mpr = (await bundle(i)).csv;
      for (const part of below) expect(csv.find((r) => r[1] === part)!.slice(at, at + 3), `${id} ${part}`).toEqual(mpr.find((r) => r[1] === part)!.slice(at, at + 3));
    }
    expect((await bundle(i)).readMe).not.toContain('Nu îl scanați');
  });

  it('piesa pe care masina nu o ia: fara fisier, cu cotele si motivul in CITESTE si in lista programelor', async () => {
    const i = ownIndex({ machine: SAID_SMALL });
    const { made, readMe, csv } = await bundle(i);
    expect(readMe).not.toContain('DE VERIFICAT PE MAȘINA DUMNEAVOASTRĂ');
    expect(made.left.map((l) => [l.part.id, l.stops.map((s) => s.code), l.issues, l.problems])).toEqual([['C2-04', ['PART_SMALL'], [], []], ['C2-05', ['PART_SMALL'], [], []]]);
    const why = 'Piesa de 144 × 80 mm e mai mică decât primește mașina de găurit (150 × 60 mm): se găurește de mână.';
    expect(readMe).toContain(`- C2-04 Traversă sus față (1 buc.): ${why}`);
    expect(csv.filter((r) => r[0] === 'FĂRĂ PROGRAM').map((r) => [r[1], r.at(-1)])).toEqual([['C2-04', why], ['C2-05', why]]);
    // burghiul care lipseste se spune cu diametrul lui, cu virgula
    const bits = programPlan(ownIndex({ machine: { edgeDrills: [5] } }));
    expect(bits.left.flatMap((l) => l.stops.map((s) => s.code))).toContain('EDGE_DRILL_MISSING');
  });

  it('cat timp firma nu a spus ce ia masina ei, limita pusa de noi nu ia niciun fisier: CITESTE spune ce e de verificat', async () => {
    const { made, readMe, csv, programs } = await bundle(ownIndex());
    expect([made.left, programs.has('LEG_F0204.mpr'), csv.some((r) => r[0] === 'FĂRĂ PROGRAM')]).toEqual([[], true, false]);
    expect(readMe).toMatch(/DE VERIFICAT PE MAȘINA DUMNEAVOASTRĂ\r\n- C2-04: Piesa „Traversă sus față” are 144 × 80 mm, sub limita pusă de noi pentru mașina de găurit \(150 × 60 mm\): programul ei se dă; verificați dacă mașina dumneavoastră o ia\./);
    expect(readMe.match(/^- C2-0[45]: /gm)).toHaveLength(2);
  });

  it('piesa care se taie la alta cota decat in plan nu primeste program: gaurile ei s-ar masura de la alta margine', async () => {
    /* glisiera cere alta latime decat cutia din plan: piesele cutiei nu au rand in foaie, deci nici fisier */
    const dto = ownProduction();
    dto.model.issues.push({ code: 'RUNNER_OTHER_BOX', severity: 'WARN', cabinetId: dto.model.cabinets[1].id, cabinetNo: 'C2', message: 'Glisiera cere altă cutie.' });
    for (const p of dto.model.parts.filter((x) => x.cabinetId === dto.model.cabinets[1].id && x.ops.length).slice(0, 2)) p.kind = 'BOX_FRONT';
    const i = productionIndex(dto), held = dto.model.parts.filter((p) => i.otherSizes.has(p.id) && p.ops.length).map((p) => p.id), { made, readMe, programs } = await bundle(i);
    expect(held.length).toBeGreaterThan(1);
    expect(made.left.map((l) => [l.part.id, l.stops.map((s) => s.code)])).toEqual(held.map((id) => [id, ['SIZE_UNSETTLED']]));
    expect(programs.size).toBe((await bundle(ownIndex())).programs.size - held.length);
    expect(readMe).toMatch(new RegExp(`^- ${held[0]} .*Piesa se taie la altă cotă decât în plan`, 'm'));
    /* nu e o piesa de gaurit de mana: intai se hotaraste cota */
    expect(handDrilled(programPlan(i))).toBe(false);
    /* nici in placile pentru freza CNC, care ar taia-o si ar gauri-o dintr-o data la cota gresita */
    const router = async (index: ReturnType<typeof productionIndex>) => { const b = await routerBundle(index, 12, { date: DATE }), files = await unzip(b.blob); return { left: b.left.map((l) => [l.part.id, l.stops.map((s) => s.code)]), readMe: files.get('CITESTE.txt')!, list: files.get('lista-placi.csv')! }; };
    const other = [...i.otherSizes.keys()].filter((id) => !i.blockers(id).length), sheets = await router(i);
    expect(other).toEqual(expect.arrayContaining(held));
    expect(sheets.left).toEqual(other.map((id) => [id, ['SIZE_UNSETTLED']]));
    expect(other.filter((id) => sheets.list.includes(id))).toEqual([]);
    expect(sheets.readMe).toContain(`PIESE CARE SE TAIE LA ALTĂ COTĂ (${other.length} coduri): nu sunt în desene. Faceți întâi ce scrie la fiecare`);
    expect(sheets.readMe).toMatch(new RegExp(`^- ${other[0]} .*Nu se taie la cota din listă`, 'm'));
    expect(sheets.readMe).toContain('PIESE CU ERORI: niciuna');
    /* fara regulile firmei programele raman cele dinainte, cu observatia lor */
    const usual = sampleProduction();
    usual.model.issues.push({ code: 'RUNNER_OTHER_BOX', severity: 'WARN', cabinetId: usual.model.cabinets[1].id, cabinetNo: 'C2', message: 'x' });
    for (const p of usual.model.parts.filter((x) => x.cabinetId === usual.model.cabinets[1].id && x.ops.length).slice(0, 2)) p.kind = 'BOX_FRONT';
    const old = productionIndex(usual);
    expect([old.otherSizes.size > 0, programPlan(old).left.flatMap((l) => l.stops)]).toEqual([true, []]);
    const before = await router(old), [first] = old.otherSizes.keys();
    expect([before.left.flatMap(([, stops]) => stops), before.list.includes(first), before.readMe.includes('PIESE CARE SE TAIE LA ALTĂ COTĂ DECÂT ÎN DESEN')]).toEqual([[], true, true]);
  });

  it('cat trece burghiul de placa vine din regula firmei, nu din ce a ramas scris in browser', async () => {
    const dto = ownProduction({ machine: { throughMm: 2.5 } });
    dto.model.parts.find((p) => p.id === 'C1-03')!.ops.push({ kind: 'HOLE', face: 'A', p: 300, q: 265, d: 8, depth: 18, through: true, purpose: 'OTHER' });
    const i = productionIndex(dto);
    for (const { id, ext } of CNC_FORMATS.filter((f) => takesThroughExtra(f.id))) {
      const [rule, stored] = [await bundle(i, id), await bundle(i, id, { ...MACHINE, throughExtra: 1 })];
      expect(stored.programs, id).toEqual(rule.programs);
      expect(rule.programs.get(`FNA__0103.${ext}`), id).toContain('20.5');
      expect(rule.readMe, id).toContain('coboară 2,5 mm sub placă');
    }
  });

  it('foaia .xls a firmei e prima si aleasa; o alegere dinainte de reguli nu trece peste raspunsul ei', () => {
    const i = ownIndex();
    expect(cutFormats(i).map((f) => f.id)).toEqual(['sheet14-xls', 'sheet14-csv', ...CUT_FORMATS.map((f) => f.id)]);
    expect([ownCutFormat(i), chosenCut(i, {}).id, chosenCut(i, { cut: 'opticut' }).id, chosenCut(i, cutChoice(i, 'opticut')).id]).toEqual(['sheet14-xls', 'sheet14-xls', 'sheet14-xls', 'opticut']);
    // celelalte proiecte raman cu alegerea lor, iar foaia nu exista la ele
    for (const usual of [index(), ownIndex({ lists: { format: 'STANDARD' } })]) {
      expect(cutFormats(usual)).toEqual(CUT_FORMATS);
      expect([ownCutFormat(usual), chosenCut(usual, { cut: 'opticut', ownCut: 'sheet14-xls' }).id, chosenCut(usual, { cut: 'sheet14-xls' }).id]).toEqual([null, 'opticut', CUT_FORMATS[0].id]);
      expect(cutChoice(usual, 'optimik')).toEqual({ cut: 'optimik' });
    }
    expect(sheetList(index())).toBeNull();
    expect(() => cutListFile(index(), 'sheet14-xls', 'CUT')).toThrow(/regulile listei/);
  });

  it('fisierul .xls e cel din motor, cu numele care spune cotele; geamanul CSV are aceleasi randuri', async () => {
    const i = ownIndex({ machine: SAID_SMALL });
    const [xls, csv] = [cutListFile(i, 'sheet14-xls', 'CUT'), cutListFile(i, 'sheet14-csv', 'CUT')];
    expect([xls.name, csv.name]).toEqual(['OF-0007_AB12CD34_lista-debitare_14-coloane_cote-de-taiere.xls', 'OF-0007_AB12CD34_lista-debitare_14-coloane_cote-de-taiere.csv']);
    expect(xls.blob.type).toBe('application/vnd.ms-excel');
    expect(Array.from(await bytesOf(xls.blob))).toEqual(Array.from(production.sheet14Xls(sheetList(i)!)));
    const rows = (await textOf(csv.blob)).trimEnd().split('\r\n');
    expect(rows).toHaveLength(1 + i.dto.model.parts.length);
    expect(rows[1]).toBe('1,PL_ST [1011],H1180_ST37,18,732,530,1,Y,22/1_PREF1,,22/1_PREF1,22/1_PREF1,,PL_ST0101');
    // piesa gaurita de mana nu are program, deci nici cod de bare
    expect(rows.find((r) => r.startsWith('2,LEG_F'))).toMatch(/,,$/);
  });

  it('codul placii scris de firma ajunge in foaie; unul care nu se poate scrie e ca si lipsa', async () => {
    const i = ownIndex();
    const { textures } = sheetList(i)!;
    expect(textures.map((b) => [b.materialId, b.code, b.from])).toEqual([['stejar', 'H1180_ST37', 'NAME'], ['spate', 'PFL_ALB', 'RULE'], ['alb', 'PAL_ALB_DE_PROBA_18_MM', 'NONE']]);
    const white = textures[2];
    const codes = withBoardCode({}, white.materialId, 'W1000_ST9');
    const text = await textOf(cutListFile(i, 'sheet14-csv', 'CUT', codes).blob);
    expect(text.split('\r\n').filter((r) => r.split(',')[2] === 'W1000_ST9')).toHaveLength(i.dto.model.parts.filter((p) => p.materialId === white.materialId).length);
    expect(text).not.toContain('PAL_ALB');
    expect(sheetList(i, codes)!.notes).toEqual([]);
    expect(withBoardCode(codes, white.materialId, null)).toEqual({});
    expect(boardCodes({ boardCodes: { a: ' w1000  st9 ', b: '=1+1', c: 5, d: '' } as never })).toEqual({ a: 'W1000 ST9' });
    for (const wrong of [undefined, [], 'x', null]) expect(boardCodes({ boardCodes: wrong as never })).toEqual({});
    // grosimea se scrie langa nume doar cand numele nu o spune
    expect([['PAL alb 18mm', 18], ['PAL gri 18,6 mm', 18.6], ['PAL alb', 18], ['MDF 118 mm', 18], ['PAL 1,8 mm', 8]].map(([name, mm]) => namesThickness(name as string, mm as number))).toEqual([true, true, false, false, false]);
  });

  it('celelalte formate scriu grosimea adevarata a cantului firmei', async () => {
    const i = ownIndex();
    const { model, construction, rules, plan, projectNumber } = i.dto;
    const text = await textWithMark(cutListFile(i, 'supplier-csv', 'CUT').blob);
    expect(text).toBe(production.cutFile('supplier-csv', model, { size: 'CUT', construction, rules, plan, title: projectNumber, jobName: projectNumber }));
    expect(text).not.toBe(production.cutFile('supplier-csv', model, { size: 'CUT', plan, title: projectNumber, jobName: projectNumber }));
  });

  it('piesele prea mici pentru cantuitoare: observatia e pe rand in lista pentru furnizor, foaia ramane neatinsa', async () => {
    const [i, usual] = [ownIndex({ machine: { bandLengthMm: 200 } }), ownIndex()];
    expect(bandFirstParts(i).map((p) => p.id)).toEqual(['C2-04', 'C2-05', 'C2-08']);
    expect([bandFirstParts(usual), bandFirstParts(index())]).toEqual([[], []]);
    expect(await textOf(cutListFile(i, 'supplier-csv', 'CUT').blob)).toContain('Se cantuiește pe o bucată mai mare, apoi se taie la cotă');
    expect(await textOf(cutListFile(i, 'sheet14-csv', 'CUT').blob)).toBe(await textOf(cutListFile(usual, 'sheet14-csv', 'CUT').blob));
  });

  it('pachetul: foaia .xls neschimbata, codurile placilor in CITESTE, piesele cu erori fara rand', async () => {
    const dto = ownProduction(LEGS);
    dto.model.issues.push({ code: 'HOLE_OUTSIDE', severity: 'ERROR', cabinetId: 'corp-3', cabinetNo: 'C3', partId: 'C3-04', params: { d: 5, board: 'Traversă' }, message: 'O gaură iese din placă.' });
    dto.model.issues.push({ code: 'HOLE_OUTSIDE', severity: 'ERROR', cabinetId: 'corp-3', cabinetNo: 'C3', partId: 'C3-14', params: { d: 5, board: 'Laterală' }, message: 'O gaură iese din placă.' });
    const i = productionIndex(dto);
    const choice: PackChoice = { parts: ['cut', 'drill'], cut: 'sheet14-xls', size: 'FINISHED', cnc: 'MPR', machine: {}, colors: {} };
    const made = await packageBundle(i, choice, { date: DATE });
    const files = await unzip(made.blob);
    const readMe = files.get('CITESTE.txt')!;
    const xls = cutListFile(i, 'sheet14-xls', 'CUT');
    expect([...files.keys()]).toContain(`1-debitare/${xls.name}`);
    expect(files.get(`1-debitare/${xls.name}`)).toBe(await textWithMark(xls.blob));
    // cota finita ramasa din alta alegere nu ajunge in foaie: are doar cote de taiere
    expect(readMe).toContain('- 1-debitare: lista de debitare, Cut Rite, foaie cu 14 coloane (.xls), cote de tăiere (cantul este scăzut după regulile firmei).');
    expect(readMe).toContain('woodWOP (.mpr), neîncercate încă pe o mașină. Citiți întâi');
    expect(readMe).toContain('- H1180_ST37: PAL stejar H1180 ST37 18 mm\r\n');
    expect(readMe).toMatch(/^- PAL_ALB_DE_PROBA_18_MM: .*DE SCHIMBAT/m);
    expect(readMe).toContain('PIESE CU ERORI (2 coduri): nu le tăiați încă. Nu au rând în lista de debitare și nici fișier pentru mașină.');
    expect(readMe).toMatch(/^- C3-04 .*\(1 buc\.\): O gaură iese din placă\.\r?$/m);
    // spuse o data: nu si la „DE VERIFICAT ÎN LISTA DE DEBITARE”
    expect(readMe.match(/^- C3-14 /gm)).toHaveLength(1);
    expect(readMe).not.toContain('DE VERIFICAT ÎN LISTA DE DEBITARE');
    // fata placilor culcate e pe L2 doar in foaie
    expect(readMe).toContain('muchia din față este în coloana L2');
    expect(readMe).toContain('Găuriți: dosarul „2-gaurire”. Piesele cu găuri, dar fără program, se găuresc de mână, după fișa lor.');
    expect(readMe).toContain('dați fiecare program nou pe un rest de placă');
    const named = (await unzip((await packageBundle(i, { ...choice, codes: { alb: 'W1000_ST9' } }, { date: DATE })).blob)).get('CITESTE.txt')!;
    expect(named).toContain('- W1000_ST9: PAL alb de probă 18 mm\r\n');
    expect(named).not.toContain('DE SCHIMBAT');
    // fila si titlul la care trimite sunt cele de pe pagina
    for (const name of [ro.Quoting.production.tabs.files, ro.Quoting.production.files.cut.title]) expect(readMe).toContain(`„${name}”`);
  });

  it('piesa cu alta cota nu are rand in foaie: CITESTE spune cota din calcul, placa si ce e de facut intai', async () => {
    const dto = ownProduction();
    dto.model.issues.push({ code: 'BOX_SYSTEM_TEMPLATE', severity: 'WARN', cabinetId: 'corp-3', cabinetNo: 'C3', partId: 'C3-18', message: '…' });
    const part = dto.model.parts.find((p) => p.id === 'C3-18')!, i = productionIndex(dto), read = async (cut: PackChoice['cut']) =>
      (await unzip((await packageBundle(i, { parts: ['cut'], cut, size: 'CUT', cnc: 'MPR', machine: {}, colors: {} }, { date: DATE })).blob)).get('CITESTE.txt')!;
    const own = await read('sheet14-xls'), size = `, în calcul ${part.cutLength} × ${part.cutWidth} mm din ${part.materialName}: Nu se taie la cota din listă`;
    expect(own).toContain('PIESE CARE SE TAIE LA ALTĂ COTĂ (1 cod): nu au rând în lista de debitare. Faceți întâi ce scrie la fiecare, apoi descărcați lista din nou sau adăugați piesa de mână, la cota ei bună.');
    expect(own.match(/^- C3-18 .+$/m)![0]).toContain(size);
    // in celelalte liste piesa are rand, cu cota si placa ei
    const usual = await read('supplier-csv');
    expect(usual).toContain('PIESE CARE SE TAIE LA ALTĂ COTĂ DECÂT ÎN LISTĂ (1 cod)');
    expect(usual).not.toContain('în calcul ');
  });

  it('foaia spune ce nu are rand sau are codul altei placi; pachetul le numeste', async () => {
    const dto = ownProduction();
    dto.model.parts.find((p) => p.id === 'C3-01')!.thickness = 36;
    dto.model.materials.push({ ...dto.model.materials.find((m) => m.id === 'spate')!, id: 'negru', name: 'HDF negru 3 mm' });
    Object.assign(dto.model.parts.find((p) => p.id === 'C3-20')!, { materialId: 'negru', materialName: 'HDF negru 3 mm' });
    const i = productionIndex(dto);
    expect(sheetList(i)!.notes.map((n) => n.code)).toEqual(['NO_TEXTURE', 'DOUBLED', 'SAME_TEXTURE']);
    const readMe = (await unzip((await packageBundle(i, { parts: ['cut'], cut: 'sheet14-csv', size: 'CUT', cnc: 'MPR', machine: {}, colors: {} }, { date: DATE })).blob)).get('CITESTE.txt')!;
    const section = readMe.split('DE VERIFICAT ÎN LISTA DE DEBITARE')[1];
    expect(section).toMatch(/^- Placa de 36 mm se lipește din două: .* \(C3-01\)\r?$/m);
    expect(section).toMatch(/^- Materiale diferite au același cod în coloana TEXTURA \(„PFL_ALB”\): HDF alb 3 mm; HDF negru 3 mm\./m);
  });

  it('cand nicio piesa nu incape in masina, pachetul spune asta, nu ca nu sunt gauri de facut', async () => {
    const i = ownIndex({ machine: { maxLengthMm: 500, maxWidthMm: 300, ...SAID_SMALL } });
    const choice: PackChoice = { parts: ['cut', 'drill'], cut: 'sheet14-xls', size: 'CUT', cnc: 'MPR', machine: {}, colors: {} };
    expect(programPlan(i, 'MPR').programs).toBe(0);
    expect(packSkip(i, 'drill', choice)).toBe('STOPPED');
    const readMe = (await unzip((await packageBundle(i, choice, { date: DATE })).blob)).get('CITESTE.txt')!;
    expect(readMe).toContain('- programele de găurire: nicio piesă nu primește fișier, după mașina firmei și formatul ales: găurile se fac după fișe.');
    expect(readMe).toMatch(/^\d\. Găuriți: după desenele din fișele de producție/m);
  });
});
