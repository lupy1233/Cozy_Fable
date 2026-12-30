import { START_CONSTRUCTION } from '@marketplace/pricing';
import { addDays, cleanTerms, cuttingPlanHtml, esc, labelsHtml, offerDocumentModel, offerHtml, safeLogo, type OfferDocumentInput } from './quoting-documents.html';

// OR-4 2b — paginile documentelor, fara Chrome. Oferta pentru client: doar campurile alese (pretul de cost al liniilor
// extra, costurile corpurilor si adaosurile stau in acelasi rezultat si nu trebuie sa ajunga pe document), totalul din
// rezultatul inghetat, valabilitatea din ziua versiunii, textele utilizatorului escapate.

const CANARY_COST = '777.4321';
function input(over: Partial<OfferDocumentInput> = {}): OfferDocumentInput {
  return {
    company: { name: 'Atelier de probă <SRL>' },
    header: { slogan: 'Mobilă pe măsură', phone: '0700 000 000', email: 'contact@example.test', address: 'Str. Exemplu 1' },
    rules: { validityDays: 30, advancePercent: 0.5, terms: 'Plata în două tranșe. Avans 40% la comandă. Garanție 24 de luni.' },
    project: { number: 'OF-2026-0007', title: 'Bucătărie <b>test</b>' },
    version: { versionNo: 3, day: '2026-12-10' },
    vatRate: 0.21,
    draft: {
      camere: [{ id: 'r1', tip: 'bucatarie', nume: 'Bucătărie' }],
      corpuri: [{ id: 'k1', cameraId: 'r1', tip: 'buc_baza', nume: 'Corp chiuvetă', latime: 600, inaltime: 720, adancime: 560 }],
      extra: [{ nume: 'Chiuvetă', cant: 1, pret: Number(CANARY_COST), um: 'buc' }],
    },
    result: {
      cost: Number(CANARY_COST),
      mat: 111.1111,
      adaosuri: { materiale: 0.333 },
      rezultate: [
        {
          corp: { id: 'k1', cameraId: 'r1', tip: 'buc_baza', nume: 'Corp chiuvetă', latime: 600, inaltime: 720, adancime: 560 },
          q: 2,
          r: { costuri: { vanzare: 1000, cost: Number(CANARY_COST), materiale: 222.2222 }, matCorp: { nume: 'PAL alb' }, matFront: { nume: 'MDF vopsit' }, optiuni: {} },
        },
      ],
      camereCalc: { r1: { cost: { total: 50, vanzare: 80 }, linii: [{ nume: 'Blat (estimare 3 m)', eticheta: undefined }, { eticheta: 'Cornișă 2.5 ml' }, { eticheta: 'Balama de catalog X (de verificat)' }] } },
      extraLinii: [{ nume: 'Chiuvetă', cant: 1, pret: Number(CANARY_COST), pretUnit: 900, val: 900 }],
      ajustarePlaciVanzare: 0,
      produse: 2980,
      discount: 0,
      montaj: 0,
      transport: 0,
      net: 2980,
      tva: 625.8,
      final: 3605.8,
      livrare: { zileTotal: 12 },
    },
    ...over,
  };
}

