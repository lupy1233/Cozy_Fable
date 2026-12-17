'use client';

import { CHAT3D_MESSAGE_MAX, type Chat3dResultDto, type QuotingDraft } from '@marketplace/shared';
import { useTranslations } from 'next-intl';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Loader2, Send, Sparkles } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useChat3dMessage, useChat3dUsage } from '@/hooks/use-quoting-ai';
import { ApiError } from '@/lib/api';
import { useQuotingErrorText } from './error-text';

/* OR-7c (docs/20 §OR-7c, D-OR-8) — chatul AI pe 3D: firma scrie ce vrea schimbat („muta frigiderul la stanga”), serverul
   cere operatiile lui Claude, le verifica si le aplica prin functiile planificatorului si intoarce ciorna noua. Aici ea
   intra printr-o editare (un pas de anulare): pretul si 3D-ul se schimba in acelasi pas. Un refuz nu schimba nimic.
   Conversatia ramane doar in pagina (nu se salveaza); fiecare mesaj e un raspuns AI din limita lunara AI_3D_CHAT. */

type Edit = (fn: (d: QuotingDraft) => QuotingDraft, group?: string | null) => void;
interface Line {
  id: number;
  who: 'me' | 'ai' | 'system';
  text: string;
  tone?: 'ok' | 'warn' | 'error';
  details?: string[];
}

export interface PlannerChatProps {
  projectId: string;
  draft: QuotingDraft;
  roomId: string | null;
  readOnly: boolean;
  edit: Edit;
}

