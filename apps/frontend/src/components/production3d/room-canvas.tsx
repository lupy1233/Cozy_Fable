'use client';

import { sceneView, type production, type SceneRoom, type SceneViewRoom, type SceneVisuals } from '@marketplace/pricing';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { NeutralToneMapping, Vector3, type PerspectiveCamera } from 'three';
import { ShowroomEnvironment } from '@/components/configurator/piece3d/showroom-environment';
import { useContentKey } from '@/components/configurator/piece3d/showroom-rig';
import { CameraRig, Orbit, presetPosition, presetView, roomFrame, RoomShell, SceneLights } from '@/components/quoting3d/scene-canvas';
import { wallsBehindBacks } from '@/lib/quoting/production-room';
import { CabinetScene } from './cabinet-scene';
import { ContextWatch } from './context-watch';
import { spreadRoom, type RoomModel } from './room-boards';
import { ROOM_FOV, type RoomPreset } from './room-camera';
import { calm, FLIGHT_MS, RoomFlights } from './room-flights';
import { FULL_FRAME, headroom, type Clear, type Headroom } from './room-headroom';
import { fromProduction } from './room-production';
import { roomPose, RoomScene } from './room-scene';
import { RoomStage } from './room-stage';
import { buildViewerModel } from './viewer-model';

/* Productie — camera intreaga: fiecare corp al modelului, la locul lui din oferta (RoomScene), in lumina comuna a ecranelor 3D.
   Aici e doar scena; butoanele, numerele si cardul corpului ales sunt ale paginii (room-view.tsx). Un corp = indicele lui din
   lista camerei (roomEntries, in aceeasi ordine). */

/** fundalul in care se pierd podeaua si peretii; aceeasi culoare o are si locul scenei, pana vine primul cadru */
export const ROOM_GROUND = '#f3eee4';

export interface RoomPicture {
  /** imaginea de pe ecran, copiata intr-un canvas obisnuit; null = placa video nu raspunde */
  copy: () => HTMLCanvasElement | null;
}

export interface RoomCanvasProps {
  model: production.ProductionModel;
  room: SceneRoom;
  visuals: SceneVisuals;
  preset: RoomPreset;
  /** creste la fiecare apasare pe o vedere: aceeasi vedere de doua ori reincadreaza */
  nonce: number;
  /** glisorul „Desfă camera”, 0…1 */
  apart: number;
  selected: number | null;
  /** corpul ales ramane singur, in detaliu; celelalte se vad ca niste contururi */
  isolate: boolean;
  /** culoarea fiecarui corp (starea lui); null = materialele din catalog */
  tints: readonly (string | null)[] | null;
  accent: string;
  /** cati pixeli din imagine sunt acoperiti de butoane, sus si jos: mobila incape intre ele. Acelasi obiect la fiecare randare */
  clear?: Clear;
  /** privirea intra in camera dintr-o miscare scurta; fara ea, imaginea sta pe loc din primul cadru */
  arrive?: boolean;
  onPick?: (cabinet: number | null) => void;
  onOpen?: (cabinet: number) => void;
  /** stratul HTML cu numere (vezi RoomStage) */
  numbers?: RefObject<HTMLElement | null>;
  onPicture?: (picture: RoomPicture) => void;
  /** placile camerei, asa cum se deseneaza (pentru „Vezi in camera ta”) */
  onModel?: (model: RoomModel) => void;
  /** primul cadru e pe ecran */
  onShown?: () => void;
  /** nu mai vine niciun cadru: imaginea e gata de fotografiat */
  onStill?: () => void;
  onContext?: (alive: boolean) => void;
}

const QUIET_MS = 220;
/* detaliul se construieste dupa ce celelalte corpuri s-au stins, ca apasarea sa raspunda imediat */
const DETAIL_AFTER_MS = 60;