describe('oferta PDF (pagina)', () => {
  it('OR-P: patul, masa si canapeaua sunt linii obisnuite; frontul doar la patul cu sertare; produsul = numele lui; pretul de catalog al produsului nu apare', () => {
    const PRET_CATALOG = '1234.5678';
    const corp = (id: string, tip: string, latime: number, inaltime: number, adancime: number) => ({ id, cameraId: 'r1', tip, latime, inaltime, adancime });
    const rez = [
      { corp: corp('pat', 'mob_pat', 1600, 1000, 2000), q: 1, r: { forma: 'pat', costuri: { vanzare: 1643 }, matCorp: { nume: 'PAL alb' }, matFront: { nume: 'MDF vopsit' }, panouri: [{ mat: 'corp' }, { mat: 'front' }], optiuni: {} } },
      { corp: corp('masa', 'mob_masa', 1800, 750, 900), q: 1, r: { forma: 'masa_libera', costuri: { vanzare: 370 }, matCorp: { nume: 'PAL alb' }, matFront: { nume: 'MDF vopsit' }, panouri: [{ mat: 'corp' }], optiuni: {} } },
      { corp: corp('canapea', 'prod_canapea', 2200, 850, 950), q: 1, r: { forma: 'produs', costuri: { vanzare: 1800, produse: Number(PRET_CATALOG), total: Number(PRET_CATALOG) }, matCorp: { nume: 'Canapea de probă', fel: 'produs' }, matFront: { nume: 'Canapea de probă', fel: 'produs' }, panouri: [], liniiProduse: [{ id: 'p1', nume: 'Canapea de probă', pret: Number(PRET_CATALOG), cant: 1 }], produs: { id: 'p1', deCompletat: false }, optiuni: {} } },
    ];
    const base = input();
    const html = offerHtml(input({
      draft: { camere: base.draft.camere, corpuri: rez.map((x) => x.corp), extra: [] },
      result: { ...base.result, rezultate: rez, extraLinii: [], camereCalc: {}, produse: 3813, net: 3813, tva: 800.73, final: 4613.73 },
    }));
    const row = (name: string) => html.split('<tr>').find((t) => t.includes(`<b>${name}</b>`)) ?? '';
    expect(row('Pat')).toContain('MDF vopsit · corp: PAL alb');
    expect(row('Masă')).toContain('<td>PAL alb</td>');
    expect(row('Masă')).not.toContain('MDF');
    expect(row('Canapea')).toContain('<td>Canapea de probă</td>');
    expect(row('Canapea')).toContain('2200 × 850 × 950 mm');
    for (const c of [PRET_CATALOG, '1234.57', '1.234,57', '1234,57']) expect([c, html.includes(c)]).toEqual([c, false]);
    expect(html).toContain('data-total="4613.73"');
  });

  it('totalul de plata e exact rezultatul inghetat; liniile si subtotalurile din preturile de vanzare', () => {
    const html = offerHtml(input());
    expect(html).toContain('data-total="3605.80"');
    expect(html).toContain('3.605,80 lei');
    expect(html).toContain('1.000,00 lei'); // pretul unitar de vanzare al corpului
    expect(html).toContain('2.000,00 lei'); // × 2
    expect(html).toContain('900,00 lei'); // linia extra, pretul de vanzare
    const m = offerDocumentModel(input());
    expect(m.groups.map((g) => [g.title, g.subtotal])).toEqual([
      ['Bucătărie', 2080],
      ['Alte produse și servicii', 900],
    ]);
  });

  it('niciun cost, nicio sumă de cost și nicio cheie din afara listei (pretul de cost al liniei extra, costul corpului)', () => {
    const html = offerHtml(input());
    for (const canary of [CANARY_COST, '777,43', '777.43', '111,11', '222,22', '0,333', '33,3']) expect([canary, html.includes(canary)]).toEqual([canary, false]);
    // control pozitiv: aceeasi cautare gaseste o suma care chiar e pe document
    expect(html.includes('625,80')).toBe(true);
  });

  it('valabilitatea se socoteste din ziua versiunii, nu din ziua generarii; avansul din regulile documentului', () => {
    const html = offerHtml(input());
    expect(html).toContain('Data: 10.12.2026');
    expect(html).toContain('Valabilă până la: 09.01.2027');
    expect(html).toContain('Ofertă valabilă 30 de zile de la data emiterii (până la 09.01.2027).');
    expect(html).toContain('Avans la comandă (50%)');
    expect(html).toContain('1.802,90 lei');
    // conditiile fara frazele despre avans / valabilitate, care s-ar contrazice cu cele calculate
    expect(html).toContain('Plata în două tranșe. Garanție 24 de luni.');
    expect(html).not.toContain('Avans 40%');
    // fara valabilitate in reguli: nicio data inventata
    const none = offerHtml(input({ rules: { validityDays: null, advancePercent: null, terms: null } }));
    expect(none).not.toContain('Valabilă');
    expect(none).not.toContain('Avans la comandă');
  });

  it('textele utilizatorului sunt escapate (numele firmei, proiectul)', () => {
    const html = offerHtml(input());
    expect(html).toContain('Atelier de probă &lt;SRL&gt;');
    expect(html).toContain('Bucătărie &lt;b&gt;test&lt;/b&gt;');
    expect(html).not.toContain('<b>test</b>');
    expect(esc(`<script>"x"&'`)).toBe('&lt;script&gt;&quot;x&quot;&amp;&#39;');
    /* semnul contactului ascuns nu ajunge pe hartie */
    expect(esc('Bucătărie ⟦contact⟧')).toBe('Bucătărie …');
  });

  it('elementele comune ale camerei: etichetele scurte, fara „estimare” si fara sume', () => {
    const model = offerDocumentModel(input());
    const common = model.groups[0].rows.find((r) => r.name.startsWith('Elemente comune'))!;
    expect(common.sub).toBe('Blat · Cornișă 2,5 ml');
    expect(common.value).toBe(80);
  });

  it('ajutoare: zilele adunate in calendar, conditiile curatate', () => {
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(cleanTerms('Termen execuție 4 săptămâni. Transport inclus.')).toBe('Transport inclus.');
  });

  it('conditiile: scot doar avansul, termenul de executie si valabilitatea ofertei; garantia si randurile raman', () => {
    expect(cleanTerms('Garanția este valabilă 24 de luni. Oferta este valabilă 30 de zile.')).toBe('Garanția este valabilă 24 de luni.');
    expect(cleanTerms('- Garanție 2 ani\n- Avans 50% la comandă\n- Transport inclus')).toBe('- Garanție 2 ani\n- Transport inclus');
    expect(cleanTerms('Valabilitatea ofertei: 15 zile.\nMontaj inclus.')).toBe('Montaj inclus.');
    expect(cleanTerms('Plata cu avansul de 30%.')).toBe('');
  });

  it('un discount negativ (ajustare in plus) nu apare ca „Discount” cu doua minusuri', () => {
    const base = input();
    const html = offerHtml({ ...base, result: { ...base.result, discount: -50 } as never });
    expect(html).not.toContain('Discount');
    expect(html).not.toMatch(/−-|−−/);
  });

  it('fara caractere in afara fontului incorporat (sageti, ≈, bifa)', () => {
    expect(offerHtml(input())).not.toMatch(/[≈✓↻↕]/);
  });
});

