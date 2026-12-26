'use client';

import { OrbitControls } from '@react-three/drei';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type RefObject } from 'react';
import {
  Box3, BufferGeometry, Float32BufferAttribute, LineBasicMaterial, LineSegments, NeutralToneMapping, PCFShadowMap, Plane, PMREMGenerator, Raycaster, Vector2, Vector3,
  type DirectionalLight, type PerspectiveCamera,
} from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { ShowroomContactShadow } from '@/components/configurator/piece3d/showroom-contact-shadow';
import type { StepView } from './assembly-view';
import { M } from './board-geometry';
import { CabinetScene, type HighlightRequest, type SceneLook } from './cabinet-scene';
import { fitView, FOV, framePreset, type CameraPose, type ViewPreset } from './camera';
import { dimensionSegments, dimensionsOf } from './dimensions';
import { DoorMotion } from './door-motion';
import { labelsFor, placeLabels, type LabelBox, type PlacedLabel } from './labels';
import { pickBoard } from './picking';
import type { ViewerModel } from './viewer-model';

/* Productie — scena R3F a unui corp. Randare doar la schimbare (frameloop="demand"): orice miscare cere un cadru.
   Etichetele (numerele pieselor, cotele) sunt elemente HTML asezate dupa fiecare cadru, ca sa fie clare la orice zoom. */

export interface SectionState { axis: 'X' | 'Z'; /** 0…1 din latime / adancime */ at: number }
export interface ViewState { preset: ViewPreset; /** creste la fiecare apasare */ nonce: number }
export interface HoverInfo { partId: string; x: number; y: number }
export interface ViewerStats { triangles: number; calls: number; frames: number; geometries: number; textures: number; programs: number; renderer: string }
export interface ViewerApi {
  snapshot: () => Promise<Blob | null>;
  stats: () => ViewerStats;
  /** n cadre cu camera rotita, asteptand placa video la final: timpul mediu pe cadru */
  bench: (n: number) => { msPerFrame: number; calls: number; triangles: number };
  /** locul de pe ecran al unei piese (verificari in browser) */
  pointOf: (partId: string) => [number, number] | null;
}

export interface ViewerCanvasProps {
  viewer: ViewerModel;
  look: SceneLook;
  /** 0…1 */
  explode: number;
  /** deschiderea ceruta a fiecarei miscari, 0…1 */
  open: readonly number[];
  highlight: HighlightRequest | null;
  section: SectionState | null;
  /** montajul pas cu pas: cat e pornit, `explode`, `open` si `section` vin la zero */
  steps?: { views: readonly StepView[]; index: number } | null;
  view: ViewState;
  showNumbers: boolean;
  showDimensions: boolean;
  reducedMotion: boolean;
  labels: RefObject<HTMLDivElement | null>;
  formatMm: (value: number) => string;
  onSelect: (partId: string | null) => void;
  onToggleMotion: (motion: number) => void;
  onHover: (info: HoverInfo | null) => void;
  onReady?: (api: ViewerApi) => void;
  /** contextul grafic: false = luat de browser, true = dat inapoi (gol) */
  onContext?: (alive: boolean) => void;
}

type Controls = { target: Vector3; update: () => void; minDistance: number; maxDistance: number; addEventListener: (type: string, f: () => void) => void; removeEventListener: (type: string, f: () => void) => void };
const OPEN_MS = 620;
const STEP_MS = 520;
const CLICK_PX = 5;
const DOUBLE_MS = 340;
const DISPOSE_MS = 400;
/* harta mica, cu un pixel intre probe: umbra moale, fara dungi */
const SHADOW_PX = 160;

