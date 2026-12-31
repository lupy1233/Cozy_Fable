'use client';

import { buildPanels, pieceElevation, placementHalfExtents, type Panel3d, type StudioPiece, type StudioPlacement } from '@marketplace/shared';
import { useThree, type ThreeEvent } from '@react-three/fiber';
import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Group, WebGLRenderer } from 'three';
import { HIGHLIGHT_COLOR } from '../configurator/piece3d/finishes';
import { PieceScene, slideKey, zoneKey } from '../configurator/piece3d/piece-canvas';
import { ClosedPiece } from './piece-mesh';
import { useDraggedSpot, useStudioDrag } from './studio-drag';
import { isPieceOpen, refreshShadows, useStudioView } from './studio-view';
import { reachRaycast } from './touch-reach';
import { useLift } from './use-lift';

const BLOCKED_COLOR = '#c2452d';
const FREE_COLOR = '#5f7f5a';
const FRONTS = new Set<Panel3d['role']>(['DRAWER_FRONT', 'DOOR_FRONT', 'TILT_FRONT', 'SLIDING_FRONT']);
// dupa cel mai lung mecanism, piesa inchisa revine la plasa unica
const SETTLE_MS = 900;
// fronturile raman pregatite (ascunse, fara desenare) un minut, ca redeschiderea sa fie imediata
const RELEASE_MS = 60_000;
// peste atat nu mai asteptam pregatirea materialelor
const WARM_MAX_MS = 4000;

// Usile, sertarele si mecanismele unei piese, cu cheile asteptate de PieceScene.
export function openableParts(kind: StudioPiece['kind'], config: StudioPiece['config']): { zones: ReadonlySet<string>; motions: ReadonlySet<string> } {
  const zones = new Set<string>(), motions = new Set<string>();
  for (const p of buildPanels(config, kind)) {
    if (p.motion) { if (!p.motion.key.startsWith('slide:')) motions.add(p.motion.key); }
    else if (p.role === 'SLIDING_FRONT' && p.col !== undefined) zones.add(slideKey(p.col));
    else if (FRONTS.has(p.role) && p.col !== undefined && p.zone !== undefined) zones.add(zoneKey(p.col, p.zone));
  }
  return { zones, motions };
}
const NONE: ReadonlySet<string> = new Set();
const noop = () => undefined;

// `isReady` exista in three (compilarea in paralel a browserului), dar lipseste din tipurile publicate
const programsPending = (gl: WebGLRenderer) =>
  (gl.info.programs as { isReady?: () => boolean }[] | null)?.some((p) => p.isReady?.() === false) ?? false;

// Piesa in camera: inchisa = o singura plasa; deschisa (sau in miscare) = aceleasi fronturi animate ca in editorul piesei.
// Materialele fronturilor se compileaza in fundal cat timp piesa inchisa e inca pe ecran: altfel prima deschidere ar ingheta vederea.
export const RoomPiece = memo(function RoomPiece({ kind, config, open }: Pick<StudioPiece, 'kind' | 'config'> & { open: boolean }) {
  const gl = useThree((s) => s.gl);
  const scene = useThree((s) => s.scene);
  const camera = useThree((s) => s.camera);
  const invalidate = useThree((s) => s.invalidate);
  const parts = useMemo(() => openableParts(kind, config), [kind, config]);
  const canOpen = parts.zones.size + parts.motions.size > 0;
  const moving = useRef<Group>(null);
  // live = fronturile sunt in scena; ready = se si vad (materialele sunt gata); target = usile deschise
  const [live, setLive] = useState(false);
  const [ready, setReady] = useState(false);
  const [target, setTarget] = useState(false);
  useEffect(() => {
    if (open && canOpen) { setLive(true); return; }
    setTarget(false);
    refreshShadows();
    const settle = setTimeout(() => setReady(false), SETTLE_MS);
    const release = setTimeout(() => setLive(false), RELEASE_MS);
    return () => { clearTimeout(settle); clearTimeout(release); };
  }, [open, canOpen]);
  useEffect(() => {
    if (!open || !live || ready || !moving.current) return;
    gl.compile(moving.current, camera, scene);
    const started = performance.now();
    const timer = setInterval(() => {
      if (performance.now() - started < WARM_MAX_MS && programsPending(gl)) return;
      clearInterval(timer);
      setReady(true);
    }, 20);
    return () => clearInterval(timer);
  }, [open, live, ready, gl, camera, scene]);
  useEffect(() => {
    if (!open || !ready) return;
    // un cadru inchisa, ca deschiderea sa se vada
    const raf = requestAnimationFrame(() => { setTarget(true); refreshShadows(); invalidate(); });
    return () => cancelAnimationFrame(raf);
  }, [open, ready, invalidate]);
  useEffect(() => { refreshShadows(0.2); invalidate(); }, [live, ready, invalidate]);
  return (
    <group position={[0, pieceElevation(config), 0]}>
      {!(live && ready && canOpen) && <ClosedPiece kind={kind} config={config} />}
      {live && canOpen && (
        <group ref={moving} visible={ready}>
          <PieceScene kind={kind} config={config} openZones={target ? parts.zones : NONE} furnitureOpen={target ? parts.motions : NONE} onFurnitureToggle={noop} />
        </group>
      )}
    </group>
  );
});

