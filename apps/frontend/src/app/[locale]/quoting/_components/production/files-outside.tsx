'use client';

import { bandMm, edgeCut, production } from '@marketplace/pricing';
import { ArrowLeft, Copy, Download, Printer } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { toast } from '@/components/ui/toaster';
import type { ProductionSource } from '@/hooks/use-quoting-production';
import { copyText } from '@/lib/clipboard';
import type { CutFormat, SizeBasis } from '@/lib/quoting/production-files';
import type { ProductionIndex } from '@/lib/quoting/production-model';
import { Btn } from '../../../admin/_ui';
import { useProductionText } from './bits';
import { CutChoice, Warn, type FileJobs } from './files-bits';
import { usePrint } from './files-print';
import { BandFirst, Provisional, SheetNotes, unknownBoards } from './files-sheet';
import { PrintCodes, PrintPage, PrintPart, PrintSheet, PrintTick } from './print-page';
import { CodeChips, pending } from './station-frame';
import type { StationProps } from './station-props';

// docs/23 — „Debitare în altă parte”: ce pleaca la firma care taie (lista, cotele, mesajul gata scris) si ce se numara la primire.
// Randurile sunt cele care se taie din placi, cu codul si in ordinea din fisier: P001… sau, la foaia firmei, corpul si codul piesei
// („1 PL_ST”); sticla si MDF-ul vopsit se cer gata facute, la „Cumpără materiale”. Nimic nu se trimite singur si nimic nu se tine
// minte: bifele sunt doar pe hartie.

const PAGE = 40;
type Line = Pick<production.CutListLine, 'code' | 'name' | 'materialId' | 'materialName' | 'thickness' | 'length' | 'width' | 'cutLength' | 'cutWidth' | 'quantity' | 'parts'> & { key: string };
const fromSheet = (sheet: production.Sheet14): Line[] => sheet.rows.map(({ part: p, label }) => ({
  key: p.id, code: label, name: p.name, materialId: p.materialId, materialName: p.materialName, thickness: p.thickness, length: p.length, width: p.width, cutLength: p.cutLength, cutWidth: p.cutWidth, quantity: p.quantity, parts: [p],
}));
const times = (id: string, n: number): string => (n > 1 ? `${id} × ${n}` : id);

