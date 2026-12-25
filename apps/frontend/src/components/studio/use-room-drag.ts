import { useThree, type ThreeEvent } from '@react-three/fiber';
import { useEffect, useRef } from 'react';
import { Vector3, type Camera } from 'three';
import {
  studioPlacementReason,
  studioRoomPosition,
  studioSceneFootprints,
  type StudioFootprint,
  type StudioOpening,
  type StudioPiece,
  type StudioPlacement,
  type StudioRoom,
  type StudioRotation,
  type StudioWall,
} from '@marketplace/shared';
import { holdStudioWrites } from '@/stores/studio-persistence';
import { useStudioStore, wallLength } from '@/stores/studio-store';
import { dragPlaneAt, passedDragThreshold, pointOnDragPlane, toLocal, type DragPlane, type PointerRay } from './drag-plane';
import { ghostTarget, resolveDrag, wallBehind, type Spot } from './placement-magnet';
import { setDragPreview, useStudioDrag } from './studio-drag';
import { useStudioView } from './studio-view';

// Gesturile din camera 3D: mutarea unei piese, a unui gol si asezarea din biblioteca.
// Totul asculta pe fereastra (DOM), cu raza construita din camera: nu depinde de raycastul R3F si se termina oriunde cade degetul.

interface PressBase {
  pointerId: number;
  // punctul apasarii; sub 6 px e o apasare, nu o tragere
  startX: number;
  startY: number;
  lastX: number;
  lastY: number;
  started: boolean;
  // ce era selectat inainte de apasare (al doilea deget o anuleaza)
  selectedBefore: { piece: string | null; opening: string | null };
}
interface PiecePress extends PressBase {
  type: 'piece';
  placementId: string;
  piece: StudioPiece;
  plane: DragPlane;
  grab: { x: number; z: number };
  spot: Spot;
  wall: StudioWall | null;
  obstacles: StudioFootprint[];
}
interface OpeningPress extends PressBase {
  type: 'opening';
  id: string;
  wall: StudioWall;
  // cat de departe de fata peretelui e punctul apucat (tocul iese putin in camera)
  fromWall: number;
  delta: number;
  offset: number;
  release: () => void;
}
type Press = PiecePress | OpeningPress;

// doua apasari scurte pe aceeasi piesa (mouse sau deget) = deschide / inchide usile ei
const DOUBLE_TAP_MS = 380;
const DOUBLE_TAP_PX = 24;

const WALLS: readonly StudioWall[] = ['N', 'S', 'E', 'W'];
const alongAxis = (wall: StudioWall) => (wall === 'N' || wall === 'S' ? 'x' : 'z');

// raza din camera prin pozitia cursorului (independenta de raycastul R3F)
export function pointerRay(camera: Camera, el: HTMLCanvasElement, clientX: number, clientY: number): PointerRay {
  const rect = el.getBoundingClientRect();
  const ndcX = ((clientX - rect.left) / rect.width) * 2 - 1;
  const ndcY = -((clientY - rect.top) / rect.height) * 2 + 1;
  const origin = new Vector3();
  camera.getWorldPosition(origin);
  const direction = new Vector3(ndcX, ndcY, 0.5).unproject(camera).sub(origin).normalize();
  return { origin, direction };
}

export interface WallHit { wall: StudioWall; offset: number; t: number; x: number; z: number }

// Peretele lovit de raza (fata interioara); peretii ascunsi de sectiune nu sunt tinte.
export function wallUnderRay(ray: PointerRay, room: StudioRoom, cutaway: boolean): WallHit | null {
  const { origin: o, direction: d } = ray;
  let best: WallHit | null = null;
  for (const wall of WALLS) {
    const horizontal = alongAxis(wall) === 'x';
    const plane = (wall === 'N' || wall === 'W' ? -1 : 1) * ((horizontal ? room.depthM : room.widthM) / 2);
    const from = horizontal ? o.z : o.x;
    // camera e dincolo de perete = peretele e taiat
    if (cutaway && (wall === 'N' || wall === 'W' ? from < plane : from > plane)) continue;
    const denom = horizontal ? d.z : d.x;
    if (Math.abs(denom) < 1e-6) continue;
    const t = (plane - from) / denom;
    if (t <= 0) continue;
    const y = o.y + t * d.y;
    if (y < -0.3 || y > room.wallHeightM + 0.4) continue;
    const offset = horizontal ? o.x + t * d.x : o.z + t * d.z;
    if (Math.abs(offset) > wallLength(room, wall) / 2 + 0.3) continue;
    if (!best || t < best.t) best = { wall, offset, t, x: horizontal ? offset : plane, z: horizontal ? plane : offset };
  }
  return best;
}

