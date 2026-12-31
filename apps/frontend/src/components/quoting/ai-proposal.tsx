'use client';

import {
  AI_ZONE_KEYS,
  QUOTING_AI_MAX_IMAGES,
  QUOTING_AI_NOTE_MAX,
  QUOTING_SKETCH_MAX_BYTES,
  QUOTING_SKETCH_MIME_TYPES,
  type AiMaterialPickDto,
  type AiProposalCabinetDto,
  type AiZoneKey,
  type QuotingAiProposalDto,
  type QuotingAiUsageDto,
  type QuotingImportResultDto,
} from '@marketplace/shared';
import { ScanLine, Sparkles, Trash2 } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useEffect, useMemo, useState } from 'react';
import { Link } from '@/i18n/routing';
import { ApiError } from '@/lib/api';
import { cn } from '@/lib/utils';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Dropzone } from '@/components/ui/dropzone';
import { Textarea } from '@/components/ui/textarea';
import { toast } from '@/components/ui/toaster';
import { useMoney } from '@/hooks/use-money';
import { useAiUsage, useDeleteSketch, useImportAiProposal, useReadSketch, useRequestProposal, useSketches, useUploadSketch } from '@/hooks/use-quoting-ai';
import { useQuotingErrorText } from '@/app/[locale]/quoting/_components/error-text';
import { AiAllowanceNote, aiAllowance, useAiRefusal, type AiUse } from './ai-allowance';

// OR-5 (D-OR-8, D-OR-13, D-OR-31…33) — citirea cu AI a unei schite (in proiect) si propunerea din cererea preluata.
// Propunerea arata materialele pe zone (corp / fronturi jos / sus / coloane / blat), venite din mentiunile firmei acolo
// unde le-a scris, si corpurile bifabile, toate „de verificat”. „Adauga” scrie corpurile bifate in proiect (lot anulabil).

type Target = { projectId: string } | { claimSlotId: string };

/** mesajul de eroare al unei citiri: limita lunei cu cifra ei (si mesajele cumparate, cand firma le are), restul ca in unealta */
function useAiErrorText(use: AiUse = 'sketch', usage?: QuotingAiUsageDto) {
  const t = useTranslations('Quoting.ai');
  const errorText = useQuotingErrorText();
  const refusal = useAiRefusal(use);
  return (e: unknown) => {
    if (e instanceof ApiError && e.code === 'PLAN_LIMIT_REACHED') {
      const limit = (e.details as { limit?: number } | undefined)?.limit ?? usage?.limit;
      return refusal(e, usage) ?? (limit ? t('limitReached', { limit }) : t('notInPlan'));
    }
    if (e instanceof ApiError && e.code === 'AI_PROVIDER_UNAVAILABLE') {
      const reason = (e.details as { reason?: string } | undefined)?.reason ?? 'UNAVAILABLE';
      return t.has(`providerErrors.${reason}`) ? t(`providerErrors.${reason}`) : t('providerErrors.UNAVAILABLE');
    }
    return errorText(e);
  };
}

export function AiUsageLine({ usage, use, className }: { usage: QuotingAiUsageDto | undefined; use: AiUse; className?: string }) {
  const t = useTranslations('Quoting.ai');
  if (!usage) return null;
  const { state, note, left, also } = aiAllowance(usage);
  return (
    // propozitiile despre mesajele cumparate sunt mai lungi: au randul lor, ca butoanele sa ramana impreuna
    <div className={cn('text-sm text-muted-foreground', className, (note || also > 0) && 'basis-full')} data-testid="ai-usage">
      {note ? (
        <AiAllowanceNote usage={usage} use={use} />
      ) : (
        <p>
          {state === 'OFF' ? t('notConfigured') : state === 'NOT_IN_PLAN' ? t('notInPlan') : t('usage', { used: usage.used, limit: usage.limit, left })}
          {also > 0 && ` ${t('allowance.bought.also', { n: also })}`}
        </p>
      )}
    </div>
  );
}

const canRead = (u: QuotingAiUsageDto | undefined) => !!u && aiAllowance(u).ready;

/* ------------------------------------------------------------------ schita, in proiect ------------------------------------------------------------------ */