/* reflexiile de studio, generate local (fara fisiere descarcate) */
function StudioEnvironment({ intensity }: { intensity: number }) {
  const gl = useThree((s) => s.gl), scene = useThree((s) => s.scene), invalidate = useThree((s) => s.invalidate);
  useEffect(() => {
    const generator = new PMREMGenerator(gl), room = new RoomEnvironment(), target = generator.fromScene(room, 0.03);
    scene.environment = target.texture;
    room.dispose();
    generator.dispose();
    invalidate();
    return () => { scene.environment = null; target.dispose(); };
  }, [gl, scene, invalidate]);
  useEffect(() => { scene.environmentIntensity = intensity; invalidate(); }, [scene, intensity, invalidate]);
  return null;
}

/* luminile, asezate dupa marimea corpului: cea principala face umbra, doua lampi apropiate dau trecerea lina de pe fetele mari */
function StudioLights({ box, xray }: { box: Box3; xray: boolean }) {
  const key = useRef<DirectionalLight>(null);
  const invalidate = useThree((s) => s.invalidate), gl = useThree((s) => s.gl);
  const [cx, cy, cz, r] = useMemo(() => { const c = box.getCenter(new Vector3()); return [c.x, c.y, c.z, box.getSize(new Vector3()).length() / 2 + 0.05]; }, [box]);
  useLayoutEffect(() => {
    const l = key.current;
    if (!l) return;
    l.position.set(cx - r * 0.95, cy + r * 1.9, cz + r * 2.2);
    l.target.position.set(cx, cy, cz);
    l.target.updateMatrixWorld();
    const c = l.shadow.camera;
    c.left = -r; c.right = r; c.top = r; c.bottom = -r; c.near = 0.05; c.far = r * 6;
    c.updateProjectionMatrix();
    gl.shadowMap.needsUpdate = true;
    invalidate();
  }, [cx, cy, cz, r, gl, invalidate, xray]);
  /* intensitatea creste cu patratul distantei: aceeasi lumina la orice marime de corp */
  const lamp = (x: number, y: number, z: number, light: number) => ({ position: [cx + x * r, cy + y * r, cz + z * r] as const, intensity: light * (x * x + y * y + z * z) * r * r });
  return (
    <>
      <hemisphereLight args={['#ffffff', '#dcd2c4', xray ? 1.5 : 0.62]} />
      <directionalLight ref={key} intensity={xray ? 0.9 : 1.05} color="#fffcf7" castShadow={!xray} shadow-mapSize={[1024, 1024]} shadow-bias={-0.0006} shadow-normalBias={0.012} shadow-radius={5} />
      {!xray && <pointLight {...lamp(-1.5, 1.1, 1.9, 1.15)} color="#fffbf4" />}
      {!xray && <pointLight {...lamp(2.3, 0.9, 0.7, 1.05)} color="#fafaff" />}
      {!xray && <pointLight {...lamp(-1.3, 1.1, -2.1, 1.7)} color="#fffbf4" />}
    </>
  );
}

interface SceneProps extends ViewerCanvasProps { scene: CabinetScene }

/* rotirea se masoara fata de inaltimea scenei: pe telefon, unde scena e scunda, acelasi gest ar roti de doua ori mai mult */
function Orbit({ reducedMotion }: { reducedMotion: boolean }) {
  const height = useThree((s) => s.size.height);
  return <OrbitControls makeDefault enableDamping={!reducedMotion} dampingFactor={0.14} screenSpacePanning zoomSpeed={0.9} rotateSpeed={Math.min(1, Math.max(0.45, height / 720))} />;
}

/* camera: incadrarea la schimbarea corpului sau la o presetare. Cat timp omul nu a miscat-o, urmareste corpul (usi deschise,
   alta forma de ecran); dupa ce a miscat-o ramane unde a lasat-o, si la recalcularea modelului */
