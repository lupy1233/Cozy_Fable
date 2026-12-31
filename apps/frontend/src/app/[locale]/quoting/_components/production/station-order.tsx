'use client';

import { production, type SceneVisuals } from '@marketplace/pricing';
import { Copy, Download, Minus, Plus, TriangleAlert } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useMemo, useRef, useState } from 'react';
import { toast } from '@/components/ui/toaster';
import { openPendingTab, useGenerateDocument } from '@/hooks/use-quoting-documents';
import { copyText } from '@/lib/clipboard';
import { flowFacts } from '@/lib/quoting/production-flow';
import type { ProductionIndex } from '@/lib/quoting/production-model';
import { Btn } from '../../../admin/_ui';
import { useQuotingErrorText } from '../error-text';
import { bandOf, Segmented, useProductionText } from './bits';
import { FreezeButton } from './calc-sheet';
import { decorOf } from './flow-pictures';
import { HardwareList, useHardwareText } from './hardware-list';
import { PrintCodes, PrintPage, PrintPart, PrintSheet, PrintTick } from './print-page';
import { CodeChips, NO_VISUALS, pending, PrintButton, StationFrame, useWhyNot } from './station-frame';
import type { StationProps } from './station-props';

// docs/23 — statia materialelor: placile din planul de debitare (cu rezerva aleasa de om), metrii de cant pe fiecare placa (cu
// adaosul ales de om), piesele gata facute si feroneria din modelul 3D. Nu e lista de cumparaturi: aceea (articole, coduri,
// blaturi, suruburi) ramane documentul „Lista pentru furnizori”, care numara placile ca in oferta. Rezerva si adaosul nu se salveaza.

type Sheets = production.OrderSheets;
type Reserve = Readonly<Record<string, number>>;
const ALLOWANCES = [0, 0.05, 0.1, 0.15] as const;
const RESERVE_MAX = 99;
// sub atat, ultima placa e aproape goala: merita cautat un rest
const REST_BELOW = 0.3;
const CHIPS_MAX = 24;

