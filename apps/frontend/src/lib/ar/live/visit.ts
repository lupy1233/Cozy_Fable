import type { ArMade } from '../ar-file';
import { Gestures, type Gesture } from './gestures';
import { ease, facing, FloorFinder, floorSpot, gapOf, headingOf, keepAhead, screenRay, STEP, turnBetween, yawOf, type Foot, type Matrix, type Place, type Spot } from './place';
import { askForCamera, onPlainLayer } from './session';
import type { LightEstimate, Stage } from './stage';

/* O vizita in camera, de la apasare la „Gata”: cere camera, gaseste podeaua, asaza mobila, o misca si o intoarce, apoi elibereaza tot.
   Nu tine de React: pagina se poate redesena sau poate inchide panoul cu butonul fara sa inchida camera. Se termina o singura
   data, la sfarsitul sesiunii, oricine il cere: butonul, gestul de intors al telefonului, alta aplicatie sau o eroare. */

/** opening = telefonul intreaba omul; finding = cauta podeaua; aiming = cercul arata locul; carrying = omul o muta cu tot cu telefon */
export type Phase = 'opening' | 'finding' | 'aiming' | 'placed' | 'carrying';
export interface VisitState {
  phase: Phase;
  /** mobila e gata de asezat; pana atunci se vede doar cercul */
  ready: boolean;
  /** telefonul nu mai stie unde este */
  lost: boolean;
  /** podeaua se lasa cautata */
  slow: boolean;
  /** ce mai are omul de aflat dupa asezare: cum o misca, sau ca marimea e cea adevarata */
  tip: 'move' | 'size' | null;
}
export interface Ended { why: /** inchis de om sau de telefon */ 'closed' | /** camera nu s-a deschis */ 'refused' | 'failed'; error?: unknown }
export type VisitStage = Pick<Stage, 'enter' | 'space' | 'loop' | 'dress' | 'light' | 'draw' | 'dispose'>;
export interface VisitParts {
  xr: Pick<XRSystem, 'requestSession'>;
  /** elementul peste care telefonul pune camera; textele si butoanele stau in el */
  root: HTMLElement;
  /** desenul (three): de obicei e deja in memorie cand omul apasa; `lost` = placa video l-a oprit */
  stage: (lost: () => void) => Promise<VisitStage>;
  made: () => Promise<ArMade | null>;
  /** straturile noi ale browserului in locul celui obisnuit (session.ts): doar la incercari, cu ?ar=2 */
  newLayers?: boolean;
  /** omul a cerut telefonului mai putine miscari */
  still?: boolean;
}

/* o privire de 20 de grade in jos gaseste podeaua si cand telefonul e tinut drept; locul se arata putin sub mijlocul ecranului */
const LOOK_DOWN = Math.PI / 9, AIM = -0.12;
const LOST_MS = 700, SLOW_MS = 10_000, TIP_MS = 10_000;
/* mobila se prinde de camera abia dupa ce omul a terminat de miscat-o */
const CALM_MS = 400;
/* pagina ascunsa si niciun cadru atata timp = omul a plecat in alta aplicatie */
const AWAY_MS = 1500;
/* un browser care nu raspunde ca a inchis camera nu tine pagina pe loc */
const END_MS = 2000;
/* telefonul poate cere un desen mai mic, ca sa tina pasul; mai jos de jumatate s-ar vedea */
const SHARPEST = 0.5;
const nothing = () => {};
type Probe = object;
interface LightSession { requestLightProbe?: () => Promise<Probe> }
interface LightFrame { getLightEstimate?: (probe: Probe) => LightEstimate | null }
export type Touch = Pick<PointerEvent, 'pointerId' | 'clientX' | 'clientY'>;

export class Visit {
  state: VisitState = { phase: 'opening', ready: false, lost: false, slow: false, tip: null };
  readonly ended: Promise<Ended>;
  private done: (end: Ended) => void = nothing;
  private readonly watchers = new Set<() => void>();
  private over = false;
  private session: XRSession | null = null;
  private stage: VisitStage | null = null;
  private hits: XRHitTestSource | null = null;
  private probe: Probe | null = null;

