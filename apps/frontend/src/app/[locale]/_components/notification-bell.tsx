'use client';

import { useTranslations } from 'next-intl';
import { useState } from 'react';
import {
  AlarmClock,
  AlertTriangle,
  Ban,
  BadgeCheck,
  Bell,
  CalendarClock,
  CalendarX,
  Check,
  Clock,
  CreditCard,
  Flag,
  FileText,
  Gavel,
  Handshake,
  Hourglass,
  ListChecks,
  Mail,
  MapPin,
  MapPinOff,
  MessageCircleQuestionMark,
  MessageSquare,
  PackageCheck,
  PenLine,
  RefreshCw,
  ShieldAlert,
  Star,
  Truck,
  Undo2,
  UserPlus,
  XCircle,
  type LucideIcon,
} from 'lucide-react';
import { useRouter } from '@/i18n/routing';
import { useMe } from '@/hooks/use-auth';
import {
  useEmailPreference,
  useMarkAllRead,
  useMarkNotificationRead,
  useNotifications,
  useSetEmailPreference,
  useUnreadCount,
} from '@/hooks/use-notifications';
import { useRealtimeSync } from '@/hooks/use-socket';
import { useRelativeTime } from '@/lib/relative-time';
import { cn } from '@/lib/utils';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';

// Clopotelul de notificari (item 5): titlu clar per tip + contextul actiunii
// (firma · cerere) din payload, click = citit + navigare la resursa,
// inchidere la click in afara / Escape (Popover Radix), "marcheaza toate citite".

export const TYPE_ICON: Record<string, LucideIcon> = {
  'quote.created': FileText,
  'quote.updated': RefreshCw,
  'quote.accepted': Check,
  'message.created': MessageSquare,
  'claim.created': Handshake,
  'claim.withdrawn': Undo2,
  'delivery.marked': Truck,
  'delivery.confirmed': PackageCheck,
  'company.approved': BadgeCheck,
  'company.rejected': XCircle,
  'company.suspended': ShieldAlert,
  'company.unsuspended': BadgeCheck,
  'company.submitted': Handshake,
  'delivery.autocompleted': PackageCheck,
  'dispute.opened': AlertTriangle,
  'dispute.decided': Gavel,
  'payment.pending': CreditCard,
  'penalty.applied': AlertTriangle,
  'review.created': Star,
  'withdrawal.decided': Gavel,
  'withdrawal.reminder': Clock,
  'payment.confirmed': CreditCard,
  'subscription.expiring': CalendarClock,
  // E-company-24: plata prin transfer bancar
  'payment.transfer_instructions': CreditCard,
  'payment.transfer_reminder': CreditCard,
  'payment.auto_cancelled': CreditCard,
  'payment.marked_paid': CreditCard,
  'request.expired': Hourglass,
  // E-admin-platform-3
  'project.case_opened': Flag,
  'project.case_responded': MessageSquare,
  'project.case_dismissed': Gavel,
  'project.cancelled': Ban,
  'project.delivery_reminder': CalendarClock,
  'project.overdue': CalendarX,
  // e1-2 (etapa 5): firma a bifat o etapa de executie (clientul ajunge pe pagina ofertelor)
  'execution.stage_updated': ListChecks,
  'quote.expired': Hourglass,
  'quote.expired_closed': Undo2,
  'quote.extension_requested': RefreshCw,
  // a4 (etapa 4): clientul a refuzat oferta
  'quote.declined': XCircle,
  // E-admin-platform-44: termene apropiate
  'request.expiry_reminder': Hourglass,
  'claim.assign_warning': UserPlus,
  'sla.expiring_soon': AlarmClock,
  // E-admin-platform-15: verificarea zilnica ledger vs portofel (doar admini)
  'credits.ledger_mismatch': AlertTriangle,
  // 2026-12-10: cursul euro de la BNR a ramas vechi (doar admini)
  'exchange_rate.stale': AlertTriangle,
  // a6 (etapa 5): cerere publicata fara nicio firma in zona (doar admini)
  'request.no_coverage': MapPinOff,
  // e4 (etapa 7): o firma a renuntat la preluare (doar clientul)
  'request.company_withdrew': Undo2,
  // g4 (etapa 7): PDF-urile nu se pot genera (doar admini, o data pe zi)
  'documents.pdf_failed': AlertTriangle,
  // g1 (etapa 9): cerere noua in zona firmei (cand ii devine vizibila dupa plan)
  'request.new_in_area': MapPin,
  // e3 (etapa 9): intrebarea firmei (client), raspunsul clientului si editarea dupa preluare (firma)
  'clarification.asked': MessageCircleQuestionMark,
  'clarification.answered': MessageSquare,
  'request.edited_after_claim': PenLine,
  // h1 (etapa 11): colegul a fost adaugat in firma (doar colegul adaugat)
  'company.member_added': UserPlus,
};

