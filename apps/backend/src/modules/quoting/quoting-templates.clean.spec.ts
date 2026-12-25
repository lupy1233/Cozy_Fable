import { quotingTemplateInputSchema, quotingTemplateUpdateSchema } from '@marketplace/shared';
import { newFirmSections } from '@marketplace/pricing';
import { cleanTemplateCabinet, cleanTemplateInput, cleanTemplateRoomOptions } from './quoting-templates.clean';
import { EMPTY_DRAFT, seedNewProjectAdjustments } from './quoting-projects.service';

describe('OR-4 2c — curatarea sablonului la salvare', () => {
  it('corpul pastreaza doar campurile citite de aplicare: fara materiale, camera, setari proprii', () => {
    const out = cleanTemplateCabinet({
      id: 'k1', tip: 'buc_jos', latime: 600, inaltime: 720, adancime: 560, usi: 2, cantitate: 2, nume: 'Jos', optiuni: { deschidere: 'push' },
      palId: 'p1', palFrontId: 'f1', blatId: 'b1', cameraId: 'r1', frontMaterials: { DOOR: 'x' }, zoneMaterials: {}, roleOverrides: {}, secret: 1,
      fronts: [{ h: 200, materialId: 'm1' }, 'gunoi', { h: 300 }],
    });
    expect(out).toEqual({ id: 'k1', tip: 'buc_jos', nume: 'Jos', latime: 600, inaltime: 720, adancime: 560, cantitate: 2, usi: 2, optiuni: { deschidere: 'push' }, fronts: [{ h: 200 }, { h: 300 }] });
  });

  it('OR-Z: zonele raman pe corp, fara materialul fronturilor pe compartiment', () => {
    const out = cleanTemplateCabinet({
      id: 'k1', tip: 'dulap', latime: 1800, inaltime: 2400, adancime: 600,
      zones: { columns: [{ widthMm: 600, cells: [{ type: 'DOOR', fill: 'HANGING', frontMaterialId: 'm1' }] }, { cells: [{ type: 'DRAWERS', count: 4, frontMaterialId: 'm2' }] }] },
    });
    expect(out.zones).toEqual({ columns: [{ widthMm: 600, cells: [{ type: 'DOOR', fill: 'HANGING' }] }, { cells: [{ type: 'DRAWERS', count: 4 }] }] });
    expect(cleanTemplateCabinet({ id: 'k2', tip: 'dulap', zones: 'gunoi' })).not.toHaveProperty('zones');
  });

  it('OR-P: optiunile piesei si montajul produsului raman; produsul ales iese; o piesa care nu e obiect iese', () => {
    expect(cleanTemplateCabinet({ id: 'p', tip: 'mob_pat', latime: 1600, piesa: { depozitare: 'DRAWERS', tablie: true } })).toEqual({ id: 'p', tip: 'mob_pat', latime: 1600, piesa: { depozitare: 'DRAWERS', tablie: true } });
    expect(cleanTemplateCabinet({ id: 'c', tip: 'prod_canapea', produsId: 'art1', montaj: true, oreMontaj: 1.5 })).toEqual({ id: 'c', tip: 'prod_canapea', montaj: true, oreMontaj: 1.5 });
    expect(cleanTemplateCabinet({ id: 'p', tip: 'mob_pat', piesa: 'gunoi' })).toEqual({ id: 'p', tip: 'mob_pat' });
  });

  it('docs/23: partea balamalelor si locul sertarelor raman pe sablon; orice altceva iese', () => {
    const production = { hinges: ['RIGHT', null], drawersAt: 'BOTTOM' };
    expect(cleanTemplateCabinet({ id: 'k', tip: 'buc_baza', production })).toEqual({ id: 'k', tip: 'buc_baza', production });
    expect(cleanTemplateCabinet({ id: 'k', tip: 'buc_baza', production: 'gunoi' })).toEqual({ id: 'k', tip: 'buc_baza' });
  });

  it('optiunile camerei: doar comutatoarele cunoscute si listele taiate la corpurile sablonului; semnul de origine iese', () => {
    const out = cleanTemplateRoomOptions(
      { cornisa: true, bandouLed: 'da', blatPlacaIntreaga: false, cornisaMembri: ['k1', 'alt', 'k1', 3], ledMembri: ['k2'], origine: { sursa: 'sablon' }, zoneMaterials: {} },
      new Set(['k1', 'k2']),
    );
    expect(out).toEqual({ cornisa: true, blatPlacaIntreaga: false, cornisaMembri: ['k1'], ledMembri: ['k2'] });
    expect(cleanTemplateRoomOptions(null, new Set())).toEqual({});
  });

  it('editarea doar a corpurilor taie si listele pastrate (cleanTemplateInput cu optiunile curente)', () => {
    const out = cleanTemplateInput({ cabinets: [{ id: 'k2', tip: 'buc_sus', latime: 600, inaltime: 700, adancime: 320 }] as never, roomOptions: { cornisa: true, cornisaMembri: ['k1', 'k2'] } });
    expect(out.roomOptions).toEqual({ cornisa: true, cornisaMembri: ['k2'] });
    // doar optiunile: listele se taie la corpurile stocate
    const only = cleanTemplateInput({ roomOptions: { ledMembri: ['k1', 'k9'] } }, [{ id: 'k1' }]);
    expect(only).toEqual({ roomOptions: { ledMembri: ['k1'] } });
  });

  it('schema: sablonul fara corpuri e refuzat; editarea cere cel putin un camp', () => {
    expect(quotingTemplateInputSchema.safeParse({ name: 'Gol', roomType: 'bucatarie', cabinets: [] }).success).toBe(false);
    expect(quotingTemplateUpdateSchema.safeParse({}).success).toBe(false);
    expect(quotingTemplateUpdateSchema.safeParse({ name: 'Nou' }).success).toBe(true);
    expect(quotingTemplateUpdateSchema.safeParse({ cabinets: [] }).success).toBe(false);
  });
});

