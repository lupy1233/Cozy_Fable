'use client';

import type { SceneVisuals } from '@marketplace/pricing';
import { ArrowLeft, ArrowRight, ChevronDown, ChevronLeft, ChevronRight, LayoutGrid, Rotate3d, Search } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { memo, useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { ArButton } from '@/components/production3d/ar-button';
import { CabinetViewer, type StepMemory } from '@/components/production3d/cabinet-viewer';
import { cabinetRooms, holeCounts, type Cabinet, type Part, type ProductionIndex } from '@/lib/quoting/production-model';
import { useQuotingWorkspace } from '@/stores/quoting-workspace-store';
import { Btn, IconBtn } from '../../../admin/_ui';
import { EdgeIcon, Segmented, StateIcon, moveFocus, partState, useProductionText, type Highlight } from './bits';
import { IsoPicture } from './flow-pictures';
import type { PageSize } from './flow-tab';
import { PartDetail } from './part-detail';
import { CornerNote, ROOM_START, RoomColors, RoomPick, RoomStill, RoomView, cornerIsLeft, roomOf, useProductionRooms, useRoomName, type RoomFrom, type RoomUi } from './room-view';
import './cabinets.css';

// docs/23 — fila „Corpuri”: un corp in 3D, cu piesele lui si desenul de gaurire, sau toata camera, cu fiecare corp la locul lui
// din oferta. Piesa aleasa in 3D e aleasa si in tabel si pe desen, si invers. Pe telefon sunt trei pagini: lista, corpul si
// camera, cu buton de intoarcere; pe tableta corpul se alege din randul de sus; pe ecran lat lista sta mereu alaturi.

export interface CabinetsTabProps {
  index: ProductionIndex;
  // rezultatul e al altei ciorne (se recalculeaza): tabelul si desenul se estompeaza
  stale: boolean;
  visuals: SceneVisuals;
  cabinet: Cabinet;
  part: Part | null;
  side: 1 | 2;
  onSide: (side: 1 | 2) => void;
  onCabinet: (id: string) => void;
  onPart: (id: string | null) => void;
  highlight: Highlight | null;
  onHighlight: (h: Highlight | null) => void;
  onOpenDrilling: (partId: string) => void;
  /** „Alegeri pentru găurire”, sub corp */
  choices: ReactNode;
  size: PageSize;
  /** de unde se afla locul fiecarui corp in camera */
  room: RoomFrom;
  /** telefon: corpul e deschis; pe orice ecran, cine il cere din alta fila vede corpul, nu camera */
  detail: boolean;
  onDetail: (open: boolean) => void;
}

export function CabinetsTab(props: CabinetsTabProps) {
  const { index, stale, visuals, cabinet, part, side, onSide, onCabinet, onPart, highlight, onHighlight, onOpenDrilling, choices, size, room: from, detail, onDetail } = props;
  const t = useTranslations('Quoting.production');
  const x = useProductionText();
  const phone = size === 'S';
  const root = useRef<HTMLDivElement>(null);
  const { step, tab, cabinetId: asked } = useQuotingWorkspace((s) => s.productionPlace);
  /* pe ecran lat fila se deschide pe toata camera: acolo se vede lucrarea intreaga. Cine a cerut deja un corp (din verificari, din
     cautare, din flux) il vede pe el; pe telefon, prima e lista, cu imaginea camerei deasupra */
  const [inRoom, setInRoom] = useState(!phone && asked === null);
  const [bySelf, setBySelf] = useState(inRoom);
  const [ui, setUi] = useState<RoomUi>(ROOM_START);
  const onUi = useCallback((change: Partial<RoomUi>) => setUi((u) => ({ ...u, ...change })), []);
  const onRoom = useCallback((id: string) => onUi({ room: id, picked: false, isolate: false }), [onUi]);
  const shown = detail ? 'cabinet' : inRoom ? 'room' : phone ? 'list' : 'cabinet';

  /* camera se pregateste abia cand fila a fost deschisa; la un corp de colt trebuie stiuta si in „Corp” (mana lui) */
  const setPlace = useQuotingWorkspace((s) => s.setProductionPlace);
  const [visited, setVisited] = useState(tab === 'cabinets');
  if (tab === 'cabinets' && !visited) setVisited(true);
  const { rooms, failed, retry } = useProductionRooms(index, from, visited && (shown !== 'cabinet' || cabinet.shape === 'colt'));
  const room = rooms && roomOf(rooms, ui, cabinet.id);
  /* camera deschisa de la sine, fara locuri de aratat: ramane corpul, nu un mesaj */
  if (bySelf && inRoom && (failed || (rooms && !room))) setInRoom(false);
  const cornerNote = shown === 'cabinet' && cornerIsLeft(index, rooms, cabinet.id) && <CornerNote />;

  /* statia „Montează” din flux deschide montajul pas cu pas si il tine deschis de la un corp la altul; un corp cerut din alta
     fila (o verificare, o piesa cautata) se arata obisnuit */
  const assembling = step?.kind === 'assemble' && step.fingerprint === index.dto.fingerprint;
  const [own, setOwn] = useState(cabinet.id);
  useEffect(() => {
    if (own === cabinet.id) return;
    setOwn(cabinet.id);
    if (assembling) setPlace({ step: undefined });
  }, [own, cabinet.id, assembling, setPlace]);
  const leaveSteps = () => {
    atStep.current = null;
    setPlace({ step: undefined, tab: 'flow' });
    onDetail(false);
    requestAnimationFrame(() => (document.querySelector<HTMLElement>('[data-testid="flow-station-assemble"]') ?? document.querySelector<HTMLElement>('#production-panel-tab-flow'))?.focus());
  };

  /* un corp ales de om (din lista, cu sagetile, din camera) ramane ales si in camera */
  const choose = useCallback((id: string) => { setOwn(id); setUi((u) => ({ ...u, picked: true, copy: 0, isolate: false })); onCabinet(id); }, [onCabinet]);
  const pick = useCallback((id: string) => { setOwn(id); onCabinet(id); }, [onCabinet]);
  const openCabinet = useCallback((id: string) => { choose(id); onDetail(true); }, [choose, onDetail]);
  /* pasul la care e montajul: ramane cat timp corpul e deschis, si cand tableta se intoarce si pagina se aseaza altfel */
  const atStep = useRef<StepMemory['current']>(null);
  const openRoom = () => {
    atStep.current = null;
    if (part) onPart(null);
    setUi((u) => ({ ...u, room: null, isolate: false, picked: u.picked || detail }));
    setBySelf(false);
    setInRoom(true);
    onDetail(false);
  };
  const back = () => { atStep.current = null; onDetail(false); };

  /* tableta intoarsa in picioare cu un corp deschis ramane la corpul acela, nu la lista */
  const last = useRef({ phone, shown });
  useLayoutEffect(() => {
    const was = last.current;
    last.current = { phone, shown };
    if (phone && !was.phone && was.shown === 'cabinet' && shown === 'list' && tab === 'cabinets') onDetail(true);
  }, [phone, shown, tab, onDetail]);

  /* telefon: cele trei pagini au acelasi loc de derulat; corpul si camera se deschid mereu de sus, la fel si montajul pornit din flux */
  useLayoutEffect(() => {
    if (phone && shown !== 'list' && root.current) root.current.scrollTop = 0;
  }, [phone, shown, assembling]);

  /* telefon: intrarea intr-o pagina duce focusul pe „Înapoi”, intoarcerea la lista il pune de unde s-a plecat. In rest, cand
     butonul apasat a disparut odata cu vederea lui, focusul ramane pe comutator */
  const before = useRef(shown);
  useEffect(() => {
    const was = before.current;
    before.current = shown;
    if (was === shown || root.current?.closest('[hidden]')) return;
    const find = (what: string) => root.current?.querySelector<HTMLElement>(what);
    if (phone && shown === 'list') (find(was === 'room' ? '[data-testid="room-see"]' : '[data-testid="production-cabinet"][aria-current="true"]') ?? find('[data-testid="production-search"]'))?.focus();
    else if (phone) find('[data-back]')?.focus();
    else if (!document.activeElement || document.activeElement === document.body) find('[data-testid="production-cabinet-view"] [aria-checked="true"]')?.focus();
  }, [shown, phone]);

  const state = index.stateOf(cabinet.id);
  const stateWord = `${t(`state.${state}`)}. ${t(`stateHint.${state}`)}`;
  const size3 = `${x.cabinetSize(index, cabinet)} mm${cabinet.quantity > 1 ? ` · ${t('list.quantity', { n: cabinet.quantity })}` : ''}${cabinet.niche ? ` · ${t('list.provisional')}` : ''}`;
  const heading = (
    <h2 className="adm-pr-cb-name">
      <b>{cabinet.no}</b> <span>{x.cabinetName(cabinet)}</span>
    </h2>
  );
  const viewer = (
    <CabinetViewer
      model={index.dto.model}
      cabinetId={cabinet.id}
      rules={index.dto.rules}
      construction={index.dto.construction}
      visuals={visuals}
      selectedPartId={part?.id ?? null}
      onSelectPart={onPart}
      highlight={highlight}
      className="h-full min-h-0 w-full rounded-none border-0"
      startStep={assembling && own === cabinet.id ? step.n : null}
      onStepsClose={assembling ? leaveSteps : undefined}
      stepMemory={atStep}
    />
  );
  const partDetail = part && <PartDetail index={index} part={part} side={side} onSide={onSide} highlight={highlight} onHighlight={onHighlight} onOpenLarge={() => onOpenDrilling(part.id)} />;
  /* doar pe iPhone si iPad; in rest nu se deseneaza nimic */
  const ar = (
    <ArButton
      what={{ model: index.dto.model, cabinetId: cabinet.id, visuals }}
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
  const roomBody = failed ? (
    <div className="adm-pr-cb-none" role="alert" data-testid="room-failed">
      <p>{t('room.failed')}</p>
      <Btn onClick={retry}>{t('room.retry')}</Btn>
    </div>
  ) : !rooms ? (
    <div className="adm-pr-cb-none" role="status" aria-busy>
      <p>{t('room.loading')}</p>
    </div>
  ) : !room ? (
    <div className="adm-pr-cb-none" data-testid="room-none">
      <p>{t('room.none')}</p>
    </div>
  ) : (
    <RoomView index={index} room={room} visuals={visuals} size={size} stale={stale} cabinet={cabinet} ui={ui} onUi={onUi} onCabinet={pick} onOpen={openCabinet} />
  );
  const roomPick = rooms && room && <RoomPick index={index} rooms={rooms} room={room} size={size} onRoom={onRoom} />;

  if (phone) {
    if (shown === 'list') {
      return (
        <div ref={root} className="adm-pr-cb-page" data-view="list">
          {!failed && !(rooms && !room) && <SeeRoom index={index} room={room} count={rooms?.length ?? 1} visuals={visuals} onOpen={openRoom} />}
          <CabinetNavigator index={index} current={cabinet.id} onChoose={openCabinet} />
        </div>
      );
    }
    if (shown === 'room') {
      return (
        <div ref={root} className="adm-pr-cb-page" data-view="room">
          <header className="adm-pr-cb-top">
            <IconBtn label={t('list.back')} data-back onClick={() => setInRoom(false)} data-testid="room-back">
              <ArrowLeft size={20} aria-hidden />
            </IconBtn>
            {roomPick || <h2 className="adm-pr-rm-title">{t('room.title')}</h2>}
          </header>
          {roomBody}
        </div>
      );
    }
    return (
      <div ref={root} className="adm-pr-cb-page" data-view="cabinet" data-testid="production-cabinet-detail">
        <header className="adm-pr-cb-top">
          <IconBtn label={t(inRoom ? 'room.back' : 'list.back')} data-back onClick={back} data-testid="production-list-back">
            <ArrowLeft size={20} aria-hidden />
          </IconBtn>
          <div className="adm-pr-cb-title">
            {heading}
            <p>
              <StateIcon state={state} label={stateWord} /> {size3}
            </p>
          </div>
          {!inRoom && (
            <IconBtn label={t('room.see')} onClick={openRoom} data-testid="room-see">
              <LayoutGrid size={20} aria-hidden />
            </IconBtn>
          )}
        </header>
        {cornerNote}
        <div className="adm-pr-cb-view">{viewer}</div>
        {ar}
        {choices}
        <PartsList index={index} cabinet={cabinet} selected={part?.id ?? null} onSelect={onPart} stale={stale} detail={partDetail} />
      </div>
    );
  }

  const switcher = (
    <Segmented
      label={t('room.view')}
      value={shown === 'room' ? 'room' : 'cabinet'}
      options={[
        { value: 'cabinet', label: t('room.one') },
        { value: 'room', label: t('room.all') },
      ]}
      onChange={(v) => (v === 'room' ? openRoom() : setInRoom(false))}
      testId="production-cabinet-view"
    />
  );
  return (
    <div ref={root} className="adm-pr-cb" data-view={shown}>
      <div className="adm-pr-cb-bar">
        {size === 'L' && <div className="adm-pr-cb-switch">{switcher}</div>}
        <div className="adm-pr-cb-what">
          {shown === 'room' ? (
            <>
              {roomPick}
              {room && <RoomColors value={ui.colors} onChange={(colors) => onUi({ colors })} />}
            </>
          ) : size === 'M' ? (
            <CabinetPicker index={index} cabinet={cabinet} onChoose={choose} state={<StateIcon state={state} label={stateWord} />} />
          ) : (
            <>
              <StateIcon state={state} label={stateWord} />
              {heading}
              <span className="adm-pr-cb-size">{size3}</span>
            </>
          )}
          {shown === 'cabinet' && ar}
        </div>
        {size === 'M' && switcher}
      </div>
      {shown === 'room' ? (
        roomBody
      ) : (
        <div className="adm-pr-cb-cols">
          {size === 'L' && <CabinetNavigator index={index} current={cabinet.id} onChoose={choose} pictures />}
          <div className="adm-pr-cb-main">
            {cornerNote}
            <div className="adm-pr-cb-view">{viewer}</div>
            {choices}
          </div>
          <div className="adm-pr-cb-parts" data-stale={stale || undefined}>
            {size === 'L' ? (
              <>
                <PartsTable index={index} cabinet={cabinet} selected={part?.id ?? null} onSelect={onPart} />
                <div className="adm-pr-cb-part" data-open={!!part || undefined}>
                  {partDetail ?? <p className="adm-pr-cb-quiet">{t('parts.choose')}</p>}
                </div>
              </>
            ) : part ? (
              <div className="adm-pr-cb-sheet">
                <Btn variant="link" onClick={() => onPart(null)} data-testid="production-parts-back">
                  <ArrowLeft size={17} aria-hidden />
                  {t('parts.back')}
                </Btn>
                {partDetail}
              </div>
            ) : (
              <PartsList index={index} cabinet={cabinet} selected={null} onSelect={onPart} stale={stale} />
            )}
          </div>
        </div>
      )}
    </div>
  );
}

/* ------------------------------ camera, pe lista telefonului ------------------------------ */
function SeeRoom({ index, room, count, visuals, onOpen }: { index: ProductionIndex; room: ReturnType<typeof roomOf>; count: number; visuals: SceneVisuals; onOpen: () => void }) {
  const t = useTranslations('Quoting.production');
  const nameOf = useRoomName(index);
  return (
    <section className="adm-pr-cb-see">
      <div className="adm-pr-cb-still" aria-hidden>
        {room && <RoomStill index={index} room={room} visuals={visuals} />}
      </div>
      <button type="button" onClick={onOpen} data-testid="room-see">
        <span>
          <b>{t('room.see')}</b>
          <small>{count > 1 ? t('room.many', { n: count }) : room ? nameOf(room) : t('room.loading')}</small>
        </span>
        <ArrowRight size={20} aria-hidden />
      </button>
    </section>
  );
}

/* ------------------------------ lista corpurilor ------------------------------ */
function CabinetNavigator({ index, current, onChoose, pictures = false, focused = false, id }: { index: ProductionIndex; current: string; onChoose: (id: string) => void; pictures?: boolean; focused?: boolean; id?: string }) {
  const t = useTranslations('Quoting.production');
  const x = useProductionText();
  const [search, setSearch] = useState('');
  const [onlyProblems, setOnlyProblems] = useState(false);
  const rooms = useMemo(() => cabinetRooms(index, search, onlyProblems, x.cabinetName), [index, search, onlyProblems, x]);
  const field = useRef<HTMLInputElement>(null);
  useEffect(() => { if (focused) field.current?.focus(); }, [focused]);
  return (
    <nav id={id} className="adm-pr-cb-nav" aria-label={t('list.label')} data-testid="production-cabinets">
      <div className="adm-pr-cb-find">
        <label className="adm-pr-fi-box">
          <Search size={16} aria-hidden />
          <input
            ref={field}
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            onKeyDown={(e) => {
              // primul Esc goleste cautarea; pe campul gol, Esc e al spatiului de lucru (inchide Producția)
              if (e.key !== 'Escape' || !search) return;
              e.preventDefault();
              setSearch('');
            }}
            placeholder={t('list.search')}
            aria-label={t('list.search')}
            data-testid="production-search"
          />
        </label>
        <button type="button" className="adm-pr-cb-chip" aria-pressed={onlyProblems} onClick={() => setOnlyProblems((v) => !v)} data-testid="production-only-problems">
          {t('list.onlyProblems')}
        </button>
      </div>
      <div className="adm-pr-cb-rows" onKeyDown={(e) => moveFocus(e, '[data-testid="production-cabinet"]')}>
        {rooms.length === 0 && (
          <div className="adm-pr-cb-nomatch" data-testid="production-no-match">
            <p>{t('list.none')}</p>
            <Btn onClick={() => { setSearch(''); setOnlyProblems(false); }}>{t('list.clear')}</Btn>
          </div>
        )}
        {rooms.map((g) => (
          <section key={g.key || 'none'} aria-label={g.name || t('list.noRoom')}>
            <h3>{g.name || t('list.noRoom')}</h3>
            <ul>
              {g.cabinets.map((c) => {
                const state = index.stateOf(c.id);
                return (
                  <li key={c.id}>
                    <button type="button" className="adm-pr-cb-row" onClick={() => onChoose(c.id)} aria-current={c.id === current || undefined} data-testid="production-cabinet" data-cabinet={c.no}>
                      {pictures && <RowPicture index={index} cabinetId={c.id} />}
                      <b>{c.no}</b>
                      <span>
                        <span>{x.cabinetName(c)}</span>
                        <small>
                          {x.cabinetSize(index, c, true)}
                          {c.quantity > 1 ? ` · ${t('list.quantity', { n: c.quantity })}` : ''}
                          {c.niche ? ` · ${t('list.provisional')}` : ''}
                        </small>
                      </span>
                      <StateIcon state={state} label={t(`state.${state}`)} />
                    </button>
                  </li>
                );
              })}
            </ul>
          </section>
        ))}
      </div>
    </nav>
  );
}

/** desenul corpului, facut abia cand randul lui ajunge aproape de vedere */
const RowPicture = memo(function RowPicture({ index, cabinetId }: { index: ProductionIndex; cabinetId: string }) {
  const box = useRef<HTMLSpanElement>(null);
  const [near, setNear] = useState(false);
  useEffect(() => {
    if (near || !box.current || typeof IntersectionObserver !== 'function') return;
    const watch = new IntersectionObserver((seen) => { if (seen.some((s) => s.isIntersecting)) setNear(true); }, { rootMargin: '240px' });
    watch.observe(box.current);
    return () => watch.disconnect();
  }, [near]);
  return (
    <span ref={box} className="adm-pr-cb-pic" aria-hidden>
      {near && <IsoPicture index={index} cabinetId={cabinetId} width={150} height={130} />}
    </span>
  );
});

/** tableta: corpul se schimba din titlul lui (lista cu cautare) sau cu sagetile, unul dupa altul */
function CabinetPicker({ index, cabinet, onChoose, state }: { index: ProductionIndex; cabinet: Cabinet; onChoose: (id: string) => void; state: ReactNode }) {
  const t = useTranslations('Quoting.production.list');
  const x = useProductionText();
  const id = useId();
  const box = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const all = index.dto.model.cabinets;
  const at = all.findIndex((c) => c.id === cabinet.id);
  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener('pointerdown', away);
    return () => document.removeEventListener('pointerdown', away);
  }, [open]);
  const close = () => { setOpen(false); button.current?.focus(); };
  const walk = (to: number, label: string, Icon: typeof ChevronLeft, testId: string) => (
    <IconBtn label={label} disabled={!all[to]} onClick={() => all[to] && onChoose(all[to].id)} data-testid={testId}>
      <Icon size={20} aria-hidden />
    </IconBtn>
  );
  return (
    <div ref={box} className="adm-pr-cb-picker" onKeyDown={(e) => { if (open && e.key === 'Escape' && !e.defaultPrevented) { e.preventDefault(); close(); } }}>
      <h2>
        <button ref={button} type="button" className="adm-pr-cb-pickbtn" aria-expanded={open} aria-controls={open ? id : undefined} title={t('pick')} onClick={() => setOpen((o) => !o)} data-testid="production-cabinet-pick">
          {state}
          <b>{cabinet.no}</b> <span>{x.cabinetName(cabinet)}</span>
          <ChevronDown size={17} aria-hidden />
        </button>
      </h2>
      {walk(at - 1, t('previous'), ChevronLeft, 'production-cabinet-previous')}
      {walk(at + 1, t('next'), ChevronRight, 'production-cabinet-next')}
      <span className="adm-pr-cb-size">{x.cabinetSize(index, cabinet)} mm</span>
      {open && (
        <div className="adm-pr-cb-panel">
          <CabinetNavigator id={id} index={index} current={cabinet.id} onChoose={(c) => { onChoose(c); close(); }} pictures focused />
        </div>
      )}
    </div>
  );
}