describe('planul de taiere si etichetele (paginile)', () => {
  const list = {
    repere: [],
    avertizariDebitare: ['PAL alb: 1 repere nu încap <test>'],
    peMaterial: {
      m1: {
        nume: 'PAL alb', cod: 'X1', fibra: true, placa: { latime: 2800, inaltime: 2070 },
        nesting: {
          nrPlaci: 1, utilizare: 0.5, arieRepere: 2.9, arieResturiUtilizabile: 1.2, neplasate: [],
          placi: [{ index: 1, latime: 2800, inaltime: 2070, utilizare: 0.5, resturi: [], plasari: [{ x: 10, y: 10, l: 700, w: 560, rotit: false, reper: { id: 'R1', nr: 'C1', eticheta: 'Corp · Lateral', fibra: true, rol: 'corp' } }] }],
        },
      },
    },
  };

  it('planul: desenul fiecarei placi, tabelul reperelor, avertizarile escapate; textul din SVG ia fontul incorporat', () => {
    const html = cuttingPlanHtml({ title: 'OF-1 v1', rules: { kerfMm: 4, nestingMarginMm: 10, minOffcutMm: 250 }, list: list as never });
    expect(html).toContain('<svg');
    expect(html).toContain('Placa 1 / 1');
    expect(html).toContain('700 × 560');
    expect(html).toContain('&lt;test&gt;');
    expect(html).toMatch(/svg text \{ font-family: "Inter Documente" !important; \}/);
    // eticheta piesei cu fibra: fara sageata (nu e in font)
    expect(html).toContain('Corp · Lateral 700×560');
    expect(html).not.toMatch(/[↻↕]/);
  });

  it('ce cota scrie pe plan: cu regulile firmei, cea la care se taie; fara ele, nota de pana acum (docs/23 §11)', () => {
    const note = (premillMm?: number) => {
      const construction = premillMm === undefined ? undefined : { ...START_CONSTRUCTION, bands: { ...START_CONSTRUCTION.bands, premillMm } };
      const html = cuttingPlanHtml({ title: 'OF-1 v1', rules: { kerfMm: 4, nestingMarginMm: 10, minOffcutMm: 250, construction }, list: list as never });
      return /sunt utilizabile\. (.*?)<\/p>/.exec(html)![1];
    };
    expect(note()).toBe('Dimensiuni brute de tăiere (fără cantul de 2 mm).');
    expect(note(1.5)).toBe('Cotele de tăiere sunt cele finite, minus cantul, plus cei 1,5 mm pe care mașina îi ia din fiecare muchie înainte de cant.');
    expect(note(0)).toBe('Cotele de tăiere sunt cele finite, minus cantul.');
  });

  it('cu regulile firmei, planul si etichetele ofertei trimit la fisele de productie; fara ele raman ca inainte', () => {
    const plan = (construction?: typeof START_CONSTRUCTION) => cuttingPlanHtml({ title: 'OF-1 v1', rules: { kerfMm: 4, nestingMarginMm: 10, minOffcutMm: 250, construction }, list: list as never });
    const labels = (construction?: typeof START_CONSTRUCTION) => labelsHtml({ title: 'OF-1 v1', labels: [], construction });
    for (const html of [plan(START_CONSTRUCTION), labels(START_CONSTRUCTION)]) expect(html).toContain('La tăiere folosiți „Fișe de producție”');
    for (const html of [plan(), labels()]) expect(html).not.toContain('Fișe de producție');
  });

  it('etichetele: una pe bucata, textul escapat', () => {
    const html = labelsHtml({ title: 'OF-1 v1', labels: [{ id: 'R1/1', corpNr: 'C1', corp: 'Corp <x>', reper: 'Lateral', nr: '1/2', dims: '720 × 560', dimsBrut: '', material: 'PAL alb', grosime: 18, cant: '2 mm ×1', muchii: 'L1 2', fibra: true }] });
    expect((html.match(/class="label"/g) ?? []).length).toBe(1);
    expect(html).toContain('Corp &lt;x&gt;');
  });
});

