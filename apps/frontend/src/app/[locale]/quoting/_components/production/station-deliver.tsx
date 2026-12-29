'use client';

import { ArrowDownToLine, ChevronRight, Link2, PackageCheck, PanelTopOpen, RectangleVertical, type LucideIcon } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useEffect, useMemo, useRef, useState } from 'react';
import { flowFacts } from '@/lib/quoting/production-flow';
import { collectable, deliveryRooms, looseStrips, templateHardware, type DeliveryRoom } from '@/lib/quoting/production-lists';
import type { Cabinet, Part, ProductionIndex } from '@/lib/quoting/production-model';
import { Segmented, useProductionText } from './bits';
import { CollectCabinet } from './collect-cabinet';
import { IsoPicture } from './flow-pictures';
import { HardwareList, useHardwareText } from './hardware-list';
import { PrintPage, PrintPart, PrintSheet, PrintTick } from './print-page';
import { CodeChips, pending, PrintButton, StationFrame, useWhyNot } from './station-frame';
import type { StationProps } from './station-props';

// docs/23 — statia „Livrează”: corpurile pe camere, cu cotele si numarul lor, ce se prinde la fata locului, fasiile de cornisa ale
// camerelor (nu tin de niciun corp) si feroneria pusa dupa sablon. A doua vedere, „Adună corpul”, strange placile si feroneria
// unui singur corp, inainte de montaj. Nu scrie greutati, ore sau adresa: calculul nu le are.

// la proiectele foarte mari desenele fiecarui corp ar ingreuna pagina: raman cotele
const PICTURES_MAX = 80;
type View = 'rooms' | 'collect';

export function StationDeliver(props: StationProps) {
  const { index, onOpenPart } = props;
  const t = useTranslations('Quoting.production');
  const x = useProductionText();
  const page = useRef<HTMLDivElement>(null);
  const rooms = useMemo(() => deliveryRooms(index), [index]);
  const strips = useMemo(() => looseStrips(index), [index]);
  const template = useMemo(() => templateHardware(index), [index]);
  const list = useMemo(() => collectable(index), [index]);
  const [view, setView] = useState<View>('rooms');
  const [chosen, setChosen] = useState<string | null>(null);
  // corpul ales poate disparea dupa o recalculare
  const cabinet = list.find((c) => c.id === chosen) ?? list[0] ?? null;
  const facts = flowFacts(index);
  const print = pending(index) === null;
  const off = useWhyNot(props) !== null;
  // de la un corp din lista la foaia lui: pagina incepe de sus, nu de unde era lista
  const body = useRef<HTMLDivElement>(null);
  const moved = useRef(false);
  useEffect(() => {
    if (!moved.current) return;
    moved.current = false;
    page.current?.scrollTo?.({ top: 0 });
    body.current?.focus({ preventScroll: true });
  }, [view]);
  const open = (id: string) => {
    moved.current = true;
    setChosen(id);
    setView('collect');
  };
  const collecting = view === 'collect' && cabinet;
  return (
    <StationFrame
      {...props}
      ref={page}
      station="deliver"
      facts={[t('counts.cabinets', { n: index.totals.cabinets }), t('flow.rooms', { n: facts.rooms }), facts.wall ? t('flow.wall', { n: facts.wall }) : null, facts.tall ? t('flow.tall', { n: facts.tall }) : null]}
      actions={!collecting && <PrintButton main={print} disabled={off} />}
      tools={
        list.length > 0 && (
          <Segmented
            label={t('deliver.view')}
            value={collecting ? 'collect' : 'rooms'}
            options={[
              { value: 'rooms' as View, label: t('deliver.rooms') },
              { value: 'collect' as View, label: t('deliver.collect') },
            ]}
            onChange={setView}
            testId="deliver-view"
          />
        )
      }
    >
      <div ref={body} tabIndex={-1} className="adm-pr-st-body" data-testid={`deliver-${collecting ? 'collect' : 'rooms'}`}>
        {collecting ? (
          <CollectCabinet index={index} cabinet={cabinet} cabinets={list} onCabinet={setChosen} onShow={(id) => onOpenPart(id)} onOpenPart={onOpenPart} shownIn={page} main={print} off={off} />
        ) : (
          <div className="adm-pr-st-two">
            <div className="adm-pr-st-col">
              {rooms.map((r) => (
                <Room key={r.key} room={r} index={index} pictures={index.dto.model.cabinets.length <= PICTURES_MAX} onCollect={open} onShow={(id) => onOpenPart(id)} />
              ))}
              {strips.length > 0 && (
                <section className="adm-pr-st-card" aria-labelledby="deliver-strips" data-testid="deliver-strips">
                  <h3 id="deliver-strips">{t('deliver.loose')}</h3>
                  <ul className="adm-pr-st-parts">
                    {strips.map((p) => (
                      <li key={p.id}>
                        <CodeChips index={index} parts={[{ id: p.id }]} onOpenPart={onOpenPart} />
                        <span>
                          <b>{x.partName(p)}</b>
                          <small>{p.materialName}</small>
                        </span>
                        <span>{x.size(p.length, p.width)}</span>
                        <span data-many={p.quantity > 1 || undefined}>{t('part.pieces', { n: p.quantity })}</span>
                      </li>
                    ))}
                  </ul>
                </section>
              )}
              <p className="adm-pr-st-quiet">{t('deliver.size')}</p>
            </div>
            {template.length > 0 && (
              <aside className="adm-pr-st-col">
                <section className="adm-pr-st-card" aria-labelledby="deliver-template">
                  <h3 id="deliver-template">{t('deliver.template')}</h3>
                  <p className="adm-pr-st-quiet">{t('deliver.templateHint')}</p>
                  <HardwareList rows={template} testId="deliver-hardware" />
                </section>
              </aside>
            )}
          </div>
        )}
      </div>
      {!collecting && !off && (
        <PrintPage shownIn={page} testId="deliver-paper">
          <DeliverPaper index={index} rooms={rooms} strips={strips} />
        </PrintPage>
      )}
    </StationFrame>
  );
}