function CameraRig({ scene, viewer, view, explode, open, views, reducedMotion }: Pick<SceneProps, 'scene' | 'viewer' | 'view' | 'explode' | 'open' | 'reducedMotion'> & { views: readonly StepView[] | null }) {
  const camera = useThree((s) => s.camera) as PerspectiveCamera;
  const controls = useThree((s) => s.controls) as unknown as Controls | null;
  const size = useThree((s) => s.size), invalidate = useThree((s) => s.invalidate);
  const framed = useRef<{ cabinet: string; nonce: number; explode: number; open: string; aspect: number; corners: Vector3[] } | null>(null);
  const move = useRef<{ from: [Vector3, Vector3]; to: [Vector3, Vector3]; start: number; ms: number } | null>(null);
  const touched = useRef(false);
  /* la montaj incadrarea e una singura, pentru toti pasii: camera sta pe loc cat se pun placile */
  const aspect = size.width / Math.max(size.height, 1), id = viewer.cabinet.id, openKey = open.join(), spread = views ? -1 : explode;

  useEffect(() => {
    if (!controls) return;
    /* o simpla apasare nu inseamna ca omul a mutat camera: conteaza doar miscarea ei dintre „start” si „end” */
    let from: Vector3 | null = null, look: Vector3 | null = null;
    const onStart = () => { from = camera.position.clone(); look = controls.target.clone(); };
    const onChange = () => {
      if (!from || !look || (camera.position.distanceTo(from) < 1e-3 && controls.target.distanceTo(look) < 1e-3)) return;
      touched.current = true;
      move.current = null;
    };
    const onEnd = () => { from = null; };
    controls.addEventListener('start', onStart);
    controls.addEventListener('change', onChange);
    controls.addEventListener('end', onEnd);
    return () => { controls.removeEventListener('start', onStart); controls.removeEventListener('change', onChange); controls.removeEventListener('end', onEnd); };
  }, [camera, controls]);

  useEffect(() => {
    if (!controls || size.width <= 0) return;
    const was = framed.current, corners = views ? scene.cornersOfSteps(views, open) : scene.cornersAt(explode, open), asked = !was || was.cabinet !== id || was.nonce !== view.nonce;
    framed.current = { cabinet: id, nonce: view.nonce, explode: spread, open: openKey, aspect, corners };
    const go = (pose: CameraPose, animate: boolean) => {
      const far = pose.position.distanceTo(pose.target);
      controls.minDistance = Math.min(0.12, far * 0.1);
      controls.maxDistance = Math.max(controls.maxDistance === Infinity ? 0 : controls.maxDistance, far * 5 + 4);
      camera.near = 0.02;
      camera.far = Math.max(camera.far, far * 8 + 12);
      camera.updateProjectionMatrix();
      if (animate && !reducedMotion) move.current = { from: [camera.position.clone(), controls.target.clone()], to: [pose.position, pose.target], start: performance.now(), ms: 560 };
      else {
        move.current = null;
        camera.position.copy(pose.position);
        controls.target.copy(pose.target);
        controls.update();
      }
      invalidate();
    };
    if (asked) {
      touched.current = false;
      go(framePreset(view.preset === 'inside' ? scene.carcassCorners : corners, view.preset, aspect, scene.openSide), !!was && was.cabinet === id);
      return;
    }
    const target = move.current?.to[1] ?? controls.target, direction = (move.current?.to[0] ?? camera.position).clone().sub(target);
    if (direction.lengthSq() < 1e-8) return;
    if (was.explode !== spread) {
      /* corpul creste la desfacere: camera se departeaza in aceeasi proportie, deci incadrarea aleasa de om ramane */
      const now = fitView(corners, direction, aspect), old = fitView(was.corners, direction, aspect);
      const ratio = now.position.distanceTo(now.target) / old.position.distanceTo(old.target), at = target.clone().add(now.target).sub(old.target);
      go({ target: at, position: at.clone().add(direction.multiplyScalar(ratio)) }, false);
    } else if (!touched.current && view.preset !== 'inside' && (was.open !== openKey || was.aspect !== aspect)) {
      go(fitView(corners, direction, aspect), was.open !== openKey);
    }
  }, [camera, controls, invalidate, scene, id, view.nonce, view.preset, aspect, size.width, reducedMotion, explode, open, openKey, views, spread]);

  useFrame(() => {
    const m = move.current;
    if (!m || !controls) return;
    const x = Math.min(1, (performance.now() - m.start) / m.ms), t = x * x * (3 - 2 * x);
    /* pe arc, nu prin corp: directia si distanta se amesteca separat */
    const target = m.from[1].clone().lerp(m.to[1], t), a = m.from[0].clone().sub(m.from[1]), b = m.to[0].clone().sub(m.to[1]);
    const la = a.length(), lb = b.length(), ya = Math.atan2(a.x, a.z), yb = Math.atan2(b.x, b.z), pa = Math.asin(a.y / la), pb = Math.asin(b.y / lb);
    const yaw = ya + Math.atan2(Math.sin(yb - ya), Math.cos(yb - ya)) * t, pitch = pa + (pb - pa) * t, l = la + (lb - la) * t;
    controls.target.copy(target);
    camera.position.set(target.x + Math.sin(yaw) * Math.cos(pitch) * l, target.y + Math.sin(pitch) * l, target.z + Math.cos(yaw) * Math.cos(pitch) * l);
    controls.update();
    if (x >= 1) move.current = null;
    invalidate();
  }, -2);
  return null;
}