describe('OR-4 2c — implicitele firmei intr-un proiect nou', () => {
  const sections = () => newFirmSections();

  it('o firma fara implicite: ciorna ramane goala', () => {
    expect(seedNewProjectAdjustments(EMPTY_DRAFT, sections()).ajustari).toEqual({});
  });

  it('montajul, transportul si discountul firmei ajung in ajustari', () => {
    const s = sections();
    s.installationTransport = { install: { method: 'PER_CABINET', perCabinet: 150 }, transport: 300, transportPerKm: 0 };
    s.simple = { ...s.simple, defaultDiscount: { tip: 'procent', value: 5 } };
    expect(seedNewProjectAdjustments(EMPTY_DRAFT, s).ajustari).toEqual({
      montaj: { method: 'PER_CABINET', perCabinet: 150 },
      montajActiv: false,
      transport: 300,
      discountTip: 'procent',
      discountVal: 5,
    });
  });

  it('ce trimite ciorna noua bate implicitele (si un discount sau un transport de 0 ales de om)', () => {
    const s = sections();
    s.installationTransport = { install: { method: 'PERCENT', percent: 0.1 }, transport: 300 };
    s.simple = { ...s.simple, defaultDiscount: { tip: 'valoare', value: 200 } };
    const draft = { ...EMPTY_DRAFT, ajustari: { montajActiv: false, transport: 0, discountVal: 0 } };
    expect(seedNewProjectAdjustments(draft, s).ajustari).toEqual({ montajActiv: false, transport: 0, discountVal: 0 });
  });

  it('montajul procentual: fractia din reguli devine procentul intreg din ajustari (motorul imparte la 100)', () => {
    const s = sections();
    s.installationTransport = { install: { method: 'PERCENT', percent: 0.075 }, transport: 0 };
    expect(seedNewProjectAdjustments(EMPTY_DRAFT, s).ajustari).toEqual({ montaj: { method: 'PERCENT', percent: 7.5 }, montajActiv: false });
  });

  it('un discount de 0 nu se scrie', () => {
    const s = sections();
    s.simple = { ...s.simple, defaultDiscount: { tip: 'procent', value: 0 } };
    expect(seedNewProjectAdjustments(EMPTY_DRAFT, s).ajustari).toEqual({});
  });
});
