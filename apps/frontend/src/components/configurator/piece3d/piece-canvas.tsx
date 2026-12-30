'use client';

import {
  buildPanels,
  buildInteriorDetails,
  buildZoneBoxes,
  type Piece3dKind,
  type PieceConfig3d,
  type Panel3d,
} from '@marketplace/shared';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { OrbitControls } from '@react-three/drei';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { NeutralToneMapping, Vector2, type Object3D } from 'three';
import { finishSpecForConfig } from './finishes';
import { furnitureMotionBounds } from './furniture-motion-bounds';
import { ShowroomEnvironment } from './showroom-environment';
import { ShowroomFloorLight } from './showroom-floor-light';
import { RoomRig, useContentKey } from './showroom-rig';
import { PieceCameraRig } from './stable-orbit-camera';
import { OPEN_DURATION_MS } from './open-tween';
import { FurnitureMotion } from './furniture-motion';
import { AnimatedFronts, ClosedFronts } from './piece-fronts';
import { ShowroomBatches } from './showroom-batches';
import { SizeProjector, type SizeTarget } from './size-projector';
import { ZoneHotspot } from './zone-hotspot';
import { slideKey, zoneKey, type SnapshotFn, type ZoneRef } from './zone-ref';
import { useTranslations } from 'next-intl';
import { Scan } from 'lucide-react';
import { ContextWatch } from '@/components/production3d/context-watch';
import { LostPicture } from '@/components/quoting3d/lost-picture';
import { cn } from '@/lib/utils';

// Scena 3D a piesei (R1 + fidelizare Tylko): carcasa parametrica generata din
// config, lumina comuna a ecranelor 3D, orbita limitata, dpr limitat si frameloop="demand".
// Usile si sertarele sunt GRUPURI ANIMATE: click pe zona le deschide/inchide
// (rotatie pe balama / culisare), ca sa se vada interiorul — inclusiv politele
// din spatele usilor. T1: usile glisante culiseaza lateral peste coloana
// vecina, manerele (frontStyle HANDLE) sunt bare de alama pe fronturi.
// Geometria vine exclusiv din shared.

export { slideKey, zoneKey, type SnapshotFn, type ZoneRef };

interface PieceCanvasProps {
  kind: Piece3dKind;
  config: PieceConfig3d;
  activeZone?: ZoneRef | null;
  // zonele cu fronturi deschise ("col:zone") — usa rotita / sertarul tras
  openZones?: ReadonlySet<string>;
  onZoneClick?: (zone: ZoneRef) => void;
  onFrontSettled?: (key: string, open: boolean) => void;
  onSnapshotReady?: (fn: SnapshotFn) => void;
  className?: string;
  // marimile scrise pe model (editorul clientului)
  sizes?: SizeTarget;
  // scena ingusta: butonul de pe ea ramane doar cu desenul (pe telefon, oriunde)
  compact?: boolean;
}

// Imaginea piesei nu are mai putini pixeli cand scena e mica pe ecran (telefon): cel putin atat.
const PNG_MIN = { width: 640, height: 480, ratio: 3 };

// Cadru randat la cerere pentru export PNG (nu depinde de preserveDrawingBuffer): exact ce se vede
// in scena, fara marcajul compartimentului ales (firma primeste piesa, nu editorul).
function SnapshotBridge({ onReady }: { onReady?: (fn: SnapshotFn) => void }) {
  const gl = useThree((s) => s.gl);
  const scene = useThree((s) => s.scene);
  const camera = useThree((s) => s.camera);
  useEffect(() => {
    if (!onReady) return;
    onReady(() => {
      // fara placa video cadrul ar iesi gol si ar lua locul pozei bune din cerere
      if (gl.getContext().isContextLost()) return null;
      const marks: Object3D[] = [];
      scene.traverse((o) => { if (o.userData.editorOnly && o.visible) marks.push(o); });
      const ratio = gl.getPixelRatio();
      const { width, height } = gl.getSize(new Vector2());
      const wanted = Math.min(PNG_MIN.ratio, Math.max(ratio, PNG_MIN.width / Math.max(width, 1), PNG_MIN.height / Math.max(height, 1)));
      try {
        for (const o of marks) o.visible = false;
        if (wanted > ratio) gl.setPixelRatio(wanted);
        gl.render(scene, camera);
        return gl.domElement.toDataURL('image/png');
      } catch {
        return null;
      } finally {
        for (const o of marks) o.visible = true;
        if (wanted > ratio) gl.setPixelRatio(ratio);
        // aceeasi clipa: pe ecran ramane cadrul dinainte
        if (marks.length > 0 || wanted > ratio) gl.render(scene, camera);
      }
    });
  }, [gl, scene, camera, onReady]);
  return null;
}

