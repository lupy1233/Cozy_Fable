import { describe, expect, it } from 'vitest';
import { quotingDraftSchema, type QuotingDraft } from '@marketplace/shared';
import { parseSeries as legacyParseSeries } from '@marketplace/pricing';
import { MAX_DRAFT_CABINETS, MAX_DRAFT_ROOMS, SERIES_MAX_PIECES, addSeries, applyTemplate, parseSeries, seriesFits, templateFits, templateFromRoom } from './series-templates';
import type { QuotingTemplateDto } from './types';
import { addCabinet, bulkUpdate, newCabinet, preferredRoom, removeCabinets, updateCabinet, type DraftCabinet } from './workspace-model';

// OR-4 etapa 2a — seria de latimi si sablonul de camera (docs/20 OR-4, livrabilul 3), portate din aplicatia veche
const empty: QuotingDraft = { camere: [], corpuri: [], extra: [], ajustari: {} };
const cab = (d: QuotingDraft, i: number) => d.corpuri[i] as DraftCabinet;

describe('parseSeries — ca parseazaSerie din aplicatia veche', () => {
  it('600 600 800, 3x600, 2×450 800 900, separatori si zecimale', () => {
    expect(parseSeries('600 600 800')).toEqual({ widths: [600, 600, 800], errors: [] });
    expect(parseSeries('3x600').widths).toEqual([600, 600, 600]);
    expect(parseSeries('2×450 800 900').widths).toEqual([450, 450, 800, 900]);
    expect(parseSeries('2X450, 600;700+800').widths).toEqual([450, 450, 600, 700, 800]);
    expect(parseSeries('599.6').widths).toEqual([600]);
    // virgula separa latimile (ca in aplicatia veche): „599,6” sunt doua latimi, iar 6 mm e prea putin
    expect(parseSeries('599,6').errors).toEqual([{ code: 'WIDTH_OUT_OF_RANGE', width: 6, min: 100, max: 3000 }]);
  });

  it('aceleasi latimi ca motorul vechi pe serii valide (paritate)', () => {
    for (const text of ['600 600 800', '3x600', '2×450 800 900', '1x100 3000', '40x600', '450.4 450.5', '10x300, 5x450; 2X900']) {
      expect(parseSeries(text).widths, text).toEqual(legacyParseSeries(text).latimi);
    }
  });

  it('erori cu cod: nimic nu se adauga (seria se corecteaza si se trimite din nou)', () => {
    expect(parseSeries('   ')).toEqual({ widths: [], errors: [{ code: 'EMPTY' }] });
    expect(parseSeries('600 abc 800')).toEqual({ widths: [], errors: [{ code: 'NOT_A_WIDTH', token: 'abc' }] });
    expect(parseSeries('600 50').errors).toEqual([{ code: 'WIDTH_OUT_OF_RANGE', width: 50, min: 100, max: 3000 }]);
    expect(parseSeries('3001').errors[0]).toMatchObject({ code: 'WIDTH_OUT_OF_RANGE', width: 3001 });
    expect(parseSeries('0x600').errors).toEqual([{ code: 'COUNT_OUT_OF_RANGE', count: 0, max: SERIES_MAX_PIECES }]);
    expect(parseSeries('41x600').errors).toEqual([{ code: 'COUNT_OUT_OF_RANGE', count: 41, max: SERIES_MAX_PIECES }]);
    expect(parseSeries('40x600 600')).toEqual({ widths: [], errors: [{ code: 'TOO_MANY', count: 41, max: SERIES_MAX_PIECES }] });
  });

  it('un multiplicator urias nu blocheaza pagina (refuzat inainte de bucla)', () => {
    const t0 = Date.now();
    expect(parseSeries('999999999x600').errors[0]).toMatchObject({ code: 'COUNT_OUT_OF_RANGE' });
    expect(Date.now() - t0).toBeLessThan(200);
  });
});