/* apasari: o apasare alege, doua deschid; mouse-ul arata piesa de sub cursor */
function Pointer({ scene, viewer, look, onSelect, onToggleMotion, onHover }: Pick<SceneProps, 'scene' | 'viewer' | 'look' | 'onSelect' | 'onToggleMotion' | 'onHover'>) {
  const gl = useThree((s) => s.gl), camera = useThree((s) => s.camera);
  const live = useRef({ look, onSelect, onToggleMotion, onHover });
  live.current = { look, onSelect, onToggleMotion, onHover };
  useEffect(() => {
    const dom = gl.domElement, caster = new Raycaster();
    const at = (e: PointerEvent) => {
      const r = dom.getBoundingClientRect();
      caster.setFromCamera(new Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1), camera);
      const { look: l } = live.current, solo = l.isolate ? l.selectedPartId : null;
      return (solo ? pickBoard(caster.ray, scene.visibleTargets, scene.section, (b) => b.part.id === solo) : null) ?? pickBoard(caster.ray, scene.visibleTargets, scene.section);
    };
    let down: { x: number; y: number; id: number } | null = null, before: { t: number; motion: number } | null = null, frame = 0;
    const active = new Set<number>();
    const onDown = (e: PointerEvent) => { active.add(e.pointerId); down = active.size === 1 && e.button === 0 ? { x: e.clientX, y: e.clientY, id: e.pointerId } : null; live.current.onHover(null); };
    const onUp = (e: PointerEvent) => {
      active.delete(e.pointerId);
      const d = down;
      down = null;
      if (!d || d.id !== e.pointerId || e.type !== 'pointerup' || Math.hypot(e.clientX - d.x, e.clientY - d.y) > CLICK_PX) { before = null; return; }
      const hit = at(e), motion = hit?.board.motion ?? -1;
      if (before && e.timeStamp - before.t < DOUBLE_MS && motion >= 0 && motion === before.motion) { before = null; live.current.onToggleMotion(motion); return; }
      before = { t: e.timeStamp, motion };
      live.current.onSelect(hit?.board.part.id ?? null);
    };
    const onMove = (e: PointerEvent) => {
      if (e.pointerType !== 'mouse' || e.buttons) return;
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const hit = at(e), r = dom.getBoundingClientRect();
        dom.style.cursor = hit ? 'pointer' : 'grab';
        live.current.onHover(hit ? { partId: hit.board.part.id, x: e.clientX - r.left, y: e.clientY - r.top } : null);
      });
    };
    const onLeave = () => { cancelAnimationFrame(frame); live.current.onHover(null); };
    dom.addEventListener('pointerdown', onDown);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
    dom.addEventListener('pointermove', onMove);
    dom.addEventListener('pointerleave', onLeave);
    return () => {
      cancelAnimationFrame(frame);
      dom.removeEventListener('pointerdown', onDown);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
      dom.removeEventListener('pointermove', onMove);
      dom.removeEventListener('pointerleave', onLeave);
    };
  }, [gl, camera, scene, viewer]);
  return null;
}