const NONE: ReadonlySet<string> = new Set();
const FRONT_ROLES = new Set(['DRAWER_FRONT', 'DOOR_FRONT', 'TILT_FRONT', 'SLIDING_FRONT']);

export function PieceScene({ kind, config, activeZone, openZones = NONE, onZoneClick, onFrontSettled, furnitureOpen, onFurnitureToggle, mergeClosed = false }: PieceCanvasProps & {
  furnitureOpen: ReadonlySet<string>; onFurnitureToggle: (key: string) => void;
  // fronturile inchise intr-un singur desen; in camera din Studio piesa inchisa e deja o singura
  // plasa, iar fronturile raman pregatite din timp pentru deschidere
  mergeClosed?: boolean;
}) {
  const { statics, frontZones, motionGroups } = useMemo(() => {
    const all = buildPanels(config, kind);
    const staticPanels: Panel3d[] = [];
    const byZone = new Map<string, Panel3d[]>();
    const byMotion = new Map<string, Panel3d[]>();
    for (const p of all) {
      if (p.motion) {
        const assembly = byMotion.get(p.motion.key) ?? [];
        assembly.push(p);
        byMotion.set(p.motion.key, assembly);
        continue;
      }
      // usile glisante apartin coloanei (nu unei zone); fronturile per zona
      // se grupeaza ca pana acum, dupa "col:zone"
      const key =
        p.role === 'SLIDING_FRONT' && p.col !== undefined
          ? slideKey(p.col)
          : FRONT_ROLES.has(p.role) && p.col !== undefined && p.zone !== undefined
            ? zoneKey(p.col, p.zone)
            : null;
      if (key !== null) {
        const list = byZone.get(key);
        if (list) list.push(p);
        else byZone.set(key, [p]);
      } else {
        staticPanels.push(p);
      }
    }
    return { statics: [...staticPanels, ...buildInteriorDetails(all)], frontZones: [...byZone.entries()], motionGroups: [...byMotion.entries()] };
  }, [config, kind]);
  const zones = useMemo(() => buildZoneBoxes(config, kind), [config, kind]);
  const spec = useMemo(
    () => finishSpecForConfig(config),
    [config],
  );
  const withHandles = config.frontStyle === 'HANDLE';

  // fronturile plecate de la locul lor (deschise sau in miscare) au grup propriu; la inchidere se
  // intorc in desenul comun abia dupa ce s-au asezat
  const [away, setAway] = useState(NONE);
  const leaving = mergeClosed ? frontZones.filter(([key]) => openZones.has(key) && !away.has(key)) : [];
  if (leaving.length > 0) setAway(new Set([...away, ...leaving.map(([key]) => key)]));
  const settled = (key: string, open: boolean) => {
    if (!open) setAway((keys) => (keys.has(key) ? new Set([...keys].filter((k) => k !== key)) : keys));
    onFrontSettled?.(key, open);
  };
  const { moving, still, stillGuides } = useMemo(() => {
    const isStill = (key: string) => mergeClosed && !openZones.has(key) && !away.has(key);
    const closed = frontZones.filter(([key]) => isStill(key));
    return {
      moving: frontZones.filter(([key]) => !isStill(key)),
      still: closed.flatMap(([, fronts]) => fronts),
      stillGuides: motionGroups.flatMap(([key, panels]) => (closed.some(([k]) => k === key) ? panels : [])),
    };
  }, [frontZones, motionGroups, openZones, away, mergeClosed]);
  // usa glisanta tine toata coloana: apasarea alege compartimentul din dreptul degetului
  const pickFront = (front: Panel3d, y: number) => {
    const col = front.col ?? 0;
    onZoneClick?.({ col, zone: front.zone ?? zones.find((z) => z.col === col && Math.abs(y - z.y) <= z.h / 2)?.zone ?? 0 });
  };

  return (
    <group>
      <ShowroomBatches panels={statics} spec={spec} />
      <ClosedFronts
        fronts={still}
        attachments={stillGuides}
        spec={spec}
        withHandles={withHandles}
        recessedHandles={config.doorMode === 'SLIDING'}
        onPick={onZoneClick ? pickFront : undefined}
      />
      {moving.map(([key, fronts]) => (
        <AnimatedFronts
          key={key}
          fronts={fronts}
          open={openZones?.has(key) ?? false}
          depthM={config.depthM}
          spec={spec}
          withHandles={withHandles}
          recessedHandles={config.doorMode === 'SLIDING'}
          onClick={onZoneClick ? () => onZoneClick({ col: fronts[0].col ?? 0, zone: fronts[0].zone ?? 0 }) : undefined}
          onComplete={(open) => settled(key, open)}
          attachments={motionGroups.find(([motionKey]) => motionKey === key)?.[1]}
        />
      ))}
      {motionGroups.filter(([key]) => !key.startsWith('slide:')).map(([key, panels]) => <FurnitureMotion key={key} panels={panels} spec={spec}
        open={furnitureOpen.has(key)} onToggle={() => onFurnitureToggle(key)} />)}
      {onZoneClick &&
        zones.map((b) => (
          <ZoneHotspot
            key={zoneKey(b.col, b.zone)}
            box={b}
            line={Math.max(config.widthM, config.heightM) * 0.008}
            active={activeZone?.col === b.col && activeZone?.zone === b.zone}
            onClick={onZoneClick}
          />
        ))}
    </group>
  );
}