describe('logo-ul firmei pe oferta (OR-4 2d)', () => {
  const png = `data:image/png;base64,${Buffer.from('89504e470d0a1a0a', 'hex').toString('base64')}`;

  it('doar imaginile raster incorporate trec; adresele, SVG-ul si textul ies', () => {
    expect(safeLogo(png)).toBe(png);
    expect(safeLogo('data:image/jpeg;base64,/9j/4AAQ')).toBe('data:image/jpeg;base64,/9j/4AAQ');
    expect(safeLogo('data:image/svg+xml;base64,PHN2Zz4=')).toBeNull();
    expect(safeLogo('https://storage.example.test/logo.png')).toBeNull();
    expect(safeLogo('data:image/png;base64,AAA" onerror="x')).toBeNull();
    expect(safeLogo(null)).toBeNull();
  });

  it('oferta are logo-ul langa numele firmei; fara logo, nicio imagine', () => {
    expect(offerHtml(input({ logo: png }))).toContain(`<img class="logo" src="${png}" alt="">`);
    expect(offerHtml(input())).not.toContain('<img');
    expect(offerHtml(input({ logo: 'https://evil.example.test/x.png' }))).not.toContain('<img');
  });

  // Sprintul 18b (D-OR-37): oferta nu are randul clientului; un camp client strecurat (date vechi, apelant gresit) nu ajunge pe document
  it('D-OR-37: fara datele clientului pe oferta', () => {
    const leaked = { name: 'Client SANTINELA', phone: '0799 111 222', email: 'santinela@example.test', addressText: 'Strada Santinela 9' };
    const html = offerHtml(input({ project: { number: 'OF-2026-0007', title: 'Bucătărie', client: leaked } as unknown as OfferDocumentInput['project'] }));
    for (const v of Object.values(leaked)) expect(html).not.toContain(v);
    expect(html).not.toContain('<b>Client:</b>');
    expect(html).not.toContain('<b>Adresă:</b>');
    expect(html).toContain('<b>Proiect:</b> Bucătărie');
    // caseta de semnatura a clientului ramane, goala
    expect(html).toContain('<div>Client<br>&nbsp;</div>');
  });
});
