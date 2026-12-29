'use client';

import { studioDataForQuoting, type StudioDraftData } from '@marketplace/shared';
import { Calculator, Loader2 } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { toast } from '@/components/ui/toaster';
import { useSessionRole } from '@/hooks/use-auth';
import { useQuotingMenuAccess } from '@/hooks/use-quoting-access';
import { useCreateFromStudio } from '@/hooks/use-quoting-import';
import { useRouter } from '@/i18n/routing';
import { ApiError } from '@/lib/api';
import { useSessionHint } from '@/lib/session-hint-context';
import { cn } from '@/lib/utils';
import { useStudioStore } from '@/stores/studio-store';
import { barAction } from './toolbar-style';

// Studio → Ofertare (docs/23): camera desenata devine un proiect de ofertare nou, cu aceleasi piese la aceleasi locuri.
// Doar pentru membrul firmei care poate lucra in Ofertare (acces FULL). Vizitatorul si clientul nu vad butonul si nu
// provoaca nicio cerere: fara indiciul de sesiune al firmei nu se monteaza nici macar citirea accesului.
export function SendToQuotingButton() {
  return useSessionHint() === 'COMPANY_USER' ? <FirmButton /> : null;
}

function FirmButton() {
  const t = useTranslations('Studio');
  const { user } = useSessionRole();
  // aceeasi interogare (si acelasi raspuns tinut minte) ca meniul firmei
  const access = useQuotingMenuAccess(user?.role === 'COMPANY_USER');
  const [open, setOpen] = useState(false);
  if (access.data?.mode !== 'FULL') return null;
  return (
    <>
      <button type="button" aria-label={t('toQuoting.open')} title={t('toQuoting.openHint')} onClick={() => setOpen(true)} className={cn(barAction, 'sm:mr-1')} data-testid="studio-to-quoting">
        <Calculator aria-hidden className="h-4 w-4 shrink-0" />
        <span className="hidden lg:inline">{t('toQuoting.open')}</span>
      </button>
      {open && <SendToQuotingDialog data={useStudioStore.getState().snapshot()} onClose={() => setOpen(false)} />}
    </>
  );
}

export function toQuotingErrorKey(e: unknown): string {
  if (!(e instanceof ApiError)) return typeof navigator !== 'undefined' && !navigator.onLine ? 'offline' : 'failed';
  if (e.code === 'STUDIO_DRAFT_TOO_LARGE' || e.status === 413) return 'tooLarge';
  if (e.code === 'VALIDATION_ERROR') return (e.details as { skipped?: number } | undefined)?.skipped === undefined ? 'tooMany' : 'nothing';
  if (e.status === 400 || e.status === 422) return 'invalid';
  if (e.status === 401) return 'session';
  if (e.status === 403) return 'noAccess';
  if (e.status === 429) return 'busy';
  return 'failed';
}

type Choice = 'current' | 'all';

function SendToQuotingDialog({ data, onClose }: { data: StudioDraftData; onClose: () => void }) {
  const t = useTranslations('Studio');
  const router = useRouter();
  const create = useCreateFromStudio();
  const furnished = data.scenes.filter((s) => s.placements.length > 0);
  const current = data.scenes.find((s) => s.id === data.activeSceneId) ?? data.scenes[0];
  const choices: { value: Choice; ids: string[]; label: string; pieces: number }[] = [];
  if (current && current.placements.length > 0) choices.push({ value: 'current', ids: [current.id], label: t('toQuoting.currentRoom', { name: current.name }), pieces: current.placements.length });
  if (furnished.length > choices.length) {
    choices.push({ value: 'all', ids: furnished.map((s) => s.id), label: t('toQuoting.allRooms', { count: furnished.length }), pieces: furnished.reduce((n, s) => n + s.placements.length, 0) });
  }
  const [picked, setPicked] = useState<Choice | null>(choices[0]?.value ?? null);
  const choice = choices.find((c) => c.value === picked);

  const send = () => {
    const body = choice && studioDataForQuoting(data, choice.ids);
    if (!body) return;
    create.mutate(body, {
      onSuccess: (project) => {
        toast.success(t('toQuoting.created', { number: project.number }));
        if (project.skipped > 0) toast.message(t('toQuoting.skipped', { count: project.skipped }));
        router.push(`/quoting/${project.id}`);
      },
    });
  };
  // dupa reusita dialogul ramane ocupat pana se schimba pagina, ca a doua apasare sa nu faca alt proiect
  const busy = create.isPending || create.isSuccess;

  return (
    <Dialog open onOpenChange={(v) => { if (!v && !busy) onClose(); }}>
      <DialogContent className="max-w-[min(32rem,calc(100vw-1.5rem))] max-sm:p-4" data-testid="studio-to-quoting-dialog">
        <DialogHeader>
          <DialogTitle className="pr-8">{t('toQuoting.title')}</DialogTitle>
          <DialogDescription>{t('toQuoting.description')}</DialogDescription>
        </DialogHeader>
        {choices.length === 0 ? (
          <p role="status" className="rounded-lg border border-dashed border-border-2 p-3 text-sm text-muted-foreground" data-testid="studio-to-quoting-empty">{t('toQuoting.empty')}</p>
        ) : (
          <fieldset className="flex flex-col gap-2" disabled={busy}>
            <legend className="mb-2 text-sm font-medium">{t('toQuoting.what')}</legend>
            {choices.map((c) => (
              <label key={c.value} className="flex min-h-12 cursor-pointer items-center gap-3 rounded-lg border border-border-2 px-3 py-2 text-sm transition-colors hover:bg-secondary has-[:checked]:border-walnut has-[:checked]:bg-walnut-soft">
                <input type="radio" name="to-quoting" value={c.value} checked={picked === c.value} onChange={() => setPicked(c.value)} className="shrink-0 accent-walnut" data-testid={`studio-to-quoting-${c.value}`} />
                <span className="min-w-0 flex-1 break-words">{c.label}</span>
                <span className="shrink-0 text-xs text-muted-foreground">{t('toQuoting.pieces', { count: c.pieces })}</span>
              </label>
            ))}
            <p className="text-xs text-muted-foreground">{t('toQuoting.noClientData')}</p>
          </fieldset>
        )}
        {create.isError && <p role="alert" className="mt-3 rounded-lg border border-destructive/40 bg-destructive/10 p-3 text-sm text-destructive" data-testid="studio-to-quoting-error">{t(`toQuoting.errors.${toQuotingErrorKey(create.error)}`)}</p>}
        <DialogFooter className="flex-wrap">
          <Button variant="outline" onClick={onClose} disabled={busy} className="max-sm:h-11">{t('toQuoting.cancel')}</Button>
          {choices.length > 0 && (
            <Button variant="walnut" onClick={send} disabled={busy || !choice} className="max-sm:h-11" data-testid="studio-to-quoting-create">
              {busy && <Loader2 aria-hidden className="h-4 w-4 animate-spin" />}
              {t(busy ? 'toQuoting.creating' : 'toQuoting.create')}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