  private readonly finder = new FloorFinder();
  private readonly gestures = new Gestures();
  private foot: Foot = { width: 0, depth: 0 };
  /** unde este mobila si unde trebuie sa ajunga */
  private at: Place | null = null;
  private goal: Place = { x: 0, z: 0, yaw: 0 };
  private floor = 0;
  /** 1 = omul inca alege locul (stage.ts o ridica putin si o face transparenta); 0 = asezata */
  private lift = 1;
  private eye: { pose: Matrix; projection: Matrix } | null = null;
  /** unde e omul si incotro priveste */
  private person: Spot = { x: 0, z: 0 };
  private ahead: Spot = { x: 0, z: -1 };
  /** degetul care trage, cat e intre punctul de sub el si mijlocul mobilei si cat loc era pana la ea cand a pornit */
  private pull: { x: number; y: number; dx: number; dz: number; gap: number } | null = null;
  /** punctul camerei de care e prinsa mobila: telefonul isi corecteaza harta pe masura ce omul se plimba */
  private pin: { anchor: XRAnchor; born: { x: number; z: number; yaw: number } | null; place: Place } | 'asked' | 'none' | null = null;
  private calm = 0;
  private last = 0;
  /** cand a venit ultimul cadru, dupa ceasul paginii */
  private seenAt = 0;
  private leaving = 0;
  private missed = 0;
  private searched = 0;
  private tipLeft = 0;
  private readonly facts = { frames: 0, since: 0, rate: 0, light: 0 };

  /** de chemat chiar in apasare: browserul nu deschide camera altfel */
  constructor(private readonly parts: VisitParts) {
    this.ended = new Promise((done) => { this.done = done; });
    void this.run(askForCamera(parts.xr, parts.root));
  }

  /* ------------------------------ viata sesiunii ------------------------------ */
  private async run(asked: Promise<XRSession>): Promise<void> {
    const { parts } = this, drawing = parts.stage(() => this.end({ why: 'failed', error: new Error('webgl') })), furniture = parts.made();
    /* se pregatesc cat omul raspunde telefonului; daca pica, se afla mai jos */
    drawing.catch(nothing);
    furniture.catch(nothing);
    try { this.session = await asked; } catch (error) { this.end({ why: 'refused', error }); }
    const { session } = this;
    if (!session || this.over) {
      /* refuzata, sau placa video s-a oprit cat telefonul inca intreba: camera deschisa dupa aceea se inchide la loc */
      session?.end().catch(nothing);
      drawing.then((s) => s.dispose()).catch(nothing);
      return;
    }
    try {
      session.addEventListener('end', this.onEnd);
      document.addEventListener('visibilitychange', this.onHide);
      if (session.domOverlayState === null) throw new Error('dom-overlay');
      this.set({ phase: 'finding' });
      const stage = await drawing;
      if (this.over) { stage.dispose(); return; }
      this.stage = stage;
      await (parts.newLayers ? stage.enter(session) : onPlainLayer(session, () => stage.enter(session)));
      const space = await session.requestReferenceSpace('viewer');
      this.hits = (await session.requestHitTestSource?.({ space, offsetRay: new XRRay({ x: 0, y: 0, z: 0 }, { x: 0, y: -Math.sin(LOOK_DOWN), z: -Math.cos(LOOK_DOWN), w: 0 }) })) ?? null;
      (session as LightSession).requestLightProbe?.().then((p) => { this.probe = p; }, nothing);
      stage.loop(this.tick);
      const made = await furniture;
      if (!made) throw new Error('model');
      const foot = this.over ? null : await stage.dress(made);
      if (this.over || !foot) return;
      this.foot = foot;
      this.set({ ready: true });
    } catch (error) {
      this.end({ why: 'failed', error });
    }
  }
  private readonly onEnd = () => this.end({ why: 'closed' });
  /* la trecerea in alta aplicatie, Chrome inchide singur sesiunea; daca un browser nu o face, o inchidem noi. Nu doar dupa „pagina
     ascunsa”: un telefon poate spune asta si cat camera e deschisa peste ea */
  private readonly onHide = () => {
    clearTimeout(this.leaving);
    if (document.visibilityState === 'hidden') this.leaving = window.setTimeout(() => { if (performance.now() - this.seenAt > AWAY_MS / 2) this.close(); else this.onHide(); }, AWAY_MS);
  };
  close(): void { this.session?.end().catch(nothing); }
  private end(how: Ended): void {
    if (this.over) return;
    this.over = true;
    clearTimeout(this.leaving);
    document.removeEventListener('visibilitychange', this.onHide);
    this.session?.removeEventListener('end', this.onEnd);
    /* three isi inchide partea lui chiar la evenimentul „end”: desenul se elibereaza abia dupa aceea. Orice ar pati, pagina isi
       primeste ecranul inapoi */
    const free = () => setTimeout(() => {
      try { this.stage?.dispose(); } catch (error) { how.error ??= error; }
      this.stage = null;
      this.done(how);
    }, 0);
    if (this.session && how.why === 'failed') Promise.race([this.session.end(), new Promise((go) => { setTimeout(go, END_MS); })]).then(free, free);
    else free();
  }

