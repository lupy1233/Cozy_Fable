'use client';

import { production, type SceneVisuals } from '@marketplace/pricing';
import { Box, Copy, Download, Drill, FileDown, Grid2x2, LayoutPanelLeft, TriangleAlert, Truck } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { toast } from '@/components/ui/toaster';
import { useProjectVersions } from '@/hooks/use-quoting-documents';
import type { ProductionSource } from '@/hooks/use-quoting-production';
import { Link } from '@/i18n/routing';
import { copyText } from '@/lib/clipboard';
import { saveBlob } from '@/lib/download';
import { reportClientError } from '@/lib/monitoring';
import {
  CNC_FORMATS,
  CUTTER_LIMITS,
  DEFAULT_CUTTER_MM,
  PACK_PARTS,
  THROUGH_LIMITS,
  boardCodes,
  chosenCut,
  cutChoice,
  cutListFile,
  handDrilled,
  hasCutPlan,
  isSizeError,
  isStopped,
  machineChoices,
  machineMissing,
  packageBundle,
  packParts,
  partNumbers,
  programBundle,
  programPlan,
  readFileChoices,
  routerBundle,
  saveFileChoices,
  sheetList,
  solidCabinets,
  stepCabinetFile,
  stepCabinetsZip,
  stepProjectFile,
  takesThroughExtra,
  type FileChoices,
  type PackChoice,
  type SizeBasis,
} from '@/lib/quoting/production-files';
import { pieceCount, type ProductionIndex } from '@/lib/quoting/production-model';
import { Btn } from '../../../admin/_ui';
import { questionHref } from '../../rules/how-we-work/_components/use-place';
import { NumField } from '../fields';
import { useProductionText, useWidth } from './bits';
import { useFreeze } from './calc-sheet';
import { Choose, CutChoice, FileGroup, Fold, Labelled, Warn, useFormatText, type FileJobs, type FileState, type Folding, type JobKind } from './files-bits';
import { OutsideCutting } from './files-outside';
import { PackCard } from './files-pack';
import { PrintGroup } from './files-print';
import { BandFirst, BoardCodeFields, Provisional, SheetNotes, unknownBoards } from './files-sheet';
import { CodeChips, pending, StationNotice } from './station-frame';
import './stations.css';

// docs/23 — fila „Fișiere”: pachetul de productie (o arhiva cu tot) si, separat, programele de gaurire, lista de debitare,
// placile pentru freza, modelul 3D si foile de tiparit. Fisierele se fac aici, in browser, doar din calculul de acum; nimic nu
// pleaca singur nicaieri. PDF-urile vin din fluxul de documente, dintr-o versiune inghetata. O piesa cu eroare nu primeste
// fisier pentru masina: apare in lista celor ramase, cu motivul.

interface Job { kind: JobKind; done: number; total: number }
const STEP_PROJECT = 'project';
const STEP_ZIP = 'zip';
// atatea piese lasate pe dinafara se vad din prima
const LEFT_SHOWN = 8;
// atatea coduri care se taie altfel se vad langa numarul lor
const CODES_SHOWN = 12;
// atatea corpuri se scriu in cererea pentru „3D Builds”
const ASK_CABINETS = 12;
// sub latimea aceasta grupurile se deschid pe rand (telefon)
const PHONE_BELOW = 700;

export interface FilesTabProps {
  index: ProductionIndex;
  /** rezultatul e al ciornei de pe ecran (sau al unei versiuni) si al regulilor de acum: doar atunci se fac fisiere */
  current: boolean;
  /** de ce nu se pot face acum (gol cand se pot) */
  why: string | null;
  projectId: string;
  source: ProductionSource;
  onSource: (source: ProductionSource) => void;
  readOnly: boolean;
  draftSaved: boolean;
  visuals: SceneVisuals;
  cabinetId: string;
  onShow: (cabinetId: string | undefined, partId: string | undefined) => void;
  onOpenChecks: () => void;
  /** poate raspunde la „Cum lucreaza firma”: atunci pagina are drumul direct la intrebarea despre programele MPR */
  canEditRules?: boolean;
}