export function StationOrder(props: StationProps) {
  const { index, onOpenPart, projectId, source, freeze, stale, visuals = NO_VISUALS } = props;
  const t = useTranslations('Quoting.production');
  const x = useProductionText();
  const hw = useHardwareText(!!index.dto.construction);
  const page = useRef<HTMLDivElement>(null);
  const off = useWhyNot(props) !== null;
  const list = useMemo(() => production.orderList(index.dto.model, index.dto.plan, index.dto.rules, index.dto.construction), [index]);
  const others = list.otherSizes;
  const [reserve, setReserve] = useState<Reserve>({});
  // cu regulile firmei, rezerva si adaosul pornesc de la ce comanda ea de obicei; omul le poate schimba pentru proiectul asta
  const usual = (list.extra?.bandPct ?? 0) / 100;
  // null = cat scrie in regulile sursei aratate (ciorna sau o versiune); ce alege omul ramane si dupa ce schimba sursa
  const [chosen, setChosen] = useState<number | null>(null);
  const allowance = chosen ?? usual;
  const extra = (m: Sheets) => reserve[m.materialId] ?? Math.max(0, (m.withExtra ?? m.sheets) - m.sheets);
  const total = (m: Sheets) => m.sheets + extra(m);
  const withAllowance = (b: production.OrderBand) => (allowance === usual && b.withExtra !== undefined ? b.withExtra : b.metres * (1 + allowance));
  const facts = flowFacts(index), fittings = list.fittings ?? [];
  // ce nu are articol sau nu e in pret si bucsele nu sunt nici in „Necesarul pe furnizor”; plinta taiata din placa, nici ea.
  // Glisierele fara cod sunt acolo, pe randul lor (runnersApart)
  const notShopping = [t(index.dto.construction ? 'order.notShoppingOwn' : 'order.notShopping'), fittings.length || list.hardware.some((h) => h.missing || h.notPriced) ? t('order.askApart') : ''].filter(Boolean).join(' ');
  const bandName = (b: production.OrderBand) => [t('order.bandOf', { band: x.num(bandOf(b)), material: b.materialName }), b.code ? t('order.bandCode', { code: b.code }) : ''].filter(Boolean).join(', ');
  const boards = (n: number) => t('counts.boards', { n });
  // piesele care nu incap pe placa nu sunt in numarul placilor: se spune oriunde e scris numarul (ecran, hartie, text)
  const unplaced = (m: Sheets) => (m.unplaced.length ? t('order.unplaced', { list: m.unplaced.map((u) => (u.count > 1 ? `${u.partId} × ${u.count}` : u.partId)).join(', ') }) : '');

  // acelasi continut ca pe ecran, pentru un mesaj sau un e-mail; fara preturi si fara nume de furnizori
  const asText = () => {
    const source = index.dto.versionNo === null ? t('sourceDraft') : t('calc.version', { n: index.dto.versionNo });
    const part = (title: string, rows: string[]) => (rows.length ? ['', title.toLocaleUpperCase(x.locale), ...rows.map((r) => `- ${r}`)] : []);
    return [
      t('order.textHead', { number: index.dto.projectNumber, source, code: index.dto.fingerprint }),
      ...(index.dto.versionNo === null ? [t('print.draft')] : []),
      ...part(t('order.boards'), list.sheets.map((m) => `${m.name}, ${x.size(m.length, m.width)} mm: ${boards(total(m))}${extra(m) ? ` (${t('order.with', { plan: m.sheets, n: extra(m) })})` : ''}${unplaced(m) ? `. ${unplaced(m)}` : ''}`)),
      ...(others.pieces ? [t('order.notCounted', { n: others.pieces })] : []),
      ...part(`${t('order.band')} (${allowance ? t('order.withAllowance', { p: x.percent(allowance) }) : t('order.noAllowance')})`, list.bands.map((b) => `${bandName(b)}: ${t('order.metres', { m: x.num(withAllowance(b)) })}`)),
      ...part(t('order.ready'), list.ready.flatMap((r) => r.lines.map((l) => `${r.name}: ${x.partName({ name: l.name, kind: index.parts.get(l.parts[0].id)?.kind ?? 'FURNITURE' })}, ${x.size(l.length, l.width)} mm, ${t('part.pieces', { n: l.quantity })}`))),
      ...part(t('order.hardware'), [...list.hardware.map((h) => `${hw.line(h)}: ${hw.count(h)}`), ...fittings.map((f) => `${hw.fittingLine(f)}: ${t('part.pieces', { n: f.count })}`)]),
      '',
      notShopping,
    ].join('\n');
  };
  const copy = async () => {
    if (await copyText(asText())) toast.success(t('order.copied'));
    else toast.error(t('order.copyFailed'));
  };

  return (
    <StationFrame
      {...props}
      ref={page}
      station="order"
      facts={[facts.boards === null ? null : t('flow.fromPlan', { boards: boards(facts.boards) }), facts.edge.edges ? t('flow.band', { m: x.num(facts.edge.metres, 0) }) : null, facts.readyMade ? t('flow.readyMade', { n: facts.readyMade }) : null]}
      actions={
        <>
          <Btn disabled={off} onClick={() => void copy()} data-testid="order-copy">
            <Copy size={17} aria-hidden />
            <span>{t('order.copy')}</span>
          </Btn>
          <PrintButton disabled={off} />
        </>
      }
    >
      <div className="adm-pr-st-two">
        <div className="adm-pr-st-col">
          <section className="adm-pr-st-card" aria-labelledby="order-boards">
            <header className="adm-pr-st-cardhead">
              <h3 id="order-boards">{t('order.boards')}</h3>
              <p>{list.sheets.length ? t('order.fromPlan') : t('order.noPlan')}</p>
            </header>
            <ul className="adm-pr-st-sheets" data-testid="order-boards">
              {list.sheets.map((m) => (
                <BoardRow key={m.materialId} sheets={m} index={index} visuals={visuals} extra={extra(m)} unplaced={unplaced(m)} onExtra={(n) => setReserve((r) => ({ ...r, [m.materialId]: n }))} />
              ))}
            </ul>
            {others.pieces > 0 && (
              <div className="adm-pr-st-aside" data-testid="order-not-counted">
                <p>
                  <TriangleAlert size={17} aria-hidden />
                  <span>{t('order.notCounted', { n: others.pieces })}</span>
                </p>
                <CodeChips index={index} parts={others.parts.map((p) => ({ id: p.partId, quantity: p.quantity }))} onOpenPart={onOpenPart} />
              </div>
            )}
          </section>

          <section className="adm-pr-st-card" aria-labelledby="order-band">
            <header className="adm-pr-st-cardhead">
              <h3 id="order-band">{t('order.band')}</h3>
              {list.bands.length > 0 && (
                <div className="adm-pr-st-allow">
                  <span aria-hidden>{t('order.allowance')}</span>
                  <Segmented label={t('order.allowance')} value={allowance} options={[...new Set<number>([...ALLOWANCES, usual, allowance])].sort((a, b) => a - b).map((a) => ({ value: a, label: x.percent(a) }))} onChange={setChosen} testId="order-allowance" />
                </div>
              )}
            </header>
            {list.bands.length ? (
              <>
                <ul className="adm-pr-st-bands" data-testid="order-bands">
                  {list.bands.map((b) => (
                    <li key={[b.band, b.materialId, b.materialName, b.thickness].join()}>
                      <Roll band={b.band} color={decorOf(visuals, b.materialId)} />
                      <span>
                        <b>{t('edge.band', { band: x.num(bandOf(b)) })}</b>
                        <span>{t('edge.for', { material: b.materialName })}</span>
                        <small>{[b.code ? t('order.bandCode', { code: b.code }) : null, t('flow.edges', { n: b.edges }), t('flow.pieces', { n: b.pieces }), allowance ? t('order.net', { m: x.num(b.metres) }) : null].filter(Boolean).join(' · ')}</small>
                      </span>
                      <span className="adm-pr-st-big">
                        <b>{x.num(withAllowance(b))}</b> m
                      </span>
                    </li>
                  ))}
                </ul>
                <p className="adm-pr-st-quiet">
                  {allowance ? '' : `${t('order.noAllowance')}. `}
                  {t('order.bandColour')}
                </p>
              </>
            ) : (
              <p className="adm-pr-st-quiet">{t('order.bandNone')}</p>
            )}
          </section>

          <section className="adm-pr-st-card" aria-labelledby="order-ready">
            <header className="adm-pr-st-cardhead">
              <h3 id="order-ready">{t('order.ready')}</h3>
              <p>{t(list.ready.length ? 'order.readyHint' : 'order.readyNone')}</p>
            </header>
            {list.ready.map((r) => (
              <div key={[r.materialId, r.name, r.thickness].join()} className="adm-pr-st-ready" data-testid="order-ready">
                <h4>
                  {r.name} <span>{[t('flow.pieces', { n: r.pieces }), t('order.area', { a: x.num(r.areaM2, 2) })].join(' · ')}</span>
                </h4>
                <ul className="adm-pr-st-parts">
                  {r.lines.map((l) => (
                    <li key={l.code}>
                      <span>
                        <b>{x.partName({ name: l.name, kind: index.parts.get(l.parts[0].id)?.kind ?? 'FURNITURE' })}</b>
                        <CodeChips index={index} parts={l.parts} onOpenPart={onOpenPart} />
                      </span>
                      <span>{x.size(l.length, l.width)}</span>
                      <span data-many={l.quantity > 1 || undefined}>{t('part.pieces', { n: l.quantity })}</span>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </section>

          <section className="adm-pr-st-card" aria-labelledby="order-hardware">
            <h3 id="order-hardware">{t('order.hardware')}</h3>
            <p className="adm-pr-st-quiet">{list.hardware.length ? notShopping : t('order.hardwareNone')}</p>
            <div data-wide="">
              <HardwareList rows={list.hardware} fittings={fittings} own={!!index.dto.construction} testId="order-hardware" />
            </div>
          </section>
        </div>
        <aside className="adm-pr-st-col adm-pr-st-sticky">
          <section className="adm-pr-st-card adm-pr-st-main" aria-labelledby="order-supplier" data-testid="order-supplier">
            <h3 id="order-supplier">{t('order.supplier')}</h3>
            <p>{t('order.supplierHint')}</p>
            {projectId && typeof source === 'number' ? (
              <SupplierList projectId={projectId} versionNo={source} main={pending(index) === null} />
            ) : (
              <>
                <p className="adm-pr-st-quiet">{t('order.supplierFrozen')}</p>
                {/* cu hotarari deschise, butonul principal e al lor; inghetarea ramane la indemana, ca buton obisnuit */}
                {freeze && pending(index) === 'DECIDE' && (
                  <div className="adm-pr-st-buttons">
                    <FreezeButton freeze={freeze} disabled={stale} testId="order-freeze" />
                    {freeze.latest !== null && (
                      <Btn onClick={freeze.toLatest} data-testid="order-use-version">
                        {t('files.print.useVersion', { n: freeze.latest })}
                      </Btn>
                    )}
                  </div>
                )}
              </>
            )}
            <p className="adm-pr-st-counts" data-testid="order-two">
              {t('order.two')}
            </p>
          </section>
        </aside>
      </div>

      {!off && (
        <PrintPage shownIn={page} testId="order-paper">
          <PrintSheet
            index={index}
            station={t('flow.station.order')}
            columns={[
              { label: '✓', width: 6, align: 'center' },
              { label: t('order.what'), width: 43 },
              { label: t('order.details'), width: 31 },
              { label: t('order.howMany'), width: 20, align: 'right' },
            ]}
          >
            <tbody>
              <PrintPart title={t('order.boards')} note={list.sheets.length ? t('order.fromPlan') : t('order.noPlan')} span={4} />
              {list.sheets.map((m) => (
                <PaperRow key={m.materialId} name={m.name} detail={[`${x.size(m.length, m.width)} mm`]} hint={[m.lastUsage === null ? '' : t('order.last', { p: x.percent(m.lastUsage) }), unplaced(m)].filter(Boolean).join('. ')} count={boards(total(m))} small={extra(m) ? t('order.with', { plan: m.sheets, n: extra(m) }) : null} />
              ))}
              {others.pieces > 0 && (
                <tr className="adm-pr-pp-note">
                  <td />
                  <td colSpan={3}>
                    {t('order.notCounted', { n: others.pieces })}
                    <PrintCodes parts={others.parts.map((p) => ({ id: p.partId, quantity: p.quantity }))} />
                  </td>
                </tr>
              )}
              {list.bands.length > 0 && <PrintPart title={t('order.band')} note={allowance ? t('order.withAllowance', { p: x.percent(allowance) }) : t('order.noAllowance')} span={4} />}
              {list.bands.map((b) => (
                <PaperRow key={[b.band, b.materialId, b.materialName, b.thickness].join()} name={bandName(b)} detail={[t('flow.edges', { n: b.edges }), t('flow.pieces', { n: b.pieces })]} count={t('order.metres', { m: x.num(withAllowance(b)) })} small={allowance ? t('order.net', { m: x.num(b.metres) }) : null} />
              ))}
              {list.ready.length > 0 && <PrintPart title={t('order.ready')} note={t('order.readyHint')} span={4} />}
              {list.ready.flatMap((r) =>
                r.lines.map((l) => (
                  <PaperRow
                    key={`${r.name}${l.code}`}
                    name={r.name}
                    detail={[x.partName({ name: l.name, kind: index.parts.get(l.parts[0].id)?.kind ?? 'FURNITURE' }), `${x.size(l.length, l.width)} mm`, l.parts.map((p) => p.id).join(', ')]}
                    count={t('part.pieces', { n: l.quantity })}
                  />
                )),
              )}
              {list.hardware.length > 0 && <PrintPart title={t('order.hardware')} note={notShopping} span={4} />}
              {list.hardware.map((h) => (
                <PaperRow key={hw.line(h) + h.drilled} name={hw.line(h)} detail={[h.cabinets.length > 8 ? '' : h.cabinets.map((c) => c.no).join(', ')]} count={hw.count(h)} />
              ))}
              {fittings.map((f) => (
                <PaperRow key={f.kind} name={hw.fittingLine(f)} detail={[f.cabinets.length > 8 ? '' : f.cabinets.map((c) => c.no).join(', ')]} count={t('part.pieces', { n: f.count })} />
              ))}
            </tbody>
          </PrintSheet>
        </PrintPage>
      )}
    </StationFrame>
  );
}

function PaperRow({ name, detail, hint, count, small }: { name: string; detail: readonly string[]; hint?: string | null; count: string; small?: string | null }) {
  return (
    <tr>
      <td data-align="center">
        <PrintTick />
      </td>
      <td>{name}</td>
      <td>
        {detail.filter(Boolean).join(' · ')}
        {hint && <small>{hint}</small>}
      </td>
      <td data-align="right">
        <b>{count}</b>
        {small && <small>{small}</small>}
      </td>
    </tr>
  );
}

/* ------------------------------ placile unui material ------------------------------ */
function BoardRow({ sheets: m, index, visuals, extra, unplaced, onExtra }: { sheets: Sheets; index: ProductionIndex; visuals: SceneVisuals; extra: number; unplaced: string; onExtra: (n: number) => void }) {
  const t = useTranslations('Quoting.production');
  const x = useProductionText();
  const color = decorOf(visuals, m.materialId);
  const all = m.sheets + extra;
  return (
    <li data-testid="order-material">
      <LastBoard index={index} sheets={m} color={color} />
      <div className="adm-pr-st-material">
        <b>{m.name}</b>
        <span>{x.size(m.length, m.width)} mm</span>
        {m.sheets > 0 && m.sheets + extra <= CHIPS_MAX && (
          <span className="adm-pr-st-chips" aria-hidden>
            {Array.from({ length: m.sheets }, (_, i) => (
              <span key={i} style={{ background: i === m.sheets - 1 && m.lastUsage !== null ? `linear-gradient(90deg, ${color} ${Math.round(m.lastUsage * 100)}%, var(--adm-sheet) 0)` : color }} />
            ))}
            {Array.from({ length: extra }, (_, i) => (
              <span key={`r${i}`} data-spare="" />
            ))}
          </span>
        )}
        {m.lastUsage !== null && (
          <span data-rest={m.lastUsage < REST_BELOW || undefined}>
            {t('order.last', { p: x.percent(m.lastUsage) })}
            {m.lastUsage < REST_BELOW && <b>. {t('order.rest')}</b>}
          </span>
        )}
        {unplaced && <span data-rest="">{unplaced}</span>}
      </div>
      <div className="adm-pr-st-reserve" role="group" aria-label={t('order.reserveOf', { material: m.name })}>
        <span>{t('order.reserve')}</span>
        <button type="button" onClick={() => onExtra(extra - 1)} disabled={extra <= 0} aria-label={t('order.less')} title={t('order.less')} data-testid="order-less">
          <Minus size={17} aria-hidden />
        </button>
        <output aria-live="polite">{extra}</output>
        <button type="button" onClick={() => onExtra(extra + 1)} disabled={extra >= RESERVE_MAX} aria-label={t('order.more')} title={t('order.more')} data-testid="order-more">
          <Plus size={17} aria-hidden />
        </button>
      </div>
      <p className="adm-pr-st-big" data-testid="order-total">
        <b>{x.num(all, 0)}</b> {t('order.unit', { n: all })}
        {extra > 0 && <small>{t('order.with', { plan: m.sheets, n: extra })}</small>}
      </p>
    </li>
  );
}

/** cea mai goala placa a materialului, chiar cum e in plan: se vede cat ramane din ea */
function LastBoard({ index, sheets, color }: { index: ProductionIndex; sheets: Sheets; color: string }) {
  const own = index.dto.plan.materials.find((m) => m.materialId === sheets.materialId)?.sheets ?? [];
  const last = own.reduce<(typeof own)[number] | null>((a, s) => (!a || s.usage <= a.usage ? s : a), null);
  if (!last) return <span className="adm-pr-st-board" aria-hidden />;
  return (
    <span className="adm-pr-st-board" aria-hidden>
      <svg viewBox={`-20 -20 ${last.length + 40} ${last.width + 40}`} focusable="false">
        <rect width={last.length} height={last.width} fill="var(--adm-sheet)" stroke="color-mix(in srgb, var(--adm-deep) 55%, transparent)" strokeWidth={18} />
        {last.pieces.map((p, i) => (
          <rect key={i} x={p.x} y={last.width - p.y - p.w} width={p.l} height={p.w} fill={color} stroke="color-mix(in srgb, var(--adm-deep) 55%, transparent)" strokeWidth={10} />
        ))}
      </svg>
    </span>
  );
}

/** rola de cant: gros sau subtire se vede din linie, culoarea e a placii pe care merge */
export function Roll({ band, color }: { band: string; color: string }) {
  const w = band === '2' ? 5 : 2.4;
  return (
    <svg viewBox="0 0 64 56" className="adm-pr-st-roll" aria-hidden focusable="false">
      <path d="M30 51H60" stroke="var(--adm-warning)" strokeWidth={w} />
      <circle cx="30" cy="28" r="23" fill={color} stroke="var(--adm-warning)" strokeWidth={w} />
      <circle cx="30" cy="28" r="15.5" fill="none" stroke="var(--adm-warning)" strokeOpacity="0.5" strokeWidth="1.4" />
      <circle cx="30" cy="28" r="8" fill="var(--adm-sheet)" stroke="var(--adm-warning)" strokeWidth="1.6" />
    </svg>
  );
}

/* ------------------------------ documentul „Lista pentru furnizori” ------------------------------ */
/** acelasi document ca in „Documente”, din versiunea inghetata aleasa in antet */
function SupplierList({ projectId, versionNo, main }: { projectId: string; versionNo: number; main: boolean }) {
  const t = useTranslations('Quoting.production.order');
  const tDocs = useTranslations('Quoting.documents');
  const errText = useQuotingErrorText();
  const generate = useGenerateDocument(projectId);
  const make = () => {
    // fila se deschide din apasare; altfel browserul o blocheaza ca fereastra nedorita
    const tab = openPendingTab();
    generate.mutate(
      { versionNo, kind: 'supplier_needs_csv' },
      {
        onSuccess: (d) => {
          tab.go(d.url);
          toast.success(t('supplierMade'));
        },
        onError: (e) => {
          tab.cancel();
          toast.error(tDocs('failed', { reason: errText(e) }));
        },
      },
    );
  };
  return (
    <Btn variant={main ? 'primary' : 'plain'} disabled={generate.isPending} onClick={make} data-testid="order-supplier-download">
      <Download size={17} aria-hidden />
      {generate.isPending ? t('supplierMaking') : t('supplierAction')}
    </Btn>
  );
}