  /* ------------------------------ ce afla ecranul ------------------------------ */
  readonly read = (): VisitState => this.state;
  readonly watch = (tell: () => void): (() => void) => { this.watchers.add(tell); return () => { this.watchers.delete(tell); }; };
  private set(next: Partial<VisitState>): void {
    if ((Object.keys(next) as (keyof VisitState)[]).every((k) => this.state[k] === next[k])) return;
    this.state = { ...this.state, ...next };
    for (const tell of [...this.watchers]) tell();
  }
  private say(tip: VisitState['tip']): void { this.tipLeft = TIP_MS; this.set({ tip }); }
  /** un rand tehnic pentru poza de ecran a cui incearca un telefon nou (?ar=1): stratul, cadrele, podeaua, lumina, prinderea */
  report(): string {
    const { baseLayer, layers } = this.session?.renderState ?? {}, { rate, light } = this.facts;
    return [baseLayer ? 'L1' : layers?.length ? 'L2' : 'L0', `${Math.round(rate)}/s`, `F ${this.finder.floor?.toFixed(2) ?? '?'}`, `E ${this.probe ? light.toFixed(2) : '-'}`, `A ${this.pin && typeof this.pin === 'object' ? 1 : 0}`].join('  ');
  }

  /* ------------------------------ butoanele si degetele ------------------------------ */
  put(): void {
    if (!this.state.ready || (this.state.phase !== 'aiming' && this.state.phase !== 'carrying')) return;
    const first = this.state.phase === 'aiming';
    this.finder.hold(true);
    this.set({ phase: 'placed' });
    if (first) this.say('move');
  }
  carry(): void {
    if (this.state.phase !== 'placed') return;
    this.pull = null;
    this.unpin();
    this.finder.hold(false);
    this.set({ phase: 'carrying', tip: null });
  }
  /** cu 15 grade, in sensul acelor de ceas */
  turn(): void { this.turnBy(STEP); }
  private turnBy(angle: number): void {
    if (this.state.phase !== 'placed') return;
    this.unpin();
    this.goal = { ...this.goal, yaw: this.goal.yaw - angle };
  }
  touch(what: 'down' | 'move' | 'up' | 'cancel', { pointerId: id, clientX: x, clientY: y }: Touch): void {
    const { gestures: g } = this;
    for (const gesture of what === 'down' ? g.down({ id, x, y }) : what === 'move' ? g.move({ id, x, y }) : what === 'up' ? g.up(id) : g.cancel()) this.act(gesture);
  }
  private act(gesture: Gesture): void {
    const { phase, tip } = this.state;
    /* cat se alege locul, orice atingere il hotaraste, si una cu degetul alunecat */
    if (phase === 'aiming' || phase === 'carrying') { if (gesture.kind === 'tap' || gesture.kind === 'drop') this.put(); return; }
    if (phase !== 'placed') return;
    if (gesture.kind === 'grab') {
      const under = this.under(gesture.x, gesture.y);
      if (under) { this.unpin(); this.pull = { x: gesture.x, y: gesture.y, dx: this.goal.x - under.x, dz: this.goal.z - under.z, gap: gapOf(this.goal, this.foot, this.person, this.ahead) }; }
    } else if (gesture.kind === 'drag') { if (this.pull) Object.assign(this.pull, { x: gesture.x, y: gesture.y }); }
    else if (gesture.kind === 'drop') { this.pull = null; if (tip === 'move') this.set({ tip: null }); }
    else if (gesture.kind === 'turn') { this.turnBy(gesture.by); if (tip === 'move') this.set({ tip: null }); }
    else if (gesture.kind === 'zoom') this.say('size');
  }
  /* punctul de pe podea de sub un punct al ecranului */
  private under(x: number, y: number): Spot | null {
    const box = this.parts.root.getBoundingClientRect();
    if (!this.eye || !(box.width > 0) || !(box.height > 0)) return null;
    return floorSpot(screenRay(this.eye.pose, this.eye.projection, ((x - box.left) / box.width) * 2 - 1, 1 - ((y - box.top) / box.height) * 2), this.floor);
  }

