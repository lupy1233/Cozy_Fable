'use client';

import type { ChatThreadDto } from '@marketplace/shared';
import { ArrowLeft } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useEffect, useRef, useState } from 'react';
import { plainContactText } from '@/lib/contact-mask';
import { RoleOnlyScreen, useRequireAuth } from '@/lib/require-auth';
import { useTeamThread, useThreads } from '@/hooks/use-chat';
import { useMyClaims } from '@/hooks/use-marketplace';
import { useRealtimeSync } from '@/hooks/use-socket';
import { useRelativeTime } from '@/lib/relative-time';
import { useSlaDateFormat } from '@/lib/sla-deadline';
import { ContactSafeText } from '@/components/ui/contact-safe-text';
import { cn } from '@/lib/utils';
import { ChatPanel } from '../../_components/chat-panel';
import { NavCount } from '../../_console/sidebar';
import { FirmLoading } from '../../_firm/firm-loading';
import { Badge, BtnLink, Empty, IconBtn, Loading, PageHead, SearchInput } from '../../admin/_ui';
import { AccessBlocked } from '../_components/access-blocked';
import { claimTone } from '../_components/claim-tone';

// cautare fara diacritice si fara majuscule ("bucatarie" gaseste "Bucătărie")
const fold = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase();

// Mesagerie firma (PO r6, design 2026-11): toate conversatiile cu clientii intr-un singur loc,
// master-detail — lista (cu cautare si necitite) in stanga, conversatia aleasa in dreapta.
// Pe mobil lista si conversatia sunt ecrane succesive. "Echipa firmei" = chatul intern al
// firmei (toti membrii, fara client).
export default function CompanyMessagesPage() {
  const t = useTranslations('Messages');
  const tm = useTranslations('Marketplace');
  // f4: fara sesiune → login cu intoarcere; alt rol → ecranul de acces
  const auth = useRequireAuth('COMPANY_USER');
  const me = auth.me;
  const threads = useThreads('company');
  // preluarile firmei: termenul ofertei din antetul conversatiei (legat prin claimSlotId)
  const claims = useMyClaims();
  const fmtSla = useSlaDateFormat();
  const [tab, setTab] = useState<'clients' | 'team'>('clients');
  const team = useTeamThread(me.data?.role === 'COMPANY_USER');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  // mesajele incepute, pe conversatie: panoul se monteaza din nou la fiecare conversatie deschisa
  const drafts = useRef(new Map<string, string>());
  useRealtimeSync();

  // La prima incarcare se deschide singura prima conversatie cu necitite, altfel prima din
  // lista — doar pe desktop; pe mobil utilizatorul alege explicit, ca sa nu sara direct intr-un
  // chat. O singura data: dupa ce conversatia e citita, selectia nu mai sare la urmatoarea.
  const autoPicked = useRef(false);
  useEffect(() => {
    const data = threads.data;
    if (autoPicked.current || !data || data.length === 0) return;
    autoPicked.current = true;
    if (!window.matchMedia('(min-width: 1051px)').matches) return;
    const first = data.find((th) => th.unreadCount > 0) ?? data[0];
    if (first) setSelectedId(first.id);
  }, [threads.data]);

  const list = threads.data ?? [];
  const selected = list.find((th) => th.id === selectedId) ?? null;
  const needle = fold(query.trim());
  const visible = needle ? list.filter((th) => fold(th.requestTitle || '').includes(needle)) : list;
  const unreadClients = list.reduce((n, th) => n + th.unreadCount, 0);
  const unreadTeam = team.data?.unreadCount ?? 0;

  if (auth.status === 'wrongRole') return <RoleOnlyScreen role="COMPANY_USER" />;
  if (auth.status === 'loading' || threads.isPending) return <FirmLoading />;
  // 403/404 (firma neaprobata / suspendata / fara abonament) → ecran de blocaj, nu pagina goala
  if (threads.isError) {
    return (
      <>
        <PageHead title={t('title')} />
        <AccessBlocked error={threads.error} onRetry={() => void threads.refetch()} />
      </>
    );
  }

  // termenul ofertei (SLA) pentru conversatia aleasa — doar cat preluarea e activa si SLA-ul curge
  const selectedClaim = selected ? claims.data?.find((cl) => cl.id === selected.claimSlotId) : undefined;
  const offerDue =
    selectedClaim && selectedClaim.status === 'ACTIVE' && selectedClaim.slaDeadlineAt && !selectedClaim.slaPaused
      ? t('offerDue', { date: fmtSla(selectedClaim.slaDeadlineAt) })
      : null;
  const selectedMeta = [offerDue, selected?.readOnly ? t('readOnly') : null].filter(Boolean).join(' · ');

  const tabs = [
    { value: 'clients' as const, label: t('tabClients'), unread: unreadClients },
    { value: 'team' as const, label: t('tabTeam'), unread: unreadTeam },
  ];

  return (
    <>
      <PageHead title={t('title')} note={t('subtitle')}>
        <div className="adm-flex adm-wrap" role="group" aria-label={t('tabsLabel')}>
          {tabs.map(({ value, label, unread }) => (
            <button
              key={value}
              type="button"
              aria-pressed={tab === value}
              className={cn('adm-tag', tab === value && 'adm-selected')}
              onClick={() => setTab(value)}
            >
              {label}
              {unread > 0 && <span className="adm-tagnote">{t('newCount', { n: unread })}</span>}
            </button>
          ))}
        </div>
      </PageHead>

      {tab === 'team' ? (
        <div className="adm-stack adm-chat">
          <p>{t('teamHint')}</p>
          {team.data ? (
            <ChatPanel
              initialText={drafts.current.get(team.data.id)}
              onTextChange={(text) => drafts.current.set(team.data!.id, text)}
              threadId={team.data.id}
              mode="company"
              messagesClassName="min-h-[360px] max-h-[60vh]"
            />
          ) : team.isError ? (
            <AccessBlocked error={team.error} onRetry={() => void team.refetch()} />
          ) : (
            <Loading rows={4} />
          )}
        </div>
      ) : list.length === 0 ? (
        <Empty title={t('empty')} />
      ) : (
        <div className={cn('adm-inbox', selected && 'adm-reading')}>
          {/* lista conversatiilor — pe mobil se ascunde cand una e deschisa */}
          <section aria-label={t('listLabel')} className="adm-card adm-threads">
            <SearchInput label={t('searchLabel')} placeholder={t('searchPlaceholder')} value={query} onChange={(e) => setQuery(e.target.value)} />
            {visible.length === 0 ? (
              <p className="adm-empty">{t('searchEmpty')}</p>
            ) : (
              <ul>
                {visible.map((th) => (
                  <ThreadRow key={th.id} thread={th} active={th.id === selected?.id} onOpen={() => setSelectedId(th.id)} />
                ))}
              </ul>
            )}
          </section>

          {/* conversatia aleasa */}
          <section aria-label={selected ? t('threadLabel', { title: plainContactText(selected.requestTitle || '—') }) : undefined} className="adm-thread adm-chat">
            {selected ? (
              <>
                <div className="adm-card adm-threadhead">
                  <IconBtn label={t('backToList')} className="adm-backtolist" onClick={() => setSelectedId(null)}>
                    <ArrowLeft size={20} />
                  </IconBtn>
                  <div className="adm-grow">
                    <h2>{selected.requestTitle ? <ContactSafeText text={selected.requestTitle} /> : '—'}</h2>
                    {selectedMeta && <small>{selectedMeta}</small>}
                  </div>
                  <div className="adm-actions">
                    <Badge tone={claimTone(selected.claimStatus)} dot>
                      {tm(`claimStatus.${selected.claimStatus}`)}
                    </Badge>
                    <BtnLink href={`/marketplace/claims/${selected.claimSlotId}`}>{t('openClaim')}</BtnLink>
                  </div>
                </div>
                {/* key: ce s-a scris ramane la conversatia lui; intoarsa la ea, firma il gaseste cum l-a lasat */}
                <ChatPanel
                  key={selected.id}
                  initialText={drafts.current.get(selected.id)}
                  onTextChange={(text) => drafts.current.set(selected.id, text)}
                  threadId={selected.id}
                  mode="company"
                  readOnly={selected.readOnly}
                  messagesClassName="min-h-[360px] max-h-[60vh]"
                />
              </>
            ) : (
              <Empty title={t('pickThread')} />
            )}
          </section>
        </div>
      )}
    </>
  );
}