/* corpul: infatisarea, desfacerea, deschiderea animata, sectiunea, gaurile evidentiate si montajul pas cu pas */
function Cabinet({ scene, viewer, look, explode, open, highlight, section, step, reducedMotion }: Pick<SceneProps, 'scene' | 'viewer' | 'look' | 'explode' | 'open' | 'highlight' | 'section' | 'reducedMotion'> & { step: StepView | null }) {
  const invalidate = useThree((s) => s.invalidate), gl = useThree((s) => s.gl);
  /* umbra nu tine de camera: harta ei se reface doar cand se schimba ceva in scena. three incarca locurile feroneriei o data pe
     numar de cadru, iar harta de umbre il foloseste deja pe al cadrului urmator: fara numar nou, umbra de pe podea (desenata
     prima) ar ramane la locurile vechi */
  const redraw = useCallback(() => { gl.shadowMap.autoUpdate = false; gl.shadowMap.needsUpdate = true; gl.info.render.frame += 1; invalidate(); }, [gl, invalidate]);
  const [doors] = useState(() => new DoorMotion());
  const pulse = useRef(0), coming = useRef<number | null>(null);
  const plane = useMemo(() => new Plane(), []);

  /* corpul vechi se elibereaza dupa ce se deseneaza cel nou: programele placii video, aceleasi, nu se mai compileaza o data */
  useEffect(() => () => { window.setTimeout(() => scene.dispose(), DISPOSE_MS); }, [scene]);
  useLayoutEffect(() => { scene.setLook(look); redraw(); }, [scene, look, redraw]);
  useLayoutEffect(() => {
    const now = performance.now();
    doors.aim(viewer.cabinet.id, open, now, reducedMotion ? 0 : OPEN_MS);
    scene.setPose(explode, doors.at(now));
    redraw();
  }, [scene, viewer, explode, open, reducedMotion, redraw, doors]);
  useLayoutEffect(() => {
    gl.localClippingEnabled = !!section;
    if (!section) scene.setSection(null);
    else {
      const { W, D } = viewer.cabinet, outer = viewer.bounds;
      const lo = (section.axis === 'X' ? Math.min(-W / 2, outer.min[0]) : Math.min(-D / 2, outer.min[2])) * M, hi = (section.axis === 'X' ? Math.max(W / 2, outer.max[0]) : Math.max(D / 2, outer.max[2])) * M;
      const cut = lo + (hi - lo) * section.at;
      /* ramane partea din stanga, respectiv din spate: privirea intra din dreapta sau din fata. Corpul de colt se vede din
         stanga: la el, sectiunea pe latime lasa partea din dreapta, altfel ar arata doar exteriorul lateralei din stanga */
      if (section.axis === 'X' && scene.openSide < 0) plane.set(new Vector3(1, 0, 0), -cut);
      else plane.set(section.axis === 'X' ? new Vector3(-1, 0, 0) : new Vector3(0, 0, -1), cut);
      scene.setSection(plane);
    }
    redraw();
  }, [scene, viewer, section, plane, gl, redraw]);
  /* placile pasului vin la locul lor; fara miscare cand omul a cerut asa */
  useLayoutEffect(() => {
    const animate = !!step && !reducedMotion;
    coming.current = animate ? performance.now() : null;
    scene.setSteps(step, animate ? 0 : 1);
    redraw();
  }, [scene, step, reducedMotion, redraw]);
  useLayoutEffect(() => {
    scene.setHighlight(highlight);
    pulse.current = performance.now();
    scene.setPulse(0);
    invalidate();
  }, [scene, highlight, invalidate]);

  useFrame(() => {
    const now = performance.now(), at = doors.next(now);
    if (at) { scene.setPose(explode, at); redraw(); }
    if (coming.current !== null) {
      const t = Math.min(1, (now - coming.current) / STEP_MS);
      scene.setSteps(step, 1 - (1 - t) ** 3);
      if (t >= 1) coming.current = null;
      redraw();
    }
    if (scene.hasHighlight && !reducedMotion) {
      const t = (now - pulse.current) / 900;
      /* bate de patru ori, apoi ramane aprinsa: fara cadre cerute la nesfarsit */
      scene.setPulse(t < 4 ? t : 0);
      if (t < 4) invalidate();
    }
  }, -1);
  return <primitive object={scene.root} dispose={null} />;
}

