import { production } from '@marketplace/pricing';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  CNC_FORMATS, CUT_FORMATS, cutListFile, isSizeError, machineChoices, machineMissing, packageBundle, packName, packParts, packSkip, programBundle, programPlan, readFileChoices, routerBundle, saveFileChoices, solidCabinets, stepCabinetFile,
  stepCabinetsZip, stepProjectFile, takesThroughExtra, type MachineChoices, type PackChoice,
} from './production-files';
import ro from '../../messages/ro.json';
import { sampleProduction } from './production-fixture';
import { cabinetChoices, cabinetRooms, holeCounts, issueGroups, nameTellsPlace, productionIndex } from './production-model';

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
    for (const m of ['cut-files: numar nevalid (NaN)', 'cota invalida in programul de masina: NaN', 'desen: coordonata nevalida', 'STEP: dimensiuni gresite']) expect(isSizeError(new Error(m)), m).toBe(true);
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
    expect(readMe).toMatch(new RegExp(`^- 1-debitare: lista de debitare, ${T.files.cutLabels['supplier-csv'].replace(/[()]/g, '\\$&')}, `, 'm'));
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