function ThreadRow({ thread, active, onOpen }: { thread: ChatThreadDto; active: boolean; onOpen: () => void }) {
  const t = useTranslations('Messages');
  const tm = useTranslations('Marketplace');
  const relTime = useRelativeTime();
  const last = thread.lastMessage;
  return (
    <li>
      <button type="button" onClick={onOpen} aria-current={active ? 'true' : undefined} className="adm-threadrow">
        <span className="adm-between">
          <b>{thread.requestTitle ? <ContactSafeText text={thread.requestTitle} /> : '—'}</b>
          {last && <small>{relTime(last.createdAt)}</small>}
        </span>
        <small>
          {tm(`claimStatus.${thread.claimStatus}`)}
          {thread.readOnly && ` · ${t('readOnly')}`}
        </small>
        <span className="adm-between">
          <span className="adm-threadlast">
            {last ? (
              <>
                {last.senderRole === 'CLIENT' ? t('fromClient') : t('fromUs')}: {last.body ? <ContactSafeText text={last.body} /> : t('attachmentOnly')}
              </>
            ) : (
              t('noMessagesYet')
            )}
          </span>
          <NavCount count={thread.unreadCount} label={tm('myClaims.newMessages', { n: thread.unreadCount })} />
        </span>
      </button>
    </li>
  );
}