export function PlannerChat({ projectId, draft, roomId, readOnly, edit }: PlannerChatProps) {
  const t = useTranslations('Planner3d.chat');
  const errText = useQuotingErrorText();
  const usage = useChat3dUsage(!readOnly);
  const send = useChat3dMessage(projectId);
  const [text, setText] = useState('');
  const [lines, setLines] = useState<Line[]>([]);
  const seq = useRef(0);
  // ciorna de acum: raspunsul se aplica doar daca proiectul nu s-a schimbat cat a asteptat (altfel ar sterge editarile noi)
  const latest = useRef(draft);
  latest.current = draft;
  const list = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    list.current?.scrollTo?.({ top: list.current.scrollHeight });
  }, [lines.length]);

  const push = (l: Omit<Line, 'id'>) => setLines((xs) => [...xs.slice(-40), { ...l, id: ++seq.current }]);
  const u = usage.data;
  const atLimit = !!u && u.enabled && u.used >= u.limit;
  // citirea consumului a esuat: chatul spune de ce e oprit (altfel ar ramane dezactivat fara explicatie)
  const blocked = readOnly ? t('readOnly') : !u ? (usage.isError ? t('unavailable') : null) : !u.configured ? t('notConfigured') : !u.enabled ? t('notInPlan') : atLimit ? t('limitReached', { limit: u.limit }) : null;
  const disabled = readOnly || !u || !!blocked || send.isPending;

  const describe = (r: Chat3dResultDto): Omit<Line, 'id'> => {
    if (r.status === 'REFUSED' && r.refusal) {
      const reason = t.has(`refusal.${r.refusal.reason}`) ? t(`refusal.${r.refusal.reason}`) : t('refusal.generic');
      return { who: 'system', tone: 'warn', text: t('refused', { n: r.refusal.index + 1, reason }) };
    }
    if (r.status === 'APPLIED') {
      return { who: 'system', tone: 'ok', text: t('applied', { n: r.ops.length }), details: r.ops.map((o) => `${t(`op.${o.op}`)}${o.label ? ` — ${o.label}` : ''}`) };
    }
    return { who: 'system', text: t('noChange') };
  };

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const message = text.trim();
    if (!message || disabled) return;
    const sentDraft = latest.current;
    push({ who: 'me', text: message });
    setText('');
    send.mutate(
      { message, draft: sentDraft, roomId },
      {
        onSuccess: (r) => {
          if (r.reply) push({ who: 'ai', text: r.reply });
          if (r.status === 'APPLIED' && r.draft) {
            if (latest.current !== sentDraft) {
              push({ who: 'system', tone: 'warn', text: t('stale') });
              return;
            }
            const next = r.draft as QuotingDraft;
            edit(() => next);
          }
          push(describe(r));
        },
        onError: (err) => {
          const limit = err instanceof ApiError && err.code === 'PLAN_LIMIT_REACHED';
          push({ who: 'system', tone: 'error', text: limit ? t('limitReached', { limit: u?.limit ?? 0 }) : err instanceof ApiError && err.code === 'AI_PROVIDER_UNAVAILABLE' ? t('unavailable') : errText(err) });
        },
      },
    );
  };

  return (
    <section className="flex max-h-[38vh] min-h-0 flex-col border-t border-border bg-surface" aria-label={t('title')} data-testid="planner-chat">
      <div className="flex items-center justify-between gap-2 px-3 pt-1.5 text-xs">
        <span className="inline-flex items-center gap-1 font-medium">
          <Sparkles className="h-3.5 w-3.5 text-walnut" aria-hidden />
          {t('title')}
        </span>
        {u?.enabled && (
          <span className="font-mono text-muted-foreground" data-testid="planner-chat-usage" title={t('usageHint')}>
            {t('usage', { used: u.used, limit: u.limit })}
          </span>
        )}
      </div>
      {lines.length > 0 && (
        <div ref={list} className="min-h-0 flex-1 space-y-1 overflow-y-auto px-3 py-1.5 text-xs" aria-live="polite" data-testid="planner-chat-lines">
          {lines.map((l) => (
            <div key={l.id} data-testid={`planner-chat-${l.who}`}
              className={l.who === 'me' ? 'ml-8 rounded-md bg-walnut-soft px-2 py-1' : l.who === 'ai' ? 'mr-8 rounded-md bg-muted/50 px-2 py-1' : l.tone === 'ok' ? 'text-emerald-700' : l.tone === 'warn' ? 'text-amber-700' : l.tone === 'error' ? 'text-red-700' : 'text-muted-foreground'}>
              <span className="whitespace-pre-wrap">{l.text}</span>
              {l.details && l.details.length > 0 && (
                <ul className="ml-4 list-disc">{l.details.map((d, i) => <li key={i}>{d}</li>)}</ul>
              )}
            </div>
          ))}
        </div>
      )}
      {blocked ? (
        <p className="px-3 pb-2 pt-1 text-xs text-muted-foreground" data-testid="planner-chat-blocked">{blocked}</p>
      ) : (
        <>
          <form className="flex items-end gap-1.5 px-3 pb-0.5 pt-1" onSubmit={submit}>
            <textarea
              className="min-h-[2.25rem] flex-1 resize-none rounded-md border border-border-2 bg-surface px-2 py-1.5 text-xs"
              rows={1}
              value={text}
              maxLength={CHAT3D_MESSAGE_MAX}
              onChange={(e) => setText(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  e.currentTarget.form?.requestSubmit();
                }
              }}
              placeholder={t('placeholder')}
              aria-label={t('inputLabel')}
              aria-describedby="planner-chat-no-client-data"
              disabled={disabled}
              data-testid="planner-chat-input"
            />
            <Button type="submit" size="sm" disabled={disabled || !text.trim()} aria-label={t('send')} data-testid="planner-chat-send">
              {send.isPending ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <Send className="h-4 w-4" aria-hidden />}
            </Button>
          </form>
          {/* D-OR-37: mesajul pleaca la AI si ramane in proiect: fara datele clientului */}
          <p id="planner-chat-no-client-data" className="px-3 pb-2 text-micro leading-tight text-muted-foreground" data-testid="planner-chat-no-client-data">
            {t('noClientData')}
          </p>
        </>
      )}
    </section>
  );
}
