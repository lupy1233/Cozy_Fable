import { describe, expect, it } from 'vitest';
import { Gestures, type Gesture } from './gestures';

/* Degetele: un sir de miscari, asa cum le da telefonul, si ce a inteles aplicatia din ele. */
type Step = ['down' | 'move' | 'up', id: number, x: number, y: number] | ['cancel'];
const play = (steps: Step[], g = new Gestures()): Gesture[] => steps.flatMap((s) => (s[0] === 'cancel' ? g.cancel() : s[0] === 'down' ? g.down({ id: s[1], x: s[2], y: s[3] }) : s[0] === 'move' ? g.move({ id: s[1], x: s[2], y: s[3] }) : g.up(s[1])));
const kinds = (steps: Step[]) => play(steps).map((x) => x.kind);
/* al doilea deget in jurul primului (100, 100), la unghiul si distanta date */
const around = (deg: number, gap = 100): Step => ['move', 2, 100 + gap * Math.cos((deg * Math.PI) / 180), 100 + gap * Math.sin((deg * Math.PI) / 180)];
const pair: Step[] = [['down', 1, 100, 100], ['down', 2, 200, 100]];
const turned = (all: Gesture[]) => all.reduce((sum, x) => sum + (x.kind === 'turn' ? (x.by * 180) / Math.PI : 0), 0);

describe('un deget', () => {
  it('pus si ridicat = atingere, si cu degetul care tremura putin', () => {
    expect(kinds([['down', 1, 10, 10], ['up', 1, 10, 10]])).toEqual(['tap']);
    expect(kinds([['down', 1, 10, 10], ['move', 1, 15, 13], ['up', 1, 15, 13]])).toEqual(['tap']);
  });
  it('tras: porneste de unde s-a hotarat, fara salt, si se termina o data', () => {
    expect(play([['down', 1, 10, 10], ['move', 1, 30, 10], ['move', 1, 60, 12], ['up', 1, 60, 12]])).toEqual([{ kind: 'grab', x: 30, y: 10 }, { kind: 'drag', x: 60, y: 12 }, { kind: 'drop' }]);
  });
  it('telefonul ia degetul: se termina tragerea, dar nu e atingere', () => {
    expect(kinds([['down', 1, 10, 10], ['cancel']])).toEqual([]);
    expect(kinds([['down', 1, 10, 10], ['move', 1, 60, 10], ['cancel'], ['up', 1, 60, 10]])).toEqual(['grab', 'drop']);
  });
  it('un deget necunoscut (pus inainte sa apara ecranul) nu face nimic', () => {
    expect(kinds([['move', 9, 50, 50], ['up', 9, 50, 50]])).toEqual([]);
  });
});

describe('doua degete', () => {
  it('rotite in sensul acelor: unghiul lor, fara cele 5 grade de pornire', () => {
    const all = play([...pair, around(3), around(8), around(20), around(50)]);
    expect(all.every((x) => x.kind === 'turn')).toBe(true);
    expect(turned(all)).toBeCloseTo(42, 6);
  });
  it('invers acelor si peste jumatatea cercului, tot drumul scurt', () => {
    expect(turned(play([...pair, around(-10), around(-90), around(-170), around(-190), around(-200)]))).toBeCloseTo(-190, 6);
  });
  it('departate fara rotire: a vrut sa mareasca, spus o data', () => {
    expect(kinds([...pair, around(1, 120), around(1, 140), around(2, 200), around(0, 60)])).toEqual(['zoom']);
    expect(kinds([...pair, around(0, 70)])).toEqual(['zoom']);
  });
  it('degetul ramas dupa rotire nu trage mobila si nu e atingere', () => {
    expect(kinds([...pair, around(20), ['up', 2, 0, 0], ['move', 1, 300, 300], ['down', 3, 0, 0], ['move', 3, 90, 90], ['up', 3, 90, 90], ['up', 1, 300, 300]])).toEqual([]);
  });
  it('al doilea deget pus in timpul tragerii o incheie; dupa ce se ridica toate, totul merge din nou', () => {
    const g = new Gestures();
    expect(play([['down', 1, 100, 100], ['move', 1, 130, 100], ['down', 2, 200, 100], ['up', 1, 130, 100], ['up', 2, 200, 100]], g).map((x) => x.kind)).toEqual(['grab', 'drop']);
    expect(play([['down', 1, 10, 10], ['up', 1, 10, 10]], g).map((x) => x.kind)).toEqual(['tap']);
  });
  it('al treilea deget nu conteaza', () => {
    expect(turned(play([...pair, ['down', 3, 300, 300], around(10), around(40), ['move', 3, 0, 0]]))).toBeCloseTo(30, 6);
  });
});