type Payload = Record<string, unknown> | null;

export const payloadText = (p: Payload, key: string): string | null => {
  const v = p?.[key];
  return typeof v === 'string' && v.trim() ? v : null;
};

// m3 (revizie e5): „<Firma> a bifat etapa: Productie” — etapa (si firma, daca vine) din payload.
// null = payload fara etapa cunoscuta → titlul de baza al tipului.
type BellT = { (key: string, values?: Record<string, string>): string; has(key: string): boolean };
export function executionStageTitle(t: BellT, payload: Payload): string | null {
  const stage = payloadText(payload, 'stage');
  if (!stage || !t.has(`stageUpdated.stage.${stage}`)) return null;
  const stageName = t(`stageUpdated.stage.${stage}`);
  const company = payloadText(payload, 'companyName');
  return company
    ? t('stageUpdated.withCompany', { company, stage: stageName })
    : t('stageUpdated.noCompany', { stage: stageName });
}

// Varianta de titlu per payload (ex. motivul inchiderii claimului, decizia admin) —
// cheia `type.<tip>_<varianta>` cu fallback pe `type.<tip>`.
export function titleVariant(type: string, payload: Payload): string | null {
  // PL-3: cererea directa nu trece la alte firme — i se ofera clientului trimiterea la toate firmele
  if (type === 'request.company_withdrew' || type === 'request.expired') return payload?.direct === true ? 'DIRECT' : null;
  if (type === 'claim.withdrawn') return payloadText(payload, 'reason');
  if (type === 'withdrawal.decided') return payload?.approved === true ? 'APPROVED' : 'REJECTED';
  if (type === 'dispute.decided') return payload?.dismissed === true ? 'DISMISSED' : 'RESOLVED';
  // E-company-13: reminderul de la inceputul gratiei (phase=GRACE); fara phase → eticheta de baza
  if (type === 'sla.expiring_soon') return payloadText(payload, 'phase');
  // a4: varianta noua (NEW_VERSION) sau cererea de modificare a clientului (CHANGE_REQUESTED)
  if (type === 'quote.updated') return payloadText(payload, 'kind');
  return null;
}