function DetailedCabinet({ model, id, visuals }: { model: production.ProductionModel; id: string; visuals: SceneVisuals }) {
  const invalidate = useThree((s) => s.invalidate), viewer = useMemo(() => buildViewerModel(model, id), [model, id]);
  const own = useMemo(() => (viewer ? new CabinetScene(viewer) : null), [viewer]);
  useEffect(() => { own?.setLook({ mode: 'MATERIAL', visuals, selectedPartId: null, hoveredPartId: null, isolate: false, hidden: new Set() }); invalidate(); }, [own, visuals, invalidate]);
  useEffect(() => () => own?.dispose(), [own]);
  return own && <primitive object={own.root} dispose={null} />;
}

/** Imaginea coboara sau se micsoreaza cat sa nu stea mobila sub butoane; vezi room-headroom.ts */
function Lens({ scene, plan, preset, nonce, alone, clear }: { scene: RoomScene; plan: SceneViewRoom; preset: RoomPreset; nonce: number; alone: boolean; clear?: Clear }) {
  const camera = useThree((s) => s.camera) as PerspectiveCamera, invalidate = useThree((s) => s.invalidate), { width, height } = useThree((s) => s.size);
  /* camera nedesfacuta, cum o incadreaza si CameraRig */
  const points = useMemo(() => scene.points(), [scene]);
  const to = useMemo(() => {
    if (alone) return FULL_FRAME;
    const { position, target } = presetView(plan, preset, width / Math.max(1, height));
    return headroom(points, { position: new Vector3(...position), target: new Vector3(...target) }, ROOM_FOV, width, height, clear);
  }, [points, plan, preset, width, height, alone, clear]);
  const now = useRef<Headroom>(FULL_FRAME), move = useRef<{ from: Headroom; start: number } | null>(null), first = useRef(true);
  const put = useCallback((r: Headroom) => { now.current = r; camera.zoom = r.zoom; camera.setViewOffset(width, height, 0, -r.down, width, height); invalidate(); }, [camera, width, height, invalidate]);
  useLayoutEffect(() => {
    move.current = null;
    if (first.current || calm()) put(to);
    else if (now.current.zoom !== to.zoom || now.current.down !== to.down) { move.current = { from: now.current, start: performance.now() }; invalidate(); }
    first.current = false;
  }, [to, put, nonce, invalidate]);
  useFrame(() => {
    const m = move.current;
    if (!m) return;
    const x = Math.min(1, (performance.now() - m.start) / FLIGHT_MS), t = x * x * (3 - 2 * x);
    if (x >= 1) move.current = null;
    put({ zoom: m.from.zoom + (to.zoom - m.from.zoom) * t, down: m.from.down + (to.down - m.from.down) * t });
  }, -3);
  return null;
}

/** ce spune scena paginii: primul cadru, linistea de dupa ultimul, imaginea de acum */
function Reports({ onPicture, onShown, onStill }: Pick<RoomCanvasProps, 'onPicture' | 'onShown' | 'onStill'>) {
  const gl = useThree((s) => s.gl), root = useThree((s) => s.scene), camera = useThree((s) => s.camera), invalidate = useThree((s) => s.invalidate);
  const frames = useRef(0), timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined), told = useRef({ onShown, onStill });
  told.current = { onShown, onStill };
  useFrame(() => {
    frames.current += 1;
    /* umbrele se deseneaza in al doilea cadru, deci abia al treilea e intreg */
    if (frames.current < 3) invalidate();
    if (frames.current === 2) requestAnimationFrame(() => told.current.onShown?.());
    if (!told.current.onStill) return;
    clearTimeout(timer.current);
    timer.current = setTimeout(() => told.current.onStill?.(), QUIET_MS);
  });
  useEffect(() => () => clearTimeout(timer.current), []);
  useEffect(() => {
    onPicture?.({
      copy: () => {
        try {
          gl.render(root, camera);
          const from = gl.domElement, to = document.createElement('canvas');
          to.width = from.width;
          to.height = from.height;
          const paper = to.getContext('2d');
          if (!paper || !from.width || !from.height) return null;
          paper.drawImage(from, 0, 0);
          return to;
        } catch {
          return null;
        }
      },
    });
  }, [gl, root, camera, onPicture]);
  return null;
}

