'use client';

import { readRequestStudioSceneData, type RequestStudioSceneDto, type StudioPiece, type StudioPlacement, type StudioRoom, type StudioScene } from '@marketplace/shared';
import { Canvas, useThree } from '@react-three/fiber';
import { Html, OrbitControls } from '@react-three/drei';
import { Camera, Eye, SlidersHorizontal, X } from 'lucide-react';
import { useFormatter, useTranslations } from 'next-intl';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { NeutralToneMapping, Vector3 } from 'three';
import dynamic from 'next/dynamic';
import { useDialogFocus } from '@/hooks/use-dialog-focus';
import { Alert } from '@/components/ui/alert';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { ContactSafeText } from '@/components/ui/contact-safe-text';
import { FilterChips } from '@/components/ui/filter-chips';
import { PieceViewer3dDialog } from '@/components/configurator/piece3d/dynamic';
import { ContextWatch } from '@/components/production3d/context-watch';
import { probeWebGl } from '@/components/production3d/webgl';
import { clientRoomFacts, type OpeningFact, type PieceFact } from '@/components/quoting3d/client-room-facts';
import { LostPicture } from '@/components/quoting3d/lost-picture';
import { plainContactText } from '@/lib/contact-mask';
import { saveBlob } from '@/lib/download';
import { cn } from '@/lib/utils';
import { wallColorOf } from './palette';
import { ShowroomEnvironment } from '../configurator/piece3d/showroom-environment';
import { STUDIO } from '../configurator/piece3d/showroom-gloss';
import { RoomRig, STUDIO_LAMP, useContentKey } from '../configurator/piece3d/showroom-rig';
import { PieceMeshes, RoomFloor, Walls } from './room-canvas';
import { DragDimensions } from './room-dimensions';
import { sunDirection } from './room-specs';
import { fitRoom, viewAngles, type CameraRequest, type CameraView } from './studio-camera';
const HouseCanvas = dynamic(() => import('./house-canvas'), { ssr: false });

// Viewerul READ-ONLY al camerei 3D atasate cererii (feedback PO r3): firma
// (marketplace + fisa de lucru) si clientul vad amplasarea exact cum a
// construit-o clientul in Studio — orbita libera, ZERO editare. Click pe o
// piesa deschide viewerul de configuratie existent (U4), cu dimensiunile ei.
// Langa imagine: camera in cifre (marime, goluri, cat e de la fiecare piesa pana la pereti), aceleasi numere ca pe imagine.

// Piesa din camera, clicabila: click scurt → configuratia ei (viewerul U4).
function ViewerPiece({
  placement,
  piece,
  onOpen,
}: {
  placement: StudioPlacement;
  piece: StudioPiece;
  onOpen: (piece: StudioPiece) => void;
}) {
  const [hovered, setHovered] = useState(false);
  useEffect(() => {
    if (!hovered) return;
    document.body.style.cursor = 'pointer';
    return () => {
      document.body.style.cursor = '';
    };
  }, [hovered]);
  return (
    <group
      position={[placement.x, 0, placement.z]}
      onClick={(e) => {
        e.stopPropagation();
        if (e.delta <= 5) onOpen(piece);
      }}
      onPointerOver={(e) => {
        e.stopPropagation();
        setHovered(true);
      }}
      onPointerOut={() => setHovered(false)}
    >
      <group rotation={[0, (placement.rotation * Math.PI) / 180, 0]}>
        <PieceMeshes piece={piece} />
      </group>
    </group>
  );
}

// Lumina din Studio, dinspre ferestrele camerei. Mobila sta pe loc: umbrele se deseneaza o data, nu la fiecare rotire.
function ViewerLights({ scene, pieces }: { scene: StudioScene; pieces: Readonly<Record<string, StudioPiece>> }) {
  const { widthM, depthM, wallHeightM } = scene.room;
  const sun = useMemo(() => sunDirection(scene.openings), [scene.openings]);
  const content = useContentKey(scene, pieces);
  return <RoomRig width={widthM} depth={depthM} height={wallHeightM} sun={sun} from={STUDIO_LAMP} shadowSize={1024} softness={3} cacheKey={content} floorKey={content} />;
}

const VIEWS: Exclude<CameraView, 'fit'>[] = ['corner', 'front', 'top'];
const FOV = 36;