/* liniile de cota */
function DimensionLines({ viewer, visible }: { viewer: ViewerModel; visible: boolean }) {
  const invalidate = useThree((s) => s.invalidate);
  const groups = useMemo(() => {
    const all = dimensionsOf(viewer);
    return (['OUTER', 'INNER'] as const).map((kind) => {
      const geometry = new BufferGeometry().setAttribute('position', new Float32BufferAttribute(all.filter((d) => d.kind === kind).flatMap((d) => dimensionSegments(d)), 3));
      const material = new LineBasicMaterial({ color: kind === 'OUTER' ? '#4a3b2f' : '#2360c4', depthTest: false, transparent: true, opacity: kind === 'OUTER' ? 0.9 : 0.75 });
      const lines = new LineSegments(geometry, material);
      lines.renderOrder = 8;
      return lines;
    });
  }, [viewer]);
  useEffect(() => () => groups.forEach((l) => { l.geometry.dispose(); (l.material as LineBasicMaterial).dispose(); }), [groups]);
  useEffect(() => { invalidate(); }, [visible, groups, invalidate]);
  return <group visible={visible}>{groups.map((l, i) => <primitive key={i} object={l} dispose={null} />)}</group>;
}

/* numerele pieselor si cotele, ca elemente HTML asezate dupa fiecare cadru (clare la orice zoom); cele care s-ar acoperi se ascund */
const LABEL_CLASS = { OUTER: 'cv-dim', INNER: 'cv-dim cv-dim-inner', PART: 'cv-part' } as const;
function Labels({ scene, viewer, layer, numbers, dimensions, formatMm, place }: { scene: CabinetScene; viewer: ViewerModel; layer: RefObject<HTMLDivElement | null>; numbers: boolean; dimensions: boolean; formatMm: (v: number) => string; place: RefObject<() => PlacedLabel[]> }) {
  const camera = useThree((s) => s.camera), size = useThree((s) => s.size), invalidate = useThree((s) => s.invalidate);
  const nodes = useRef<(LabelBox & { el: HTMLSpanElement })[]>([]);
  useEffect(() => {
    const host = layer.current;
    if (!host) return;
    nodes.current = labelsFor(viewer, (i) => scene.matrixOf(i), { numbers, dimensions, formatMm }).map((label) => {
      const el = document.createElement('span');
      el.className = LABEL_CLASS[label.kind];
      el.textContent = label.text;
      host.appendChild(el);
      return { el, label, w: el.offsetWidth, h: el.offsetHeight, spot: 0 };
    });
    invalidate();
    return () => { nodes.current.forEach((n) => n.el.remove()); nodes.current = []; };
  }, [scene, viewer, layer, numbers, dimensions, formatMm, invalidate]);

  /* si poza PNG le cere asezate pe loc, fara sa astepte cadrul urmator */
  const layout = (): PlacedLabel[] => {
    const at = placeLabels(nodes.current, camera, size, scene.visibleTargets, scene.section);
    nodes.current.forEach(({ el, w, h }, i) => {
      const p = at[i];
      el.style.opacity = p ? '1' : '0';
      if (p) el.style.transform = `translate(${(p.x - w / 2).toFixed(1)}px, ${(p.y - h / 2).toFixed(1)}px)`;
    });
    return at.filter((p) => p !== null);
  };
  useEffect(() => { place.current = layout; });
  useFrame(() => { if (nodes.current.length) layout(); });
  return null;
}