function Room({ model, room, visuals, preset, nonce, apart, selected, isolate, tints, accent, clear, arrive = false, onPick, onOpen, numbers, onPicture, onModel, onShown, onStill, onContext }: RoomCanvasProps) {
  const scene = useMemo(() => new RoomScene(fromProduction(model, room, visuals)), [model, room, visuals]);
  useEffect(() => () => scene.dispose(), [scene]);
  useEffect(() => { onModel?.(scene.model); }, [scene, onModel]);
  /* numerele aprinse acum se aseaza la urmatorul cadru */
  const invalidate = useThree((s) => s.invalidate);
  useEffect(() => invalidate(), [numbers, invalidate]);
  const plan = useMemo(() => sceneView([room], visuals).rooms[0], [room, visuals]);
  const pose = useMemo(() => roomPose(apart), [apart]), shell = useMemo(() => wallsBehindBacks(spreadRoom(plan, pose.apart)), [plan, pose.apart]);
  /* lampa si umbra de sub mobila cuprind din prima camera desfacuta pana la capat. Dupa camera de acum, umbra si-ar face la fiecare pas
     al glisorului alte texturi si alte programe pentru placa video (zeci de milisecunde pe pas) */
  const lit = useMemo(() => spreadRoom(plan, 1), [plan]);
  const alone = isolate && selected !== null ? selected : null;
  /* in detaliu se vede doar corpul ramas singur: e intreg si in culorile lui, deci nu si cu placile desfacute sau colorat dupa stare */
  const wanted = pose.open === 0 && !tints ? alone : null;
  const [ready, setReady] = useState<number | null>(null), detailed = wanted !== null && ready === wanted ? wanted : null;
  useEffect(() => {
    if (wanted === null) return;
    const id = setTimeout(() => setReady(wanted), DETAIL_AFTER_MS);
    return () => { clearTimeout(id); setReady(null); };
  }, [wanted]);
  /* cheie noua = umbrele se mai deseneaza o data; miscarea privirii si alegerea nu o schimba */
  const content = useContentKey(scene, pose, detailed, alone);
  return (
    <>
      <SceneLights room={lit} fine content={content} />
      <ShowroomEnvironment>
        <RoomShell room={shell} />
        <RoomStage scene={scene} pose={pose} look={{ selected, isolate, tints, accent }} onPick={onPick} onOpen={onOpen} labels={numbers} detailed={detailed}
          labelSize={(width) => (width < 640 ? { w: 34, h: 24, max: 12 } : { w: 42, h: 28, max: 60 })}>
          {detailed !== null && <DetailedCabinet model={model} id={scene.model.cabinets[detailed].id} visuals={visuals} />}
        </RoomStage>
      </ShowroomEnvironment>
      <Orbit reach={roomFrame(plan).size} smooth />
      <CameraRig room={plan} preset={preset} nonce={nonce} apart={pose.apart} smooth alone={alone !== null} />
      <Lens scene={scene} plan={plan} preset={preset} nonce={nonce} alone={alone !== null} clear={clear} />
      <RoomFlights scene={scene} plan={plan} preset={preset} nonce={nonce} apart={pose.apart} cabinet={alone} arrive={arrive} />
      <Reports onPicture={onPicture} onShown={onShown} onStill={onStill} />
      <ContextWatch onContext={onContext} />
    </>
  );
}

export default function RoomCanvas(props: RoomCanvasProps) {
  const { room, visuals, preset } = props;
  /* doar locul de unde porneste; alta camera din proiect nu face alt context, ci schimba continutul (cheia de mai jos) */
  const [start] = useState(() => presetPosition(sceneView([room], visuals).rooms[0], preset));
  return (
    <Canvas shadows="percentage" dpr={[1, 2]} frameloop="demand" camera={{ fov: ROOM_FOV, near: 0.05, far: 80, position: start }} gl={{ antialias: true, toneMapping: NeutralToneMapping }} style={{ touchAction: 'none' }} data-testid="room3d-canvas">
      <color attach="background" args={[ROOM_GROUND]} />
      <Room key={room.id || 'none'} {...props} />
    </Canvas>
  );
}