/* ------------------------------ o camera ------------------------------ */
export const SITE: { key: 'wall' | 'tall' | 'loose' | 'lift' | 'bought'; icon: LucideIcon }[] = [
  { key: 'wall', icon: ArrowDownToLine },
  { key: 'tall', icon: RectangleVertical },
  { key: 'loose', icon: Link2 },
  { key: 'lift', icon: PanelTopOpen },
  { key: 'bought', icon: PackageCheck },
];

function Room({ room, index, pictures, onCollect, onShow }: { room: DeliveryRoom; index: ProductionIndex; pictures: boolean; onCollect: (id: string) => void; onShow: (id: string) => void }) {
  const t = useTranslations('Quoting.production');
  const x = useProductionText();
  const site = SITE.filter((s) => room[s.key].length > 0);
  return (
    <section className="adm-pr-st-card" aria-label={room.name || t('deliver.noRoom')} data-testid="deliver-room">
      <header className="adm-pr-st-cardhead">
        <h3>{room.name || t('deliver.noRoom')}</h3>
        <p>{t('counts.cabinets', { n: room.count })}</p>
      </header>
      <ul className="adm-pr-st-cabs">
        {room.cabinets.map((c) => {
          const bought = index.stateOf(c.id) === 'BOUGHT';
          const inside = (
            <>
              {pictures && !bought && (
                <span className="adm-pr-st-cabpic">
                  <IsoPicture index={index} cabinetId={c.id} width={300} height={220} />
                </span>
              )}
              <span className="adm-pr-st-cabtext">
                <span>
                  <b>{c.no}</b>
                  {c.quantity > 1 && <em>{t('deliver.times', { n: c.quantity })}</em>}
                </span>
                <span>{x.cabinetName(c)}</span>
                <span>{x.cabinetSize(index, c)}</span>
              </span>
            </>
          );
          return (
            <li key={c.id} data-testid="deliver-cabinet">
              {bought ? (
                <div className="adm-pr-st-cab">{inside}</div>
              ) : (
                <button type="button" className="adm-pr-st-cab" onClick={() => onCollect(c.id)} aria-label={`${t('deliver.openCabinet', { no: c.no, name: x.cabinetName(c) })}, ${x.cabinetSize(index, c)}`}>
                  {inside}
                  <ChevronRight size={17} aria-hidden />
                </button>
              )}
            </li>
          );
        })}
      </ul>
      {site.length > 0 && (
        <div className="adm-pr-st-site">
          <h4>{t('deliver.onSite')}</h4>
          <ul data-testid="deliver-site">
            {site.map(({ key, icon: Icon }) => (
              <li key={key}>
                <Icon size={17} aria-hidden />
                <span>{t(`deliver.${key === 'wall' && room.hangers.length === room.wall.length ? 'wallHangers' : key}`)}</span>
                <span className="adm-pr-st-codes">
                  {room[key].map((c) => (
                    <button key={c.id} type="button" className="adm-pr-st-code" onClick={() => onShow(c.id)} title={x.cabinetName(c)}>
                      {numbered(c)}
                    </button>
                  ))}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
const numbered = (c: Cabinet): string => (c.quantity > 1 ? `${c.no} × ${c.quantity}` : c.no);

/* ------------------------------ hartia: cate o pagina noua pe camera ------------------------------ */
function DeliverPaper({ index, rooms, strips }: { index: ProductionIndex; rooms: DeliveryRoom[]; strips: Part[] }) {
  const t = useTranslations('Quoting.production');
  const x = useProductionText();
  const hw = useHardwareText();
  const template = templateHardware(index);
  const columns = [
    { label: '✓', width: 6, align: 'center' as const },
    { label: t('collect.choose'), width: 34 },
    { label: t('print.size'), width: 24 },
    { label: t('parts.pieces'), width: 8, align: 'right' as const },
    { label: t('deliver.onSite'), width: 28 },
  ];
  return (
    <>
      {rooms.map((r, i) => (
        <PrintSheet key={r.key} index={index} station={t('flow.station.deliver')} heading={r.name || t('deliver.noRoom')} facts={[t('counts.cabinets', { n: r.count })]} columns={columns}>
          <tbody>
            {r.cabinets.map((c) => (
              <tr key={c.id}>
                <td data-align="center">
                  <PrintTick />
                </td>
                <td>
                  <b>{c.no}</b> {x.cabinetName(c)}
                </td>
                <td>{x.cabinetSize(index, c)}</td>
                <td data-align="right">
                  <b>{c.quantity}</b>
                </td>
                <td>{SITE.filter((s) => r[s.key].includes(c)).map((s) => t(`deliver.short.${s.key === 'wall' && r.hangers.includes(c) ? 'wallHangers' : s.key}`)).join(', ')}</td>
              </tr>
            ))}
            {i === rooms.length - 1 && strips.length > 0 && (
              <>
                <PrintPart title={t('deliver.loose')} span={columns.length} />
                {strips.map((p) => (
                  <tr key={p.id}>
                    <td data-align="center">
                      <PrintTick />
                    </td>
                    <td>
                      <b>{p.id}</b> {x.partName(p)}
                    </td>
                    <td>{x.size(p.length, p.width)}</td>
                    <td data-align="right">
                      <b>{p.quantity}</b>
                    </td>
                    <td />
                  </tr>
                ))}
              </>
            )}
            {i === rooms.length - 1 && template.length > 0 && (
              <>
                <PrintPart title={t('deliver.template')} note={t('deliver.templateHint')} span={columns.length} />
                {template.map((h) => (
                  <tr key={hw.line(h)}>
                    <td data-align="center">
                      <PrintTick />
                    </td>
                    <td colSpan={2}>{hw.line(h)}</td>
                    <td colSpan={2} data-align="right">
                      <b>{hw.count(h)}</b>
                    </td>
                  </tr>
                ))}
              </>
            )}
          </tbody>
        </PrintSheet>
      ))}
    </>
  );
}
