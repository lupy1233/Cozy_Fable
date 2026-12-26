'use client';

import type { SceneVisuals } from '@marketplace/pricing';
import type { QuotingDocumentKind } from '@marketplace/shared';
import { Copy, Download, FileDown, Printer, Snowflake, TriangleAlert } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { toast } from '@/components/ui/toaster';
import { openPendingTab, useFreezeVersion, useGenerateDocument, useProjectVersions } from '@/hooks/use-quoting-documents';
import type { ProductionSource } from '@/hooks/use-quoting-production';
import { copyText } from '@/lib/clipboard';
import { saveBlob } from '@/lib/download';
import { reportClientError } from '@/lib/monitoring';
import {
  CNC_FORMATS,
  CUTTER_LIMITS,
  CUT_FORMATS,
  DEFAULT_CUTTER_MM,
  THROUGH_LIMITS,
  cutListFile,
  hasCutPlan,
  isSizeError,
  isStopped,
  machineChoices,
  machineMissing,
  programBundle,
  programPlan,
  readFileChoices,
  routerBundle,
  saveFileChoices,
  solidCabinets,
  stepCabinetFile,
  stepCabinetsZip,
  stepProjectFile,
  takesThroughExtra,
  type FileChoices,
  type FileRun,
  type MadeFile,
  type SizeBasis,
} from '@/lib/quoting/production-files';
import { pieceCount, type ProductionIndex } from '@/lib/quoting/production-model';
import { cn } from '@/lib/utils';
import { useQuotingErrorText } from '../error-text';
import { NumField, SelectField } from '../fields';
import { FrozenRules, Segmented, useProductionText } from './bits';

// docs/23 — fila „Fișiere”: programele de gaurire (ZIP), lista de debitare, modelul 3D si foile de tiparit. Fisierele se fac
// aici, in browser, doar din calculul de acum; nimic nu pleaca singur nicaieri. PDF-urile vin din fluxul de documente, dintr-o
// versiune inghetata. O piesa cu eroare nu primeste fisier pentru masina: apare in lista celor ramase, cu motivul.

type JobKind = 'cnc' | 'cut' | 'router' | 'step';
interface Job { kind: JobKind; done: number; total: number }
const STEP_PROJECT = 'project';
const STEP_ZIP = 'zip';
// atatea piese lasate pe dinafara se vad din prima
const LEFT_SHOWN = 8;
// atatea corpuri se scriu in cererea pentru „3D Builds”
const ASK_CABINETS = 12;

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
}