describe('addSeries — corpurile seriei', () => {
  it('trei corpuri de tipul ales, in camera tipului, cu latimile seriei si restul din tip; id-uri noi, fara nume scris', () => {
    const out = addSeries(empty, 'buc_baza', [600, 600, 800]);
    expect(out.ids).toHaveLength(3);
    expect(new Set(out.ids).size).toBe(3);
    expect(out.draft.camere).toHaveLength(1);
    expect(out.draft.camere[0].tip).toBe('bucatarie');
    const ref = newCabinet('buc_baza');
    out.draft.corpuri.forEach((c, i) => {
      const d = c as DraftCabinet;
      expect(d.id).toBe(out.ids[i]);
      expect(d.tip).toBe('buc_baza');
      expect(d.cameraId).toBe(out.draft.camere[0].id);
      expect(d.inaltime).toBe(ref.inaltime);
      expect(d.adancime).toBe(ref.adancime);
      expect(d.optiuni).toEqual(ref.optiuni);
      expect(d.nume).toBeUndefined();
    });
    expect(out.draft.corpuri.map((c) => c.latime)).toEqual([600, 600, 800]);
    expect(quotingDraftSchema.safeParse(out.draft).success).toBe(true);
  });

  it('se adauga la camera existenta a tipului (ca un corp adaugat singur)', () => {
    const one = addCabinet(empty, 'buc_suspendat').draft;
    const out = addSeries(one, 'buc_baza', [450, 450]);
    expect(out.draft.camere).toHaveLength(1);
    expect(out.draft.corpuri).toHaveLength(3);
    expect(cab(out.draft, 2).cameraId).toBe(cab(one, 0).cameraId);
  });

  it('limita ciornei (1.000 de corpuri, ca schema): peste ea nimic; seriesFits spune cate mai incap', () => {
    const corpuri = Array.from({ length: MAX_DRAFT_CABINETS - 2 }, (_, i) => ({ ...newCabinet('buc_baza', `k${i}`) }));
    const full = { ...empty, corpuri } as QuotingDraft;
    expect(seriesFits(full, 2)).toBeNull();
    expect(seriesFits(full, 3)).toEqual({ code: 'DRAFT_FULL', left: 2, max: MAX_DRAFT_CABINETS });
    expect(addSeries(full, 'buc_baza', [600, 600, 600]).draft).toBe(full);
    expect(addSeries(full, 'buc_baza', [600, 600]).draft.corpuri).toHaveLength(MAX_DRAFT_CABINETS);
  });

  it('limitele de aici sunt cele ale schemei ciornei', () => {
    const make = (n: number) => ({ ...empty, corpuri: Array.from({ length: n }, (_, i) => ({ id: `k${i}`, tip: 'buc_baza', latime: 600, inaltime: 720, adancime: 560 })) });
    expect(quotingDraftSchema.safeParse(make(MAX_DRAFT_CABINETS)).success).toBe(true);
    expect(quotingDraftSchema.safeParse(make(MAX_DRAFT_CABINETS + 1)).success).toBe(false);
    const rooms = (n: number) => ({ ...empty, camere: Array.from({ length: n }, (_, i) => ({ id: `r${i}`, tip: 'bucatarie' })) });
    expect(quotingDraftSchema.safeParse(rooms(MAX_DRAFT_ROOMS)).success).toBe(true);
    expect(quotingDraftSchema.safeParse(rooms(MAX_DRAFT_ROOMS + 1)).success).toBe(false);
  });
});

