'use client';

import { production } from '@marketplace/pricing';
import { Box, ChevronLeft, ChevronRight } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useEffect, useMemo, useState, type RefObject } from 'react';
import { flushSync } from 'react-dom';
import { collectList, type CollectList, type HardwareRow } from '@/lib/quoting/production-lists';
import type { Cabinet, ProductionIndex } from '@/lib/quoting/production-model';
import { Btn, IconBtn, SelectInput } from '../../../admin/_ui';
import { useProductionText } from './bits';
import { IsoPicture } from './flow-pictures';
import { HardwareList, useHardwareText } from './hardware-list';
import { PrintPage, PrintPart, PrintSheet, PrintTick } from './print-page';
import { CodeChips, PrintButton } from './station-frame';
import type { StationProps } from './station-props';

// docs/23 — „Adună corpul”: ce se strange pentru UN corp inainte de montaj: placile cu cotele lor finite, feroneria din modelul
// 3D si ce se face dupa sablon. Patratele de bifat sunt doar pe hartie: pe ecran nimic nu se tine minte, deci nu s-ar bifa cinstit.

export function CollectCabinet({
  index, cabinet, cabinets, onCabinet, onShow, onOpenPart, shownIn, main, off = false,
}: {
  index: ProductionIndex;
  cabinet: Cabinet;
  /** corpurile care au ce aduna, in ordinea proiectului */
  cabinets: readonly Cabinet[];
  onCabinet: (cabinetId: string) => void;
  onShow: (cabinetId: string) => void;
  onOpenPart: StationProps['onOpenPart'];
  shownIn: RefObject<HTMLElement | null>;
  main: boolean;
  /** calculul de pe ecran nu mai e cel de acum: nu se tipareste */
  off?: boolean;
}) {
  const t = useTranslations('Quoting.production');
  const x = useProductionText();
  const list = useMemo(() => collectList(index, cabinet.id), [index, cabinet.id]);
  const at = cabinets.indexOf(cabinet);
  // toate corpurile raman pe hartie pana la urmatoarea atingere a paginii, nu pana la `afterprint`: un telefon il poate anunta
  // inainte sa deseneze foile, si ar iesi un singur corp
  const [all, setAll] = useState(false);
  useEffect(() => {
    if (!all) return;
    const one = () => setAll(false);
    window.addEventListener('pointerdown', one, true);
    window.addEventListener('keydown', one, true);
    return () => {
      window.removeEventListener('pointerdown', one, true);
      window.removeEventListener('keydown', one, true);
    };
  }, [all]);
  const printAll = () => {
    flushSync(() => setAll(true));
    window.print();
  };
  if (!list) return null;
  const papers = all ? cabinets.flatMap((c) => collectList(index, c.id) ?? []) : [list];
  return (
    <>
      <div className="adm-pr-st-pick">
        <IconBtn label={t('collect.prev')} disabled={at <= 0} onClick={() => onCabinet(cabinets[at - 1].id)}>
          <ChevronLeft size={20} aria-hidden />
        </IconBtn>
        <SelectInput value={cabinet.id} onChange={(e) => onCabinet(e.target.value)} aria-label={t('collect.choose')} data-testid="collect-cabinet">
          {cabinets.map((c) => (
            <option key={c.id} value={c.id}>
              {c.no} {x.cabinetName(c)}
            </option>
          ))}
        </SelectInput>
        <IconBtn label={t('collect.next')} disabled={at >= cabinets.length - 1} onClick={() => onCabinet(cabinets[at + 1].id)}>
          <ChevronRight size={20} aria-hidden />
        </IconBtn>
        <span className="adm-pr-st-quiet">{t('collect.at', { n: at + 1, total: cabinets.length })}</span>
        <span className="adm-pr-st-pickdo">
          {cabinets.length > 1 && <PrintButton label={t('collect.all')} disabled={off} onPrint={printAll} />}
          <PrintButton main={main} label={t('collect.one')} disabled={off} />
        </span>
      </div>
      <div className="adm-pr-st-two" data-side="left">
        <aside className="adm-pr-st-col">
          <section className="adm-pr-st-card" aria-label={t('collect.title', { no: cabinet.no })}>
            <span className="adm-pr-st-bigpic">
              <IsoPicture index={index} cabinetId={cabinet.id} explode={0.55} width={420} height={300} />
            </span>
            <header className="adm-pr-st-cabhead">
              <h3>
                {cabinet.no} <span>{x.cabinetName(cabinet)}</span>
              </h3>
              <p>{x.cabinetSize(index, cabinet)} mm</p>
              {cabinet.quantity > 1 && <p className="adm-pr-st-warn">{t('collect.times', { n: cabinet.quantity })}</p>}
            </header>
            <Btn onClick={() => onShow(cabinet.id)} data-testid="collect-3d">
              <Box size={17} aria-hidden />
              {t('collect.show3d')}
            </Btn>
          </section>
          {list.byHand.length > 0 && (
            <section className="adm-pr-st-card" aria-labelledby="collect-byhand">
              <h3 id="collect-byhand">{t('collect.byHand')}</h3>
              <ul className="adm-pr-st-notes">
                {list.byHand.map((i, k) => (
                  <li key={k}>{x.issue(i, index)}</li>
                ))}
              </ul>
            </section>
          )}
        </aside>
        <div className="adm-pr-st-col">
          <section className="adm-pr-st-card" aria-labelledby="collect-boards">
            <header className="adm-pr-st-cardhead">
              <h3 id="collect-boards">{t('collect.boards')}</h3>
              <p>{t('counts.pieces', { n: list.pieces })}</p>
            </header>
            <ul className="adm-pr-st-parts" data-testid="collect-parts">
              {list.boards.map(({ part, count }) => (
                <li key={part.id}>
                  <CodeChips index={index} parts={[{ id: part.id }]} onOpenPart={onOpenPart} />
                  <span>
                    <b>{x.partName(part)}</b>
                    <small>{[x.partSide(part), part.materialName].filter(Boolean).join(' · ')}</small>
                  </span>
                  <span>{x.size(part.length, part.width)}</span>
                  <span data-many={count > 1 || undefined}>{t('part.pieces', { n: count })}</span>
                </li>
              ))}
            </ul>
          </section>
          <section className="adm-pr-st-card" aria-labelledby="collect-hardware">
            <h3 id="collect-hardware">{t('collect.hardware')}</h3>
            {list.hardware.length > 0 && <HardwareList rows={list.hardware} fittings={list.fittings} own={!!index.dto.construction} showTemplate placeOf={(h) => production.placeOfRow(list.cabinet, list.placed, h, x.locale)} testId="collect-hardware-list" />}
            <p className="adm-pr-st-quiet">{t(list.hardware.length ? 'collect.hardwareNote' : 'collect.hardwareNone')}</p>
          </section>
        </div>
      </div>
      {!off && (
        <PrintPage shownIn={shownIn} testId="collect-paper">
          {papers.map((l) => (
            <CollectPaper key={l.cabinet.id} index={index} list={l} />
          ))}
        </PrintPage>
      )}
    </>
  );
}

