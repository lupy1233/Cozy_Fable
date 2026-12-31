'use client';

import type { SceneRoom, SceneVisuals } from '@marketplace/pricing';
import { ArrowRight, ChevronDown, Eye, EyeOff, FlipHorizontal2, Hash, ImageDown, Maximize2, Minimize2, Pause, Play, Rotate3d, RotateCcw } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { memo, useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import type { QuotingDraft } from '@marketplace/shared';
import { ArButton } from '@/components/production3d/ar-button';
import type { RoomModel } from '@/components/production3d/room-boards';
import { RoomViewer, type RoomPicture, type RoomViewerProps } from '@/components/production3d/room-viewer';
import { useFullBox } from '@/components/production3d/use-full-box';
import { toast } from '@/components/ui/toaster';
import { useMediaQuery } from '@/components/ui/use-media-query';
import { useProjectVersion } from '@/hooks/use-quoting-version';
import { saveBlob } from '@/lib/download';
import { holeCounts, pieceCount, plainText, type Cabinet, type CabinetState, type ProductionIndex } from '@/lib/quoting/production-model';
import { draftRooms, roomEntries, versionRooms, type RoomEntry } from '@/lib/quoting/production-room';
import type { WorkspaceCabinetView } from '@/lib/quoting/types';
import { Btn } from '../../../admin/_ui';
import { Segmented, StateIcon, moveFocus, useProductionText } from './bits';
import type { PageSize } from './flow-tab';
import '@/components/production3d/range.css';
import './cabinets.css';

// docs/23 — „Toată camera”: corpurile din Productie la locul lor din oferta. O apasare alege un corp, a doua il deschide in
// „Corp”; „Izolează” il lasa singur; „Desfă camera” departeaza intai corpurile, apoi le desface placile. Aceleasi corpuri stau
// si in lista de alaturi (pe telefon, dedesubt), deci tot ce se face cu degetul in imagine se face si de la tastatura.

/** din ce se afla locul corpurilor: ciorna de pe ecran si calculul ei de pret (o versiune inghetata se cere de la server) */
export interface RoomFrom {
  projectId: string;
  draft: QuotingDraft;
  cabinets: readonly WorkspaceCabinetView[] | undefined;
}

/** ce tine minte pagina despre camera, si cat timp e deschis un corp al ei */
export interface RoomUi {
  /** camera aleasa; null = cea in care sta corpul de acum */
  room: string | null;
  /** corpul de acum e ales si in imagine */
  picked: boolean;
  /** care dintre bucatile la fel */
  copy: number;
  apart: number;
  isolate: boolean;
  colors: 'materials' | 'state';
  numbers: boolean;
  view: { preset: Preset; nonce: number };
}
type Preset = RoomViewerProps['preset'];
export const ROOM_START: RoomUi = { room: null, picked: false, copy: 0, apart: 0, isolate: false, colors: 'materials', numbers: true, view: { preset: 'corner', nonce: 0 } };

/* culorile din 3D, cele mai apropiate de --adm-action si de semnele starilor; pe ecran starea se spune si in cuvinte */
const ACCENT = '#855232';
const STATE_TINT: Record<CabinetState, string | null> = { READY: '#eae1d1', WARN: '#d8a23c', ERROR: '#b4493b', CUT_ONLY: '#a5937f', BOUGHT: null };
const STATES: CabinetState[] = ['READY', 'WARN', 'ERROR', 'CUT_ONLY'];
const PRESETS: Preset[] = ['corner', 'front', 'top'];
const NO_VIEWS: readonly WorkspaceCabinetView[] = [];
/* ce sta peste imagine (cabinets.css): butoanele sus, nota sau corpul ales jos; mobila incape intre ele */
const CLEAR = { top: 62, bottom: 40 }, CLEAR_PHONE = { top: 62, bottom: 80 };
/* cat de mult pe langa un numar se poate apasa, in pixeli */
const LABEL_SLACK = 8;

/* ------------------------------ camerele ------------------------------ */
export interface ProductionRooms {
  /** null = inca nu se stie */
  rooms: SceneRoom[] | null;
  failed: boolean;
  retry: () => void;
}
/** camerele calculului de pe ecran; `wanted` = se vad acum (o versiune inghetata se cere abia atunci) */
export function useProductionRooms(index: ProductionIndex, from: RoomFrom, wanted: boolean): ProductionRooms {
  const { projectId, draft, cabinets = NO_VIEWS } = from, { versionNo } = index.dto;
  const { data, isError, refetch } = useProjectVersion(projectId, versionNo, wanted);
  const rooms = useMemo(() => {
    if (!wanted) return null;
    if (versionNo === null) return draftRooms(index, draft, cabinets);
    return data ? versionRooms(index, data.data, data.result) : null;
  }, [wanted, versionNo, index, draft, cabinets, data]);
  const retry = useCallback(() => void refetch(), [refetch]);
  return { rooms, failed: !rooms && versionNo !== null && isError, retry };
}

/** camera de aratat: cea a corpului ales, altfel cea ceruta, altfel cea a corpului de acum */
export function roomOf(rooms: readonly SceneRoom[], ui: Pick<RoomUi, 'room' | 'picked'>, cabinetId: string): SceneRoom | null {
  const own = rooms.find((r) => r.items.some((i) => i.cabinetId === cabinetId));
  return (ui.picked ? own : undefined) ?? rooms.find((r) => r.id === ui.room) ?? own ?? rooms[0] ?? null;
}
/** numele camerei, ca in lista corpurilor */
export function useRoomName(index: ProductionIndex): (room: SceneRoom) => string {
  const t = useTranslations('Quoting.production.list');
  return useCallback((room) => room.items.map((i) => index.cabinets.get(i.cabinetId)?.roomName).find(Boolean) ?? t('noRoom'), [index, t]);
}
/** in camera, bratul acestui corp de colt e pe stanga: productia il construieste pe dreapta (docs/23) */
export const cornerIsLeft = (index: ProductionIndex, rooms: readonly SceneRoom[] | null, cabinetId: string): boolean =>
  !!rooms?.some((r) => roomEntries(index, r).some((e) => e.cabinet.id === cabinetId && e.flags.includes('CORNER_HAND')));

/* ------------------------------ randul de sus ------------------------------ */
/** camera aratata: titlu cand e una, butoane cand incap, altfel lista telefonului. Nu se redeseneaza cat merge „Desfă camera” */
export const RoomPick = memo(function RoomPick({ index, rooms, room, size, onRoom }: { index: ProductionIndex; rooms: readonly SceneRoom[]; room: SceneRoom; size: PageSize; onRoom: (id: string) => void }) {
  const t = useTranslations('Quoting.production');
  const nameOf = useRoomName(index);
  const heading = (
    <h2 className="adm-pr-rm-title">
      <span>{nameOf(room)}</span> {size !== 'L' && rooms.length > 1 && <ChevronDown size={17} aria-hidden />}
      <small>{t('counts.cabinets', { n: roomEntries(index, room).length })}</small>
    </h2>
  );
  if (rooms.length === 1) return heading;
  if (size === 'L' && rooms.length <= 4) {
    return (
      <>
        <h2 className="sr-only">{nameOf(room)}</h2>
        <Segmented label={t('room.rooms')} value={room.id} options={rooms.map((r) => ({ value: r.id, label: nameOf(r) }))} onChange={onRoom} testId="room-pick" />
      </>
    );
  }
  return (
    <span className="adm-pr-rm-select">
      {heading}
      <select value={room.id} onChange={(e) => onRoom(e.target.value)} aria-label={t('room.pick')} data-testid="room-pick">
        {rooms.map((r) => (
          <option key={r.id} value={r.id}>
            {nameOf(r)}
          </option>
        ))}
      </select>
    </span>
  );
});
export function RoomColors({ value, onChange }: { value: RoomUi['colors']; onChange: (v: RoomUi['colors']) => void }) {
  const t = useTranslations('Quoting.production.room');
  return <Segmented label={t('colors')} value={value} options={(['materials', 'state'] as const).map((v) => ({ value: v, label: t(v) }))} onChange={onChange} testId="room-colors" />;
}

/* ------------------------------ camera ------------------------------ */
interface RoomViewProps {
  index: ProductionIndex;
  room: SceneRoom;
  visuals: SceneVisuals;
  size: PageSize;
  stale: boolean;
  /** corpul de acum al paginii; `ui.picked` spune daca e ales si aici */
  cabinet: Cabinet;
  ui: RoomUi;
  onUi: (change: Partial<RoomUi>) => void;
  onCabinet: (id: string) => void;
  onOpen: (id: string) => void;
}
export function RoomView({ index, room, visuals, size, stale, cabinet, ui, onUi, onCabinet, onOpen }: RoomViewProps) {
  const t = useTranslations('Quoting.production.room');
  const v3 = useTranslations('Production3d');
  const x = useProductionText();
  const name = useRoomName(index)(room);
  const stage = useRef<HTMLDivElement>(null);
  const numbers = useRef<HTMLDivElement>(null);
  const picture = useRef<RoomPicture | null>(null);
  const [model, setModel] = useState<RoomModel | null>(null);
  const { full, toggle: toggleFull, leave: leaveFull } = useFullBox(stage, size === 'S');
  const entries = useMemo(() => roomEntries(index, room), [index, room]);
  const at = ui.picked ? entries.findIndex((e) => e.cabinet.id === cabinet.id && e.copy === ui.copy) : -1;
  const chosen = at < 0 ? null : at;
  const isolate = ui.isolate && chosen !== null;
  const tints = useMemo(() => (ui.colors === 'state' ? entries.map((e) => STATE_TINT[index.stateOf(e.cabinet.id)]) : null), [ui.colors, entries, index]);

  /* apasarea vine din canvas, care tine minte functia: citeste mereu ce e ales acum */
  const now = useRef({ chosen, entries, onOpen, onCabinet, onUi });
  now.current = { chosen, entries, onOpen, onCabinet, onUi };
  const choose = useCallback((i: number | null) => {
    const { chosen, entries, onOpen, onCabinet, onUi } = now.current;
    if (i === null) return onUi({ picked: false, isolate: false });
    const e = entries[i];
    if (!e) return;
    if (i === chosen) return onOpen(e.cabinet.id);
    onCabinet(e.cabinet.id);
    onUi({ picked: true, copy: e.copy, isolate: false });
  }, []);
  /* numerele nu se acopera intre ele, deci unul poate sta putin alaturi de corpul lui: cine apasa pe numar vrea corpul acelui numar */
  const finger = useRef<{ x: number; y: number } | null>(null);
  const meant = useCallback((hit: number | null): number | null => {
    const at = finger.current;
    finger.current = null;
    if (!at) return hit;
    const label = (slack: number) => [...(numbers.current?.querySelectorAll<HTMLElement>('[data-cabinet]') ?? [])].find((el) => {
      const b = el.getBoundingClientRect();
      return el.style.visibility === 'visible' && at.x >= b.left - slack && at.x <= b.right + slack && at.y >= b.top - slack && at.y <= b.bottom + slack;
    });
    /* pe langa corpuri, si putin langa numar inseamna tot numarul */
    const el = label(0) ?? (hit === null ? label(LABEL_SLACK) : undefined);
    return el ? Number(el.dataset.cabinet) : hit;
  }, []);
  const tap = useCallback((hit: number | null) => choose(meant(hit)), [choose, meant]);
  const open = useCallback((hit: number) => { const e = now.current.entries[meant(hit) ?? hit]; if (e) now.current.onOpen(e.cabinet.id); }, [meant]);
  const onPicture = useCallback((p: RoomPicture) => { picture.current = p; }, []);

  /* Escape strange pe rand: imaginea mare, corpul izolat, alegerea; abia apoi inchide Producția */
  useEffect(() => {
    if (full !== 'page' && !isolate && chosen === null) return;
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented || e.isComposing || document.fullscreenElement) return;
      if (!stage.current || stage.current.closest('[hidden], [data-covered], [data-finder]')) return;
      if (e.target instanceof Element && e.target.closest('[role="dialog"], [role="menu"]')) return;
      e.preventDefault();
      if (full === 'page') leaveFull();
      else onUi(isolate ? { isolate: false } : { picked: false });
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [full, isolate, chosen, leaveFull, onUi]);

  const save = () => {
    const shot = picture.current?.copy();
    if (shot && ui.numbers) drawNumbers(shot, numbers.current);
    const failed = () => toast.error(v3('saveFailed'));
    if (!shot) return failed();
    shot.toBlob((blob) => (blob ? saveBlob(blob, `${plainText(name).replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || v3('ar.fileRoom')}-3d.png`) : failed()), 'image/png');
  };

  const entry = chosen === null ? null : entries[chosen];
  const compact = size === 'S' || full !== 'no', legendHere = ui.colors === 'state' && size !== 'S';
  const FullIcon = full === 'no' ? Maximize2 : Minimize2;
  const ar = model && (
    <ArButton
      what={{ room: model }}
      render={(button, text) => (
        <Btn {...button} className="adm-pr-cb-ar" title={text.hint}>
          <Rotate3d size={17} aria-hidden />
          <span>
            {text.label}
            <small>{text.hint}</small>
          </span>
        </Btn>
      )}
    />
  );
  return (
    <div className="adm-pr-rm" data-testid="production-room" data-size={size}>
      <div ref={stage} className="adm-pr-rm-stage" data-full={full === 'no' ? undefined : full}>
        <div className="adm-pr-rm-scene" onPointerUpCapture={(e) => { finger.current = { x: e.clientX, y: e.clientY }; }}>
          <RoomViewer
            label={t('canvas', { room: name, count: entries.length })}
            model={index.dto.model}
            room={room}
            visuals={visuals}
            preset={ui.view.preset}
            nonce={ui.view.nonce}
            apart={ui.apart}
            selected={chosen}
            isolate={isolate}
            tints={tints}
            accent={ACCENT}
            clear={size === 'S' ? CLEAR_PHONE : CLEAR}
            onPick={tap}
            onOpen={open}
            numbers={ui.numbers ? numbers : undefined}
            onPicture={onPicture}
            onModel={setModel}
          />
          {ui.numbers && (
            <div ref={numbers} className="adm-pr-rm-numbers" aria-hidden>
              {entries.map((e, i) => (
                <span key={`${e.cabinet.id}/${e.copy}`} data-cabinet={i} data-on={i === chosen || undefined}>
                  {e.cabinet.no}
                </span>
              ))}
            </div>
          )}
          <div role="group" aria-label={v3('views.label')} className="adm-pr-seg adm-pr-rm-views">
            {PRESETS.map((preset) => (
              <button key={preset} type="button" aria-pressed={ui.view.preset === preset} onClick={() => onUi({ view: { preset, nonce: ui.view.nonce + 1 } })} data-testid={`room-view-${preset}`}>
                {t(`preset.${preset}`)}
              </button>
            ))}
          </div>
          <div className="adm-pr-rm-tools">
            <Tool label={t('numbers')} pressed={ui.numbers} onClick={() => onUi({ numbers: !ui.numbers })} testId="room-numbers"><Hash aria-hidden /></Tool>
            {size !== 'S' && <Tool label={v3('save')} onClick={save} testId="room-save"><ImageDown aria-hidden /></Tool>}
            <Tool label={v3(full === 'no' ? 'fullscreen' : 'exitFullscreen')} onClick={() => void toggleFull()} testId="room-full"><FullIcon aria-hidden /></Tool>
          </div>
          <div className="adm-pr-rm-notes">
            {legendHere && <StateLegend index={index} entries={entries} />}
            {(room.approximate || (!legendHere && (!compact || !entry))) && (
              <p>
                <span>{t(room.approximate ? 'approximate' : 'placement')}</span>
                {compact && !entry && <span data-tap>{t('tap')}</span>}
              </p>
            )}
            {compact && entry && <ChosenRow index={index} entry={entry} isolate={isolate} onIsolate={() => onUi({ isolate: !isolate })} onOpen={onOpen} />}
          </div>
        </div>
        <ApartBar value={ui.apart} onChange={onUi}>{size !== 'S' && ar}</ApartBar>
      </div>
      <aside className="adm-pr-rm-side" data-stale={stale || undefined}>
        {size === 'S' ? (
          <div className="adm-pr-rm-more">
            {entry?.flags.includes('CORNER_HAND') && <CornerNote />}
            <RoomColors value={ui.colors} onChange={(colors) => onUi({ colors })} />
            {ui.colors === 'state' && <StateLegend index={index} entries={entries} show />}
            {ar}
          </div>
        ) : entry ? (
          <ChosenCard index={index} entry={entry} total={entries.filter((e) => e.cabinet.id === entry.cabinet.id).length} isolate={isolate} onIsolate={() => onUi({ isolate: !isolate })} onOpen={onOpen} />
        ) : (
          <RoomCard index={index} entries={entries} name={name} />
        )}
        <RoomList index={index} entries={entries} name={name} chosen={entry?.cabinet.id ?? null} onChoose={choose} />
      </aside>
      <p className="sr-only" aria-live="polite">{entry ? t('chosen', { no: entry.cabinet.no, name: x.cabinetName(entry.cabinet) }) : ''}</p>
    </div>
  );
}

function Tool({ label, pressed, onClick, children, testId }: { label: string; pressed?: boolean; onClick: () => void; children: ReactNode; testId: string }) {
  return (
    <button type="button" className="adm-pr-rm-tool" aria-label={label} title={label} aria-pressed={pressed} onClick={onClick} data-testid={testId}>
      {children}
    </button>
  );
}

/* numerele de pe ecran sunt HTML: pe imaginea salvata se deseneaza in acelasi loc */
function drawNumbers(shot: HTMLCanvasElement, layer: HTMLElement | null): void {
  const paper = shot.getContext('2d'), area = layer?.getBoundingClientRect();
  if (!paper || !layer || !area?.width) return;
  const k = shot.width / area.width;
  paper.textAlign = 'center';
  paper.textBaseline = 'middle';
  for (const el of layer.querySelectorAll<HTMLElement>('[data-cabinet]')) {
    if (el.style.visibility !== 'visible') continue;
    const b = el.getBoundingClientRect(), x = (b.left - area.left) * k, y = (b.top - area.top) * k, w = b.width * k, h = b.height * k, on = el.dataset.on !== undefined;
    paper.beginPath();
    if (paper.roundRect) paper.roundRect(x, y, w, h, h / 2);
    else paper.rect(x, y, w, h);
    paper.fillStyle = on ? ACCENT : '#fffdf9';
    paper.fill();
    paper.lineWidth = 1.2 * k;
    paper.strokeStyle = on ? '#ffffff' : 'rgb(133 82 50 / 0.45)';
    paper.stroke();
    paper.fillStyle = on ? '#ffffff' : '#241c15';
    paper.font = `650 ${13 * k}px ${getComputedStyle(el).fontFamily}`;
    paper.fillText(el.textContent ?? '', x + w / 2, y + h / 2 + 0.5 * k);
  }
}

/* ------------------------------ „Desfă camera” ------------------------------ */
const PLAY_MS = 6200;
const soft = (x: number) => x * x * (3 - 2 * x);
/* corpurile se departeaza, o clipa de ragaz, apoi se desfac placile */
const along = (p: number) => (p < 0.42 ? 0.5 * soft(p / 0.42) : p < 0.56 ? 0.5 : 0.5 + 0.5 * soft((p - 0.56) / 0.44));
const momentOf = (value: number) => { for (let p = 0; p < 1; p += 0.005) if (along(p) >= value) return p; return 1; };

function ApartBar({ value, onChange, children }: { value: number; onChange: (change: Partial<RoomUi>) => void; children?: ReactNode }) {
  const t = useTranslations('Quoting.production.room');
  const calm = useMediaQuery('(prefers-reduced-motion: reduce)');
  const [playing, setPlaying] = useState(false);
  const latest = useRef({ value, onChange });
  latest.current = { value, onChange };
  useEffect(() => {
    if (!playing) return;
    const back = latest.current.value >= 1;
    let p = momentOf(latest.current.value), last = 0, id = 0;
    const step = (now: number) => {
      /* dupa o pauza a browserului (fila ascunsa) nu sare inainte */
      const dt = last ? Math.min(50, now - last) : 0;
      last = now;
      p = Math.min(1, Math.max(0, p + (back ? -1 : 1) * (dt / PLAY_MS)));
      latest.current.onChange({ apart: along(p) });
      if (p === (back ? 0 : 1)) setPlaying(false);
      else id = requestAnimationFrame(step);
    };
    const away = () => { if (document.hidden) setPlaying(false); };
    id = requestAnimationFrame(step);
    document.addEventListener('visibilitychange', away);
    return () => { cancelAnimationFrame(id); document.removeEventListener('visibilitychange', away); };
  }, [playing]);
  const set = (next: number) => { setPlaying(false); onChange({ apart: Math.min(1, Math.max(0, next)) }); };
  const percent = Math.round(value * 100), half = percent <= 50 ? percent * 2 : percent * 2 - 100;
  const place = percent === 0 ? 'whole' : percent <= 50 ? 'cabinets' : 'boards';
  const onKeyDown = (e: KeyboardEvent) => {
    const by = e.key === 'ArrowRight' || e.key === 'ArrowUp' ? 5 : e.key === 'ArrowLeft' || e.key === 'ArrowDown' ? -5 : 0;
    if (!by || e.ctrlKey || e.metaKey || e.altKey) return;
    e.preventDefault();
    set((Math.round(percent / 5) * 5 + by) / 100);
  };
  const Icon = playing ? Pause : value >= 1 ? RotateCcw : Play;
  return (
    <div className="adm-pr-rm-apart" data-testid="room-apart">
      {!calm && (
        <button type="button" className="adm-pr-rm-play" onClick={() => setPlaying((p) => !p)} aria-label={t(playing ? 'stop' : value >= 1 ? 'together' : 'play')} title={t(playing ? 'stop' : value >= 1 ? 'together' : 'play')} data-testid="room-play">
          <Icon aria-hidden />
        </button>
      )}
      <label className="adm-pr-rm-slider" data-place={place}>
        <b>{t('apart')}</b>
        <input
          type="range"
          className="p3-range"
          min={0}
          max={100}
          step={1}
          value={percent}
          onChange={(e) => set(Number(e.currentTarget.value) / 100)}
          onKeyDown={onKeyDown}
          aria-label={t('apart')}
          aria-valuetext={t(`apartAt.${place}`, { value: half })}
          style={{ '--at': `${percent}%` } as React.CSSProperties}
          data-testid="room-slider"
        />
        <span className="adm-pr-rm-marks" aria-hidden>
          <span data-on={place === 'whole' || undefined}>{t('mark.whole')}</span>
          <span data-on={place === 'cabinets' || undefined}>{t('mark.cabinets')}</span>
          <span data-on={place === 'boards' || undefined}>{t('mark.boards')}</span>
        </span>
      </label>
      {children}
    </div>
  );
}

/* ------------------------------ corpul ales ------------------------------ */
interface ChosenProps {
  index: ProductionIndex;
  isolate: boolean;
  onIsolate: () => void;
  onOpen: (id: string) => void;
}
function useFacts(index: ProductionIndex) {
  const t = useTranslations('Quoting.production.counts');
  return (cabinets: readonly Cabinet[]) => {
    const parts = cabinets.flatMap((c) => index.partsOf(c.id));
    return [t('pieces', { n: pieceCount(parts) }), t('holes', { n: parts.reduce((s, p) => s + holeCounts(p).total * p.quantity, 0) })].join(' · ');
  };
}
export function CornerNote({ className }: { className?: string }) {
  const t = useTranslations('Quoting.production.room');
  return (
    <p className={`adm-pr-rm-corner${className ? ` ${className}` : ''}`} data-testid="corner-left">
      <FlipHorizontal2 size={17} aria-hidden />
      <span>{t('cornerLeft')}</span>
    </p>
  );
}

/** „Verificări”: corpurile de colt care in camera sunt pe stanga. Se afla doar in pagina, din asezarea ofertei; calculul de
 *  productie si amprenta lui nu stiu de ele */
export function LeftCorners({ index, from, onShow }: { index: ProductionIndex; from: RoomFrom; onShow: (cabinetId: string) => void }) {
  const corners = index.dto.model.cabinets.filter((c) => c.shape === 'colt');
  const { rooms } = useProductionRooms(index, from, corners.length > 0);
  const left = corners.filter((c) => cornerIsLeft(index, rooms, c.id));
  if (!left.length) return null;
  return (
    <div className="adm-pr-rm-corners" data-testid="checks-corner-left">
      <CornerNote />
      {left.map((c) => (
        <Btn key={c.id} onClick={() => onShow(c.id)}>
          {c.no}
          <ArrowRight size={16} aria-hidden />
        </Btn>
      ))}
    </div>
  );
}

function ChosenCard({ index, entry: { cabinet, copy, flags }, total, isolate, onIsolate, onOpen }: ChosenProps & { entry: RoomEntry; total: number }) {
  const t = useTranslations('Quoting.production');
  const x = useProductionText();
  const facts = useFacts(index);
  const state = index.stateOf(cabinet.id);
  return (
    <section className="adm-pr-rm-card" data-chosen aria-label={`${cabinet.no} ${x.cabinetName(cabinet)}`} data-testid="room-chosen" data-cabinet={cabinet.no}>
      <div className="adm-pr-rm-cardhead">
        <b>{cabinet.no}</b>
        <span className="adm-pr-rm-word" title={t(`stateHint.${state}`)}>
          <StateIcon state={state} label={t(`state.${state}`)} />
          <span aria-hidden>{t(`state.${state}`)}</span>
        </span>
      </div>
      <h3>{x.cabinetName(cabinet)}</h3>
      <p className="adm-pr-rm-size">
        {x.cabinetSize(index, cabinet)} mm{total > 1 ? ` · ${t('room.copy', { n: copy + 1, total })}` : ''}
      </p>
      <p>{facts([cabinet])}</p>
      {flags.includes('CORNER_HAND') && <CornerNote />}
      <div className="adm-pr-rm-do">
        <Btn variant="primary" onClick={() => onOpen(cabinet.id)} data-testid="room-open">
          {t('room.open')}
          <ArrowRight size={17} aria-hidden />
        </Btn>
        <Btn onClick={onIsolate} data-testid="room-isolate">
          {isolate ? <EyeOff size={17} aria-hidden /> : <Eye size={17} aria-hidden />}
          {t(isolate ? 'room.showRest' : 'room.isolate')}
        </Btn>
      </div>
    </section>
  );
}

/** telefon si ecran complet: corpul ales pe un singur rand, peste marginea de jos a imaginii, care ramane pe loc */
function ChosenRow({ index, entry: { cabinet }, isolate, onIsolate, onOpen }: ChosenProps & { entry: RoomEntry }) {
  const t = useTranslations('Quoting.production');
  const x = useProductionText();
  const state = index.stateOf(cabinet.id);
  return (
    <div className="adm-pr-rm-row" data-testid="room-chosen" data-cabinet={cabinet.no}>
      <div className="adm-pr-rm-rowtext">
        <p>
          <b>{cabinet.no}</b> {x.cabinetName(cabinet)}
        </p>
        <p>
          <StateIcon state={state} label={t(`state.${state}`)} /> {x.cabinetSize(index, cabinet)}
        </p>
      </div>
      <button type="button" className="adm-pr-rm-tool" data-on={isolate || undefined} aria-label={t(isolate ? 'room.showRest' : 'room.isolate')} title={t(isolate ? 'room.showRest' : 'room.isolate')} onClick={onIsolate} data-testid="room-isolate">
        {isolate ? <EyeOff aria-hidden /> : <Eye aria-hidden />}
      </button>
      <Btn variant="primary" onClick={() => onOpen(cabinet.id)} aria-label={t('room.openOne', { no: cabinet.no })} data-testid="room-open">
        {t('room.openShort')}
      </Btn>
    </div>
  );
}

function RoomCard({ index, entries, name }: { index: ProductionIndex; entries: readonly RoomEntry[]; name: string }) {
  const t = useTranslations('Quoting.production');
  const facts = useFacts(index);
  const cabinets = [...new Set(entries.map((e) => e.cabinet))];
  return (
    <section className="adm-pr-rm-card" data-testid="room-facts">
      <h3>{name}</h3>
      <p>
        {t('counts.cabinets', { n: entries.length })} · {facts(cabinets)}
      </p>
      <p className="adm-pr-rm-hint">{t('room.hint')}</p>
    </section>
  );
}

/** `show` = legenda sta sub imagine si poate fi mai jos decat ecranul: cand apare, pagina o aduce la vedere */
function StateLegend({ index, entries, show = false }: { index: ProductionIndex; entries: readonly RoomEntry[]; show?: boolean }) {
  const t = useTranslations('Quoting.production');
  const box = useRef<HTMLUListElement>(null);
  useEffect(() => { if (show) box.current?.scrollIntoView?.({ block: 'nearest', behavior: window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches ? 'auto' : 'smooth' }); }, [show]);
  const count = (state: CabinetState) => entries.filter((e) => index.stateOf(e.cabinet.id) === state).length;
  return (
    <ul ref={box} className="adm-pr-rm-legend" aria-label={t('room.legend')} data-testid="room-legend">
      {STATES.filter((s) => count(s) > 0).map((s) => (
        <li key={s}>
          <i style={{ background: STATE_TINT[s] ?? undefined }} aria-hidden />
          {t(`state.${s}`)} <b>{count(s)}</b>
        </li>
      ))}
    </ul>
  );
}

/* ------------------------------ lista ------------------------------ */
/* cat se desface camera, pagina se redeseneaza la fiecare cadru; lista nu are de ce */
const RoomList = memo(function RoomList({ index, entries, name, chosen, onChoose }: { index: ProductionIndex; entries: readonly RoomEntry[]; name: string; chosen: string | null; onChoose: (at: number) => void }) {
  const t = useTranslations('Quoting.production');
  const x = useProductionText();
  const list = useRef<HTMLUListElement>(null);
  /* corpul ales in imagine ajunge la vedere in lista; pe telefon lista e mai jos pe pagina, iar pagina nu se misca singura */
  useEffect(() => {
    const box = list.current;
    const row = box?.querySelector<HTMLElement>('[aria-current="true"]');
    if (!box || !row || getComputedStyle(box).overflowY === 'visible') return;
    const a = row.getBoundingClientRect();
    const b = box.getBoundingClientRect();
    if (a.top < b.top || a.bottom > b.bottom) box.scrollTop += a.top - b.top - b.height / 3;
  }, [chosen]);
  /* bucatile la fel ale unui corp stau pe un singur rand */
  const rows = entries.map((e, at) => ({ ...e, at })).filter((e) => e.copy === 0 || !entries.some((o) => o.cabinet.id === e.cabinet.id && o.copy < e.copy));
  return (
    <ul ref={list} className="adm-pr-rm-list" aria-label={t('room.list', { room: name })} onKeyDown={(e) => moveFocus(e, '[data-testid="room-cabinet"]')}>
      {rows.map(({ cabinet: c, at }) => {
        const state = index.stateOf(c.id);
        return (
          <li key={c.id}>
            <button type="button" className="adm-pr-cb-row" aria-current={c.id === chosen || undefined} title={c.id === chosen ? t('room.openOne', { no: c.no }) : undefined} onClick={() => onChoose(at)} data-testid="room-cabinet" data-cabinet={c.no}>
              <b>{c.no}</b>
              <span>
                <span>{x.cabinetName(c)}</span>
                <small>
                  {x.cabinetSize(index, c, true)}
                  {c.quantity > 1 ? ` · ${t('list.quantity', { n: c.quantity })}` : ''}
                </small>
              </span>
              <StateIcon state={state} label={t(`state.${state}`)} />
            </button>
          </li>
        );
      })}
    </ul>
  );
});

/* ------------------------------ imaginea de pe lista telefonului ------------------------------ */
/* facuta o data din scena si tinuta doar in memorie: pe pagina cu lista nu ramane niciun 3D pornit */
const stills = new Map<string, string>();
const STILLS = 8;
export function RoomStill({ index, room, visuals }: { index: ProductionIndex; room: SceneRoom; visuals: SceneVisuals }) {
  /* locul corpurilor si culorile din catalog nu intra in amprenta calculului */
  const key = useMemo(() => JSON.stringify([index.dto.fingerprint, room.id, room.items.map((i) => [i.cabinetId, Object.values(i.placement)]), index.dto.model.materials.map((m) => visuals[m.id] ?? null)]), [index, room, visuals]);
  const [, redraw] = useState(0);
  const picture = useRef<RoomPicture | null>(null);
  const onPicture = useCallback((p: RoomPicture) => { picture.current = p; }, []);
  const onStill = useCallback(() => {
    try {
      const url = picture.current?.copy()?.toDataURL('image/jpeg', 0.92);
      if (!url || url.length < 2000) return;
      if (stills.size >= STILLS) stills.delete(stills.keys().next().value!);
      stills.set(key, url);
      redraw((n) => n + 1);
    } catch {
      /* fara imagine ramane chiar scena */
    }
  }, [key]);
  const url = stills.get(key);
  // eslint-disable-next-line @next/next/no-img-element -- imaginea exista doar in memoria paginii
  if (url) return <img src={url} alt="" data-testid="room-still" />;
  return <RoomViewer quiet label="" model={index.dto.model} room={room} visuals={visuals} preset="corner" nonce={0} apart={0} selected={null} isolate={false} tints={null} accent={ACCENT} onPicture={onPicture} onStill={onStill} />;
}