// Asaza privirea la deschidere, la schimbarea camerei si la apasarea unei vederi; in rest orbita e a omului.
function ViewerRig({ room, sceneId, request }: { room: StudioRoom; sceneId: string; request: CameraRequest }) {
  const camera = useThree((s) => s.camera);
  const controls = useThree((s) => s.controls) as unknown as { target: Vector3; minDistance: number; maxDistance: number; update: () => void } | null;
  const size = useThree((s) => s.size);
  const invalidate = useThree((s) => s.invalidate);
  const framed = useRef('');
  useEffect(() => {
    const key = `${sceneId}|${request.view}|${request.nonce}`;
    if (!controls || size.width < 50 || size.height < 50 || framed.current === key) return;
    const first = !framed.current.startsWith(`${sceneId}|`);
    framed.current = key;
    const view = request.view === 'fit' ? 'corner' : request.view;
    const from = camera.position.clone().sub(controls.target), aspect = size.width / size.height;
    // aceeasi vedere apasata din nou trece la coltul / peretele urmator, ca in Studio
    const angles = first ? viewAngles(view, view === 'corner' ? 0.7 : 0, 0, aspect) : viewAngles(view, Math.atan2(from.x, from.z), Math.acos(from.y / (from.length() || 1)), aspect);
    const pose = fitRoom({ widthM: room.widthM, depthM: room.depthM, heightM: room.wallHeightM, fov: FOV, aspect, cutaway: true, freeY: 0.94, ...angles });
    const flat = pose.distance * Math.sin(pose.polar);
    controls.minDistance = 0.8;
    controls.maxDistance = Math.max(24, pose.distance * 3);
    controls.target.set(0, pose.targetY, 0);
    camera.position.set(flat * Math.sin(pose.azimuth), pose.targetY + pose.distance * Math.cos(pose.polar), flat * Math.cos(pose.azimuth));
    controls.update();
    invalidate();
  }, [camera, controls, invalidate, request, room, sceneId, size.width, size.height]);
  return null;
}

interface Mark { nr: number; at: [number, number, number] }
interface Distance { text: string; at: [number, number, number] }
type SnapshotFn = (caption: string) => HTMLCanvasElement | null;

// Imaginea salvata: ce se vede acum, cu numerele pieselor, distantele piesei alese si numele si marimea camerei dedesubt.
function Snapshot({ marks, distances, fnRef }: { marks: readonly Mark[]; distances: readonly Distance[]; fnRef: { current: SnapshotFn | null } }) {
  const { gl, scene, camera } = useThree();
  useEffect(() => {
    fnRef.current = (caption) => {
      gl.render(scene, camera);
      const shot = gl.domElement, k = shot.width / Math.max(1, shot.clientWidth), band = Math.round(40 * k);
      const out = document.createElement('canvas');
      out.width = shot.width;
      out.height = shot.height + band;
      const ctx = out.getContext('2d');
      if (!ctx) return null;
      const font = getComputedStyle(shot).fontFamily || 'sans-serif';
      ctx.fillStyle = '#f7f3ec';
      ctx.fillRect(0, 0, out.width, out.height);
      ctx.drawImage(shot, 0, 0);
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      const on = (at: Mark['at']): [number, number] => {
        const p = new Vector3(...at).project(camera);
        return [((p.x + 1) / 2) * shot.width, ((1 - p.y) / 2) * shot.height];
      };
      for (const m of distances) {
        const [x, y] = on(m.at);
        ctx.font = `${12 * k}px ${font}`;
        const half = ctx.measureText(m.text).width / 2 + 7 * k;
        ctx.fillStyle = 'rgba(247,243,236,0.94)';
        ctx.fillRect(x - half, y - 10 * k, half * 2, 20 * k);
        ctx.fillStyle = '#5b4632';
        ctx.fillText(m.text, x, y + 0.5 * k);
      }
      for (const m of marks) {
        const [x, y] = on(m.at);
        ctx.beginPath();
        ctx.arc(x, y, 12 * k, 0, Math.PI * 2);
        ctx.fillStyle = '#ffffff';
        ctx.fill();
        ctx.lineWidth = 1.5 * k;
        ctx.strokeStyle = '#7a5638';
        ctx.stroke();
        ctx.fillStyle = '#5b4632';
        ctx.font = `600 ${12 * k}px ${font}`;
        ctx.fillText(String(m.nr), x, y + 0.5 * k);
      }
      ctx.fillStyle = '#3d2f22';
      ctx.font = `${14 * k}px ${font}`;
      ctx.fillText(caption, out.width / 2, shot.height + band / 2, out.width - 24 * k);
      return out;
    };
    return () => { fnRef.current = null; };
  }, [gl, scene, camera, marks, distances, fnRef]);
  return null;
}