  /* ------------------------------ fiecare cadru ------------------------------ */
  private readonly tick = (time: number, frame: XRFrame): void => {
    if (this.over || !this.stage) return;
    this.seenAt = performance.now();
    try { this.step(this.stage, time, frame); } catch (error) { this.end({ why: 'failed', error }); }
  };
  private step(stage: VisitStage, time: number, frame: XRFrame): void {
    const dt = Math.min(100, Math.max(0, time - (this.last || time))), space = stage.space(), pose = frame.getViewerPose(space), { phase } = this.state;
    this.last = time;
    this.count(time);
    if (this.state.tip && (this.tipLeft -= dt) <= 0) this.set({ tip: null });
    if (phase === 'finding' && (this.searched += dt) > SLOW_MS) this.set({ slow: true });
    if (!pose) {
      /* fara loc nu se deseneaza nimic: mobila ar sari prin camera */
      if ((this.missed += dt) > LOST_MS && phase !== 'finding') this.set({ lost: true });
      return stage.draw(null);
    }
    this.missed = 0;
    this.set({ lost: false });
    const [view] = pose.views, person = pose.transform.position, m = view.transform.matrix;
    this.eye = { pose: m, projection: view.projectionMatrix };
    this.person = { x: person.x, z: person.z };
    this.ahead = headingOf(m);
    if (view.recommendedViewportScale) view.requestViewportScale(Math.max(view.recommendedViewportScale, SHARPEST));
    if (this.hits) for (const hit of frame.getHitTestResults(this.hits)) {
      const at = hit.getPose(space)?.transform.matrix;
      if (at && at[5] > 0.9) this.finder.see(at[13], person.y);
    }
    const light = this.probe && (frame as LightFrame).getLightEstimate?.(this.probe);
    if (light) this.facts.light = stage.light(light, dt);
    const { floor } = this.finder;
    if (floor === null) return stage.draw(null);
    if (phase === 'finding') this.set({ phase: 'aiming', slow: false });
    this.follow(floor, dt);
    this.fasten(frame, space, dt);
    const now = this.state.phase;
    stage.draw({ at: this.at!, floor: this.floor, lift: this.lift, placing: now === 'aiming' ? 'first' : now === 'carrying' ? 'again' : null });
  }
  /* locul spre care merge mobila si drumul pana la el */
  private follow(floor: number, dt: number): void {
    const { phase } = this.state, { eye, goal, pull, foot, person, ahead } = this;
    if (phase === 'aiming' || phase === 'carrying') {
      const spot = floorSpot(screenRay(eye!.pose, eye!.projection, 0, AIM), floor);
      /* prima data se intoarce spre om; mutata mai tarziu, ramane cum a asezat-o el fata de perete */
      this.goal = keepAhead({ ...spot, yaw: phase === 'aiming' ? facing(ahead) : goal.yaw }, foot, person, ahead);
    } else if (pull) {
      const under = this.under(pull.x, pull.y);
      if (under) this.goal = keepAhead({ x: under.x + pull.dx, z: under.z + pull.dz, yaw: goal.yaw }, foot, person, ahead, pull.gap);
    }
    const lifted = phase === 'placed' ? 0 : 1;
    if (!this.at || this.parts.still) { this.at = this.goal; this.floor = floor; this.lift = lifted; return; }
    const { at } = this, go = ease(dt, pull ? 35 : 80);
    this.at = { x: at.x + (this.goal.x - at.x) * go, z: at.z + (this.goal.z - at.z) * go, yaw: at.yaw + turnBetween(at.yaw, this.goal.yaw) * go };
    this.floor += (floor - this.floor) * go;
    this.lift += (lifted - this.lift) * ease(dt, 90);
  }
  /* mobila asezata se prinde de un punct al camerei adevarate; cand telefonul il muta, se muta si ea */
  private fasten(frame: XRFrame, space: XRReferenceSpace, dt: number): void {
    const { pin, goal } = this;
    if (this.state.phase !== 'placed' || this.pull) return;
    if (pin === null) {
      if ((this.calm += dt) < CALM_MS || !frame.createAnchor) return;
      this.pin = 'asked';
      frame.createAnchor(new XRRigidTransform({ x: goal.x, y: this.floor, z: goal.z }), space).then(
        (anchor) => { if (this.pin === 'asked' && !this.over) this.pin = { anchor, born: null, place: this.goal }; else anchor.delete(); },
        () => { this.pin = 'none'; },
      );
    } else if (typeof pin === 'object') {
      const m = frame.getPose(pin.anchor.anchorSpace, space)?.transform.matrix;
      if (!m) return;
      pin.born ??= { x: m[12], z: m[14], yaw: yawOf(m) };
      this.goal = { x: pin.place.x + m[12] - pin.born.x, z: pin.place.z + m[14] - pin.born.z, yaw: pin.place.yaw + turnBetween(pin.born.yaw, yawOf(m)) };
    }
  }
  private unpin(): void {
    if (this.pin && typeof this.pin === 'object') this.pin.anchor.delete();
    if (this.pin !== 'none') this.pin = null;
    this.calm = 0;
  }
  private count(time: number): void {
    const { facts } = this;
    facts.frames++;
    if (time - facts.since < 1000) return;
    facts.rate = facts.since ? (facts.frames * 1000) / (time - facts.since) : 0;
    facts.frames = 0;
    facts.since = time;
  }
}