export function FilesTab({ index, current, why, projectId, source, onSource, readOnly, draftSaved, visuals, cabinetId, onShow, onOpenChecks }: FilesTabProps) {
  const t = useTranslations('Quoting.production.files');
  const x = useProductionText();
  const locale = useLocale();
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
  const [job, setJob] = useState<Job | null>(null);
  const stop = useRef<AbortController | null>(null);
  // iesirea din pagina sau alt calcul opreste generarea: fisierul ar fi al altui rezultat
  useEffect(() => () => stop.current?.abort(), [index]);
  // regulile s-au schimbat sau proiectul are un conflict cat se scria arhiva: nu se mai descarca
  useEffect(() => {
    if (!current) stop.current?.abort();
  }, [current]);

  const cnc = CNC_FORMATS.find((f) => f.id === choices.cnc) ?? CNC_FORMATS[0];
  const machine = machineChoices(choices);
  const chooseMachine = machineMissing(cnc.id, machine);
  const cut = CUT_FORMATS.find((f) => f.id === choices.cut) ?? CUT_FORMATS[0];
  const size: SizeBasis = cut.sizes.find((s) => s === choices.size) ?? cut.size;
  const plan = useMemo(() => programPlan(index), [index]);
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
  const otherSizesNote = (n: number, testId: string) =>
    n > 0 && (
      <Warn testId={testId}>
        {t.rich('otherSizes', {
          n,
          link: (text) => (
            <button type="button" onClick={onOpenChecks} className="rounded text-walnut underline underline-offset-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-walnut">
              {text}
            </button>
          ),
        })}
      </Warn>
    );
  const cutBlocked = !cut.needsPlan ? null : !hasCutPlan(index) ? t('cut.needsPlan') : blockedPieces ? t('cut.planBlocked', { n: blockedPieces }) : null;

  // cererea gata scrisa pentru „3D Builds”: doar numarul si cotele corpurilor, fara nume (corpul sau camera pot avea numele clientului)
  const copyRequest = async () => {
    const chosen = what === STEP_PROJECT || what === STEP_ZIP ? solid : solid.filter((c) => c.id === what);
    const listed = chosen.slice(0, ASK_CABINETS).map((c) => t('step.askSize', { no: c.no, w: Math.round(c.W), h: Math.round(c.H), d: Math.round(c.D) }));
    const list = [...listed, ...(chosen.length > listed.length ? [t('step.askMore', { n: chosen.length - listed.length })] : [])].join(', ');
    // arhiva are cate un fisier de corp, nu un singur model
    if (await copyText(t(what === STEP_ZIP ? 'step.askZip' : 'step.ask', { n: chosen.length, list }))) toast.success(t('step.asked'));
    else toast.error(t('step.askFailed'));
  };

  const run = async (kind: JobKind, make: (r: FileRun) => MadeFile | Promise<MadeFile>) => {
    if (job || !current) return;
    const control = new AbortController();
    stop.current = control;
    setJob({ kind, done: 0, total: 0 });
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
  };
  const busy = job !== null;
  const progress = (kind: JobKind) =>
    job?.kind === kind && (
      <div className="flex min-w-0 flex-1 items-center gap-2" role="status" data-testid={`files-progress-${kind}`}>
        <span className="h-1.5 min-w-16 flex-1 overflow-hidden rounded-full bg-surface-3" aria-hidden>
          <span className="block h-full bg-walnut transition-[width]" style={{ width: `${job.total ? Math.round((job.done / job.total) * 100) : 5}%` }} />
        </span>
        <span className="whitespace-nowrap font-mono text-meta tabular-nums text-muted-foreground">{job.total > 1 ? t('progress', { done: job.done, total: job.total }) : t('preparing')}</span>
        <Button type="button" size="sm" variant="outline" className="h-7 px-2" onClick={() => stop.current?.abort()} data-testid={`files-stop-${kind}`}>
          {t('stop')}
        </Button>
      </div>
    );
  const note = (kind: 'cncNotes' | 'cutNotes', id: string, own: string) => (t.has(`${kind}.${id}`) ? t(`${kind}.${id}`) : own);
  const label = (kind: 'cncLabels' | 'cncMachines' | 'cutLabels', id: string, own: string) => (t.has(`${kind}.${id}`) ? t(`${kind}.${id}`) : own);

  return (
    <div className="h-full overflow-y-auto" data-testid="production-files">
      {why && (
        <p className="flex items-start gap-1.5 border-b border-amber/25 bg-amber-soft px-4 py-2 text-ui text-foreground" role="status" data-testid="files-stale">
          <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0 text-amber" aria-hidden />
          {why}
        </p>
      )}
      {locale !== 'ro' && <p className="border-b border-border px-4 py-1.5 text-meta text-muted-foreground lg:px-6" data-testid="files-language">{t('language')}</p>}
      <div className="grid gap-px bg-border lg:grid-cols-2">
        {/* a) programele de gaurire */}
        <Group title={t('cnc.title')} hint={t('cnc.hint')} testId="files-cnc">
          <Labelled label={t('format')}>
            <SelectField value={cnc.id} onChange={(v) => choose({ cnc: v })} ariaLabel={t('format')} testId="files-cnc-format">
              {CNC_FORMATS.map((f) => (
                <option key={f.id} value={f.id}>
                  {label('cncLabels', f.id, f.label)}
                </option>
              ))}
            </SelectField>
          </Labelled>
          {/* SCM: alegerea ramane goala pana o face omul, dupa manualul masinii */}
          {cnc.id === 'XXL' && (
            <div className="grid max-w-md gap-2 sm:grid-cols-2">
              <Labelled label={t('cnc.origin')}>
                <SelectField value={machine.xxlOrigin ?? ''} onChange={(v) => choose({ xxlOrigin: v || undefined })} ariaLabel={t('cnc.origin')} testId="files-xxl-origin">
                  <option value="">{t('cnc.choose')}</option>
                  <option value="FRONT">{t('cnc.originFRONT')}</option>
                  <option value="REAR">{t('cnc.originREAR')}</option>
                </SelectField>
              </Labelled>
              <Labelled label={t('cnc.depth')}>
                <SelectField value={machine.xxlDepth ?? ''} onChange={(v) => choose({ xxlDepth: v || undefined })} ariaLabel={t('cnc.depth')} testId="files-xxl-depth">
                  <option value="">{t('cnc.choose')}</option>
                  <option value="POSITIVE">{t('cnc.depthPOSITIVE')}</option>
                  <option value="NEGATIVE">{t('cnc.depthNEGATIVE')}</option>
                </SelectField>
              </Labelled>
            </div>
          )}
          {takesThroughExtra(cnc.id) && (
            <Labelled label={t('cnc.through')}>
              <NumField value={machine.throughExtra ?? 0} onCommit={(v) => choose({ throughExtra: v })} min={THROUGH_LIMITS.min} max={THROUGH_LIMITS.max} step={0.5} ariaLabel={t('cnc.through')} testId="files-cnc-through" wrapperClassName="w-28" />
            </Labelled>
          )}
          <Note>
            {t('cnc.machine', { machine: label('cncMachines', cnc.id, cnc.machine) })}. {t('experimentalNote')} {note('cncNotes', cnc.id, cnc.notes)}
          </Note>
          <p className="text-ui" data-testid="files-cnc-ready">{plan.programs ? t('cnc.ready', { programs: plan.programs, pieces: plan.pieces }) : t('cnc.none')}</p>
          {!!notes?.cnc && <Warn testId="files-cnc-warnings">{t('cnc.warnings', { n: notes.cnc })}</Warn>}
          {plan.left.length > 0 && (
            <div className="text-ui" data-testid="files-cnc-left">
              <p className="font-medium text-crimson">{t('cnc.left', { n: pieceCount(plan.left.map((l) => l.part)) })}</p>
              <p className="text-meta text-muted-foreground">{t('cnc.leftHint')}</p>
              <ul className="mt-1 flex flex-col gap-0.5 text-meta">
                {(allLeft ? plan.left : plan.left.slice(0, LEFT_SHOWN)).map((l) => (
                  <li key={l.part.id} className="flex gap-2">
                    <span className="shrink-0 font-mono">
                      <button type="button" className="rounded font-semibold text-walnut underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-walnut" onClick={() => onShow(l.part.cabinetId, l.part.id)}>
                        {l.part.id}
                      </button>
                      {l.part.quantity > 1 && ` × ${l.part.quantity}`}
                    </span>
                    <span className="min-w-0">{[...l.issues.map((i) => x.issue(i, index)), ...l.problems].join(' ')}</span>
                  </li>
                ))}
              </ul>
              {plan.left.length > LEFT_SHOWN && (
                <button type="button" onClick={() => setAllLeft((v) => !v)} aria-expanded={allLeft} className="mt-1 text-meta text-walnut underline-offset-2 hover:underline">
                  {allLeft ? t('lessLeft') : t('moreLeft', { n: plan.left.length - LEFT_SHOWN })}
                </button>
              )}
            </div>
          )}
          {chooseMachine && <Warn testId="files-cnc-choose">{t('cnc.chooseMachine')}</Warn>}
          <Actions>
            {progress('cnc') || (
              <Button
                type="button"
                size="sm"
                disabled={!current || busy || !plan.programs || chooseMachine}
                onClick={() =>
                  void run('cnc', async (r) => {
                    const made = await programBundle(index, cnc.id, { ...r, date: new Date(), machine });
                    setSaid((s) => ({ ...(s?.index === index ? s : {}), index, cnc: made.warnings }));
                    return made;
                  })
                }
                data-testid="files-cnc-download"
              >
                <Download className="h-4 w-4" aria-hidden />
                {t('cnc.action')}
              </Button>
            )}
          </Actions>
        </Group>

        {/* b) lista de debitare */}
        <Group title={t('cut.title')} hint={t('cut.hint')} testId="files-cut">
          <Labelled label={t('format')}>
            <SelectField value={cut.id} onChange={(v) => choose({ cut: v })} ariaLabel={t('format')} testId="files-cut-format">
              {CUT_FORMATS.map((f) => (
                <option key={f.id} value={f.id}>
                  {label('cutLabels', f.id, f.label)}
                </option>
              ))}
            </SelectField>
          </Labelled>
          <div className="flex flex-wrap items-center gap-2 text-ui">
            <span className="text-meta text-muted-foreground">{t('cut.sizeLabel')}</span>
            {cut.sizes.length > 1 ? (
              <Segmented label={t('cut.sizeLabel')} value={size} options={cut.sizes.map((s) => ({ value: s, label: t(`cut.${s}`) }))} onChange={(v) => choose({ size: v })} testId="files-cut-size" stack />
            ) : (
              <span data-testid="files-cut-size">{t(`cut.${size}`)}</span>
            )}
          </div>
          <Note>
            {cut.experimental ? `${t('experimentalNote')} ` : ''}
            {note('cutNotes', cut.id, cut.notes)}
          </Note>
          {cutBlocked && <Warn testId="files-cut-blocked">{cutBlocked}</Warn>}
          {!cut.needsPlan && blockedPieces > 0 && <Warn testId="files-cut-errors">{t('cut.withErrors', { n: blockedPieces })}</Warn>}
          {!cutBlocked && otherSizesNote(otherSizes.list, 'files-cut-other-sizes')}
          <Actions>
            {progress('cut') || (
              <Button type="button" size="sm" disabled={!current || busy || !!cutBlocked} onClick={() => void run('cut', () => cutListFile(index, cut.id, size))} data-testid="files-cut-download">
                <Download className="h-4 w-4" aria-hidden />
                {t('cut.action')}
              </Button>
            )}
          </Actions>
        </Group>

        {/* c) placa intreaga pentru router */}
        <Group title={t('router.title')} hint={t('router.hint')} testId="files-router">
          <Labelled label={t('router.cutter')}>
            <NumField value={cutter} onCommit={(v) => choose({ cutter: v })} min={CUTTER_LIMITS.min} max={CUTTER_LIMITS.max} step={0.5} ariaLabel={t('router.cutter')} testId="files-router-cutter" wrapperClassName="w-28" />
          </Labelled>
          <Note>
            {t('experimentalNote')} {t('router.note')}
          </Note>
          {blockedPieces > 0 && <p className="text-ui text-crimson" data-testid="files-router-left">{t('router.left', { n: blockedPieces })}</p>}
          {/* observatiile vin din motor, in romana; in engleza se spune unde se citesc */}
          {!!notes?.router?.length && locale !== 'ro' && <Warn testId="files-router-warnings">{t('cnc.warnings', { n: notes.router.length })}</Warn>}
          {!!notes?.router?.length && locale === 'ro' && (
            <ul className="ml-4 list-disc text-meta leading-snug text-muted-foreground" data-testid="files-router-warnings">
              {notes.router.map((w, i) => (
                <li key={i}>{w}</li>
              ))}
            </ul>
          )}
          {hasCutPlan(index) && otherSizesNote(otherSizes.router, 'files-router-other-sizes')}
          <Actions>
            {progress('router') || (
              <Button
                type="button"
                size="sm"
                disabled={!current || busy || !hasCutPlan(index)}
                onClick={() =>
                  void run('router', async (r) => {
                    const made = await routerBundle(index, cutter, { ...r, date: new Date() });
                    setSaid((s) => ({ ...(s?.index === index ? s : {}), index, router: made.warnings }));
                    return made;
                  })
                }
                data-testid="files-router-download"
              >
                <Download className="h-4 w-4" aria-hidden />
                {t('router.action')}
              </Button>
            )}
          </Actions>
        </Group>

        {/* d) modelul 3D */}
        <Group title={t('step.title')} hint={t('step.hint')} testId="files-step">
          <Labelled label={t('step.what')}>
            <SelectField value={what} onChange={setStepWhat} ariaLabel={t('step.what')} testId="files-step-what">
              <option value={STEP_PROJECT}>{t('step.project')}</option>
              <option value={STEP_ZIP}>{t('step.projectZip')}</option>
              {solid.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.no} {x.cabinetName(c)}
                </option>
              ))}
            </SelectField>
          </Labelled>
          <div className="text-ui">
            <p className="font-medium">{t('step.claudeTitle')}</p>
            <ol className="ml-4 list-decimal text-meta leading-relaxed text-muted-foreground">
              <li>{t('step.claude1')}</li>
              <li>
                {t.rich('step.claude2', {
                  link: () => (
                    <a href="https://claude.ai" target="_blank" rel="noopener noreferrer" className="text-walnut underline underline-offset-2">
                      claude.ai
                    </a>
                  ),
                })}
              </li>
              <li>{t('step.claude3')}</li>
            </ol>
            <p className="mt-0.5 text-meta text-muted-foreground">{t('step.claudeNote')}</p>
          </div>
          {!solid.length && <Warn>{t('step.none')}</Warn>}
          <Actions>
            {progress('step') || (
              <Button
                type="button"
                size="sm"
                disabled={!current || busy || !solid.length}
                onClick={() =>
                  void run('step', (r) => (what === STEP_PROJECT ? stepProjectFile(index, colors, r) : what === STEP_ZIP ? stepCabinetsZip(index, colors, { ...r, date: new Date() }) : stepCabinetFile(index, what, colors)))
                }
                data-testid="files-step-download"
              >
                <FileDown className="h-4 w-4" aria-hidden />
                {t('step.action')}
              </Button>
            )}
            {!!solid.length && (
              <Button type="button" size="sm" variant="outline" onClick={() => void copyRequest()} data-testid="files-step-ask">
                <Copy className="h-4 w-4" aria-hidden />
                {t('step.askAction')}
              </Button>
            )}
          </Actions>
        </Group>

        <PrintGroup index={index} projectId={projectId} source={source} onSource={onSource} readOnly={readOnly} draftSaved={draftSaved} blocked={blockedPieces} />
      </div>
      <div className="border-t border-border" aria-hidden />
    </div>
  );
}

