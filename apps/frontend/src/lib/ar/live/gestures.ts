/* Degetele pe ecran — ce a vrut omul: a atins, trage cu un deget, intoarce cu doua. Fara browser: primeste puncte (pixeli CSS). */

export type Gesture =
  /** o atingere pe loc, oricat a tinut: cine apasa rar si apasat a atins si el */
  | { kind: 'tap' }
  /** un deget a pornit; de aici se masoara cat s-a tras */
  | { kind: 'grab'; x: number; y: number }
  | { kind: 'drag'; x: number; y: number }
  | { kind: 'drop' }
  /** doua degete s-au rotit cu atat (radiani), pozitiv in sensul acelor de ceas */
  | { kind: 'turn'; by: number }
  /** a incercat sa mareasca; o data la fiecare incercare */
  | { kind: 'zoom' };

/* mai putin de atat nu e o miscare, ci un deget care tremura */
const SLIP_PX = 9, TWIST = (5 * Math.PI) / 180, SPREAD = 1.25;
interface Finger { id: number; x: number; y: number }

export class Gestures {
  private fingers: Finger[] = [];
  /** `rest` = gestul s-a terminat, dar inca mai e un deget pe ecran: nu porneste altul din el */
  private mode: 'none' | 'press' | 'drag' | 'two' | 'turn' | 'rest' = 'none';
  private start = { x: 0, y: 0 };
  private pair = { angle: 0, gap: 1, sum: 0, told: false };

  private measure(): { angle: number; gap: number } {
    const [a, b] = this.fingers;
    return { angle: Math.atan2(b.y - a.y, b.x - a.x), gap: Math.max(1, Math.hypot(b.x - a.x, b.y - a.y)) };
  }
  down(finger: Finger): Gesture[] {
    this.fingers.push(finger);
    if (this.fingers.length === 1) { this.mode = 'press'; this.start = { x: finger.x, y: finger.y }; return []; }
    if (this.fingers.length > 2 || this.mode === 'rest') return [];
    const was = this.mode;
    this.mode = 'two';
    this.pair = { ...this.measure(), sum: 0, told: false };
    return was === 'drag' ? [{ kind: 'drop' }] : [];
  }
  move({ id, x, y }: Finger): Gesture[] {
    const finger = this.fingers.find((f) => f.id === id);
    if (!finger) return [];
    finger.x = x;
    finger.y = y;
    if (this.mode === 'press' && Math.hypot(x - this.start.x, y - this.start.y) > SLIP_PX) { this.mode = 'drag'; return [{ kind: 'grab', x, y }]; }
    if (this.mode === 'drag') return [{ kind: 'drag', x, y }];
    if (this.mode !== 'two' && this.mode !== 'turn') return [];
    const { angle, gap } = this.measure(), by = Math.atan2(Math.sin(angle - this.pair.angle), Math.cos(angle - this.pair.angle));
    this.pair.angle = angle;
    if (this.mode === 'turn') return [{ kind: 'turn', by }];
    this.pair.sum += by;
    if (Math.abs(this.pair.sum) > TWIST) { this.mode = 'turn'; return []; }
    const spread = gap / this.pair.gap;
    if (this.pair.told || (spread < SPREAD && spread > 1 / SPREAD)) return [];
    this.pair.told = true;
    return [{ kind: 'zoom' }];
  }
  up(id: number): Gesture[] {
    const was = this.mode, had = this.fingers.length;
    this.fingers = this.fingers.filter((f) => f.id !== id);
    if (this.fingers.length === had) return [];
    this.mode = this.fingers.length ? 'rest' : 'none';
    return was === 'drag' ? [{ kind: 'drop' }] : was === 'press' ? [{ kind: 'tap' }] : [];
  }
  /** telefonul a luat degetele (o notificare, un gest al lui): nimic nu se socoteste atingere */
  cancel(): Gesture[] {
    const was = this.mode;
    this.fingers = [];
    this.mode = 'none';
    return was === 'drag' ? [{ kind: 'drop' }] : [];
  }
}