export function OutsideCutting({ index, notice, current, main, format, size, sheet, cutBlocked, jobs, projectId, source, onFormat, onSize, onDownload, onOpenPart, onBack }: {
  index: ProductionIndex;
  /** hotararile ramase sau ciorna: aici o lista gresita costa cel mai mult */
  notice: ReactNode;
  current: boolean;
  /** nimic de facut inainte: descarcarea listei e treaba paginii */
  main: boolean;
  format: CutFormat;
  size: SizeBasis;
  /** foaia firmei, cand ea e formatul ales; null = celelalte formate */
  sheet: production.Sheet14 | null;
  cutBlocked: string | null;
  jobs: FileJobs;
  projectId: string;
  source: ProductionSource;
  onFormat: (id: string) => void;
  onSize: (size: SizeBasis) => void;
  onDownload: () => void;
  onOpenPart: StationProps['onOpenPart'];
  onBack: () => void;
}) {
  const t = useTranslations('Quoting.production');
  const x = useProductionText();
  const page = useRef<HTMLDivElement>(null);
  const back = useRef<HTMLButtonElement>(null);
  useEffect(() => back.current?.focus({ preventScroll: true }), []);
  const { dto } = index;
  const lines = useMemo((): Line[] => (sheet ? fromSheet(sheet) : production.cutLines(dto.model).filter((l) => l.fromSheet).map((l) => ({ ...l, key: l.code }))), [dto, sheet]);
  const materials = useMemo(() => byMaterial(lines), [lines]);
  const [shown, setShown] = useState(PAGE);
  const print = usePrint(projectId, source);
  const stopped = dto.model.parts.filter((p) => index.blockers(p.id).length > 0);
  const otherwise = dto.model.parts.filter((p) => index.cutMark(p.id) === 'WARN');
  // o piesa se numeste cu codul pe care il gaseste in fisier cine il primeste: in liste, codul randului si cate bucati din el (un
  // rand poate avea si piese bune); in planul pentru fierastrau, codul piesei. Ce nu e in fisier nu se numeste deloc: din foaia
  // firmei lipsesc toate piesele acestea, iar pagina le spune la SheetNotes
  const codesOf = (parts: readonly { id: string; quantity: number }[]): string => {
    if (sheet) return '';
    if (format.needsPlan) {
      const cut = new Set(dto.plan.materials.flatMap((m) => m.sheets.flatMap((s) => s.pieces.map((p) => p.partId))));
      return parts.filter((p) => cut.has(p.id)).map((p) => times(p.id, p.quantity)).join(', ');
    }
    const ids = new Set(parts.map((p) => p.id));
    return lines.flatMap((l) => {
      const n = l.parts.reduce((s, p) => s + (ids.has(p.id) ? p.quantity : 0), 0);
      return n ? [t('files.outside.part', { code: l.code, n, all: l.quantity })] : [];
    }).join(', ');
  };
  const stopList = codesOf(stopped);
  const otherList = codesOf(otherwise);
  const nameOf = (l: Line) => x.partName({ name: l.name, kind: index.parts.get(l.parts[0].id)?.kind ?? 'FURNITURE' });
  const inFile = (l: Line) => (size === 'CUT' ? x.size(l.cutLength, l.cutWidth) : x.size(l.length, l.width));
  const other = (l: Line) => (l.cutLength === l.length && l.cutWidth === l.width ? null : size === 'CUT' ? t('files.outside.alsoFINISHED', { size: x.size(l.length, l.width) }) : t('files.outside.alsoCUT', { size: x.size(l.cutLength, l.cutWidth) }));

  // aceleasi placi ca la „Cumpără materiale”: cu regulile firmei intra si rezerva ei
  const boards = useMemo(() => production.orderList(dto.model, dto.plan, dto.rules, dto.construction).sheets.filter((m) => m.sheets > 0), [dto]);
  const boardText = (m: (typeof boards)[number]): string => {
    const all = m.withExtra ?? m.sheets;
    return `${m.name}: ${t('counts.boards', { n: all })}${all > m.sheets ? ` (${t('order.with', { plan: m.sheets, n: all - m.sheets })})` : ''}`;
  };
  // cat cant se scade spun regulile firmei; „2 mm” e adevarat doar fara ele
  const both = format.id === 'optimik' && size === 'FINISHED';
  // la cote finite: cat se scade pe o muchie e cantul minus cat ia freza masinii de cantuit, deci se scrie numarul, pe fiecare cant din proiect
  const bands = [...new Map((['2', '0.4'] as const).filter((b) => dto.model.parts.some((p) => Object.values(p.edges).includes(b))).map((b) => [bandMm(b, dto.construction), edgeCut(b, dto.construction)]))];
  const finished = () => t('files.outside.ownFINISHED', {
    edges: bands.map(([band, off]) => t('files.outside.ownEdge', { band: x.num(band), mm: x.num(Math.abs(off)), act: off > 0 ? 'less' : off < 0 ? 'more' : 'same' })).join('; '),
  });
  const sizes = dto.construction ? (both ? t('files.outside.ownBoth') : size === 'FINISHED' && bands.length ? finished() : t('files.outside.ownCUT')) : both ? t('files.outside.sizeBoth') : t(`files.outside.size${size}`);
  const receiveHint = t(sheet ? 'files.outside.receiveSheet' : 'files.outside.receiveHint');
  const message = [
    t('files.outside.hello'),
    '',
    t('files.outside.list', { number: dto.projectNumber, code: dto.fingerprint }),
    // Optimik le are pe amandoua, deci nu e nimic de scazut
    sizes,
    t('files.outside.grain'),
    ...(boards.length ? [t('files.outside.boards', { list: boards.map(boardText).join('; ') })] : []),
    ...(stopList ? [t('files.outside.stop', { list: stopList })] : []),
    ...(otherList ? [t('files.outside.otherwise', { list: otherList })] : []),
    sheet ? t('files.outside.keepSheet', { code: lines[0]?.code ?? '1 PL_ST' }) : t(format.needsPlan ? 'files.outside.keepParts' : 'files.outside.keep'),
    '',
    t('files.outside.thanks'),
  ].join('\n');
  const copy = async () => {
    if (await copyText(message)) toast.success(t('files.outside.copied'));
    else toast.error(t('files.outside.copyFailed'));
  };

  let left = shown;
  return (
    <div className="adm-pr-st" ref={page} data-testid="files-outside-page">
      <div className="adm-pr-st-inner">
        <header className="adm-pr-st-head" data-plain="">
          <button ref={back} type="button" className="adm-pr-st-back" onClick={onBack} aria-label={t('files.outside.back')} title={t('files.outside.back')} data-testid="files-outside-back">
            <ArrowLeft size={19} aria-hidden />
          </button>
          <div className="adm-pr-st-title">
            <h2>{t('files.outside.title')}</h2>
            <p>{[index.totals.boards === null ? null : t('counts.boards', { n: index.totals.boards }), t('files.outside.rows', { n: lines.length }), t('counts.pieces', { n: lines.reduce((s, l) => s + l.quantity, 0) })].filter(Boolean).join(' · ')}</p>
          </div>
        </header>
        {notice}
        <div className="adm-pr-st-two" data-side="left">
          <section className="adm-pr-st-card adm-pr-ff-send" aria-labelledby="outside-send">
            <h3 id="outside-send">{t('files.outside.send')}</h3>
            <p className="adm-pr-st-quiet">{t('files.outside.sendHint')}</p>
            <CutChoice index={index} format={format} size={size} onFormat={onFormat} onSize={onSize} testId="outside-cut" />
            {/* fara hotarari ramase, linia de sus spune deja ca e ciorna */}
            {pending(index) === 'DECIDE' && dto.versionNo === null && <Warn>{t('files.outside.draft')}</Warn>}
            {sheet && unknownBoards(sheet) > 0 && <Warn testId="outside-unknown">{t('files.sheet.unknownOutside', { n: unknownBoards(sheet) })}</Warn>}
            {sheet && <SheetNotes index={index} sheet={sheet} onOpenPart={onOpenPart} />}
            {cutBlocked ? <Warn bad>{cutBlocked}</Warn> : <BandFirst index={index} format={format.id} sheet={sheet} />}
            {!cutBlocked && <Provisional index={index} format={format.id} />}
            <Btn variant={main ? 'primary' : 'plain'} disabled={!current || jobs.busy || !!cutBlocked} onClick={onDownload} data-testid="outside-download">
              <Download size={17} aria-hidden />
              {t('files.cut.action')}
            </Btn>
            <h4>{t('files.outside.message')}</h4>
            <p className="adm-pr-ff-message" data-testid="outside-message">
              {message}
            </p>
            <Btn disabled={!current} onClick={() => void copy()} data-testid="outside-copy">
              <Copy size={17} aria-hidden />
              {t('files.outside.copy')}
            </Btn>
          </section>
          <section className="adm-pr-st-card" aria-labelledby="outside-receive" data-testid="outside-receive">
            <h3 id="outside-receive">{t('files.outside.receive')}</h3>
            <p className="adm-pr-st-quiet">{receiveHint}</p>
            <div className="adm-pr-ff-actions">
              <Btn disabled={!current} onClick={() => window.print()} data-testid="outside-print">
                <Printer size={17} aria-hidden />
                {t('files.outside.print')}
              </Btn>
              <Btn disabled={source === 'draft' || print.pending} title={source === 'draft' ? t('files.outside.labelsFrozen') : undefined} onClick={() => print.make('production_labels_pdf', sheet ? undefined : { labels: { order: 'SUPPLIER' } })} data-testid="outside-labels">
                <Printer size={17} aria-hidden />
                {/* etichetele in ordinea P001… nu se potrivesc cu foaia firmei: ies pe corpuri, ca randurile ei */}
                {print.pending ? t('files.print.making') : t(sheet ? 'files.print.labels' : 'files.outside.labels')}
              </Btn>
            </div>
            {source === 'draft' && <p className="adm-pr-st-quiet">{t('files.outside.labelsFrozen')}</p>}
            {materials.map(([key, own]) => {
              const seen = own.slice(0, Math.max(0, left));
              left -= seen.length;
              return (
                seen.length > 0 && (
                  <div key={key} className="adm-pr-ff-rows">
                    <h4>
                      {own[0].materialName} <span>{t('counts.pieces', { n: own.reduce((s, l) => s + l.quantity, 0) })}</span>
                    </h4>
                    <ul>
                      {seen.map((l) => (
                        <li key={l.key} data-testid="outside-row">
                          <b>{l.code}</b>
                          <span>
                            {nameOf(l)}
                            <CodeChips index={index} parts={l.parts} onOpenPart={onOpenPart} />
                          </span>
                          <span className="adm-pr-ff-rowsize">
                            <b>{inFile(l)}</b>
                            {other(l) && <small>{other(l)}</small>}
                          </span>
                          <span className="adm-pr-ff-rowcount">{t('part.pieces', { n: l.quantity })}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )
              );
            })}
            {lines.length > shown && (
              <Btn className="adm-pr-ff-more" onClick={() => setShown((n) => n + PAGE)} data-testid="outside-more">
                {t('files.outside.more', { n: Math.min(PAGE, lines.length - shown) })}
              </Btn>
            )}
          </section>
        </div>
      </div>
      {current && (
        <PrintPage shownIn={page} testId="outside-paper">
          <PrintSheet
            index={index}
            station={t('files.outside.receive')}
            facts={[t('files.outside.rows', { n: lines.length }), t('counts.pieces', { n: lines.reduce((s, l) => s + l.quantity, 0) })]}
            columns={[
              { label: '✓', width: 6, align: 'center' },
              { label: t('files.outside.row'), width: 9 },
              { label: t('files.outside.sizeFile'), width: 21 },
              { label: t('parts.pieces'), width: 8, align: 'right' },
              { label: t('parts.name'), width: 24 },
              { label: t('files.outside.codes'), width: 32 },
            ]}
          >
            <tbody>
              <tr className="adm-pr-pp-note">
                <td colSpan={6}>{receiveHint}</td>
              </tr>
              {materials.map(([key, own]) => [
                <PrintPart key={key} title={own[0].materialName} note={t('counts.pieces', { n: own.reduce((s, l) => s + l.quantity, 0) })} span={6} />,
                ...own.map((l) => (
                  <tr key={l.key}>
                    <td data-align="center">
                      <PrintTick />
                    </td>
                    <td>
                      <b>{l.code}</b>
                    </td>
                    <td>
                      <b className="adm-pr-st-whole">{inFile(l)}</b>
                      {other(l) && <small className="adm-pr-st-whole">{other(l)}</small>}
                    </td>
                    <td data-align="right">
                      <b>{l.quantity}</b>
                    </td>
                    <td>{nameOf(l)}</td>
                    <td>
                      <PrintCodes parts={l.parts} marks={index} />
                    </td>
                  </tr>
                )),
              ])}
            </tbody>
          </PrintSheet>
        </PrintPage>
      )}
    </div>
  );
}

/** randurile listei, pe materiale, in ordinea fisierului */
function byMaterial(lines: readonly Line[]): [string, Line[]][] {
  const out = new Map<string, Line[]>();
  for (const l of lines) {
    const key = [l.materialId ?? l.materialName, l.thickness].join('|');
    out.set(key, [...(out.get(key) ?? []), l]);
  }
  return [...out];
}