export function FilesTab({ index, current, why, projectId, source, onSource, readOnly, draftSaved, visuals, cabinetId, onShow, onOpenChecks, canEditRules = false }: FilesTabProps) {
  const t = useTranslations('Quoting.production.files');
  const x = useProductionText();
  const { label, note } = useFormatText();
  const locale = useLocale();
  const [root, width] = useWidth<HTMLDivElement>(1280);
  const [open, setOpen] = useState<string | null>(null);
  const folding: Folding = { phone: width < PHONE_BELOW, open, onOpen: setOpen };
  const versions = useProjectVersions(projectId, true);
  const freeze = useFreeze({ projectId, readOnly, draftSaved, calc: { source, onSource, versions: versions.data ?? [], recalculate: () => undefined, waiting: false, busy: false } });
  const [choices, setChoices] = useState(() => readFileChoices());
  // ce a spus ultima generare, sub butonul ei; un calcul nou sau o alta alegere o sterge
  const [said, setSaid] = useState<{ index: ProductionIndex; cnc?: number; router?: string[] } | null>(null);
  const choose = (change: FileChoices) => {
    setChoices((c) => ({ ...c, ...change }));
    saveFileChoices(change);
    setSaid(null);
  };
  const notes = said?.index === index ? said : null;
  const [stepWhat, setStepWhat] = useState<string | null>(null);
  const [allLeft, setAllLeft] = useState(false);
  const [outside, setOutside] = useState(false);
  const outsideButton = useRef<HTMLButtonElement>(null);
  const [job, setJob] = useState<Job | null>(null);
  const stop = useRef<AbortController | null>(null);
  // iesirea din pagina sau alt calcul opreste generarea: fisierul ar fi al altui rezultat
  useEffect(() => () => stop.current?.abort(), [index]);
  // regulile s-au schimbat sau proiectul are un conflict cat se scria arhiva: nu se mai descarca
  useEffect(() => {
    if (!current) stop.current?.abort();
  }, [current]);

  const cnc = CNC_FORMATS.find((f) => f.id === choices.cnc) ?? CNC_FORMATS[0];
  const machine = useMemo(() => machineChoices(choices), [choices]);
  const chooseMachine = machineMissing(cnc.id, machine);
  const cut = chosenCut(index, choices);
  const size: SizeBasis = cut.sizes.find((s) => s === choices.size) ?? cut.size;
  // foaia firmei, cu codurile placilor corectate pe pagina; la celelalte formate nu exista
  const codes = useMemo(() => boardCodes(choices), [choices]);
  const sheet = useMemo(() => (production.isSheet14(cut.id) ? sheetList(index, codes) : null), [index, codes, cut.id]);
  const plan = useMemo(() => programPlan(index, cnc.id), [index, cnc.id]);
  /* oprite doar pentru ca formatul nu scrie fata de jos: motivul e acelasi la toate, deci se spune o data, cu raspunsul care il rezolva */
  const turned = plan.left.filter((l) => !l.issues.length && !l.problems.length && l.stops.length > 0 && l.stops.every((s) => s.code === 'BELOW_FORMAT'));
  const others = plan.left.filter((l) => !turned.includes(l));
  /* piesele care primesc program cu gauri date de dedesubt: masina care nu le poate da trebuie sa o afle inainte de descarcare */
  const under = useMemo(() => {
    if (cnc.id !== 'MPR' || !index.dto.rules.files.onePass) return 0;
    const without = new Set(plan.left.map((l) => l.part.id));
    return pieceCount(index.dto.model.parts.filter((p) => !without.has(p.id) && index.programsOf(p.id).some((g) => g.drills.some((h) => h.below))));
  }, [index, cnc.id, plan]);
  /* raspunsul care schimba fisierele: o versiune are regulile ei, deci intra abia intr-una noua */
  const toQuestion = (id: string) =>
    canEditRules && (
      <>
        {index.dto.rulesSource === 'VERSION' && <>{t('cnc.dialectFrozen')} </>}
        <Link href={questionHref(id)} className="adm-pr-ff-link">
          {t('cnc.dialectLink')}
        </Link>
      </>
    );
  // masina din regulile firmei; null = firma nu are regulile ei, iar fisierele sunt cele obisnuite
  const ownMachine = index.dto.rules.machine ?? null;
  const named = plan.ready.find((r) => r.part.program)?.part;
  const cutter = typeof choices.cutter === 'number' && choices.cutter >= CUTTER_LIMITS.min && choices.cutter <= CUTTER_LIMITS.max ? choices.cutter : DEFAULT_CUTTER_MM;
  const colors = useMemo(() => Object.fromEntries(Object.entries(visuals).flatMap(([id, v]) => (v?.color ? [[id, v.color] as const] : []))), [visuals]);
  const solid = useMemo(() => solidCabinets(index), [index]);
  const isSolid = (id: string) => solid.some((c) => c.id === id);
  const what = stepWhat !== null && (stepWhat === STEP_PROJECT || stepWhat === STEP_ZIP || isSolid(stepWhat)) ? stepWhat : isSolid(cabinetId) ? cabinetId : STEP_PROJECT;
  // planul pentru fierastrau e fisier de masina: cu o piesa cu eroare in el, nu se face
  // bucati, nu coduri: ca „256 de piese” din capul paginii
  const blockedPieces = useMemo(() => pieceCount(index.dto.model.parts.filter((p) => index.blockers(p.id).length > 0)), [index]);
  // piesele care se taie la alta cota decat cea din lista (fundul de sertar, polita din spatele usilor glisante)
  const otherSizes = useMemo(() => {
    const own = [...index.otherSizes.keys()].map((id) => ({ n: index.parts.get(id)?.quantity ?? 0, stopped: index.blockers(id).length > 0 }));
    // placile pentru freza CNC nu au piesele cu erori: ele se numara doar la lista
    return { list: own.reduce((s, p) => s + p.n, 0), router: own.reduce((s, p) => s + (p.stopped ? 0 : p.n), 0) };
  }, [index]);
  // cine sunt: intai cele oprite, apoi cele cu alta cota
  const marked = useMemo(() => index.dto.model.parts.filter((p) => index.cutMark(p.id)).sort((a, b) => Number(index.cutMark(b.id) === 'ERROR') - Number(index.cutMark(a.id) === 'ERROR')), [index]);
  const toChecks = (text: ReactNode) => (
    <button type="button" onClick={onOpenChecks} className="adm-pr-ff-link">
      {text}
    </button>
  );
  const otherSizesNote = (n: number, testId: string, text: 'otherSizes' | 'router.otherSizes' = 'otherSizes') => n > 0 && <Warn testId={testId}>{t.rich(text, { n, link: toChecks })}</Warn>;
  const cutBlocked = sheet && !sheet.rows.length ? t('cut.noRows') : !cut.needsPlan ? null : !hasCutPlan(index) ? t('cut.needsPlan') : blockedPieces ? t('cut.planBlocked', { n: blockedPieces }) : null;
  const pack: PackChoice = useMemo(() => ({ parts: packParts(choices), cut: cut.id, size, cnc: cnc.id, machine, colors, codes }), [choices, cut, size, cnc, machine, colors, codes]);

  // cererea gata scrisa pentru „3D Builds”: doar numarul si cotele corpurilor, fara nume (corpul sau camera pot avea numele clientului)
  const copyRequest = async () => {
    const chosen = what === STEP_PROJECT || what === STEP_ZIP ? solid : solid.filter((c) => c.id === what);
    const listed = chosen.slice(0, ASK_CABINETS).map((c) => t('step.askSize', { no: c.no, w: Math.round(c.W), h: Math.round(c.H), d: Math.round(c.D) }));
    const list = [...listed, ...(chosen.length > listed.length ? [t('step.askMore', { n: chosen.length - listed.length })] : [])].join(', ');
    // arhiva are cate un fisier de corp, nu un singur model
    if (await copyText(t(what === STEP_ZIP ? 'step.askZip' : 'step.ask', { n: chosen.length, list }))) toast.success(t('step.asked'));
    else toast.error(t('step.askFailed'));
  };

  const run: FileJobs['run'] = (kind, make) => {
    if (job || !current) return;
    const control = new AbortController();
    stop.current = control;
    setJob({ kind, done: 0, total: 0 });
    void (async () => {
      try {
        const file = await make({ signal: control.signal, onProgress: (done, total) => setJob({ kind, done, total }) });
        if (control.signal.aborted) throw new DOMException('Aborted', 'AbortError');
        saveBlob(file.blob, file.name);
        toast.success(t('saved', { name: file.name }));
      } catch (e) {
        if (isStopped(e)) toast.info(t('stopped'));
        else if (isSizeError(e)) toast.error(t('failed', { reason: t('failedSize') }));
        else {
          // o greseala a aplicatiei, nu a piesei: nu se da vina pe cotele omului
          reportClientError(e instanceof Error ? e : new Error(String(e)), 'locale');
          toast.error(t('failed', { reason: t('failedGeneric') }));
        }
      } finally {
        if (stop.current === control) stop.current = null;
        setJob(null);
      }
    })();
  };
  const busy = job !== null;
  const jobs: FileJobs = {
    busy,
    run,
    progress: (kind) =>
      job?.kind === kind && (
        <div className="adm-pr-ff-progress" role="status" data-testid={`files-progress-${kind}`}>
          <span aria-hidden>
            <span style={{ width: `${job.total ? Math.round((job.done / job.total) * 100) : 5}%` }} />
          </span>
          <span>{job.total > 1 ? t('progress', { done: job.done, total: job.total }) : t('preparing')}</span>
          <Btn onClick={() => stop.current?.abort()} data-testid={`files-stop-${kind}`}>
            {t('stop')}
          </Btn>
        </div>
      ),
  };
  const downloadCut = () => run('cut', () => cutListFile(index, cut.id, size, codes));
  const chooseCut = { format: cut, size, onFormat: (v: string) => choose(cutChoice(index, v)), onSize: (v: SizeBasis) => choose({ size: v }) };
  const ready: FileState = { tone: 'green', text: t('ready') };
  // randul strans nu spune „gata” cand fisierul are piese cu erori sau cu alta cota
  const toCheck = (n: number): FileState => (n ? { tone: 'orange', text: t('toCheck', { n }) } : ready);
  const missing = (n: number, check = 0): FileState => (n ? { tone: 'orange', text: t('missing', { n }) } : toCheck(check));
  const openPart = (cabinet: string, part?: string) => onShow(cabinet, part);
  // aceeasi linie pe fila si pe pagina de trimis: calculul vechi, hotararile ramase sau ciorna
  const notice = why ? (
    <p className="adm-pr-st-strip" role="status" data-testid="files-stale">
      <TriangleAlert size={18} aria-hidden />
      <span>{why}</span>
    </p>
  ) : (
    <StationNotice index={index} freeze={freeze} onOpenTab={(tab) => tab === 'checks' && onOpenChecks()} />
  );
  const main = current && pending(index) === null;

  // radacina ramane aceeasi: pe ea se masoara latimea
  return (
    <div ref={root} className="adm-pr-ff-root" data-testid="production-files">
      {outside ? (
        <OutsideCutting
          index={index}
          notice={notice}
          current={current}
          main={main}
          sheet={sheet}
          cutBlocked={cutBlocked}
          jobs={jobs}
          projectId={projectId}
          source={source}
          {...chooseCut}
          onDownload={downloadCut}
          onOpenPart={openPart}
          onBack={() => {
            setOutside(false);
            // butonul apare abia dupa ce pagina se schimba la loc
            window.setTimeout(() => outsideButton.current?.focus(), 0);
          }}
        />
      ) : (
        page()
      )}
    </div>
  );

  function page() {
    return (
      <div className="adm-pr-st">
        <div className="adm-pr-st-inner adm-pr-ff">
          {notice}
          {locale !== 'ro' && (
            <p className="adm-pr-st-quiet" data-testid="files-language">
              {t('language')}
            </p>
          )}
          <div className="adm-pr-ff-two">
            <PackCard
              index={index}
              choice={pack}
              visuals={visuals}
              current={current}
              main={main}
              blocked={blockedPieces}
              jobs={jobs}
              onParts={(parts) => choose({ packWithout: PACK_PARTS.filter((p) => !parts.includes(p)) })}
              onDownload={() => run('pack', (r) => packageBundle(index, pack, { ...r, date: new Date() }))}
            />
            <div className="adm-pr-ff-groups">
              {/* a) lista de debitare */}
              <FileGroup id="cut" title={t('cut.title')} hint={t('cut.hint')} Icon={LayoutPanelLeft} state={cutBlocked ? { tone: 'orange', text: hasCutPlan(index) ? t('blocked') : t('wait') } : toCheck(pieceCount(marked) + (sheet ? unknownBoards(sheet) : 0))} folding={folding}>
                <div className="adm-pr-ff-form">
                  <CutChoice index={index} {...chooseCut} testId="files-cut" />
                </div>
                {sheet && <BoardCodeFields sheet={sheet} codes={codes} onCodes={(own) => choose({ boardCodes: own })} />}
                {cutBlocked && <Warn testId="files-cut-blocked">{cutBlocked}</Warn>}
                {/* din foaia firmei lipsesc piesele cu erori si cele cu alta cota: le spune SheetNotes */}
                {!cut.needsPlan && !sheet && blockedPieces > 0 && (
                  <Warn testId="files-cut-errors" bad>
                    {t.rich('cut.withErrors', { n: blockedPieces, link: toChecks })}
                  </Warn>
                )}
                {!cutBlocked && !sheet && otherSizesNote(otherSizes.list, 'files-cut-other-sizes')}
                {!cutBlocked && !sheet && marked.length > 0 && (
                  <div className="adm-pr-ff-codes">
                    <CodeChips index={index} parts={marked.slice(0, CODES_SHOWN)} onOpenPart={openPart} />
                    {marked.length > CODES_SHOWN && <span>{t('moreLeft', { n: marked.length - CODES_SHOWN })}</span>}
                  </div>
                )}
                {sheet && <SheetNotes index={index} sheet={sheet} onOpenPart={openPart} />}
                {!cutBlocked && <BandFirst index={index} format={cut.id} sheet={sheet} />}
                {!cutBlocked && <Provisional index={index} format={cut.id} />}
                <Actions>
                  {jobs.progress('cut') || (
                    <Btn disabled={!current || busy || !!cutBlocked} onClick={downloadCut} data-testid="files-cut-download">
                      <Download size={17} aria-hidden />
                      {t('cut.action')}
                    </Btn>
                  )}
                </Actions>
                <Fold title={t('about')}>
                  {cut.experimental && <p>{t('experimentalNote')}</p>}
                  <p>{note('cutNotes', cut.id, cut.notes)}</p>
                </Fold>
                <div className="adm-pr-ff-outside">
                  <Truck size={20} aria-hidden />
                  <p>
                    <b>{t('outside.open')}</b>
                    {t('outside.openHint')}
                  </p>
                  <Btn ref={outsideButton} onClick={() => setOutside(true)} data-testid="files-outside">
                    {t('outside.openAction')}
                  </Btn>
                </div>
              </FileGroup>

              {/* b) programele de gaurire */}
              <FileGroup id="cnc" title={t('cnc.title')} hint={t('cnc.hint')} Icon={Drill} state={!plan.programs && !plan.left.length ? { tone: 'silver', text: t('nothing') } : chooseMachine ? { tone: 'orange', text: t('chooseFirst') } : missing(pieceCount(plan.left.map((l) => l.part)))} folding={folding}>
                <div className="adm-pr-ff-form">
                  <Labelled label={t('format')}>
                    <Choose value={cnc.id} onChange={(v) => choose({ cnc: v })} label={t('format')} testId="files-cnc-format">
                      {CNC_FORMATS.map((f) => (
                        <option key={f.id} value={f.id}>
                          {label('cncLabels', f.id, f.label)}
                        </option>
                      ))}
                    </Choose>
                  </Labelled>
                  {/* SCM: alegerea ramane goala pana o face omul, dupa manualul masinii */}
                  {cnc.id === 'XXL' && (
                    <>
                      <Labelled label={t('cnc.origin')}>
                        <Choose value={machine.xxlOrigin ?? ''} onChange={(v) => choose({ xxlOrigin: v || undefined })} label={t('cnc.origin')} testId="files-xxl-origin">
                          <option value="">{t('cnc.choose')}</option>
                          <option value="FRONT">{t('cnc.originFRONT')}</option>
                          <option value="REAR">{t('cnc.originREAR')}</option>
                        </Choose>
                      </Labelled>
                      <Labelled label={t('cnc.depth')}>
                        <Choose value={machine.xxlDepth ?? ''} onChange={(v) => choose({ xxlDepth: v || undefined })} label={t('cnc.depth')} testId="files-xxl-depth">
                          <option value="">{t('cnc.choose')}</option>
                          <option value="POSITIVE">{t('cnc.depthPOSITIVE')}</option>
                          <option value="NEGATIVE">{t('cnc.depthNEGATIVE')}</option>
                        </Choose>
                      </Labelled>
                    </>
                  )}
                  {/* cu regulile firmei, cat trece gaura de placa se schimba doar acolo: altfel pagina si regula ar spune doua cote */}
                  {takesThroughExtra(cnc.id) && !ownMachine && (
                    <Labelled label={t('cnc.through')} narrow>
                      <NumField value={machine.throughExtra ?? 0} onCommit={(v) => choose({ throughExtra: v })} min={THROUGH_LIMITS.min} max={THROUGH_LIMITS.max} step={0.5} ariaLabel={t('cnc.through')} testId="files-cnc-through" wrapperClassName="adm-pr-ff-num" />
                    </Labelled>
                  )}
                </div>
                <p data-testid="files-cnc-ready">{plan.programs ? t('cnc.ready', { programs: plan.programs, pieces: plan.pieces }) : t(handDrilled(plan) ? 'cnc.stopped' : 'cnc.none')}</p>
                {named && (
                  <p className="adm-pr-ff-note" data-testid="files-cnc-names">
                    {t('cnc.names', { program: named.program ?? '', part: [x.partName(named), x.partSide(named)].filter(Boolean).join(', '), cabinet: String(partNumbers(named).cabinet), piece: String(partNumbers(named).piece) })}
                  </p>
                )}
                {ownMachine && takesThroughExtra(cnc.id) && (
                  <p className="adm-pr-ff-note" data-testid="files-cnc-through-rule">
                    {t('cnc.throughRule', { mm: ownMachine.throughMm })}
                  </p>
                )}
                {ownMachine && cnc.id === 'MPR' && (
                  <Warn testId="files-cnc-dialect">
                    {ownMachine.dialect === 'WEEKE' ? t('cnc.dialectWEEKE') : t('cnc.dialectSTANDARD', { mm: ownMachine.throughMm })} {toQuestion('machine.dialect')}
                  </Warn>
                )}
                {under > 0 && (
                  <Warn testId="files-cnc-under">
                    {t('cnc.under', { n: under })} {toQuestion('machine.passes')}
                  </Warn>
                )}
                {!!notes?.cnc && <Warn testId="files-cnc-warnings">{t('cnc.warnings', { n: notes.cnc })}</Warn>}
                {plan.left.length > 0 && (
                  <div className="adm-pr-ff-left" data-testid="files-cnc-left">
                    <p>
                      <b>{t('cnc.left', { n: pieceCount(plan.left.map((l) => l.part)) })}</b> <span>{[plan.left.some((l) => !l.stops.length) ? t('cnc.leftHint') : '', handDrilled({ left: others }) ? t('cnc.leftMachine') : ''].filter(Boolean).join(' ')}</span>
                    </p>
                    {turned.length > 0 && (
                      <Warn testId="files-cnc-below">
                        {t('cnc.below', { n: pieceCount(turned.map((l) => l.part)) })} {toQuestion('machine.passes')}
                      </Warn>
                    )}
                    <ul>
                      {(allLeft ? others : others.slice(0, LEFT_SHOWN)).map((l) => (
                        <li key={l.part.id}>
                          <span>
                            <button type="button" className="adm-pr-ff-link" onClick={() => onShow(l.part.cabinetId, l.part.id)}>
                              {l.part.id}
                            </button>
                            {l.part.quantity > 1 && ` × ${l.part.quantity}`}
                          </span>
                          <span>{[...l.issues.map((i) => x.issue(i, index)), ...l.stops.map((s) => x.issue({ ...s, severity: 'WARN' }, index)), ...l.problems].join(' ')}</span>
                        </li>
                      ))}
                    </ul>
                    {others.length > LEFT_SHOWN && (
                      <button type="button" onClick={() => setAllLeft((v) => !v)} aria-expanded={allLeft} className="adm-pr-ff-link">
                        {allLeft ? t('lessLeft') : t('moreLeft', { n: others.length - LEFT_SHOWN })}
                      </button>
                    )}
                  </div>
                )}
                {chooseMachine && <Warn testId="files-cnc-choose">{t('cnc.chooseMachine')}</Warn>}
                <Actions>
                  {jobs.progress('cnc') || (
                    <Btn
                      disabled={!current || busy || !plan.programs || chooseMachine}
                      onClick={() =>
                        run('cnc', async (r) => {
                          const made = await programBundle(index, cnc.id, { ...r, date: new Date(), machine });
                          setSaid((s) => ({ ...(s?.index === index ? s : {}), index, cnc: made.warnings }));
                          return made;
                        })
                      }
                      data-testid="files-cnc-download"
                    >
                      <Download size={17} aria-hidden />
                      {t('cnc.action')}
                    </Btn>
                  )}
                </Actions>
                <Fold title={t('first')}>
                  {ownMachine && <p>{t('cnc.scrap')}</p>}
                  <p>
                    {t('cnc.machine', { machine: label('cncMachines', cnc.id, cnc.machine) })}. {t('experimentalNote')}
                  </p>
                  <p>{note('cncNotes', cnc.id, cnc.notes)}</p>
                </Fold>
              </FileGroup>

              {/* c) placa intreaga pentru router */}
              <FileGroup id="router" title={t('router.title')} hint={t('router.hint')} Icon={Grid2x2} state={!hasCutPlan(index) ? { tone: 'silver', text: t('none') } : index.dto.construction ? missing(blockedPieces + otherSizes.router) : missing(blockedPieces, otherSizes.router)} folding={folding}>
                <div className="adm-pr-ff-form">
                  <Labelled label={t('router.cutter')} narrow>
                    <NumField value={cutter} onCommit={(v) => choose({ cutter: v })} min={CUTTER_LIMITS.min} max={CUTTER_LIMITS.max} step={0.5} ariaLabel={t('router.cutter')} testId="files-router-cutter" wrapperClassName="adm-pr-ff-num" />
                  </Labelled>
                </div>
                {blockedPieces > 0 && (
                  <p className="adm-pr-ff-bad" data-testid="files-router-left">
                    {t('router.left', { n: blockedPieces })}
                  </p>
                )}
                {/* observatiile vin din motor, in romana; in engleza se spune unde se citesc */}
                {!!notes?.router?.length && locale !== 'ro' && <Warn testId="files-router-warnings">{t('cnc.warnings', { n: notes.router.length })}</Warn>}
                {!!notes?.router?.length && locale === 'ro' && (
                  <ul className="adm-pr-ff-notes" data-testid="files-router-warnings">
                    {notes.router.map((w, i) => (
                      <li key={i}>{w}</li>
                    ))}
                  </ul>
                )}
                {/* la firma cu regulile ei, piesele acestea nu sunt in desene */}
                {hasCutPlan(index) && otherSizesNote(otherSizes.router, 'files-router-other-sizes', index.dto.construction ? 'router.otherSizes' : 'otherSizes')}
                <Actions>
                  {jobs.progress('router') || (
                    <Btn
                      disabled={!current || busy || !hasCutPlan(index)}
                      onClick={() =>
                        run('router', async (r) => {
                          const made = await routerBundle(index, cutter, { ...r, date: new Date() });
                          setSaid((s) => ({ ...(s?.index === index ? s : {}), index, router: made.warnings }));
                          return made;
                        })
                      }
                      data-testid="files-router-download"
                    >
                      <Download size={17} aria-hidden />
                      {t('router.action')}
                    </Btn>
                  )}
                </Actions>
                <Fold title={t('first')}>
                  <p>{t('experimentalNote')}</p>
                  <p>{t('router.note')}</p>
                </Fold>
              </FileGroup>

              {/* d) modelul 3D */}
              <FileGroup id="step" title={t('step.title')} hint={t('step.hint')} Icon={Box} state={solid.length ? ready : { tone: 'silver', text: t('none') }} folding={folding} wide>
                <div className="adm-pr-ff-form">
                  <Labelled label={t('step.what')}>
                    <Choose value={what} onChange={setStepWhat} label={t('step.what')} testId="files-step-what">
                      <option value={STEP_PROJECT}>{t('step.project')}</option>
                      <option value={STEP_ZIP}>{t('step.projectZip')}</option>
                      {solid.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.no} {x.cabinetName(c)}
                        </option>
                      ))}
                    </Choose>
                  </Labelled>
                </div>
                {!solid.length && <Warn>{t('step.none')}</Warn>}
                <Actions>
                  {jobs.progress('step') || (
                    <Btn
                      disabled={!current || busy || !solid.length}
                      onClick={() => run('step', (r) => (what === STEP_PROJECT ? stepProjectFile(index, colors, r) : what === STEP_ZIP ? stepCabinetsZip(index, colors, { ...r, date: new Date() }) : stepCabinetFile(index, what, colors)))}
                      data-testid="files-step-download"
                    >
                      <FileDown size={17} aria-hidden />
                      {t('step.action')}
                    </Btn>
                  )}
                </Actions>
                <div className="adm-pr-ff-claude">
                  <h4>{t('step.claudeTitle')}</h4>
                  <ol>
                    <li>{t('step.claude1')}</li>
                    <li>
                      {t.rich('step.claude2', {
                        link: () => (
                          <a href="https://claude.ai" target="_blank" rel="noopener noreferrer" className="adm-pr-ff-link">
                            claude.ai
                          </a>
                        ),
                      })}
                    </li>
                    <li>{t('step.claude3')}</li>
                  </ol>
                  {!!solid.length && (
                    <Btn onClick={() => void copyRequest()} data-testid="files-step-ask">
                      <Copy size={17} aria-hidden />
                      {t('step.askAction')}
                    </Btn>
                  )}
                  <p className="adm-pr-ff-note">{t('step.claudeNote')}</p>
                </div>
              </FileGroup>

              <PrintGroup index={index} projectId={projectId} source={source} onSource={onSource} freeze={freeze} blocked={blockedPieces} state={toCheck(pieceCount(marked))} folding={folding} />
            </div>
          </div>
        </div>
      </div>
    );
  }
}

const Actions = ({ children }: { children: ReactNode }) => <div className="adm-pr-ff-actions">{children}</div>;