// Deep-link-ul notificarii, in functie de rolul contului.
export function hrefFor(type: string, payload: Payload, role: string | undefined): string | null {
  const requestId = payloadText(payload, 'requestId');
  const claimSlotId = payloadText(payload, 'claimSlotId');
  if (role === 'CLIENT') {
    if (!requestId) return null;
    if (type === 'request.status_changed' || type === 'request.expired' || type === 'request.expiry_reminder') {
      return `/requests/${requestId}`;
    }
    // e4: o firma a renuntat → pagina cererii (caseta "Cine vede cererea")
    if (type === 'request.company_withdrew') return `/requests/${requestId}`;
    // e3: intrebarea firmei → pagina ofertelor (acolo sunt intrebarea si campul de raspuns)
    return `/requests/${requestId}/offers`;
  }
  if (role === 'COMPANY_USER') {
    // g1: mesajul clientului duce pe fisa preluarii; chatul echipei ramane in mesagerie
    if (type === 'message.created') {
      return claimSlotId && payload?.teamChat !== true ? `/marketplace/claims/${claimSlotId}` : '/marketplace/messages';
    }
    // g1: cerere noua in zona → detaliul din marketplace
    if (type === 'request.new_in_area') return requestId ? `/marketplace/${requestId}` : '/marketplace';
    if (
      type === 'payment.confirmed' ||
      type === 'subscription.expiring' ||
      type === 'payment.transfer_instructions' ||
      type === 'payment.transfer_reminder' ||
      type === 'payment.auto_cancelled'
    ) {
      return '/marketplace/wallet';
    }
    if (type === 'company.approved' || type === 'company.unsuspended') return '/marketplace';
    // h1: colegul adaugat → panoul firmei
    if (type === 'company.member_added') return '/company';
    if (type === 'company.rejected' || type === 'company.suspended' || type === 'penalty.applied' || type === 'review.created' || type === 'dispute.decided') {
      return '/company';
    }
    // preluari, oferte, livrari, retrageri → fisa de lucru daca avem slotul
    return claimSlotId ? `/marketplace/claims/${claimSlotId}` : '/marketplace/claims';
  }
  if (role === 'ADMIN') {
    if (type === 'withdrawal.reminder') return '/admin/withdrawals';
    if (type === 'company.submitted') return '/admin/companies';
    if (type === 'payment.pending' || type === 'payment.marked_paid') return '/admin/payments';
    if (type === 'dispute.opened') return '/admin/disputes';
    // E-admin-platform-15: raportul zilnic de credite → pagina de joburi (operare)
    if (type === 'credits.ledger_mismatch') return '/admin/jobs';
    // 2026-12-10: cursul euro vechi → randul cursului din Setari
    if (type === 'exchange_rate.stale') return '/admin/settings#s-eur_ron_rate';
    // g4: PDF-urile pica → pagina de joburi / operare (jurnalul serverului)
    if (type === 'documents.pdf_failed') return '/admin/jobs';
    // a6: cererea fara nicio firma in zona → detaliul cererii din Admin
    if (type === 'request.no_coverage' && requestId) return `/admin/requests/${requestId}`;
    // E-admin-platform-3: rapoartele pe proiecte acceptate → detaliul proiectului
    if ((type === 'project.case_opened' || type === 'project.case_responded') && requestId) {
      return `/admin/requests/${requestId}`;
    }
    return null;
  }
  return null;
}

// Titlul afisat: etapa bifata, varianta din payload, apoi titlul tipului (clopotelul si consola de admin).
export function notificationTitle(t: BellT, type: string, payload: Payload): string {
  if (type === 'execution.stage_updated') {
    const stageTitle = executionStageTitle(t, payload);
    if (stageTitle) return stageTitle;
  }
  const variant = titleVariant(type, payload);
  if (variant && t.has(`type.${type}_${variant}`)) return t(`type.${type}_${variant}`);
  return t.has(`type.${type}`) ? t(`type.${type}`) : type;
}