/* ------------------------------ foile de tiparit ------------------------------ */
const PRINT_KINDS = ['production_sheets_pdf', 'production_labels_pdf'] as const satisfies readonly QuotingDocumentKind[];

function PrintGroup({ index, projectId, source, onSource, readOnly, draftSaved, blocked }: { index: ProductionIndex; projectId: string; source: ProductionSource; onSource: (s: ProductionSource) => void; readOnly: boolean; draftSaved: boolean; blocked: number }) {
  const t = useTranslations('Quoting.production.files');
  const tDocs = useTranslations('Quoting.documents');
  const errText = useQuotingErrorText();
  const versions = useProjectVersions(projectId, true);
  const freeze = useFreezeVersion(projectId);
  const generate = useGenerateDocument(projectId);
  const latest = versions.data?.[0]?.versionNo ?? null;
  const fail = (e: unknown) => toast.error(tDocs('failed', { reason: errText(e) }));
  const make = (kind: (typeof PRINT_KINDS)[number]) => {
    if (source === 'draft') return;
    // fila se deschide din apasare; altfel browserul o blocheaza ca fereastra nedorita
    const tab = openPendingTab();
    generate.mutate(
      { versionNo: source, kind },
      {
        onSuccess: (d) => {
          tab.go(d.url);
          toast.success(t('print.made'));
        },
        onError: (e) => {
          tab.cancel();
          fail(e);
        },
      },
    );
  };
  const freezeBlocked = readOnly ? tDocs('freezeReadOnly') : !draftSaved ? tDocs('freezeUnsaved') : null;
  const making = generate.isPending ? generate.variables?.kind : null;
  return (
    <Group title={t('print.title')} hint={t('print.hint')} testId="files-print" wide>
      {source === 'draft' ? (
        <>
          <p className="text-ui" data-testid="files-print-draft">{t('print.draft')}</p>
          {freezeBlocked && <p className="text-meta text-muted-foreground">{freezeBlocked}</p>}
          <Actions>
            <Button
              type="button"
              size="sm"
              disabled={!!freezeBlocked || freeze.isPending}
              title={freezeBlocked ?? undefined}
              onClick={() =>
                freeze.mutate(undefined, {
                  onSuccess: (v) => {
                    onSource(v.versionNo);
                    toast.success(t('print.frozen', { n: v.versionNo }));
                  },
                  onError: fail,
                })
              }
              data-testid="files-print-freeze"
            >
              <Snowflake className="h-4 w-4" aria-hidden />
              {freeze.isPending ? t('print.freezing') : t('print.freeze')}
            </Button>
            {latest !== null && (
              <Button type="button" size="sm" variant="outline" onClick={() => onSource(latest)} data-testid="files-print-use-version">
                {t('print.useVersion', { n: latest })}
              </Button>
            )}
          </Actions>
        </>
      ) : (
        <>
          {blocked > 0 && <Warn testId="files-print-errors">{t('print.withErrors', { n: blocked })}</Warn>}
          <FrozenRules index={index} onDraft={() => onSource('draft')} />
          <Actions>
            <Button type="button" size="sm" disabled={generate.isPending} onClick={() => make('production_sheets_pdf')} data-testid="files-print-sheets">
              <Printer className="h-4 w-4" aria-hidden />
              {making === 'production_sheets_pdf' ? t('print.making') : t('print.sheets')}
            </Button>
            <Button type="button" size="sm" variant="outline" disabled={generate.isPending} onClick={() => make('production_labels_pdf')} data-testid="files-print-labels">
              <Printer className="h-4 w-4" aria-hidden />
              {making === 'production_labels_pdf' ? t('print.making') : t('print.labels')}
            </Button>
          </Actions>
        </>
      )}
    </Group>
  );
}

