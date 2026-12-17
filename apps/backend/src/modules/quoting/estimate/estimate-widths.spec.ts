import { CABINET_TYPES } from '@marketplace/pricing';
import { FLOW_REGISTRY, type AnswerMap, type RoomFlow, type RoomType } from '@marketplace/shared';
import { ROOM_WIDTHS, UNMAPPED_SLOTS } from './estimate-widths';

/* OR-8a — tabelul latimilor acopera TOATE sloturile liniare (countsTowardLinear) ale TUTUROR versiunilor din FLOW_REGISTRY:
   o versiune noua de formular cu un slot nou pica aici pana cand slotul primeste un tip (sau e trecut explicit ca nemapat). */

/** seturile de raspunsuri cu care se cer sloturile (sloturile depind de raspunsuri: forma, piesele bifate, insula…) */
function answerSets(flow: RoomFlow): AnswerMap[] {
  const all: AnswerMap = {};
  for (const s of flow.steps) {
    if (s.type === 'multi-choice') all[s.id] = s.options.map((o) => o.value);
    if (s.type === 'boolean') all[s.id] = true;
  }
  const sets: AnswerMap[] = [{}, all];
  for (const s of flow.steps) {
    if (s.type !== 'single-choice') continue;
    for (const o of s.options) sets.push({ ...all, [s.id]: o.value });
  }
  return sets;
}

function linearSlotIds(flow: RoomFlow): Set<string> {
  const ids = new Set<string>();
  for (const answers of answerSets(flow)) {
    for (const step of flow.steps) {
      if (step.type !== 'dimension-group') continue;
      for (const slot of step.slots(answers)) if (slot.countsTowardLinear) ids.add(slot.id);
    }
  }
  return ids;
}

describe('OR-8a: tabelul latimilor pe flux si versiune', () => {
  it('fiecare slot liniar din fiecare versiune are un tip (sau e trecut ca nemapat)', () => {
    const missing: string[] = [];
    let seen = 0;
    for (const [roomType, versions] of Object.entries(FLOW_REGISTRY) as [RoomType, Record<number, RoomFlow>][]) {
      const table = ROOM_WIDTHS[roomType];
      const unmapped = new Set(UNMAPPED_SLOTS[roomType] ?? []);
      for (const [v, flow] of Object.entries(versions)) {
        for (const id of linearSlotIds(flow)) {
          seen++;
          const ok = !!table?.slots[id] || !!table?.dressingRuns?.includes(id) || unmapped.has(id);
          if (!ok) missing.push(`${roomType} v${v}: ${id}`);
        }
      }
    }
    expect(seen).toBeGreaterThan(50);
    expect(missing).toEqual([]);
  });

  it('tipurile din tabel exista in motor', () => {
    const types = CABINET_TYPES as unknown as Record<string, unknown>;
    const bad = Object.entries(ROOM_WIDTHS).flatMap(([rt, t]) => Object.entries(t!.slots).filter(([, x]) => !types[x.tip]).map(([id, x]) => `${rt}.${id}: ${x.tip}`));
    expect(bad).toEqual([]);
  });
});