/* ------------------------------ piesele corpului ------------------------------ */
export function PartMark({ index, part }: { index: ProductionIndex; part: Part }) {
  const t = useTranslations('Quoting.production.parts');
  const state = partState(index, part);
  return state ? <StateIcon state={state} label={t(state === 'ERROR' ? 'blocked' : 'warned')} className="adm-pr-cb-mark" /> : null;
}
/** cota de taiere, doar cand e alta decat cea finita si se poate taia dupa ea (ca pe ecranul piesei) */
function useCutSize(index: ProductionIndex) {
  const t = useTranslations('Quoting.production.parts');
  const x = useProductionText();
  return (p: Part): string | null => {
    const cut = x.size(p.cutLength, p.cutWidth);
    return index.cutMark(p.id) || cut === x.size(p.length, p.width) ? null : `${t('cut')} ${cut}`;
  };
}

function PartsTable({ index, cabinet, selected, onSelect }: { index: ProductionIndex; cabinet: Cabinet; selected: string | null; onSelect: (id: string | null) => void }) {
  const t = useTranslations('Quoting.production.parts');
  const x = useProductionText();
  const cutSize = useCutSize(index);
  const body = useRef<HTMLTableSectionElement>(null);
  // piesa aleasa in 3D ajunge la vedere in tabel
  useEffect(() => {
    if (selected) body.current?.querySelector(`[data-part="${CSS.escape(selected)}"]`)?.scrollIntoView?.({ block: 'nearest' });
  }, [selected]);
  return (
    <div className="adm-pr-cb-table" onKeyDown={(e) => moveFocus(e, '[data-testid="part-open"]')}>
      <table aria-label={t('label', { no: cabinet.no })} data-testid="production-parts">
        <thead>
          <tr>
            <th>{t('code')}</th>
            <th>{t('name')}</th>
            <th data-num title={t('size')}>{t('sizeShort')}</th>
            <th title={t('edgesHint')}>{t('edges')}</th>
            <th data-num>{t('holes')}</th>
          </tr>
        </thead>
        <tbody ref={body}>
          {index.partsOf(cabinet.id).map((p) => {
            const on = p.id === selected;
            const holes = holeCounts(p);
            const side = x.partSide(p);
            const cut = cutSize(p);
            return (
              <tr key={p.id} data-testid="part-row" data-part={p.id} data-selected={on || undefined} onClick={() => onSelect(on ? null : p.id)}>
                <td>
                  <button
                    type="button"
                    aria-current={on || undefined}
                    className="adm-pr-cb-code"
                    onClick={(e) => {
                      e.stopPropagation();
                      onSelect(on ? null : p.id);
                    }}
                    data-testid="part-open"
                  >
                    {p.id}
                  </button>
                </td>
                <td>
                  <span className="adm-pr-cb-partname" title={`${x.partName(p)}${side ? `, ${side}` : ''}`}>
                    {x.partName(p)}
                    {side && <span>, {side}</span>}
                    {p.quantity > 1 && <b> × {p.quantity}</b>}
                  </span>
                  <small title={p.materialName} data-tight={!!cut || undefined}>{p.materialName}</small>
                </td>
                <td data-num>
                  <span>{x.size(p.length, p.width)}</span>
                  {cut && <small>{cut}</small>}
                </td>
                <td><EdgeIcon edges={p.edges} label={x.edges(p.edges, index.dto.construction)} index={index} part={p} /></td>
                <td data-num>
                  <span className="adm-pr-cb-holes">
                    <PartMark index={index} part={p} />
                    {holes.total || <span>—</span>}
                  </span>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

/** telefon si tableta: piesele ca randuri; pe telefon desenul piesei alese se deschide sub randul ei */
function PartsList({ index, cabinet, selected, onSelect, stale, detail }: { index: ProductionIndex; cabinet: Cabinet; selected: string | null; onSelect: (id: string | null) => void; stale: boolean; detail?: ReactNode }) {
  const t = useTranslations('Quoting.production.parts');
  return (
    <ul className="adm-pr-cb-partlist" data-stale={stale || undefined} aria-label={t('label', { no: cabinet.no })} data-testid="production-parts" onKeyDown={(e) => moveFocus(e, '[data-testid="part-open"]')}>
      {index.partsOf(cabinet.id).map((p) => (
        <li key={p.id}>
          <PartRow index={index} part={p} selected={p.id === selected} onSelect={() => onSelect(p.id === selected ? null : p.id)} />
          {p.id === selected && detail && <div className="adm-pr-cb-inline">{detail}</div>}
        </li>
      ))}
    </ul>
  );
}

function PartRow({ index, part, selected, onSelect }: { index: ProductionIndex; part: Part; selected: boolean; onSelect: () => void }) {
  const t = useTranslations('Quoting.production.parts');
  const x = useProductionText();
  const cutSize = useCutSize(index);
  const side = x.partSide(part);
  const holes = holeCounts(part);
  const cut = cutSize(part);
  return (
    <button type="button" className="adm-pr-cb-partrow" onClick={onSelect} aria-expanded={selected} data-testid="part-open" data-part={part.id}>
      <b>{part.id}</b>
      <span>
        <span>
          {x.partName(part)}
          {side && <span>, {side}</span>}
        </span>
        <span className="adm-pr-cb-sizes">
          {x.size(part.length, part.width)}
          {cut && <small>{cut}</small>}
        </span>
      </span>
      <span className="adm-pr-cb-two">
        {part.quantity > 1 && <b>× {part.quantity}</b>}
        <EdgeIcon edges={part.edges} label={x.edges(part.edges, index.dto.construction)} index={index} part={part} />
      </span>
      <span className="adm-pr-cb-two" title={t('holes')}>
        <span>{holes.total || '—'}</span>
        <PartMark index={index} part={part} />
      </span>
      <small className="adm-pr-cb-stuff">{part.materialName}</small>
    </button>
  );
}