/* ------------------------------ bucatile grupurilor ------------------------------ */
function Group({ title, hint, testId, wide = false, children }: { title: string; hint: string; testId: string; wide?: boolean; children: ReactNode }) {
  return (
    <section className={cn('flex min-w-0 flex-col gap-2.5 bg-surface px-4 py-4 lg:px-6', wide && 'lg:col-span-2')} aria-label={title} data-testid={testId}>
      <div>
        <h2 className="text-sm font-semibold">{title}</h2>
        <p className="text-ui text-muted-foreground">{hint}</p>
      </div>
      {children}
    </section>
  );
}
function Labelled({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex max-w-md flex-col gap-0.5">
      <span className="text-meta text-muted-foreground" aria-hidden>{label}</span>
      {children}
    </div>
  );
}
// textul ramane negru (galbenul pe alb nu se citeste la soare), doar semnul e galben
function Warn({ children, testId }: { children: ReactNode; testId?: string }) {
  return (
    <p className="flex max-w-prose items-start gap-1.5 text-ui" data-testid={testId}>
      <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0 text-amber" aria-hidden />
      <span className="min-w-0">{children}</span>
    </p>
  );
}
function Note({ children }: { children: ReactNode }) {
  return <p className="max-w-prose text-meta leading-snug text-muted-foreground">{children}</p>;
}
// butonul sta jos: grupurile de pe acelasi rand il au la aceeasi inaltime
function Actions({ children }: { children: ReactNode }) {
  return <div className="mt-auto flex flex-wrap items-center gap-2 pt-1">{children}</div>;
}