export function AiSketchButton({ projectId, readOnly, draftSaved, onImported }: { projectId: string; readOnly: boolean; draftSaved: boolean; onImported: () => Promise<boolean> }) {
  const t = useTranslations('Quoting.ai');
  const [open, setOpen] = useState(false);
  if (readOnly) return null;
  return (
    <>
      <Button type="button" size="sm" variant="outline" onClick={() => setOpen(true)} data-testid="ai-sketch-open" title={t('sketch.button')}>
        <ScanLine className="h-4 w-4" aria-hidden />
        <span className="hidden min-[1440px]:inline">{t('sketch.button')}</span>
      </Button>
      {open && <AiSketchDialog projectId={projectId} draftSaved={draftSaved} onImported={onImported} onClose={() => setOpen(false)} />}
    </>
  );
}

function AiSketchDialog({ projectId, draftSaved, onImported, onClose }: { projectId: string; draftSaved: boolean; onImported: () => Promise<boolean>; onClose: () => void }) {
  const t = useTranslations('Quoting.ai');
  const usage = useAiUsage(true);
  const sketches = useSketches(projectId, true);
  const upload = useUploadSketch(projectId);
  const remove = useDeleteSketch(projectId);
  const read = useReadSketch();
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const use = picked.size > 1 ? 'sketches' : 'sketch';
  const aiError = useAiErrorText(use, usage.data);
  const [note, setNote] = useState('');
  const [proposal, setProposal] = useState<QuotingAiProposalDto | null>(null);
  // „Inapoi” nu pierde propunerea platita: ramane, cu „Vezi propunerea” in pasul 1
  const [viewing, setViewing] = useState(false);
  // in timpul citirii dialogul nu se inchide (raspunsul s-ar pierde, iar citirea s-a numarat)
  const close = () => {
    if (!read.isPending) onClose();
  };
  const safe = (sketches.data?.items ?? []).filter((s) => s.status === 'SAFE');
  // schitele deja vazute (o schita debifata de om nu se rebifeaza la o recitire a listei)
  const [seen] = useState(() => new Set<string>());

  // schitele noi (SAFE) se bifeaza singure, pana la limita de imagini pe citire
  useEffect(() => {
    // calculul in afara actualizarii de stare: React o poate rula de doua ori (StrictMode), deci trebuie sa fie pura
    const fresh = safe.filter((s) => !seen.has(s.id)).map((s) => s.id);
    for (const s of safe) seen.add(s.id);
    setPicked((p) => {
      const next = new Set([...p].filter((id) => safe.some((s) => s.id === id)));
      for (const id of fresh) if (next.size < QUOTING_AI_MAX_IMAGES) next.add(id);
      return next;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sketches.data]);

  const onFiles = async (files: File[]) => {
    for (const f of files) {
      try {
        await upload.mutateAsync(f);
      } catch (e) {
        toast.error(aiError(e));
      }
    }
  };

  const run = async () => {
    try {
      setProposal(await read.mutateAsync({ projectId, attachmentIds: [...picked], note }));
      setViewing(true);
    } catch (e) {
      toast.error(aiError(e));
    }
  };

  return (
    <Dialog open onOpenChange={(o) => !o && close()}>
      <DialogContent className="flex max-h-[90vh] max-w-3xl flex-col" data-testid="ai-sketch-dialog">
        <DialogHeader>
          <DialogTitle>{t('sketch.title')}</DialogTitle>
          <DialogDescription>{proposal && viewing ? t('proposal.description') : t('sketch.description')}</DialogDescription>
        </DialogHeader>
        {proposal && viewing ? (
          <ProposalStep proposal={proposal} target={{ projectId }} draftSaved={draftSaved} onImported={onImported} onBack={() => setViewing(false)} onClose={onClose} />
        ) : (
          <>
            <div className="-mx-1 flex min-h-0 flex-col gap-3 overflow-y-auto px-1">
              <Dropzone
                label={t('sketch.drop')}
                hint={t('sketch.dropHint', { mb: Math.round(QUOTING_SKETCH_MAX_BYTES / 1024 / 1024) })}
                accept={QUOTING_SKETCH_MIME_TYPES.join(',')}
                validate={(f) => (!(QUOTING_SKETCH_MIME_TYPES as readonly string[]).includes(f.type) ? 'type' : f.size > QUOTING_SKETCH_MAX_BYTES ? 'size' : null)}
                onAccept={(f) => void onFiles(f)}
                onReject={(r) => toast.error(t(`sketch.rejected.${r[0].reason}`))}
              />
              {/* D-OR-37: schita nu poarta datele clientului pe platforma */}
              <p className="text-xs text-muted-foreground" data-testid="sketch-no-client-data">
                {t('sketch.noClientData')}
              </p>
              {upload.isPending && <p className="text-sm text-muted-foreground">{t('sketch.uploading')}</p>}
              {(sketches.data?.items.length ?? 0) > 0 && (
                <ul className="flex flex-col gap-1.5" aria-label={t('sketch.listLabel')}>
                  {sketches.data!.items.map((s) => {
                    const ok = s.status === 'SAFE';
                    const id = `sketch-${s.id}`;
                    return (
                      <li key={s.id} className="flex items-center gap-3 rounded-lg border border-border bg-surface px-3 py-2" data-testid="ai-sketch-item">
                        <input
                          id={id}
                          type="checkbox"
                          className="h-5 w-5 accent-walnut"
                          disabled={!ok || (!picked.has(s.id) && picked.size >= QUOTING_AI_MAX_IMAGES)}
                          checked={picked.has(s.id)}
                          onChange={() =>
                            setPicked((p) => {
                              const n = new Set(p);
                              if (n.has(s.id)) n.delete(s.id);
                              else n.add(s.id);
                              return n;
                            })
                          }
                        />
                        {/* adresa presemnata, de scurta durata: next/image nu o poate optimiza */}
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        {s.url && <img src={s.url} alt="" className="h-10 w-10 rounded object-cover" />}
                        <label htmlFor={id} className="min-w-0 flex-1 truncate text-sm">
                          {s.filename}
                        </label>
                        {!ok && <Badge tone={s.status === 'BLOCKED' ? 'crimson' : 'muted'}>{t(`sketch.status.${s.status === 'BLOCKED' ? 'BLOCKED' : 'PENDING'}`)}</Badge>}
                        <Button type="button" size="icon" variant="ghost" aria-label={t('sketch.delete')} onClick={() => remove.mutate(s.id, { onError: (e) => toast.error(aiError(e)) })} disabled={remove.isPending}>
                          <Trash2 className="h-4 w-4" />
                        </Button>
                      </li>
                    );
                  })}
                </ul>
              )}
              <NoteField note={note} onChange={setNote} />
            </div>
            <DialogFooter className="flex-wrap items-center">
              <AiUsageLine usage={usage.data} use={use} className="mr-auto" />
              <Button type="button" variant="outline" onClick={close} disabled={read.isPending}>
                {t('cancel')}
              </Button>
              {proposal && (
                <Button type="button" variant="outline" onClick={() => setViewing(true)} disabled={read.isPending} data-testid="ai-show-proposal">
                  {t('proposal.show')}
                </Button>
              )}
              <Button type="button" variant="walnut" disabled={picked.size === 0 || read.isPending || !canRead(usage.data)} onClick={() => void run()} data-testid="ai-read">
                <Sparkles className="h-4 w-4" aria-hidden />
                {read.isPending ? t('reading') : t('sketch.read', { count: picked.size })}
              </Button>
            </DialogFooter>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}

function NoteField({ note, onChange, request = false }: { note: string; onChange: (v: string) => void; request?: boolean }) {
  const t = useTranslations('Quoting.ai');
  return (
    <div className="flex flex-col gap-1">
      <label htmlFor="ai-note" className="text-sm font-medium">
        {t('note.label')}
      </label>
      <Textarea id="ai-note" rows={3} maxLength={QUOTING_AI_NOTE_MAX} value={note} placeholder={t('note.placeholder')} onChange={(e) => onChange(e.target.value)} data-testid="ai-note" />
      <p className="text-xs text-muted-foreground">{t(request ? 'note.hintRequest' : 'note.hint')}</p>
    </div>
  );
}

/* ------------------------------------------------------------------ propunerea din cerere ------------------------------------------------------------------ */

export function AiRequestButton({ claimSlotId, rooms, disabled }: { claimSlotId: string; rooms: { id: string; roomType: string; has3d: boolean }[]; disabled?: boolean }) {
  const t = useTranslations('Quoting.ai');
  const [open, setOpen] = useState(false);
  if (!rooms.length) return null;
  return (
    <>
      <Button type="button" variant="outline" size="sm" disabled={disabled} onClick={() => setOpen(true)} data-testid="ai-request-open">
        <Sparkles className="h-4 w-4" aria-hidden />
        {t('request.button')}
      </Button>
      {open && <AiRequestDialog claimSlotId={claimSlotId} rooms={rooms} onClose={() => setOpen(false)} />}
    </>
  );
}

function AiRequestDialog({ claimSlotId, rooms, onClose }: { claimSlotId: string; rooms: { id: string; roomType: string; has3d: boolean }[]; onClose: () => void }) {
  const t = useTranslations('Quoting.ai');
  const tKind = useTranslations('Requests.roomType');
  const usage = useAiUsage(true);
  const aiError = useAiErrorText('request', usage.data);
  const read = useRequestProposal();
  // din oficiu: camerele fara piese 3D (bucatariile si restul); cele cu 3D intra prin „piesele clientului”
  const [picked, setPicked] = useState<Set<string>>(() => new Set(rooms.filter((r) => !r.has3d).map((r) => r.id).slice(0, 12)));
  const [note, setNote] = useState('');
  const [proposal, setProposal] = useState<QuotingAiProposalDto | null>(null);
  // „Inapoi” nu pierde propunerea platita: ramane, cu „Vezi propunerea” in pasul 1
  const [viewing, setViewing] = useState(false);
  // in timpul citirii dialogul nu se inchide (raspunsul s-ar pierde, iar citirea s-a numarat)
  const close = () => {
    if (!read.isPending) onClose();
  };

  const run = async () => {
    try {
      setProposal(await read.mutateAsync({ claimSlotId, roomIds: [...picked], note }));
      setViewing(true);
    } catch (e) {
      toast.error(aiError(e));
    }
  };

  return (
    <Dialog open onOpenChange={(o) => !o && close()}>
      <DialogContent className="flex max-h-[90vh] max-w-3xl flex-col" data-testid="ai-request-dialog">
        <DialogHeader>
          <DialogTitle>{t('request.title')}</DialogTitle>
          <DialogDescription>{proposal && viewing ? t('proposal.description') : t('request.description')}</DialogDescription>
        </DialogHeader>
        {proposal && viewing ? (
          <ProposalStep proposal={proposal} target={{ claimSlotId }} draftSaved onImported={async () => true} onBack={() => setViewing(false)} onClose={onClose} />
        ) : (
          <>
            <div className="-mx-1 flex min-h-0 flex-col gap-3 overflow-y-auto px-1">
              <ul className="flex flex-col gap-1.5" aria-label={t('request.roomsLabel')}>
                {rooms.map((r) => {
                  const id = `ai-room-${r.id}`;
                  return (
                    <li key={r.id} className="flex items-center gap-3 rounded-lg border border-border bg-surface px-3 py-2" data-testid="ai-room">
                      <input
                        id={id}
                        type="checkbox"
                        className="h-5 w-5 accent-walnut"
                        checked={picked.has(r.id)}
                        disabled={!picked.has(r.id) && picked.size >= 12}
                        onChange={() =>
                          setPicked((p) => {
                            const n = new Set(p);
                            if (n.has(r.id)) n.delete(r.id);
                            else n.add(r.id);
                            return n;
                          })
                        }
                      />
                      <label htmlFor={id} className="flex-1 text-sm">
                        {tKind.has(r.roomType) ? tKind(r.roomType) : r.roomType}
                      </label>
                      {r.has3d && <Badge tone="muted">{t('request.has3d')}</Badge>}
                    </li>
                  );
                })}
              </ul>
              <NoteField note={note} onChange={setNote} request />
              {/* textul urmeaza comutatorul din Admin: apare doar dupa ce se stie valoarea lui */}
              {usage.data && (
                <Alert tone="neutral" title={t('request.privacyTitle')}>
                  {usage.data.clientPhotosEnabled ? t('request.privacyPhotos') : t('request.privacyNoPhotos')}
                </Alert>
              )}
            </div>
            <DialogFooter className="flex-wrap items-center">
              <AiUsageLine usage={usage.data} use="request" className="mr-auto" />
              <Button type="button" variant="outline" onClick={close} disabled={read.isPending}>
                {t('cancel')}
              </Button>
              {proposal && (
                <Button type="button" variant="outline" onClick={() => setViewing(true)} disabled={read.isPending} data-testid="ai-show-proposal">
                  {t('proposal.show')}
                </Button>
              )}
              <Button type="button" variant="walnut" disabled={picked.size === 0 || read.isPending || !canRead(usage.data)} onClick={() => void run()} data-testid="ai-read">
                <Sparkles className="h-4 w-4" aria-hidden />
                {read.isPending ? t('reading') : t('request.read')}
              </Button>
            </DialogFooter>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}

/* ------------------------------------------------------------------ propunerea si „Adauga” ------------------------------------------------------------------ */

function ProposalStep({
  proposal,
  target,
  draftSaved,
  onImported,
  onBack,
  onClose,
}: {
  proposal: QuotingAiProposalDto;
  target: Target;
  draftSaved: boolean;
  onImported: () => Promise<boolean>;
  onBack: () => void;
  onClose: () => void;
}) {
  const t = useTranslations('Quoting.ai');
  const aiError = useAiErrorText();
  const money = useMoney();
  const importer = useImportAiProposal();
  const all = useMemo(() => proposal.rooms.flatMap((r) => r.cabinets), [proposal]);
  const [selected, setSelected] = useState<Set<string>>(() => new Set(all.map((c) => c.key)));
  const [done, setDone] = useState<QuotingImportResultDto | null>(null);
  const chosen = all.filter((c) => selected.has(c.key));
  const total = chosen.reduce((s, c) => s + (c.sale ?? 0), 0);
  const unpriced = chosen.some((c) => c.sale === null);

  const add = async () => {
    try {
      const r = await importer.mutateAsync({ proposal, keys: chosen.map((c) => c.key), target });
      setDone(r);
      if ('projectId' in target) {
        await onImported();
        toast.success(t('proposal.added', { count: r.added }));
        onClose();
      }
    } catch (e) {
      toast.error(aiError(e));
    }
  };

  if (done) {
    return (
      <>
        <Alert tone="sage" title={t('proposal.doneTitle')} data-testid="ai-done">
          {done.added ? t('proposal.added', { count: done.added }) : t('proposal.nothingNew')}
        </Alert>
        <DialogFooter>
          <Button asChild variant="walnut">
            <Link href={`/quoting/${done.projectId}`} data-testid="ai-open-project">
              {t('proposal.openProject')}
            </Link>
          </Button>
        </DialogFooter>
      </>
    );
  }

  return (
    <>
      <div className="-mx-1 flex min-h-0 flex-col gap-3 overflow-y-auto px-1" data-testid="ai-proposal">
        <Alert tone="amber" title={t('proposal.checkTitle')}>
          {t('proposal.checkBody')}
        </Alert>
        {proposal.description && <p className="text-sm">{proposal.description}</p>}
        {proposal.clientPhotosSent && <p className="text-xs text-muted-foreground">{t('proposal.photosSent')}</p>}
        {proposal.rooms.map((room) => (
          <section key={room.index} className="flex flex-col gap-2 rounded-lg border border-border p-3" data-testid="ai-room-proposal">
            <h3 className="font-medium">{room.nume || t('proposal.room', { n: room.index + 1 })}</h3>
            <dl className="grid grid-cols-1 gap-x-4 gap-y-1 text-sm sm:grid-cols-2" data-testid="ai-room-materials">
              {AI_ZONE_KEYS.map((z) => (
                <MaterialLine key={z} zone={z} pick={room.materials[z]} />
              ))}
            </dl>
            <ul className="flex flex-col gap-1.5">
              {room.cabinets.map((c) => (
                <CabinetRow
                  key={c.key}
                  cabinet={c}
                  checked={selected.has(c.key)}
                  onToggle={() =>
                    setSelected((s) => {
                      const n = new Set(s);
                      if (n.has(c.key)) n.delete(c.key);
                      else n.add(c.key);
                      return n;
                    })
                  }
                />
              ))}
            </ul>
          </section>
        ))}
        {proposal.extra.length > 0 && (
          <ListBlock title={t('proposal.extra')} items={proposal.extra.map((e) => `${e.cantitate} ${e.um} · ${e.nume}`)} />
        )}
        {proposal.assumptions.length > 0 && <ListBlock title={t('proposal.assumptions')} items={proposal.assumptions} />}
        {proposal.clientQuestions.length > 0 && <ListBlock title={t('proposal.questions')} items={proposal.clientQuestions} />}
        {!draftSaved && <p className="text-sm text-brass-ink">{t('proposal.waitSave')}</p>}
      </div>
      <DialogFooter className="flex-wrap items-center">
        {chosen.length > 0 && (
          <p className="mr-auto text-sm" data-testid="ai-total">
            {t('proposal.total')} <strong className="tabular-nums">{money(total)}</strong>
            {unpriced && <span className="text-muted-foreground"> {t('proposal.totalUnpriced')}</span>}
          </p>
        )}
        <Button type="button" variant="outline" onClick={onBack}>
          {t('proposal.back')}
        </Button>
        <Button type="button" variant="walnut" disabled={chosen.length === 0 || importer.isPending || !draftSaved} onClick={() => void add()} data-testid="ai-add">
          {t('proposal.add', { count: chosen.length })}
        </Button>
      </DialogFooter>
    </>
  );
}

function ListBlock({ title, items }: { title: string; items: string[] }) {
  return (
    <div className="text-sm">
      <p className="font-medium">{title}</p>
      <ul className="list-disc pl-5 text-muted-foreground">
        {items.map((x, i) => (
          <li key={i}>{x}</li>
        ))}
      </ul>
    </div>
  );
}

function MaterialLine({ zone, pick }: { zone: AiZoneKey; pick: AiMaterialPickDto | null }) {
  const t = useTranslations('Quoting.ai');
  return (
    <div className="flex flex-wrap items-baseline gap-x-2" data-testid={`ai-zone-${zone}`} data-category={pick?.category ?? ''}>
      <dt className="text-muted-foreground">{t(`zones.${zone}`)}:</dt>
      <dd className="flex flex-wrap items-baseline gap-1.5">
        {pick ? <MaterialName pick={pick} /> : <span className="text-muted-foreground">{t('material.firmDefault')}</span>}
      </dd>
    </div>
  );
}

function MaterialName({ pick }: { pick: AiMaterialPickDto }) {
  const t = useTranslations('Quoting.ai');
  return (
    <>
      <span>{pick.name ?? (pick.category ? t(`categories.${pick.category}`) : t('material.firmDefault'))}</span>
      {pick.category && pick.name && <span className="text-muted-foreground">({t(`categories.${pick.category}`)})</span>}
      {pick.fromNote && <Badge tone="info">{t('material.fromNote')}</Badge>}
      {pick.flag && <Badge tone="amber">{t(`material.flag.${pick.flag}`)}</Badge>}
    </>
  );
}

function CabinetRow({ cabinet: c, checked, onToggle }: { cabinet: AiProposalCabinetDto; checked: boolean; onToggle: () => void }) {
  const t = useTranslations('Quoting.ai');
  const tImp = useTranslations('Quoting.import');
  const tType = useTranslations('Quoting.cabinetTypes');
  const money = useMoney();
  const id = `ai-${c.key}`;
  return (
    <li className="flex items-start gap-3 rounded-md bg-surface px-2 py-1.5" data-testid="ai-cabinet" data-front-zone={c.frontZone}>
      <input id={id} type="checkbox" className="mt-1 h-5 w-5 shrink-0 accent-walnut" checked={checked} onChange={onToggle} />
      <div className="flex min-w-0 flex-1 flex-col gap-0.5 text-sm">
        <div className="flex flex-wrap items-baseline gap-x-2">
          <label htmlFor={id} className="font-medium">
            {c.cantitate > 1 ? `${c.cantitate} × ` : ''}
            {c.nume || (tType.has(c.tip) ? tType(c.tip) : c.tip)}
          </label>
          <span className="text-muted-foreground">
            {c.latime} × {c.inaltime} × {c.adancime} mm
          </span>
          <span className="ml-auto tabular-nums">{c.sale === null ? '—' : money(c.sale)}</span>
        </div>
        <p className="text-muted-foreground">
          {t('cabinet.front', { zone: t(`zones.${c.frontZone}`) })}
          {c.front && (
            <>
              {' '}
              · <MaterialName pick={c.front} />
            </>
          )}
          {c.carcass && (
            <>
              {' '}
              · {t('zones.carcass')}: <MaterialName pick={c.carcass} />
            </>
          )}
          {c.frontOverrides > 0 && <> · {t('cabinet.frontOverrides', { count: c.frontOverrides })}</>}
          {c.zonesSummary && <> · {t('cabinet.zones', { columns: c.zonesSummary.columns })}</>}
        </p>
        {c.observatii && <p className="text-muted-foreground">{c.observatii}</p>}
        <div className="flex flex-wrap gap-1.5">
          {c.incredere === 'mica' && <Badge tone="amber">{t('cabinet.lowConfidence')}</Badge>}
          {c.semne
            .filter((f) => f !== 'ai')
            .map((f) => (
              <Badge key={f} tone="info" title={tImp(`flagHints.${f}`)}>
                {tImp('check')}: {tImp(`flags.${f}`)}
              </Badge>
            ))}
        </div>
      </div>
    </li>
  );
}
