import { describe, expect, it } from 'vitest';
import { sampleProduction } from './production-fixture';
import { collectable, collectList, deliveryRooms, looseStrips, templateHardware } from './production-lists';
import { productionIndex } from './production-model';

// docs/23: ce se livreaza pe camere si ce se strange pentru un corp
const at = { position: { x: 0, y: 0, z: 0 }, dir: '+x' } as unknown as { position: never; dir: never };

function answer() {
  const dto = sampleProduction();
  const [c1, c2] = dto.model.cabinets;
  // patru picioare dupa sablon si o balama in program, la corpul facut de trei ori
  c1.quantity = 3;
  c1.hardware = [
    ...Array.from({ length: 4 }, () => ({ kind: 'LEG' as const, size: 120, drilled: false, ...at })),
    { kind: 'HINGE' as const, variant: 'FULL', drilled: true, ...at },
  ];
  for (const p of dto.model.parts) if (p.cabinetId === c1.id) p.quantity = 3;
  const shelf = dto.model.parts.find((p) => p.id === 'C1-03')!;
  shelf.perCabinet = 2;
  shelf.quantity = 6;
  c2.H = 900;
  dto.model.issues.push({ code: 'HANGER_TEMPLATE', severity: 'INFO', cabinetId: c2.id, cabinetNo: c2.no, message: 'Colțarele se montează după șablon.' });
  dto.model.issues.push({ code: 'LIFT_TEMPLATE', severity: 'INFO', cabinetId: c2.id, cabinetNo: c2.no, message: 'Ridicătorul se montează după șablon.' });
  return dto;
}

describe('livrarea pe camere', () => {
  it('camerele in ordinea proiectului; un corp facut de mai multe ori se numara de tot atatea ori', () => {
    const rooms = deliveryRooms(productionIndex(answer()));
    expect(rooms.map((r) => [r.name, r.cabinets.map((c) => c.no), r.count])).toEqual([['Bucătărie', ['C1'], 3], ['Hol', ['C2', 'C3'], 3]]);
    expect(rooms[1].wall.map((c) => c.no)).toEqual(['C2']);
    expect(rooms[1].hangers.map((c) => c.no)).toEqual(['C2']);
    expect(rooms[1].loose.map((c) => c.no)).toEqual(['C3']);
    expect(rooms[1].lift.map((c) => c.no)).toEqual(['C2']);
    expect(rooms.flatMap((r) => [...r.tall, ...r.bought])).toEqual([]);
  });

  it('corpul inalt de pe podea se prinde de perete; cel cumparat gata nu cere nimic din astea', () => {
    const dto = answer();
    Object.assign(dto.model.cabinets[0], { H: 2100 });
    const [kitchen] = deliveryRooms(productionIndex(dto));
    expect(kitchen.tall.map((c) => c.no)).toEqual(['C1']);
    // un corp scund, doar cand firma cere prinderea de la alta inaltime
    const low = answer();
    expect(deliveryRooms(productionIndex(low))[0].tall).toEqual([]);
    low.rules = { ...low.rules, hand: { wallFixFromMm: 700 } };
    expect(deliveryRooms(productionIndex(low))[0].tall.map((c) => c.no)).toEqual(['C1']);
    // fara placi si fara plan de productie: produs cumparat
    dto.model.parts = dto.model.parts.filter((p) => p.cabinetId !== 'cab-C1');
    Object.assign(dto.model.cabinets[0], { support: 'CUT_ONLY', partIds: [], hardware: [] });
    const [bought] = deliveryRooms(productionIndex(dto));
    expect(bought.bought.map((c) => c.no)).toEqual(['C1']);
    expect([...bought.tall, ...bought.loose, ...bought.wall]).toEqual([]);
  });

  it('fara corp, dar cu ce se prinde la fata locului: frontul si oglinda; taburetul, masa, banca si patul stau pe podea', () => {
    const dto = answer();
    const [, , c3] = dto.model.cabinets;
    const like = dto.model.parts.find((p) => p.cabinetId === c3.id)!;
    const shapes = ['front', 'oglinda', 'taburet', 'masa_libera', 'banca', 'pat'] as const;
    shapes.forEach((shape, i) => {
      const [id, no, part] = [`cab-L${i}`, `L${i}`, `L${i}-01`];
      dto.model.cabinets.push({ ...c3, id, no, shape: shape as typeof c3.shape, partIds: [part] });
      dto.model.parts.push({ ...like, id: part, cabinetId: id, cabinetNo: no });
    });
    const hall = deliveryRooms(productionIndex(dto))[1];
    expect(hall.cabinets.map((c) => c.no)).toEqual(['C2', 'C3', 'L0', 'L1', 'L2', 'L3', 'L4', 'L5']);
    expect(hall.loose.map((c) => c.no)).toEqual(['C3', 'L0', 'L1']);
  });

  it('fasiile de cornisa ale camerei nu au corp: se dau separat, ca sa nu ramana in firma', () => {
    const dto = answer();
    expect(looseStrips(productionIndex(dto))).toEqual([]);
    dto.model.parts.push({ ...dto.model.parts[2], id: 'CAM-01', cabinetId: '', cabinetNo: 'CAM', name: 'Fâșie cornișă (2 bucăți, se îmbină)', kind: 'CORNICE', length: 1750, width: 100, quantity: 2 });
    const index = productionIndex(dto);
    expect(looseStrips(index).map((p) => p.id)).toEqual(['CAM-01']);
    // la niciun corp din lista
    expect(collectable(index).flatMap((c) => collectList(index, c.id)!.boards.map((b) => b.part.id))).not.toContain('CAM-01');
  });

  it('feroneria dupa sablon: doar cea fara gauri in program, pentru toate corpurile', () => {
    expect(templateHardware(productionIndex(answer())).map((h) => [h.kind, h.size, h.count])).toEqual([['LEG', 120, 12]]);
  });
});

describe('ce se strange pentru un corp', () => {
  it('bucatile si feroneria unui singur corp, oricate la fel sunt in proiect', () => {
    const index = productionIndex(answer());
    const list = collectList(index, 'cab-C1')!;
    expect(list.boards.map((b) => [b.part.id, b.count])).toEqual([['C1-01', 1], ['C1-02', 1], ['C1-03', 2], ['C1-04', 1]]);
    expect(list.pieces).toBe(5);
    expect(list.hardware.map((h) => [h.kind, h.count]).sort()).toEqual([['HINGE', 1], ['LEG', 4]]);
    // sabloanele, nu avertizarile: acelea se hotarasc inainte de taiere
    expect(list.byHand.map((i) => i.code)).toEqual(['HANDLE_TEMPLATE']);
    expect(collectList(index, 'alt-corp')).toBeNull();
  });

  it('adunate de cate ori e facut fiecare corp, dau toate piesele proiectului', () => {
    const index = productionIndex(answer());
    const cabinets = collectable(index);
    expect(cabinets.map((c) => c.no)).toEqual(['C1', 'C2', 'C3']);
    const own = cabinets.filter((c) => c.no !== 'C3').reduce((s, c) => s + collectList(index, c.id)!.pieces * c.quantity, 0);
    expect(own).toBe(index.dto.model.parts.filter((p) => p.cabinetId !== 'cab-C3').reduce((s, p) => s + p.quantity, 0));
  });
});