// Lumina camerei comune (RoomRig), stransa pe piesa. Umbrele se redeseneaza o data la fiecare
// schimbare a piesei si, cat se misca o usa sau un sertar, la fiecare cadru; rotirea nu le atinge.
function PieceLights({ width, height, depth, content, motion }: { width: number; height: number; depth: number; content: string; motion: string }) {
  const gl = useThree((s) => s.gl);
  const until = useRef(0);
  const seen = useRef(motion);
  if (seen.current !== motion) {
    seen.current = motion;
    until.current = performance.now() + OPEN_DURATION_MS.lift + 120;
  }
  const moving = () => performance.now() < until.current;
  useFrame(() => { if (moving()) gl.shadowMap.needsUpdate = true; }, -12);
  return <RoomRig width={width} depth={depth} height={height} cacheKey={content} floorKey={content} floorLive={moving} />;
}

export function PieceCanvas(props: PieceCanvasProps) {
  const { config, className, onSnapshotReady, sizes, compact = false } = props;
  const t = useTranslations('Configurator.config3d.furniture');
  const tFrame = useTranslations('Configurator.config3d');
  const [reframeKey, setReframeKey] = useState(0);
  // browserul poate lua placa video: piesa dispare, deci scena o spune si se deseneaza din nou cand o da inapoi sau la cerere
  const [view, setView] = useState({ run: 0, lost: false });
  const restart = useCallback(() => setView((v) => ({ run: v.run + 1, lost: false })), []);
  const onContext = useCallback((alive: boolean) => (alive ? restart() : setView((v) => ({ ...v, lost: true }))), [restart]);
  const [furnitureOpen, setFurnitureOpen] = useState<Set<string>>(new Set());
  const motionKeys = useMemo(() => [...new Set(buildPanels(config, props.kind).flatMap(p => p.motion && !p.motion.key.startsWith('slide:') ? [p.motion.key] : []))], [config, props.kind]);
  useEffect(() => setFurnitureOpen(previous => {
    const next = new Set([...previous].filter(key => motionKeys.includes(key)));
    return next.size === previous.size ? previous : next;
  }), [motionKeys]);
  const bedDrawers = props.kind === 'BED' && config.bed?.storage === 'DRAWERS';
  const viewBounds = useMemo(() => furnitureMotionBounds(config, buildPanels(config, props.kind)), [config, props.kind]);
  const toggleFurniture = (key: string) => setFurnitureOpen((previous) => {
    const next = new Set(previous);
    if (next.has(key)) next.delete(key); else next.add(key);
    return next;
  });
  const maxDim = Math.max(viewBounds.width, viewBounds.height, viewBounds.depth);
  const content = useContentKey(config, props.kind);
  return (
    <div className={`relative overflow-hidden ${className ?? ''}`}>
      <Canvas
        key={view.run}
        shadows="percentage"
        dpr={[1, 1.75]}
        frameloop="demand"
        camera={{ fov: 32, near: 0.05, far: 60 }}
        gl={{ antialias: true, toneMapping: NeutralToneMapping }}
      >
        {/* fundal hartie calda: intra si in snapshotul PNG */}
        <color attach="background" args={['#f7f3ec']} />
        {/* aceeasi lumina, acelasi lemn si acelasi ton ca in Studio, in oferta si la firma */}
        <PieceLights width={viewBounds.width} height={viewBounds.height} depth={viewBounds.depth} content={content}
          motion={[...(props.openZones ?? []), ...furnitureOpen].sort().join('|')} />
        <ShowroomFloorLight size={maxDim * 2.6 + 1.2} />
        <ShowroomEnvironment><PieceScene {...props} mergeClosed furnitureOpen={furnitureOpen} onFurnitureToggle={toggleFurniture} /></ShowroomEnvironment>
        <OrbitControls
          makeDefault
          enableDamping={false}
          enablePan={false}
          minPolarAngle={0.12}
          maxPolarAngle={Math.PI / 2 - 0.05}
        />
        <PieceCameraRig width={viewBounds.width} height={viewBounds.height} depth={viewBounds.depth} reframeKey={reframeKey} />
        <SnapshotBridge onReady={onSnapshotReady} />
        {sizes && <SizeProjector {...sizes} />}
        <ContextWatch onContext={onContext} />
      </Canvas>
      {view.lost && <LostPicture onRetry={restart} />}
      {/* etapa 9 (l1): reincadrarea la cerere (camera se reincadreaza si singura cand piesa
          iese din cadru sau creste mult) */}
      <button
        type="button"
        onClick={() => setReframeKey((k) => k + 1)}
        aria-label={tFrame('reframeLabel')}
        title={tFrame('reframeLabel')}
        data-testid="reframe-3d"
        className={cn(
          'absolute right-1.5 top-1.5 z-[1] inline-flex min-h-11 min-w-11 touch-manipulation items-center justify-center gap-1.5 rounded-full border border-border-2 bg-surface/90 text-xs text-foreground shadow-sm hover:bg-surface focus-visible:outline focus-visible:outline-2 focus-visible:outline-walnut lg:[@media(pointer:fine)]:min-h-9',
          !compact && 'sm:px-3 min-[1004px]:max-xl:px-0',
        )}
      >
        <Scan aria-hidden className="h-4 w-4" />
        {/* cu trei coloane, pe 1004–1279 px, imaginea e ingusta: cuvantul ar sta peste „Apasă pe un compartiment” */}
        <span className={compact ? 'sr-only' : 'max-sm:sr-only min-[1004px]:max-xl:sr-only'}>{tFrame('reframe')}</span>
      </button>
      {motionKeys.length > 0 && <button type="button" aria-pressed={furnitureOpen.size > 0}
        className="absolute left-1.5 top-1.5 z-[1] min-h-11 touch-manipulation rounded-full border border-border-2 bg-surface/90 px-4 text-sm text-foreground shadow-sm hover:bg-surface focus-visible:outline focus-visible:outline-2 focus-visible:outline-walnut aria-pressed:border-walnut aria-pressed:bg-walnut-soft aria-pressed:text-walnut-deep"
        onClick={() => setFurnitureOpen(furnitureOpen.size ? new Set() : new Set(motionKeys))}>
        {t(bedDrawers ? (furnitureOpen.size ? 'closeDrawers' : 'openDrawers') : (furnitureOpen.size ? 'closeStorage' : 'openStorage'))}
      </button>}
    </div>
  );
}