// Locul aratat de cursor: podeaua sau peretele, ce e mai aproape de privitor.
export function roomPointUnderRay(ray: PointerRay, room: StudioRoom, cutaway: boolean): { x: number; z: number } | null {
  const wall = wallUnderRay(ray, room, cutaway);
  const floorT = ray.direction.y < -1e-6 ? -ray.origin.y / ray.direction.y : Infinity;
  if (wall && wall.t < floorT) return { x: wall.x, z: wall.z };
  if (!Number.isFinite(floorT)) return null;
  return { x: ray.origin.x + floorT * ray.direction.x, z: ray.origin.z + floorT * ray.direction.z };
}

// Unde taie raza planul vertical paralel cu peretele, la `fromWall` metri de fata lui interioara.
export function alongWallUnderRay({ origin: o, direction: d }: PointerRay, room: StudioRoom, wall: StudioWall, fromWall: number): number | null {
  const horizontal = alongAxis(wall) === 'x';
  const plane = (wall === 'N' || wall === 'W' ? -1 : 1) * ((horizontal ? room.depthM : room.widthM) / 2 - fromWall);
  const denom = horizontal ? d.z : d.x;
  const t = Math.abs(denom) < 1e-6 ? -1 : (plane - (horizontal ? o.z : o.x)) / denom;
  if (t <= 0) return null;
  return horizontal ? o.x + t * d.x : o.z + t * d.z;
}

// piesa trasa din biblioteca asculta doar de degetul care o duce
const otherFinger = (ev: PointerEvent) => { const by = useStudioStore.getState().dropPayload?.pointerId; return by !== undefined && by !== ev.pointerId; };

const activeSceneOf = (s: ReturnType<typeof useStudioStore.getState>) => s.scenes.find((sc) => sc.id === s.activeSceneId) ?? s.scenes[0];