export function NotificationBell() {
  const t = useTranslations('Notifications');
  const router = useRouter();
  const me = useMe();
  const [open, setOpen] = useState(false);
  const unread = useUnreadCount();
  const list = useNotifications();
  const markRead = useMarkNotificationRead();
  const markAll = useMarkAllRead();
  const emailPref = useEmailPreference(open);
  const setEmailPref = useSetEmailPreference();
  const relTime = useRelativeTime();
  useRealtimeSync();

  const count = unread.data?.unread ?? 0;

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          className="relative grid h-10 w-10 shrink-0 place-items-center rounded-md border border-border-2 bg-surface text-foreground transition-colors hover:border-muted-2"
          aria-label={t('title')}
        >
          <Bell className="size-[18px]" />
          {count > 0 && (
            <span className="absolute -right-1 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-crimson px-1 text-micro font-bold text-background">
              {count > 9 ? '9+' : count}
            </span>
          )}
        </button>
      </PopoverTrigger>
      <PopoverContent width="lg" align="end" className="p-0">
        <div>
          <div className="flex items-center justify-between border-b border-border px-3 py-2">
            <span className="text-sm font-semibold">{t('title')}</span>
            {count > 0 && (
              <button
                onClick={() => markAll.mutate()}
                disabled={markAll.isPending}
                className="text-xs text-walnut hover:underline disabled:opacity-50"
              >
                {t('markAll')}
              </button>
            )}
          </div>
          <div className="max-h-96 overflow-y-auto">
            {list.isSuccess && list.data.length === 0 && (
              <div className="flex flex-col items-center gap-2 px-3 py-8 text-center">
                <Bell className="h-5 w-5 text-muted-2" />
                <p className="text-sm text-muted-2">{t('empty')}</p>
              </div>
            )}
            {list.data?.map((n) => {
              const Icon = TYPE_ICON[n.type] ?? Bell;
              const company = payloadText(n.payload, 'companyName');
              const request = payloadText(n.payload, 'requestTitle');
              const context = [company, request].filter(Boolean).join(' · ');
              const href = hrefFor(n.type, n.payload, me.data?.role);
              return (
                <button
                  key={n.id}
                  onClick={() => {
                    if (!n.read) markRead.mutate(n.id);
                    if (href) {
                      setOpen(false);
                      router.push(href);
                    }
                  }}
                  className={cn(
                    'flex w-full items-start gap-2.5 border-b border-border px-3 py-2.5 text-left text-sm transition-colors last:border-b-0 hover:bg-secondary',
                    n.read && 'opacity-55',
                  )}
                >
                  <span
                    className={cn(
                      'mt-0.5 grid h-7 w-7 shrink-0 place-items-center rounded-full',
                      n.read ? 'bg-surface-2 text-muted-2' : 'bg-walnut-soft text-walnut',
                    )}
                  >
                    <Icon className="h-3.5 w-3.5" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="flex items-baseline justify-between gap-2">
                      <span className="font-medium">
                        {notificationTitle(t, n.type, n.payload)}
                      </span>
                      <span className="shrink-0 font-mono text-micro text-muted-2">
                        {relTime(n.createdAt)}
                      </span>
                    </span>
                    {context && (
                      <span className="mt-0.5 block truncate text-xs text-muted-foreground">
                        {context}
                      </span>
                    )}
                  </span>
                  {!n.read && <span className="mt-2 h-2 w-2 shrink-0 rounded-full bg-walnut" />}
                </button>
              );
            })}
          </div>
          {/* preferinta de emailuri (Q4, idee 5) */}
          {emailPref.isSuccess && (
            <label className="flex cursor-pointer items-center justify-between gap-2 border-t border-border px-3 py-2.5 text-xs text-muted-foreground">
              <span className="inline-flex items-center gap-1.5">
                <Mail className="h-3.5 w-3.5" />
                {t('emailToggle')}
              </span>
              <input
                type="checkbox"
                checked={emailPref.data.enabled}
                disabled={setEmailPref.isPending}
                onChange={(e) => setEmailPref.mutate(e.target.checked)}
                className="h-4 w-4 accent-[hsl(var(--walnut))]"
              />
            </label>
          )}
        </div>
      </PopoverContent>
    </Popover>
  );
}

// Loc rezervat pentru clopotel cat useMe e pending (latimea barei nu sare)
export function BellPlaceholder() {
  return (
    <span
      aria-hidden
      className="grid h-10 w-10 shrink-0 place-items-center rounded-md border border-border-2 bg-surface text-muted-foreground"
    >
      <Bell className="size-[18px]" />
    </span>
  );
}