describe('applyTemplate — sablonul de camera', () => {
  const tpl = (extra: Partial<QuotingTemplateDto> = {}): QuotingTemplateDto => ({
    id: 't1',
    name: 'Bucătărie standard',
    roomType: 'bucatarie',
    roomOptions: { cornisa: true, bandouLed: false, cornisaMembri: ['s1', 'lipsa'], ledMembri: ['s2'], gunoi: 'x' },
    cabinets: [
      { id: 'b1', tip: 'buc_baza', latime: 800, inaltime: 720, adancime: 560, usi: 2, cantitate: 2, optiuni: { soclu: 'plinta', deschidere: 'inventat', led: 'da', subBlat: true, nisa: 5 } },
      { id: 's1', tip: 'buc_suspendat', latime: 600, inaltime: 720, adancime: 320, palId: 'p1', frontMaterials: { DOOR: 'm1' }, fronts: [{ kind: 'DOOR', materialId: 'm2', heightMm: 700 }] },
      { id: 's2', tip: 'tip_disparut', latime: 999999, inaltime: 720, adancime: 320, polite: 99, cantitate: 0, extraCamp: 'x' },
    ],
    createdAt: '2026-12-12T00:00:00.000Z',
    ...extra,
  });

  it('o camera noua (tipul, numele si optiunile sablonului) cu corpurile lui, id-uri noi; ciorna trece schema', () => {
    const start = addCabinet(empty, 'buc_baza').draft;
    const out = applyTemplate(start, tpl());
    expect(out.roomId).not.toBeNull();
    expect(out.draft.camere).toHaveLength(2);
    const room = out.draft.camere[1] as { id: string; tip: string; nume?: string; optiuni?: Record<string, unknown> };
    expect(room).toMatchObject({ id: out.roomId, tip: 'bucatarie', nume: 'Bucătărie standard' });
    expect(out.ids).toHaveLength(3);
    expect(out.ids.some((id) => ['b1', 's1', 's2'].includes(id))).toBe(false);
    expect(new Set([...start.corpuri.map((c) => c.id), ...out.ids]).size).toBe(4);
    for (const id of out.ids) expect((out.draft.corpuri.find((c) => c.id === id) as DraftCabinet).cameraId).toBe(out.roomId);
    expect(quotingDraftSchema.safeParse(out.draft).success).toBe(true);
    // listele de corpuri ale camerei trec pe id-urile noi; un id care nu e in sablon cade; o optiune necunoscuta nu intra
    expect(room.optiuni).toEqual({ cornisa: true, bandouLed: false, cornisaMembri: [out.ids[1]], ledMembri: [out.ids[2]] });
  });

  it('corpurile: optiunile permise cu valori valide, fara materiale, tipul necunoscut → corp personalizat, cote si bucati in limite', () => {
    const out = applyTemplate(empty, tpl());
    const [b, s, x] = out.ids.map((id) => out.draft.corpuri.find((c) => c.id === id) as DraftCabinet);
    expect(b).toMatchObject({ tip: 'buc_baza', latime: 800, usi: 2, cantitate: 2 });
    // soclu valid ramane; deschiderea inventata si led-ul ne-boolean raman pe implicit
    expect(b.optiuni).toMatchObject({ soclu: 'plinta', deschidere: newCabinet('buc_baza').optiuni!.deschidere, led: false });
    expect(s.palId).toBeUndefined();
    expect(s.frontMaterials).toBeUndefined();
    expect(s.fronts).toEqual([{ kind: 'DOOR', heightMm: 700 }]);
    expect(x.tip).toBe('custom');
    expect(x.latime).toBe(newCabinet('custom').latime);
    expect(x.polite).toBe(newCabinet('custom').polite);
    expect(x.cantitate).toBe(1);
    expect((x as Record<string, unknown>).extraCamp).toBeUndefined();
  });

  it('docs/23: balamalele si locul sertarelor alese raman in sablon si la aplicare; o alegere stricata iese', () => {
    const base = { id: 'b', tip: 'buc_baza', latime: 800, inaltime: 720, adancime: 560 };
    const production = { hinges: ['RIGHT', null], drawersAt: 'BOTTOM' };
    const draft = applyTemplate(empty, tpl({ cabinets: [{ ...base, production }, { ...base, id: 'c', production: { hinges: ['SUS'] } }, { ...base, id: 'd', production: {} }] })).draft;
    expect(draft.corpuri.map((c) => c.production)).toEqual([production, undefined, undefined]);
    expect(quotingDraftSchema.safeParse(draft).success).toBe(true);
  });

  it('runda 1 2a: tipul de camera al sablonului ramane si cand nu e in lista (ca in aplicatia veche); doar lipsa lui se completeaza', () => {
    const pivnita = applyTemplate(empty, tpl({ roomType: 'pivnita' })).draft;
    expect(pivnita.camere[0].tip).toBe('pivnita');
    expect(quotingDraftSchema.safeParse(pivnita).success).toBe(true);
    // lipsa, gol sau prea lung (schema: 40): tipul corpurilor, apoi bucataria
    const dulap = [{ id: 'd', tip: 'dor_dulap', latime: 1000, inaltime: 2400, adancime: 600 }];
    expect(applyTemplate(empty, tpl({ roomType: '', cabinets: dulap })).draft.camere[0].tip).toBe('dormitor');
    expect(applyTemplate(empty, tpl({ roomType: 'x'.repeat(41), cabinets: dulap })).draft.camere[0].tip).toBe('dormitor');
    expect(applyTemplate(empty, tpl({ roomType: undefined as never })).draft.camere[0].tip).toBe('bucatarie');
  });

  it('runda 1 2a: un id repetat in sablon — fiecare copie ramane in lista cornisei / LED-ului (ca uniqueCabinetIds)', () => {
    const dup = tpl({
      roomOptions: { cornisa: true, cornisaMembri: ['s1'], ledMembri: ['s1', 's1'] },
      cabinets: [
        { id: 's1', tip: 'buc_suspendat', latime: 600, inaltime: 720, adancime: 320 },
        { id: 's1', tip: 'buc_suspendat', latime: 800, inaltime: 720, adancime: 320 },
      ],
    });
    const out = applyTemplate(empty, dup);
    const room = out.draft.camere[0] as { optiuni?: Record<string, unknown> };
    expect(room.optiuni?.cornisaMembri).toEqual(out.ids);
    expect(room.optiuni?.ledMembri).toEqual(out.ids);
  });

  it('runda 1 2a: numele taiat la 120 nu lasa jumatatea unui emoji (refuzata de Postgres la salvare)', () => {
    const long = 'a'.repeat(119) + '\u{1F600}';
    const out = applyTemplate(empty, tpl({ name: long, cabinets: [{ id: 'b', tip: 'buc_baza', latime: 600, inaltime: 720, adancime: 560, nume: long }] }));
    const lone = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/;
    const room = out.draft.camere[0] as { nume?: string };
    const c = out.draft.corpuri[0] as DraftCabinet & { nume?: string };
    expect(room.nume).toBe('a'.repeat(119));
    expect(c.nume).toBe('a'.repeat(119));
    expect(lone.test(room.nume!) || lone.test(c.nume!)).toBe(false);
  });

  it('runda 1 2a: dupa un sablon, seria si corpul adaugat langa corpul deschis intra in camera lui (nu in prima de acelasi tip)', () => {
    const start = addCabinet(empty, 'buc_baza').draft;
    const first = start.camere[0].id;
    const t = applyTemplate(start, tpl());
    const open = t.ids[0];
    const room = preferredRoom(t.draft, 'buc_baza', open);
    expect(room).toBe(t.roomId);
    const series = addSeries(t.draft, 'buc_baza', [600, 600], room);
    expect(series.ids.map((id) => (series.draft.corpuri.find((c) => c.id === id) as DraftCabinet).cameraId)).toEqual([t.roomId, t.roomId]);
    const one = addCabinet(t.draft, 'buc_suspendat', preferredRoom(t.draft, 'buc_suspendat', open));
    expect((one.draft.corpuri.at(-1) as DraftCabinet).cameraId).toBe(t.roomId);
    // corpul deschis e din alta camera de tip (dormitor): corpul de bucatarie merge in prima bucatarie, ca inainte
    const dorm = addCabinet({ ...t.draft, camere: [...t.draft.camere, { id: 'dorm', tip: 'dormitor' }] } as QuotingDraft, 'dor_dulap', 'dorm');
    expect(preferredRoom(dorm.draft, 'buc_baza', dorm.id)).toBeUndefined();
    expect((addCabinet(dorm.draft, 'buc_baza', undefined).draft.corpuri.at(-1) as DraftCabinet).cameraId).toBe(first);
  });

  it('runda 1 2a: camera golita de stergere iese din ciorna (cu optiunile ei); camerele deja goale si cele cu corpuri raman', () => {
    const start = addCabinet(empty, 'buc_baza').draft;
    const withEmpty = { ...start, camere: [...start.camere, { id: 'gol', tip: 'hol' }] } as QuotingDraft;
    const t = applyTemplate(withEmpty, tpl());
    const gone = removeCabinets(t.draft, new Set(t.ids));
    expect(gone.camere.map((r) => r.id)).toEqual([start.camere[0].id, 'gol']);
    // un corp nou de bucatarie nu mai mosteneste cornisa sablonului
    const after = addCabinet(gone, 'buc_suspendat').draft;
    expect(after.camere.find((r) => r.id === (after.corpuri.at(-1) as DraftCabinet).cameraId)?.optiuni).toBeUndefined();
    // o parte din corpuri: camera ramane
    expect(removeCabinets(t.draft, new Set([t.ids[0]])).camere).toHaveLength(3);
    // nimic de sters dintr-o camera: acelasi tablou de camere
    expect(removeCabinets(t.draft, new Set(['nu-exista'])).camere).toBe(t.draft.camere);
  });

  it('nu incape (corpuri, camere) sau e gol: ciorna ramane aceeasi, cu motivul', () => {
    expect(templateFits(empty, tpl({ cabinets: [] }))).toEqual({ code: 'TEMPLATE_EMPTY' });
    expect(applyTemplate(empty, tpl({ cabinets: 'stricat' })).draft).toBe(empty);
    const rooms = { ...empty, camere: Array.from({ length: MAX_DRAFT_ROOMS }, (_, i) => ({ id: `r${i}`, tip: 'bucatarie' })) };
    expect(templateFits(rooms, tpl())).toEqual({ code: 'ROOMS_FULL', max: MAX_DRAFT_ROOMS });
    expect(applyTemplate(rooms, tpl()).draft).toBe(rooms);
    const corpuri = Array.from({ length: MAX_DRAFT_CABINETS - 1 }, (_, i) => newCabinet('buc_baza', `k${i}`));
    const full = { ...empty, corpuri } as QuotingDraft;
    expect(templateFits(full, tpl())).toEqual({ code: 'DRAFT_FULL', left: 1, max: MAX_DRAFT_CABINETS });
  });
});