export function useRoomDrag({ cutaway, onDraggingChange }: { cutaway: boolean; onDraggingChange: (dragging: boolean) => void }) {
  const camera = useThree((s) => s.camera);
  const gl = useThree((s) => s.gl);
  const invalidate = useThree((s) => s.invalidate);
  const getThree = useThree((s) => s.get);
  const press = useRef<Press | null>(null);
  const lastTap = useRef<{ id: string; at: number; x: number; y: number } | null>(null);
  // degetele aflate acum pe camera: al doilea inseamna zoom, nu mutare
  const fingers = useRef(new Set<number>());
  const handover = useRef(false);
  // golul tras acum (pentru cote)
  const openingId = useStudioDrag((s) => s.openingId);
  const setOpeningId = (id: string | null) => useStudioDrag.setState({ openingId: id });
  const live = useRef({ cutaway, onDraggingChange });
  live.current = { cutaway, onDraggingChange };

  // Orbita sta pe loc de la apasare, nu de la prag: altfel primii pixeli ar roti camera.
  const holdOrbit = (held: boolean) => {
    const controls = getThree().controls as unknown as { enabled: boolean } | null;
    if (controls) controls.enabled = !held;
    useStudioDrag.setState({ held });
    live.current.onDraggingChange(held);
  };

  useEffect(() => {
    const canvas = gl.domElement;
    const rayAt = (x: number, y: number) => pointerRay(camera, canvas, x, y);
    // Atingerea unei piese deschide panoul ei, poate chiar sub deget: apasarea simulata de browser
    // dupa `touchend` ar cadea pe un buton din panou (de exemplu „Scoate”).
    let swallowTap = false;
    const onTouchEnd = (ev: TouchEvent) => {
      if (swallowTap && ev.cancelable) ev.preventDefault();
      swallowTap = false;
    };

    const movePiece = (p: PiecePress, x: number, y: number, alt: boolean) => {
      const store = useStudioStore.getState();
      const scene = activeSceneOf(store);
      const ray = rayAt(x, y);
      const step = resolveDrag({
        room: scene.room, kind: p.piece.kind, config: p.piece.config,
        pointer: pointOnDragPlane(ray, p.plane), grab: p.grab,
        alongWall: (wall, fromWall) => alongWallUnderRay(ray, scene.room, wall, fromWall),
        rotation: p.spot.rotation, wall: p.wall, obstacles: p.obstacles, openings: scene.openings,
        enabled: store.magnet !== alt, from: p.spot,
      });
      p.spot = { x: step.x, z: step.z, rotation: step.rotation };
      p.wall = step.wall;
      setDragPreview({ placementId: p.placementId, pieceId: p.piece.id, ...p.spot, wall: step.wall, guides: step.guides, reason: step.reason });
    };

    const tap = (p: PiecePress) => {
      const now = performance.now(), before = lastTap.current;
      if (before && before.id === p.placementId && now - before.at < DOUBLE_TAP_MS && Math.hypot(p.startX - before.x, p.startY - before.y) < DOUBLE_TAP_PX) {
        lastTap.current = null;
        useStudioView.getState().togglePiece(p.placementId);
      } else lastTap.current = { id: p.placementId, at: now, x: p.startX, y: p.startY };
    };

    const end = (commit: boolean) => {
      const p = press.current;
      if (!p) return;
      press.current = null;
      if (p.type === 'piece') {
        if (p.started && commit) useStudioStore.getState().commitPlacement(p.placementId, p.spot);
        if (!p.started && commit) tap(p);
        setDragPreview(null);
      } else {
        if (p.started && !commit) useStudioStore.getState().moveOpening(p.id, p.offset);
        p.release();
        setOpeningId(null);
      }
      holdOrbit(false);
      document.body.style.cursor = '';
      invalidate();
    };

    // Al doilea deget: piesa se intoarce unde era, iar orbita preia amandoua degetele (pe primul nu l-a vazut, era tinuta pe loc).
    const onFinger = (ev: PointerEvent) => {
      if (ev.pointerType !== 'touch' || handover.current) return;
      if (ev.isPrimary) fingers.current.clear();
      if (ev.target !== canvas) return;
      fingers.current.add(ev.pointerId);
      const p = press.current;
      if (!p || ev.pointerId === p.pointerId) return;
      end(false);
      const store = useStudioStore.getState();
      if (p.selectedBefore.opening) store.setSelectedOpening(p.selectedBefore.opening);
      else store.setSelected(p.selectedBefore.piece);
      const orbit = getThree().controls as unknown as { domElement?: HTMLElement } | null;
      if (!orbit?.domElement) return;
      handover.current = true;
      orbit.domElement.dispatchEvent(new PointerEvent('pointerdown', {
        pointerId: p.pointerId, pointerType: 'touch', isPrimary: true, button: 0, buttons: 1, clientX: p.lastX, clientY: p.lastY,
      }));
      handover.current = false;
    };

    const onMove = (ev: PointerEvent) => {
      const p = press.current;
      if (p) {
        if (ev.pointerId !== p.pointerId) return;
        p.lastX = ev.clientX;
        p.lastY = ev.clientY;
        if (!p.started) {
          if (!passedDragThreshold({ x: p.startX, y: p.startY }, { x: ev.clientX, y: ev.clientY })) return;
          p.started = true;
          document.body.style.cursor = 'grabbing';
          if (p.type === 'opening') { useStudioStore.getState().recordHistory(); setOpeningId(p.id); }
        }
        if (p.type === 'piece') movePiece(p, ev.clientX, ev.clientY, ev.altKey);
        else {
          const store = useStudioStore.getState();
          const along = alongWallUnderRay(rayAt(ev.clientX, ev.clientY), activeSceneOf(store).room, p.wall, p.fromWall);
          if (along !== null) store.moveOpening(p.id, along + p.delta);
        }
        invalidate();
        return;
      }
      // piesa trasa din biblioteca: umbra ei 3D urmeaza cursorul cat e deasupra camerei
      const store = useStudioStore.getState();
      if (store.dropPayload?.type !== 'piece' || otherFinger(ev)) return;
      setDragPreview(ghostAt(ev.clientX, ev.clientY, ev.altKey));
      invalidate();
    };

    const ghostAt = (x: number, y: number, alt: boolean) => {
      const store = useStudioStore.getState();
      const payload = store.dropPayload;
      const piece = payload?.type === 'piece' ? store.pieces[payload.pieceId] : undefined;
      // panourile suprapuse nu sunt tinte de plasare, chiar daca acopera canvasul
      if (!piece || document.elementFromPoint(x, y) !== canvas) return null;
      const scene = activeSceneOf(store);
      const pointer = roomPointUnderRay(rayAt(x, y), scene.room, live.current.cutaway);
      if (!pointer) return null;
      const before = useStudioDrag.getState().preview;
      const target = ghostTarget({
        room: scene.room, kind: piece.kind, config: piece.config, pointer, grab: { x: 0, z: 0 },
        rotation: before?.placementId === null ? before.rotation : 0, wall: before?.placementId === null ? before.wall : null,
        obstacles: studioSceneFootprints(scene.placements, store.pieces), openings: scene.openings, enabled: store.magnet !== alt,
      });
      return { placementId: null, pieceId: piece.id, ...target };
    };

    const onUp = (ev: PointerEvent) => {
      fingers.current.delete(ev.pointerId);
      if (press.current) {
        if (ev.pointerId !== press.current.pointerId) return;
        swallowTap = ev.pointerType === 'touch';
        end(true);
        return;
      }
      const store = useStudioStore.getState();
      const payload = store.dropPayload;
      if (!payload || otherFinger(ev)) return;
      // locul se calculeaza din nou la eliberare: ultima miscare poate fi chiar cea care a ridicat piesa
      const ghost = payload.type === 'piece' ? ghostAt(ev.clientX, ev.clientY, ev.altKey) : null;
      store.setDropPayload(null);
      if (payload.type === 'piece') {
        setDragPreview(null);
        if (ghost) store.placePieceAt(payload.pieceId, ghost.x, ghost.z, ghost.rotation);
      } else if (document.elementFromPoint(ev.clientX, ev.clientY) === canvas) {
        // golul cade pe peretele vizibil lovit de raza; daca nu prinde niciunul, isi cauta singur loc
        const hit = wallUnderRay(rayAt(ev.clientX, ev.clientY), activeSceneOf(store).room, live.current.cutaway);
        const placed = hit ? store.addOpeningAt(payload.kind, hit.wall, hit.offset) : store.addOpening(payload.kind);
        if (!placed && !useStudioStore.getState().collisionReason) store.notify('OPENING_SPACE');
      }
      invalidate();
    };

    const onCancel = (ev: PointerEvent) => {
      fingers.current.delete(ev.pointerId);
      if (press.current && ev.pointerId === press.current.pointerId) end(false);
      if (useStudioStore.getState().dropPayload && !otherFinger(ev)) { useStudioStore.getState().setDropPayload(null); setDragPreview(null); invalidate(); }
    };
    // fereastra pierde focusul in mijlocul gestului: piesa ramane unde a ajuns
    const onBlur = () => end(true);

    const onKey = (ev: KeyboardEvent) => {
      const p = press.current;
      const ghost = useStudioStore.getState().dropPayload?.type === 'piece';
      if (!p?.started && !ghost) return;
      // cat timp se trage, tastele sunt ale gestului, nu ale paginii
      ev.stopImmediatePropagation();
      if (ev.key === 'Alt') {
        ev.preventDefault();
        if (p?.type === 'piece') { movePiece(p, p.lastX, p.lastY, ev.type === 'keydown'); invalidate(); }
        return;
      }
      if (ev.type !== 'keydown') return;
      if (ev.key === 'Escape') {
        ev.preventDefault();
        if (p) end(false);
        else { useStudioStore.getState().setDropPayload(null); setDragPreview(null); window.dispatchEvent(new Event('studio-drop-cancel')); invalidate(); }
      } else if ((ev.key === 'r' || ev.key === 'R') && !ev.repeat) {
        const preview = useStudioDrag.getState().preview;
        const store = useStudioStore.getState();
        const piece = preview && store.pieces[preview.pieceId];
        if (!preview || !piece) return;
        const scene = activeSceneOf(store);
        const rotation = ((preview.rotation + 90) % 360) as StudioRotation;
        const at = studioRoomPosition(scene.room, piece.config, rotation, preview);
        const obstacles = p?.type === 'piece' ? p.obstacles : studioSceneFootprints(scene.placements, store.pieces);
        const reason = at ? studioPlacementReason(scene.room, piece.config, { ...at, rotation }, obstacles) : 'ROOM_BOUNDS';
        if (!at || (p && reason)) return;
        if (p?.type === 'piece') { p.spot = { ...at, rotation }; p.wall = null; }
        setDragPreview({ ...preview, ...at, rotation, wall: null, guides: [], reason });
        invalidate();
      }
    };

    canvas.addEventListener('touchend', onTouchEnd, { passive: false });
    window.addEventListener('pointerdown', onFinger, true);
    window.addEventListener('pointermove', onMove);
    // Inaintea paginii: la eliberare ea readuce panoul dat la o parte, iar locul de sub deget n-ar mai fi al camerei.
    window.addEventListener('pointerup', onUp, true);
    window.addEventListener('pointercancel', onCancel);
    window.addEventListener('blur', onBlur);
    window.addEventListener('keydown', onKey, true);
    window.addEventListener('keyup', onKey, true);
    return () => {
      canvas.removeEventListener('touchend', onTouchEnd);
      window.removeEventListener('pointerdown', onFinger, true);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp, true);
      window.removeEventListener('pointercancel', onCancel);
      window.removeEventListener('blur', onBlur);
      window.removeEventListener('keydown', onKey, true);
      window.removeEventListener('keyup', onKey, true);
      end(false);
    };
    // holdOrbit si setOpeningId citesc doar referinte stabile
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [camera, gl, invalidate]);

  const base = (e: ThreeEvent<PointerEvent>): PressBase => {
    const { selectedId, selectedOpeningId } = useStudioStore.getState();
    return {
      pointerId: e.pointerId, startX: e.nativeEvent.clientX, startY: e.nativeEvent.clientY,
      lastX: e.nativeEvent.clientX, lastY: e.nativeEvent.clientY, started: false,
      selectedBefore: { piece: selectedId, opening: selectedOpeningId },
    };
  };
  // o apasare e deja in curs, un deget duce ceva din biblioteca, sau degetele fac zoom
  const busy = () => press.current !== null || handover.current || fingers.current.size > 1 || useStudioStore.getState().dropPayload !== null;

  const onPiecePointerDown = (e: ThreeEvent<PointerEvent>, placement: StudioPlacement) => {
    // doar butonul principal / atingerea trage piese (dreapta ramane orbitei)
    if (e.button !== undefined && e.button !== 0) return;
    e.stopPropagation();
    if (busy()) return;
    const store = useStudioStore.getState();
    const piece = store.pieces[placement.pieceId];
    if (!piece) return;
    const scene = activeSceneOf(store);
    const hit = { x: e.point.x, y: e.point.y, z: e.point.z };
    const spot: Spot = { x: placement.x, z: placement.z, rotation: placement.rotation };
    press.current = {
      ...base(e), type: 'piece', placementId: placement.id, piece,
      plane: dragPlaneAt(pointerRay(camera, gl.domElement, e.nativeEvent.clientX, e.nativeEvent.clientY), hit),
      grab: toLocal(hit.x - placement.x, hit.z - placement.z, placement.rotation),
      spot, wall: wallBehind(scene.room, piece.config, spot),
      obstacles: studioSceneFootprints(scene.placements, store.pieces, placement.id),
    };
    holdOrbit(true);
    store.setSelected(placement.id);
  };

  const onOpeningPointerDown = (e: ThreeEvent<PointerEvent>, opening: StudioOpening) => {
    if (e.button !== undefined && e.button !== 0) return;
    e.stopPropagation();
    if (busy()) return;
    const { widthM, depthM } = activeSceneOf(useStudioStore.getState()).room;
    const across = alongAxis(opening.wall) === 'x' ? depthM / 2 - Math.abs(e.point.z) : widthM / 2 - Math.abs(e.point.x);
    press.current = {
      ...base(e), type: 'opening', id: opening.id, wall: opening.wall, offset: opening.offset, fromWall: across,
      delta: opening.offset - (alongAxis(opening.wall) === 'x' ? e.point.x : e.point.z),
      // golul taie peretele la fiecare miscare (starea ramane in studio), dar pe disc ajunge o data
      release: holdStudioWrites(),
    };
    holdOrbit(true);
    useStudioStore.getState().setSelectedOpening(opening.id);
  };

  return { onPiecePointerDown, onOpeningPointerDown, draggedOpeningId: openingId };
}