/* poza PNG (fond alb, cu etichetele aprinse) si masuratorile */
function Bridge({ scene, viewer, place, onReady }: { scene: CabinetScene; viewer: ViewerModel; place: RefObject<() => PlacedLabel[]>; onReady?: (api: ViewerApi) => void }) {
  const gl = useThree((s) => s.gl), root = useThree((s) => s.scene), camera = useThree((s) => s.camera), size = useThree((s) => s.size), invalidate = useThree((s) => s.invalidate);
  useEffect(() => {
    if (!onReady) return;
    onReady({
      snapshot: async () => {
        const ratio = gl.getPixelRatio(), scale = Math.min(3, Math.max(2, 2000 / Math.max(size.width, 1)));
        const canvas = document.createElement('canvas');
        try {
          gl.setPixelRatio(scale);
          gl.render(root, camera);
          canvas.width = gl.domElement.width;
          canvas.height = gl.domElement.height;
          const c = canvas.getContext('2d');
          if (!c) return null;
          c.fillStyle = '#ffffff';
          c.fillRect(0, 0, canvas.width, canvas.height);
          c.drawImage(gl.domElement, 0, 0);
          drawLabels(c, place.current(), canvas.width / size.width);
        } finally {
          gl.setPixelRatio(ratio);
          invalidate();
        }
        return new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
      },
      stats: () => {
        const ctx = gl.getContext(), ext = ctx.getExtension('WEBGL_debug_renderer_info');
        return { triangles: scene.triangles, calls: gl.info.render.calls, frames: gl.info.render.frame, geometries: gl.info.memory.geometries, textures: gl.info.memory.textures, programs: gl.info.programs?.length ?? 0, renderer: String(ext ? ctx.getParameter(ext.UNMASKED_RENDERER_WEBGL) : ctx.getParameter(ctx.RENDERER)) };
      },
      bench: (n) => {
        const ctx = gl.getContext(), px = new Uint8Array(4), read = () => ctx.readPixels(0, 0, 1, 1, ctx.RGBA, ctx.UNSIGNED_BYTE, px), from = camera.position.clone(), turn = camera.quaternion.clone();
        gl.render(root, camera);
        read();
        const t0 = performance.now();
        for (let i = 0; i < n; i++) { camera.rotateY(0.0005); camera.updateMatrixWorld(); gl.render(root, camera); }
        read();
        const ms = (performance.now() - t0) / n;
        camera.position.copy(from);
        camera.quaternion.copy(turn);
        invalidate();
        return { msPerFrame: Math.round(ms * 100) / 100, calls: gl.info.render.calls, triangles: gl.info.render.triangles };
      },
      pointOf: (partId) => {
        const b = viewer.boards.find((x) => x.part.id === partId);
        if (!b) return null;
        const r = gl.domElement.getBoundingClientRect(), v = new Vector3((b.part.length / 2) * M, (b.part.width / 2) * M, (b.part.thickness / 2) * M).applyMatrix4(scene.matrixOf(b.index)).project(camera);
        return [r.left + ((v.x + 1) / 2) * r.width, r.top + ((1 - v.y) / 2) * r.height];
      },
    });
  }, [gl, root, camera, size, scene, viewer, invalidate, onReady, place]);
  return null;
}
function drawLabels(c: CanvasRenderingContext2D, labels: readonly PlacedLabel[], k: number): void {
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  for (const l of labels) {
    const [x, y, w, h] = [l.x * k, l.y * k, l.w * k, l.h * k];
    c.beginPath();
    c.roundRect(x - w / 2, y - h / 2, w, h, l.kind === 'PART' ? h / 2 : 4 * k);
    c.fillStyle = l.kind === 'PART' ? '#5c3b22' : '#ffffff';
    c.fill();
    c.font = `600 ${11 * k}px sans-serif`;
    c.fillStyle = l.kind === 'PART' ? '#ffffff' : l.kind === 'INNER' ? '#2360c4' : '#3a2f26';
    c.fillText(l.text, x, y + 0.5 * k);
  }
}