export default function RoomViewer3dDialog(props: { scenes: RequestStudioSceneDto[]; onClose: () => void }) {
  const t = useTranslations('Configurator');
  const studio = useTranslations('Studio');
  // o camera salvata gresit nu le ascunde pe celelalte: lipseste doar ea, si fereastra o spune
  const readable = useMemo(() => props.scenes.flatMap((scene) => {
    try { return [{ ...scene, data: readRequestStudioSceneData(scene.data) }]; }
    catch { return []; }
  }), [props.scenes]);
  if (!readable.length) return <Dialog open onOpenChange={(open) => { if (!open) props.onClose(); }}><DialogContent>
    <DialogTitle>{studio('roomViewer.title')}</DialogTitle><DialogDescription>{t('config3d.furniture.invalidSavedConfig')}</DialogDescription>
  </DialogContent></Dialog>;
  return <ValidatedRoomViewer scenes={readable} unreadable={props.scenes.length - readable.length} onClose={props.onClose} />;
}

function ValidatedRoomViewer({
  scenes,
  unreadable,
  onClose,
}: {
  scenes: RequestStudioSceneDto[];
  /** cate camere ale cererii nu s-au putut citi */
  unreadable: number;
  onClose: () => void;
}) {
  const t = useTranslations('Studio');
  const dialogRef = useDialogFocus(onClose);
  const [webgl] = useState(() => probeWebGl());
  // browserul poate lua placa video: camera dispare, deci fereastra o spune si o deseneaza din nou cand o primeste inapoi sau la cerere
  const [life, setLife] = useState({ run: 0, lost: false });
  const restart = useCallback(() => setLife((v) => ({ run: v.run + 1, lost: false })), []);
  const onContext = useCallback((alive: boolean) => (alive ? restart() : setLife((v) => ({ ...v, lost: true }))), [restart]);
  const [index, setIndex] = useState(0);
  const [openPiece, setOpenPiece] = useState<StudioPiece | null>(null);
  const [wholeHouse, setWholeHouse] = useState(() => scenes.some((s) => s.data.house));
  // casa si camera au fiecare scena ei: cand se schimba intre ele, browserul e intrebat din nou daca mai porneste una
  const showHouse = (on: boolean) => {
    if (on === wholeHouse) return;
    const lost = !probeWebGl();
    setWholeHouse(on);
    setLife((v) => ({ run: v.run + 1, lost }));
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);

  useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prev;
    };
  }, []);

  const ts = useTranslations('Scene3d.clientRoom');
  const tv = useTranslations('Scene3d');
  const format = useFormatter();
  const [request, setRequest] = useState<CameraRequest>({ view: 'corner', nonce: 0 });
  const [active, setActive] = useState<string | null>(null);
  const snapshot = useRef<SnapshotFn | null>(null);
  const picture = useRef<HTMLDivElement>(null);
  const showPiece = (id: string) => {
    setActive(active === id ? null : id);
    // pe telefon lista sta sub imagine: distantele se vad abia cu imaginea adusa inapoi in ecran
    if (active !== id) picture.current?.scrollIntoView?.({ block: 'nearest', behavior: window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  };
  const entry = scenes[Math.min(index, scenes.length - 1)];
  const facts = useMemo(() => (entry ? clientRoomFacts(entry.data.scene, entry.data.pieces) : null), [entry]);
  // numarul fiecarei piese, deasupra ei
  const marks = useMemo<Mark[]>(() => (facts?.pieces ?? []).map((p) => {
    const at = entry!.data.scene.placements.find((x) => x.id === p.id)!;
    return { nr: p.nr, at: [at.x, (p.mountedCm + p.heightCm) / 100 + 0.02, at.z] };
  }), [facts, entry]);
  // distantele piesei alese, la mijlocul liniilor desenate de DragDimensions
  const distances = useMemo<Distance[]>(() => {
    const p = entry?.data.scene.placements.find((x) => x.id === active), gaps = facts?.pieces.find((x) => x.id === active)?.gaps;
    if (!entry || !p || !gaps) return [];
    const w = entry.data.scene.room.widthM / 2, d = entry.data.scene.room.depthM / 2;
    return [
      { cm: gaps.W, at: [-w + gaps.W / 200, 0.05, p.z] }, { cm: gaps.E, at: [w - gaps.E / 200, 0.05, p.z] },
      { cm: gaps.N, at: [p.x, 0.05, -d + gaps.N / 200] }, { cm: gaps.S, at: [p.x, 0.05, d - gaps.S / 200] },
    ].flatMap((x) => (x.cm > 1.5 ? [{ text: `${Math.round(x.cm)} cm`, at: x.at as Distance['at'] }] : []));
  }, [entry, facts, active]);
  if (!entry || !facts) return null;
  const { scene, pieces } = entry.data;
  const metres = (v: number) => format.number(v, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const cm = (v: number) => format.number(v, { maximumFractionDigits: 1 });
  const size = ts('size', { width: metres(scene.room.widthM), depth: metres(scene.room.depthM), height: metres(scene.room.wallHeightM) });
  const activePlacement = scene.placements.find((p) => p.id === active);
  const save = () => {
    const name = plainContactText(entry.name);
    const file = name.normalize('NFD').replace(/[^\w\s-]/g, '').trim().replace(/\s+/g, '-').toLowerCase() || `camera-${index + 1}`;
    snapshot.current?.(`${name} · ${size}`)?.toBlob((blob) => { if (blob) saveBlob(blob, `${file}-3d.png`); }, 'image/png');
  };
  const house = scenes.find((s) => s.data.house)?.data.house;
  // fara 3D ramane camera in cifre, deci casa intreaga nu se mai alege
  const houseView = webgl && wholeHouse && house ? house : null;
  const allPieces = Object.assign({}, ...scenes.map((s) => s.data.pieces)) as Record<string, StudioPiece>;

  return createPortal(
    <div
      ref={dialogRef}
      tabIndex={-1}
      role="dialog"
      aria-modal="true"
      aria-label={t('roomViewer.title')}
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-2 backdrop-blur-sm sm:p-4"
      data-testid="room-viewer"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="flex max-h-[92vh] w-full max-w-6xl flex-col overflow-hidden rounded-2xl bg-surface shadow-xl"
      >
        <div className="flex items-center justify-between gap-3 border-b border-border px-4 py-3">
          <div className="min-w-0">
            <h3 className="truncate font-serif text-lg leading-tight">{t('roomViewer.title')}</h3>
            <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
              <Eye className="h-3.5 w-3.5" />
              {t('roomViewer.readOnly')}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t('close')}
            className="grid h-11 w-11 shrink-0 place-items-center rounded-full text-muted-foreground transition-colors hover:bg-walnut-soft hover:text-walnut lg:h-9 lg:w-9"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {unreadable > 0 && <Alert tone="amber" className="mx-3 mt-3 shrink-0 sm:mx-4" data-testid="room-viewer-unreadable">{t('roomViewer.unreadable', { count: unreadable })}</Alert>}
        <div className={cn('min-h-0 overflow-y-auto p-3 sm:p-4', !houseView && 'grid gap-4 lg:grid-cols-[minmax(0,1fr)_21rem] lg:grid-rows-[minmax(0,1fr)] lg:overflow-hidden')}>
          <div className={cn('min-w-0', !houseView && 'lg:flex lg:min-h-0 lg:flex-col lg:overflow-y-auto')}>
          {((webgl && house) || scenes.length > 1) && <div className="mb-3 flex flex-wrap items-center gap-2">
          {webgl && house && <button type="button" className={cn(viewerChip, 'min-h-10 px-4 text-sm', houseView && chipOn)} aria-pressed={Boolean(houseView)} onClick={() => showHouse(!wholeHouse)}>{t('house.3d')}</button>}
          {scenes.length > 1 && (
            <FilterChips
              className="items-center"
              label={t('sceneChipsLabel')}
              // in vederea casei nu e aleasa nicio camera: apasarea pe oricare deschide camera ei
              value={houseView ? null : scenes[index]?.id ?? null}
              onChange={(id) => {
                const i = scenes.findIndex((sc) => sc.id === id);
                if (i < 0) return;
                setIndex(i);
                showHouse(false);
                setActive(null);
              }}
              options={scenes.map((s) => ({ value: s.id, label: <ContactSafeText text={s.name} /> }))}
            />
          )}
          </div>}

          {houseView ? <HouseCanvas house={houseView} scenes={scenes.map((s) => s.data.scene)} pieces={allPieces} onPiece={setOpenPiece} /> : webgl ? (
            <>
            <div className="mb-3 flex flex-wrap items-center gap-2">
              <div role="group" aria-label={tv('views')} className="flex flex-wrap gap-1.5">
                {VIEWS.map((view) => (
                  <button key={view} type="button" className={cn(viewerChip, request.view === view && chipOn)} aria-pressed={request.view === view}
                    onClick={() => setRequest((r) => ({ view, nonce: r.nonce + 1 }))} data-testid={`room-viewer-${view}`}>
                    {tv(`preset.${view}`)}
                  </button>
                ))}
              </div>
              <button type="button" className={cn(viewerChip, 'gap-1.5 disabled:opacity-50 sm:ml-auto')} onClick={save} disabled={life.lost} data-testid="room-viewer-save">
                <Camera className="h-3.5 w-3.5" aria-hidden />
                {ts('save')}
              </button>
            </div>
            <div ref={picture} role={life.lost ? 'group' : 'img'} aria-label={ts('picture', { room: plainContactText(entry.name), count: facts.pieces.length })} className="relative h-[min(320px,calc(92dvh-9rem))] w-full shrink-0 overflow-hidden rounded-xl border border-border-2 sm:h-[min(460px,calc(92dvh-9rem))] lg:h-auto lg:min-h-[min(56vh,560px)] lg:flex-1">
              <Canvas
                key={life.run}
                style={{ position: 'absolute', inset: 0 }}
                shadows="percentage"
                dpr={[1, 1.75]}
                frameloop="demand"
                camera={{ fov: FOV, near: 0.05, far: 200 }}
                gl={{ antialias: true, toneMapping: NeutralToneMapping }}
                data-testid="room-viewer-canvas"
              >
                <color attach="background" args={['#f7f3ec']} />
                {/* lumina Studioului (room-canvas.tsx): firma vede culorile pe care le-a vazut clientul */}
                <ViewerLights scene={scene} pieces={pieces} />
                <RoomFloor room={scene.room} />
                <ShowroomEnvironment overview exposure={STUDIO.exposure}><Walls
                  room={scene.room}
                  openings={scene.openings}
                  color={wallColorOf(scene.room.wallColor)}
                />
                {scene.placements.map((p) => {
                  const piece = pieces[p.pieceId];
                  if (!piece) return null;
                  return (
                    <ViewerPiece key={p.id} placement={p} piece={piece} onOpen={setOpenPiece} />
                  );
                })}
                {activePlacement && pieces[activePlacement.pieceId] && <DragDimensions placement={activePlacement} piece={pieces[activePlacement.pieceId]} room={scene.room} />}
                </ShowroomEnvironment>
                {!life.lost && marks.map((m) => (
                  <Html key={m.nr} center position={m.at} zIndexRange={[4, 0]} style={{ pointerEvents: 'none' }}>
                    <span className="grid h-6 w-6 place-items-center rounded-full border border-walnut bg-surface text-xs font-semibold text-walnut-deep shadow-sm">{m.nr}</span>
                  </Html>
                ))}
                <OrbitControls
                  makeDefault
                  enableDamping={false}
                  enablePan
                  minPolarAngle={0}
                  maxPolarAngle={Math.PI / 2 - 0.08}
                />
                <ViewerRig room={scene.room} sceneId={entry.id} request={request} />
                <Snapshot marks={marks} distances={distances} fnRef={snapshot} />
                <ContextWatch onContext={onContext} />
              </Canvas>
              {life.lost && <LostPicture onRetry={restart} />}
            </div>
            </>
          ) : (
            <p className="p-6 text-sm text-muted-foreground">{t('roomViewer.webglMissing')}</p>
          )}

          <p className="mt-2 text-xs leading-relaxed text-muted-foreground">
            {t('roomViewer.hint')}
          </p>
          </div>

          {!houseView && (
            <aside className="min-w-0 space-y-4 text-sm lg:min-h-0 lg:overflow-y-auto lg:pr-1" aria-label={ts('facts')} data-testid="room-viewer-facts">
              <section>
                <h4 className="heading-card">{ts('facts')}</h4>
                <p className="mt-1">{size}</p>
                <p className="text-xs text-muted-foreground">{ts('area', { area: metres(facts.areaM2) })}</p>
              </section>
              <section>
                <h4 className="heading-card">{ts('openings')}</h4>
                <p className="mt-1 text-xs text-muted-foreground">{ts(facts.walls.length ? 'openingsHint' : 'noOpenings')}</p>
                {facts.walls.map(({ wall, openings }) => (
                  <div key={wall} className="mt-2">
                    <h5 className="text-xs font-medium text-muted-foreground">{ts(`walls.${wall}`)}</h5>
                    <ul className="mt-1 space-y-1.5">{openings.map((o) => <OpeningRow key={o.id} o={o} cm={cm} />)}</ul>
                  </div>
                ))}
              </section>
              <section>
                <h4 className="heading-card">{ts('pieces')}</h4>
                {facts.pieces.length > 0 && <p className="mt-1 text-xs text-muted-foreground">{ts('piecesHint')}</p>}
                <ul className="mt-2 space-y-2">
                  {facts.pieces.map((p) => (
                    <PieceRow key={p.id} p={p} cm={cm} active={active === p.id} onShow={() => showPiece(p.id)} onOpen={() => setOpenPiece(p.piece)} />
                  ))}
                </ul>
              </section>
            </aside>
          )}
        </div>
      </div>

      {/* click pe piesa → viewerul de configuratie existent, peste camera */}
      {openPiece && (
        <PieceViewer3dDialog
          piece={openPiece.kind}
          config={openPiece.config}
          onClose={() => setOpenPiece(null)}
        />
      )}
    </div>,
    document.body,
  );
}

const chipOn = 'border-walnut bg-walnut text-primary-foreground hover:bg-walnut';
const viewerChip = 'inline-flex min-h-9 items-center rounded-full border border-border-2 bg-surface px-3 text-xs text-foreground transition-colors hover:bg-walnut-soft max-lg:min-h-11';

function OpeningRow({ o, cm }: { o: OpeningFact; cm: (v: number) => string }) {
  const t = useTranslations('Studio');
  const ts = useTranslations('Scene3d.clientRoom');
  const door = o.kind === 'DOOR' || o.kind === 'DOOR_DOUBLE';
  return (
    <li>
      <span className="block">
        {t(`openings.${o.kind}`)}
        {o.kind !== 'OUTLET' && <span className="tabular-nums"> {ts('openingSize', { width: cm(o.widthCm), height: cm(o.heightCm) })}</span>}
        {!door && <span className="tabular-nums">, {ts('sill', { height: cm(o.sillCm) })}</span>}
      </span>
      <span className="block text-xs tabular-nums text-muted-foreground">{ts('ends', { left: cm(o.leftCm), right: cm(o.rightCm) })}</span>
    </li>
  );
}

function PieceRow({ p, cm, active, onShow, onOpen }: { p: PieceFact; cm: (v: number) => string; active: boolean; onShow: () => void; onOpen: () => void }) {
  const ts = useTranslations('Scene3d.clientRoom');
  return (
    <li className={cn('flex items-stretch rounded-lg border border-border-2', active && 'border-walnut bg-walnut-soft')}>
      <button type="button" aria-pressed={active} title={ts('show')} onClick={onShow} data-testid={`room-viewer-piece-${p.nr}`}
        className="flex min-w-0 flex-1 gap-2.5 rounded-l-lg px-2.5 py-2 text-left transition-colors hover:bg-walnut-soft">
        <span className="mt-0.5 grid h-6 w-6 shrink-0 place-items-center rounded-full border border-walnut bg-surface text-xs font-semibold text-walnut-deep">{p.nr}</span>
        <span className="min-w-0">
          <span className="block break-words font-medium"><ContactSafeText text={p.piece.name} /></span>
          <span className="block text-xs tabular-nums">
            {ts('pieceSize', { width: cm(p.widthCm), height: cm(p.heightCm), depth: cm(p.depthCm) })}
            {p.mountedCm > 0 && <>, {ts('mounted', { height: cm(p.mountedCm) })}</>}
          </span>
          <span className="block text-xs tabular-nums text-muted-foreground">{ts('gaps', { back: cm(p.gaps.N), right: cm(p.gaps.E), front: cm(p.gaps.S), left: cm(p.gaps.W) })}</span>
        </span>
      </button>
      <button type="button" onClick={onOpen} title={ts('openPiece')} aria-label={ts('openPieceNamed', { nr: p.nr })}
        className="grid w-11 shrink-0 place-items-center rounded-r-lg border-l border-border-2 text-muted-foreground transition-colors hover:bg-walnut-soft hover:text-walnut">
        <SlidersHorizontal className="h-4 w-4" aria-hidden />
      </button>
    </li>
  );
}