/* runda 2 2a (r1-remove-prunes-any-emptied-room): o camera iese singura din ciorna doar daca a facut-o un sablon / o estimare
   si a ramas neschimbata; un corp cu tip de camera nu ajunge niciodata intr-o camera de alt tip */
describe('runda 2 2a — camerele golite si camera corpurilor noi', () => {
  const tpl: QuotingTemplateDto = {
    id: 't1',
    name: 'Bucătărie standard',
    roomType: 'bucatarie',
    roomOptions: { cornisa: true, bandouLed: false },
    cabinets: [
      { id: 'b1', tip: 'buc_baza', latime: 800 },
      { id: 's1', tip: 'buc_suspendat', latime: 600 },
    ],
    createdAt: '2026-12-12T00:00:00.000Z',
  };
  const corp = (tip: string, id: string, cameraId: string) => ({ ...newCabinet(tip, id), cameraId });
  // Bucataria numita (cu optiunile ei), apoi un dormitor; doua corpuri de bucatarie si un dulap
  const namedKitchen = (): QuotingDraft =>
    ({
      camere: [
        { id: 'k', tip: 'bucatarie', nume: 'Bucătăria mare', optiuni: { cornisa: true } },
        { id: 'dorm', tip: 'dormitor' },
      ],
      corpuri: [corp('buc_baza', 'k1', 'k'), corp('buc_suspendat', 'k2', 'k'), corp('dor_dulap', 'd1', 'dorm')],
      extra: [],
      ajustari: {},
    }) as unknown as QuotingDraft;
  const roomOf = (d: QuotingDraft, id: string) => d.camere.find((r) => r.id === (d.corpuri.find((c) => c.id === id) as DraftCabinet).cameraId);

  it('[Bucătărie numită, Dormitor]: după ștergerea corpurilor de bucătărie, corpul și seria noi intră în bucătărie, nu în dormitor', () => {
    const gone = removeCabinets(namedKitchen(), new Set(['k1', 'k2']));
    // camera numita, cu optiunile ei, ramane (si goala)
    expect(gone.camere.map((r) => r.id)).toEqual(['k', 'dorm']);
    const one = addCabinet(gone, 'buc_baza');
    expect(roomOf(one.draft, one.id as string)?.id).toBe('k');
    const { widths } = parseSeries('600 600 800');
    const series = addSeries(gone, 'buc_baza', widths);
    expect(series.ids).toHaveLength(3);
    for (const id of series.ids) expect(roomOf(series.draft, id)?.id).toBe('k');
    // camera de sablon golita (neschimbata) iese; corpul nou intra intr-o bucatarie noua, fara cornisa sablonului — nu in dormitor
    const dorm = { ...empty, camere: [{ id: 'dorm', tip: 'dormitor' }], corpuri: [corp('dor_dulap', 'd1', 'dorm')] } as unknown as QuotingDraft;
    const t = applyTemplate(dorm, tpl);
    const emptied = removeCabinets(t.draft, new Set(t.ids));
    expect(emptied.camere.map((r) => r.id)).toEqual(['dorm']);
    const after = addCabinet(emptied, 'buc_baza');
    const room = roomOf(after.draft, after.id as string);
    expect(room).toMatchObject({ tip: 'bucatarie' });
    expect(room?.optiuni).toBeUndefined();
    const afterSeries = addSeries(emptied, 'buc_suspendat', widths);
    for (const id of afterSeries.ids) expect(roomOf(afterSeries.draft, id)?.tip).toBe('bucatarie');
    // corpurile fara tip de camera (panou, corp personalizat) raman in prima camera a proiectului
    const panel = addCabinet(dorm, 'panou_capat');
    expect(roomOf(panel.draft, panel.id as string)?.id).toBe('dorm');
    const custom = addCabinet(dorm, 'custom');
    expect(roomOf(custom.draft, custom.id as string)?.id).toBe('dorm');
  });

  it('o cameră cu identitate proprie nu iese niciodată singură (nume, opțiuni, materiale, importată, creată cu primul corp)', () => {
    const t = applyTemplate(empty, tpl);
    const tRoom = t.draft.camere[0] as Record<string, unknown>;
    const withRoom = (patch: Record<string, unknown>) => ({ ...t.draft, camere: [{ ...tRoom, ...patch }] }) as unknown as QuotingDraft;
    const emptiedRooms = (d: QuotingDraft) => removeCabinets(d, new Set(t.ids)).camere.length;
    // neschimbata: iese
    expect(emptiedRooms(t.draft)).toBe(0);
    // redenumita, cu o optiune schimbata, cu materiale proprii: ramane
    expect(emptiedRooms(withRoom({ nume: 'Bucătăria lui Ion' }))).toBe(1);
    expect(emptiedRooms(withRoom({ optiuni: { ...(tRoom.optiuni as object), cornisa: false } }))).toBe(1);
    expect(emptiedRooms(withRoom({ optiuni: { ...(tRoom.optiuni as object), blatPlacaIntreaga: true } }))).toBe(1);
    expect(emptiedRooms(withRoom({ zoneMaterials: { base: 'pal_1' } }))).toBe(1);
    expect(emptiedRooms(withRoom({ frontMaterials: { DOOR: 'pal_2' } }))).toBe(1);
    // listele de corpuri (cornisa / LED pe o parte) nu conteaza: tin id-uri de corpuri, nu optiuni alese de om
    expect(emptiedRooms(withRoom({ optiuni: { ...(tRoom.optiuni as object), cornisaMembri: ['altul'] } }))).toBe(0);
    // fara semn (oferta veche importata, camera scrisa de mana): ramane, cu sau fara nume
    const { origine: _o, ...unmarked } = tRoom;
    expect(emptiedRooms({ ...t.draft, camere: [unmarked] } as unknown as QuotingDraft)).toBe(1);
    expect(emptiedRooms({ ...t.draft, camere: [{ ...unmarked, nume: undefined }] } as unknown as QuotingDraft)).toBe(1);
    // camera creata odata cu primul corp (fara nume, fara optiuni): ramane
    const first = addCabinet(empty, 'buc_baza');
    expect(removeCabinets(first.draft, new Set([first.id as string])).camere).toHaveLength(1);
    // semnul trece prin schema ciornei si prin JSON (asa il salveaza si il intoarce serverul)
    const parsed = quotingDraftSchema.parse(JSON.parse(JSON.stringify(t.draft)));
    expect((parsed.camere[0] as Record<string, unknown>).origine).toEqual({ sursa: 'sablon', nume: 'Bucătărie standard', optiuni: { cornisa: true, bandouLed: false } });
    expect(emptiedRooms(parsed)).toBe(0);
  });

  it('o cameră de șablon golită prin mutarea corpurilor (selectul „Cameră”, unul sau în bloc) iese la fel ca la ștergere', () => {
    const start = namedKitchen();
    const t = applyTemplate(start, tpl);
    // unul cate unul: dupa primul, camera inca are un corp; dupa ultimul, iese
    const moved1 = updateCabinet(t.draft, t.ids[0], { cameraId: 'k' });
    expect(moved1.camere.map((r) => r.id)).toContain(t.roomId);
    const moved2 = updateCabinet(moved1, t.ids[1], { cameraId: 'k' });
    expect(moved2.camere.map((r) => r.id)).toEqual(['k', 'dorm']);
    expect(moved2.corpuri.filter((c) => c.cameraId === 'k')).toHaveLength(4);
    // in bloc
    const bulk = bulkUpdate(t.draft, new Set(t.ids), { cameraId: 'k' });
    expect(bulk.camere.map((r) => r.id)).toEqual(['k', 'dorm']);
    // camera numita golita prin mutare ramane
    const out = bulkUpdate(start, new Set(['k1', 'k2']), { cameraId: 'dorm' });
    expect(out.camere.map((r) => r.id)).toEqual(['k', 'dorm']);
    // alta schimbare decat camera: camerele raman acelasi tablou
    expect(updateCabinet(t.draft, t.ids[0], { latime: 700 }).camere).toBe(t.draft.camere);
    expect(bulkUpdate(t.draft, new Set(t.ids), { adancime: 500 }).camere).toBe(t.draft.camere);
  });

  it('proiect cu toate cele 50 de camere, niciuna de bucătărie: corpul, seria și sablonul se refuză, cu același motiv', () => {
    const rooms = { ...empty, camere: Array.from({ length: MAX_DRAFT_ROOMS }, (_, i) => ({ id: `r${i}`, tip: 'dormitor' })) } as QuotingDraft;
    const out = addCabinet(rooms, 'buc_baza');
    expect(out.id).toBeNull();
    expect(out.draft).toBe(rooms);
    expect(seriesFits(rooms, 3, 'buc_baza')).toEqual({ code: 'ROOMS_FULL', max: MAX_DRAFT_ROOMS });
    expect(addSeries(rooms, 'buc_baza', [600, 600]).draft).toBe(rooms);
    expect(applyTemplate(rooms, tpl).draft).toBe(rooms);
    // un corp de dormitor (are camera) si un panou (orice camera) intra
    expect(seriesFits(rooms, 3, 'dor_dulap')).toBeNull();
    expect(addCabinet(rooms, 'dor_dulap').id).not.toBeNull();
    expect(addCabinet(rooms, 'panou_capat').id).not.toBeNull();
    expect(seriesFits(rooms, 3)).toBeNull();
  });

  it('pct. 4: camera unui șablon cu tip din afara listei („general”) primește corpurile adăugate lângă corpul ei deschis', () => {
    const general: QuotingDraft = applyTemplate(addCabinet(empty, 'buc_baza').draft, { ...tpl, roomType: 'general', name: 'General' }).draft;
    const g = general.camere[1];
    const open = general.corpuri.find((c) => c.cameraId === g.id)?.id;
    expect(preferredRoom(general, 'buc_baza', open)).toBe(g.id);
    const one = addCabinet(general, 'buc_baza', preferredRoom(general, 'buc_baza', open));
    expect(roomOf(one.draft, one.id as string)?.id).toBe(g.id);
    // dormitor D1, apoi un sablon „general”: si dulapul deschis langa el intra in „general”
    const d1 = addCabinet(empty, 'dor_dulap').draft;
    const withGeneral = applyTemplate(d1, { ...tpl, roomType: 'general' });
    const openG = withGeneral.ids[0];
    expect(preferredRoom(withGeneral.draft, 'dor_dulap', openG)).toBe(withGeneral.roomId);
    // fara corp deschis: corpul de bucatarie nu intra in „general”, ci in camera bucatariei (noua)
    const noOpen = addCabinet(withGeneral.draft, 'buc_baza');
    expect(roomOf(noOpen.draft, noOpen.id as string)?.tip).toBe('bucatarie');
  });
});