/** foaia unui corp: desenul, placile si feroneria cu patrate de bifat, ce se face dupa sablon */
function CollectPaper({ index, list }: { index: ProductionIndex; list: CollectList }) {
  const t = useTranslations('Quoting.production');
  const x = useProductionText();
  const hw = useHardwareText(!!index.dto.construction);
  const c = list.cabinet;
  /* unde se pune ce nu are gauri in program: locul masurat, iar cand nu il are, dupa sablon */
  const where = (h: HardwareRow) => (h.drilled ? '' : production.placeOfRow(c, list.placed, h, x.locale) || t('hardware.byTemplate'));
  const columns = [
    { label: '✓', width: 6, align: 'center' as const },
    { label: t('parts.code'), width: 9.5 },
    { label: t('parts.name'), width: 25 },
    { label: t('print.size'), width: 13 },
    { label: t('parts.material'), width: 39 },
    { label: t('parts.pieces'), width: 7.5, align: 'right' as const },
  ];
  const tick = (
    <td data-align="center">
      <PrintTick />
    </td>
  );
  return (
    <PrintSheet index={index} station={t('deliver.collect')} heading={`${c.no} ${x.cabinetName(c)}`} facts={[`${x.cabinetSize(index, c)} mm`, c.roomName, t('counts.pieces', { n: list.pieces }), c.quantity > 1 && t('collect.times', { n: c.quantity })]} columns={columns} tight>
      <tbody>
        <PrintPart title={t('collect.boards')} span={columns.length} picture={<IsoPicture index={index} cabinetId={c.id} explode={0.55} width={420} height={260} />} />
        {list.boards.map(({ part, count }) => {
          const mark = index.cutMark(part.id);
          return (
            <tr key={part.id}>
              {tick}
              <td>
                <b>{part.id}</b>
              </td>
              <td>
                {[x.partName(part), x.partSide(part)].filter(Boolean).join(', ')}
                {mark && <small>{t(mark === 'ERROR' ? 'part.stop' : 'part.otherwise')}</small>}
              </td>
              <td>{x.size(part.length, part.width)}</td>
              <td>
                <small>{part.materialName}</small>
              </td>
              <td data-align="right">
                <b>{count}</b>
              </td>
            </tr>
          );
        })}
        <PrintPart title={t('collect.hardware')} note={t(list.hardware.length ? 'collect.hardwareNote' : 'collect.hardwareNone')} span={columns.length} />
        {list.hardware.map((h) => (
          <tr key={hw.line(h) + h.drilled}>
            {tick}
            <td colSpan={3}>{[hw.line(h), where(h)].filter(Boolean).join(', ')}</td>
            <td colSpan={2} data-align="right">
              <b>{hw.count(h)}</b>
            </td>
          </tr>
        ))}
        {list.fittings.map((f) => (
          <tr key={f.kind}>
            {tick}
            <td colSpan={3}>{hw.fittingLine(f)}</td>
            <td colSpan={2} data-align="right">
              <b>{t('part.pieces', { n: f.count })}</b>
            </td>
          </tr>
        ))}
        {list.byHand.length > 0 && <PrintPart title={t('collect.byHand')} span={columns.length} />}
        {list.byHand.map((i, k) => (
          <tr key={k} className="adm-pr-pp-note">
            <td />
            <td colSpan={columns.length - 1}>{x.issue(i, index)}</td>
          </tr>
        ))}
      </tbody>
    </PrintSheet>
  );
}
