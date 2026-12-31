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
import { plainContactText } from '@/lib/contact-mask';
import { useRelativeTime } from '@/lib/relative-time';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { LoadingRegion, Skeleton } from '@/components/ui/skeleton';
import { Switch } from '@/components/ui/switch';

// Clopotelul de notificari (item 5): titlu clar per tip + contextul actiunii
// (firma · cerere) din payload, click = citit + navigare la resursa,
// inchidere la click in afara / Escape (Popover Radix), "marcheaza toate citite".
// 2026-12-28: panoul spune ca se incarca sau ca nu s-a putut incarca (inainte era gol), cele citite se pot citi (nu mai sunt
// sterse cu opacitate), iar tot ce se apasa are cel putin 44 px.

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
  return typeof v === 'string' && v.trim() ? plainContactText(v) : null;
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
  const tl = useTranslations('Common.loadState');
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
          className="relative grid h-11 w-11 shrink-0 place-items-center rounded-md border border-border-2 bg-surface text-foreground transition-colors hover:border-muted-2 lg:h-10 lg:w-10"
          aria-label={count > 0 ? t('titleUnread', { count }) : t('title')}
        >
          <Bell className="size-5 lg:size-[18px]" aria-hidden />
          {count > 0 && (
            <span
              aria-hidden
              className="absolute -right-1 -top-1 flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-crimson px-1 text-meta font-semibold leading-none text-destructive-foreground"
            >
              {count > 9 ? '9+' : count}
            </span>
          )}
        </button>
      </PopoverTrigger>
      <PopoverContent width="lg" align="end" className="p-0" aria-label={t('title')}>
        <div className="flex min-h-[52px] items-center justify-between gap-3 border-b border-border pl-4 pr-1.5">
          <h2 className="heading-card">{t('title')}</h2>
          {count > 0 && (
            <button
              type="button"
              onClick={() => markAll.mutate()}
              disabled={markAll.isPending}
              className="inline-flex min-h-11 items-center rounded-md px-2.5 text-ui font-medium text-walnut transition-colors hover:text-walnut-deep hover:underline disabled:opacity-50"
            >
              {t('markAll')}
            </button>
          )}
        </div>
        <div className="max-h-[min(26rem,calc(100dvh-14rem))] overflow-y-auto overscroll-contain">
          {list.isPending && (
            <LoadingRegion>
              {[0, 1, 2].map((i) => (
                <div key={i} className="flex min-h-[60px] items-center gap-3 border-b border-border px-4 last:border-b-0">
                  <Skeleton className="size-9 shrink-0 rounded-full" />
                  <div className="flex flex-1 flex-col gap-2">
                    <Skeleton className="h-3.5 w-3/5" />
                    <Skeleton className="h-3 w-4/5" />
                  </div>
                </div>
              ))}
            </LoadingRegion>
          )}
          {list.isError && (
            <div role="alert" className="flex flex-col items-center gap-3 px-4 py-7 text-center">
              <p className="text-sm text-ink-2">{t('loadError')}</p>
              <Button type="button" variant="outline" className="h-11" disabled={list.isFetching} onClick={() => void list.refetch()}>
                <RefreshCw aria-hidden />
                {tl('retry')}
              </Button>
            </div>
          )}
          {list.isSuccess && list.data.length === 0 && (
            <div className="flex flex-col items-center gap-3 px-4 py-9 text-center">
              <span aria-hidden className="grid size-11 place-items-center rounded-full bg-walnut-soft text-walnut">
                <Bell className="size-5" />
              </span>
              <p className="text-sm text-muted-foreground">{t('empty')}</p>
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
                type="button"
                onClick={() => {
                  if (!n.read) markRead.mutate(n.id);
                  if (href) {
                    setOpen(false);
                    router.push(href);
                  }
                }}
                className={cn(
                  'flex min-h-[60px] w-full items-center gap-3 border-b border-border px-4 py-2.5 text-left text-sm transition-colors last:border-b-0 hover:bg-surface-2',
                  n.read ? 'text-muted-foreground' : 'text-foreground',
                )}
              >
                <span
                  aria-hidden
                  className={cn(
                    'grid size-9 shrink-0 place-items-center rounded-full',
                    n.read ? 'bg-surface-2 text-muted-foreground' : 'bg-walnut-soft text-walnut',
                  )}
                >
                  <Icon className="size-4" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="flex items-baseline justify-between gap-3">
                    <span className={cn('leading-snug', !n.read && 'font-semibold')}>{notificationTitle(t, n.type, n.payload)}</span>
                    <span className="shrink-0 whitespace-nowrap text-xs text-muted-foreground">{relTime(n.createdAt)}</span>
                  </span>
                  {context && <span className="mt-0.5 block truncate text-ui text-muted-foreground">{context}</span>}
                </span>
                {!n.read && (
                  <span className="size-2 shrink-0 rounded-full bg-walnut">
                    <span className="sr-only">{t('unread')}</span>
                  </span>
                )}
              </button>
            );
          })}
        </div>
        {/* preferinta de emailuri (Q4, idee 5) */}
        {emailPref.isSuccess && (
          <div className="flex min-h-[52px] items-center justify-between gap-3 border-t border-border bg-surface-2 px-4 text-ui text-ink-2">
            <span className="inline-flex items-center gap-2">
              <Mail className="size-4 text-muted-foreground" aria-hidden />
              {t('emailToggle')}
            </span>
            <Switch
              aria-label={t('emailToggle')}
              checked={emailPref.data.enabled}
              disabled={setEmailPref.isPending}
              onCheckedChange={(on) => setEmailPref.mutate(on)}
              // comutatorul are 20 px; tinta de atins creste nevazut in jurul lui
              className="after:absolute after:-inset-3 after:content-['']"
            />
          </div>
        )}
      </PopoverContent>
    </Popover>
  );
}

// Loc rezervat pentru clopotel cat useMe e pending (latimea barei nu sare)
export function BellPlaceholder() {
  return (
    <span
      aria-hidden
      className="grid h-11 w-11 shrink-0 place-items-center rounded-md border border-border-2 bg-surface text-muted-foreground lg:h-10 lg:w-10"
    >
      <Bell className="size-5 lg:size-[18px]" />
    </span>
  );
}