// OR-4 2c — „Salveaza camera ca sablon”: camera devine sablon cu aceeasi curatare ca la aplicare; aplicat inapoi da aceleasi corpuri
describe('templateFromRoom', () => {
  const draft = (): QuotingDraft => {
    const a = { ...newCabinet('buc_baza', 'a1'), cameraId: 'r1', latime: 800, materialCorp: 'm1', origine: 'x' };
    const b = { ...newCabinet('buc_sertare', 'b1'), cameraId: 'r1', cantitate: 2 };
    return { ...empty, camere: [{ id: 'r1', tip: 'bucatarie', nume: 'Bucătăria', optiuni: { bandouLed: true, ledMembri: ['b1', 'nu-exista'], altceva: 5 } }, { id: 'r2', tip: 'hol' }], corpuri: [a, b] } as QuotingDraft;
  };

  it('corpurile camerei, curatate; optiunile cunoscute, listele taiate; numele gol = numele camerei', () => {
    const r = templateFromRoom(draft(), 'r1', '  ');
    if (!('template' in r)) throw new Error('expected a template');
    expect(r.template.name).toBe('Bucătăria');
    expect(r.template.roomType).toBe('bucatarie');
    expect(r.template.roomOptions).toEqual({ bandouLed: true, ledMembri: ['b1'] });
    expect(r.template.cabinets.map((c) => c.id)).toEqual(['a1', 'b1']);
    expect(r.template.cabinets[0]).toMatchObject({ tip: 'buc_baza', latime: 800 });
    expect(r.template.cabinets[0]).not.toHaveProperty('materialCorp');
    expect(r.template.cabinets[0]).not.toHaveProperty('cameraId');
    expect(r.template.cabinets[1]).toMatchObject({ cantitate: 2 });
  });

  it('dus-intors: aplicat intr-un proiect gol da aceleasi cote si optiuni', () => {
    const r = templateFromRoom(draft(), 'r1', 'Standard');
    if (!('template' in r)) throw new Error('expected a template');
    const applied = applyTemplate(empty, { id: 't', createdAt: '', ...r.template } as QuotingTemplateDto);
    expect(applied.draft.corpuri.map((c) => [(c as DraftCabinet).tip, (c as DraftCabinet).latime, (c as DraftCabinet).cantitate])).toEqual([
      ['buc_baza', 800, 1],
      ['buc_sertare', newCabinet('buc_sertare').latime, 2],
    ]);
    const room = applied.draft.camere[0] as { optiuni?: Record<string, unknown> };
    expect(room.optiuni).toEqual({ bandouLed: true, ledMembri: [applied.ids[1]] });
  });

  it('camera lipsa sau goala: eroarea pe cod', () => {
    expect(templateFromRoom(draft(), 'r9', 'x')).toEqual({ error: { code: 'ROOM_NOT_FOUND' } });
    expect(templateFromRoom(draft(), 'r2', 'x')).toEqual({ error: { code: 'ROOM_EMPTY' } });
  });
});