function ContextWatch({ onContext }: Pick<ViewerCanvasProps, 'onContext'>) {
  const gl = useThree((s) => s.gl);
  useEffect(() => {
    const el = gl.domElement, lost = () => onContext?.(false), back = () => onContext?.(true);
    el.addEventListener('webglcontextlost', lost);
    el.addEventListener('webglcontextrestored', back);
    return () => { el.removeEventListener('webglcontextlost', lost); el.removeEventListener('webglcontextrestored', back); };
  }, [gl, onContext]);
  return null;
}

export default function ViewerCanvas(props: ViewerCanvasProps) {
  const { viewer, look, explode, open, highlight, section, steps = null, view, showNumbers, showDimensions, reducedMotion, labels, formatMm, onSelect, onToggleMotion, onHover, onReady, onContext } = props;
  const scene = useMemo(() => new CabinetScene(viewer), [viewer]);
  const place = useRef<() => PlacedLabel[]>(() => []);
  /* cutia corpului desfacut complet: umbra si lumina nu sar in timpul glisarii */
  const [closed, wide] = useMemo(() => {
    const b = viewer.bounds, box = new Box3(new Vector3(...b.min).multiplyScalar(M), new Vector3(...b.max).multiplyScalar(M));
    const s = box.getSize(new Vector3()), grow = new Vector3(0.45, 0.42, Math.max(0.5, (viewer.cabinet.D * M) * 1.5));
    return [box, new Box3(box.min.clone().sub(new Vector3(grow.x, 0, 0.4)), box.max.clone().add(grow)).expandByScalar(s.length() * 0.02)];
  }, [viewer]);
  const step = steps ? steps.views[steps.index] : null, spread = !!step || explode > 0.02 || open.some((x) => x > 0), box = spread ? wide : closed, xray = look.mode === 'MACHINING';
  const ground = Math.max(...wide.getSize(new Vector3()).toArray()) * 1.9;
  const shared = { scene, viewer };
  return (
    <Canvas
      shadows={{ type: PCFShadowMap }}
      dpr={[1, 2]}
      frameloop="demand"
      camera={{ fov: FOV, near: 0.02, far: 40, position: [1.6, 1.4, 2.6] }}
      gl={{ antialias: true, alpha: true, preserveDrawingBuffer: false, toneMapping: NeutralToneMapping, toneMappingExposure: 0.88 }}
      style={{ touchAction: 'none' }}
      data-testid="production3d-canvas"
    >
      <StudioEnvironment intensity={xray ? 0.7 : 0.42} />
      <StudioLights box={box} xray={xray} />
      <Cabinet {...shared} look={look} explode={explode} open={open} highlight={highlight} section={section} step={step} reducedMotion={reducedMotion} />
      <DimensionLines viewer={viewer} visible={showDimensions && explode < 0.02} />
      <ShowroomContactShadow dirtyKey={`${viewer.cabinet.id}|${explode}|${open.join()}|${look.mode}|${look.isolate}|${look.selectedPartId}|${section ? `${section.axis}${section.at}` : ''}|${steps ? steps.index : ''}`} animationKey={`${open.join()}|${steps ? steps.index : ''}`} animationWindowMs={OPEN_MS + 200}
        scale={ground} far={0.9} y={-0.002} opacity={section ? 0.3 : xray ? 0.3 : 0.62} blur={256 / SHADOW_PX} resolution={SHADOW_PX} color="#43382c" />
      <Orbit reducedMotion={reducedMotion} />
      <CameraRig {...shared} view={view} explode={explode} open={open} views={steps?.views ?? null} reducedMotion={reducedMotion} />
      <Pointer {...shared} look={look} onSelect={onSelect} onToggleMotion={onToggleMotion} onHover={onHover} />
      <Labels {...shared} layer={labels} numbers={showNumbers} dimensions={showDimensions && explode < 0.02} formatMm={formatMm} place={place} />
      <Bridge {...shared} place={place} onReady={onReady} />
      <ContextWatch onContext={onContext} />
    </Canvas>
  );
}