// semn de lucru, nu mobila: lipseste din poza salvata
export const HELPER = { helper: true };
// zona de atins din jurul unei piese mici: apasarea de acolo nu e o apasare pe podea
const REACH = { reach: true };
const hasFinger = () => typeof window !== 'undefined' && !!window.matchMedia?.('(any-pointer: coarse)').matches;

// O piesa mica se prinde si de langa ea (marimea unui deget pe ecran); nu se deseneaza nimic.
function TouchReach({ config }: Pick<StudioPiece, 'config'>) {
  const get = useThree((s) => s.get);
  const { widthM: w, heightM: h, depthM: d } = config, y = pieceElevation(config);
  const raycast = useMemo(() => reachRaycast({ w, h, d, y }, () => get().size), [w, h, d, y, get]);
  return <object3D raycast={raycast} userData={REACH} />;
}

function Rug({ piece, rotation, color, opacity }: { piece: StudioPiece; rotation: StudioPlacement['rotation']; color: string; opacity: number }) {
  const { hx, hz } = placementHalfExtents(piece.config, rotation);
  return (
    <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.005, 0]} renderOrder={2} userData={HELPER}>
      <planeGeometry args={[(hx + 0.045) * 2, (hz + 0.045) * 2]} />
      <meshBasicMaterial color={color} transparent opacity={opacity} depthWrite={false} toneMapped={false} />
    </mesh>
  );
}

export const PlacedPiece = memo(function PlacedPiece({ placement, piece, selected, overlapping, onPointerDown }: {
  placement: StudioPlacement;
  piece: StudioPiece;
  selected: boolean;
  overlapping: boolean;
  onPointerDown: (e: ThreeEvent<PointerEvent>, placement: StudioPlacement) => void;
}) {
  const dragged = useDraggedSpot(placement.id);
  const open = useStudioView((s) => isPieceOpen(s, placement.id));
  const [hovered, setHovered] = useState(false);
  useEffect(() => {
    if (!hovered) return;
    document.body.style.cursor = 'grab';
    return () => {
      document.body.style.cursor = '';
    };
  }, [hovered]);
  const spot = dragged ?? placement;
  const blocked = overlapping || !!dragged?.reason;
  // pe telefoanele care stiu, o atingere scurta cand piesa se aseaza
  const land = useCallback(() => { if (hasFinger()) navigator.vibrate?.(8); }, []);
  const lifted = useLift(dragged !== null, land);
  const [touch] = useState(hasFinger);
  return (
    <group
      position={[spot.x, 0, spot.z]}
      onPointerDown={(e) => onPointerDown(e, placement)}
      // fara stopPropagation aici, click-ul ar strapunge piesa pana in podea,
      // iar podeaua ar DESELECTA imediat ce pointerdown-ul a selectat
      onClick={(e) => e.stopPropagation()}
      onPointerOver={(e) => {
        e.stopPropagation();
        setHovered(true);
      }}
      onPointerOut={() => setHovered(false)}
    >
      <group ref={lifted}>
        <group rotation={[0, (spot.rotation * Math.PI) / 180, 0]}>
          <RoomPiece kind={piece.kind} config={piece.config} open={open} />
          {touch && <TouchReach config={piece.config} />}
        </group>
      </group>
      {/* covorasul de stare de sub piesa: teracota = selectata, rosu = suprapusa sau oprita de un obstacol */}
      {(selected || blocked) && <Rug piece={piece} rotation={spot.rotation} color={blocked ? BLOCKED_COLOR : HIGHLIGHT_COLOR} opacity={blocked ? 0.42 : 0.3} />}
    </group>
  );
});

// Umbra 3D a piesei trase din biblioteca: verde = se aseaza aici, rosu = nu incape.
export function DragGhost({ pieces }: { pieces: Record<string, StudioPiece> }) {
  const ghost = useStudioDrag((s) => (s.preview?.placementId === null ? s.preview : null));
  const piece = ghost && pieces[ghost.pieceId];
  if (!ghost || !piece) return null;
  const { widthM: w, heightM: h, depthM: d } = piece.config;
  const color = ghost.reason ? BLOCKED_COLOR : FREE_COLOR;
  return (
    <group position={[ghost.x, 0, ghost.z]}>
      <group rotation={[0, (ghost.rotation * Math.PI) / 180, 0]}>
        <RoomPiece kind={piece.kind} config={piece.config} open={false} />
        <mesh position={[0, pieceElevation(piece.config) + h / 2, 0]} renderOrder={4}>
          <boxGeometry args={[w + 0.02, h + 0.02, d + 0.02]} />
          <meshBasicMaterial color={color} transparent opacity={ghost.reason ? 0.5 : 0.28} depthWrite={false} toneMapped={false} />
        </mesh>
      </group>
      <Rug piece={piece} rotation={ghost.rotation} color={color} opacity={0.5} />
    </group>
  );
}
