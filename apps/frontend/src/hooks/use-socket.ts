'use client';

import { useEffect } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { io, type Socket } from 'socket.io-client';
import { refreshSession } from '@/lib/api';
import { realtimeSocket } from '@/lib/realtime';
import { signalSessionLost } from '@/lib/session-lost';

// Socket.IO pe acelasi cookie httpOnly (invarianta 3.5). La auth_expired → reconectare
// (api.ts face refresh-ul pe requesturile REST). URL-ul = baza fara prefixul /api/v1.
const SOCKET_URL = (process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3001/api/v1').replace(
  /\/api\/v1\/?$/,
  '',
);

function getSocket(): Socket {
  // Baza relativa (API proxied prin Next in prod) → same-origin: io() fara URL
  return realtimeSocket(() =>
    SOCKET_URL ? io(SOCKET_URL, { withCredentials: true, autoConnect: true }) : io({ withCredentials: true, autoConnect: true }),
  );
}

// Aboneaza-te la evenimentele de domeniu si invalideaza cache-ul TanStack (single source of
// truth, 3.6). Invalidare larga pe ['chat'] / ['quotes'] — suficient pentru MVP.
export function useRealtimeSync(): void {
  const qc = useQueryClient();
  useEffect(() => {
    let disposed = false;
    let recovering = false;
    const s = getSocket();
    if (!s.connected) s.connect();

    // Pagina cererii (cu „Cine vede cererea” si intervalul de pret) si intrebarile firmelor la ea. Doar cererea din
    // eveniment: schimbarea de status se trimite tuturor celor conectati. Fara id, toate.
    const refreshRequest = (about?: { requestId?: string }) => {
      const only = about?.requestId ? [about.requestId] : [];
      qc.invalidateQueries({ queryKey: ['request', ...only] });
      qc.invalidateQueries({ queryKey: ['lifecycle', 'clarifications', 'request', ...only] });
    };
    const onMessage = () => {
      qc.invalidateQueries({ queryKey: ['chat'] });
      qc.invalidateQueries({ queryKey: ['notifications'] });
    };
    // o oferta noua vine singura, fara request.status_changed: pagina cererii, „acasă” si lista se refac tot de aici
    const onQuote = (about?: { requestId?: string }) => {
      refreshRequest(about);
      qc.invalidateQueries({ queryKey: ['requests'] });
      qc.invalidateQueries({ queryKey: ['quotes'] });
      qc.invalidateQueries({ queryKey: ['chat'] });
      qc.invalidateQueries({ queryKey: ['notifications'] });
    };
    // claim nou / schimbare de status: parcursul cererii + marketplace se refac
    const onRequestChange = (about?: { requestId?: string }) => {
      refreshRequest(about);
      qc.invalidateQueries({ queryKey: ['requests'] });
      qc.invalidateQueries({ queryKey: ['marketplace'] });
      qc.invalidateQueries({ queryKey: ['chat'] });
      qc.invalidateQueries({ queryKey: ['notifications'] });
    };
    // colegii vad pe loc cererea preluata de unul dintre ei. Doar aici: schimbarea de status ajunge la toti cei conectati
    const onClaimCreated = (about?: { requestId?: string }) => {
      onRequestChange(about);
      qc.invalidateQueries({ queryKey: ['claims'] });
    };
    const onAuthExpired = async () => {
      if (recovering) return;
      recovering = true;
      s.disconnect();
      const refreshed = await refreshSession();
      recovering = false;
      if (disposed) return;
      if (refreshed) s.connect();
      else {
        // f3: deconectarea de pe alt dispozitiv se anunta pe loc — acelasi semnal ca in api.ts
        // (ascultatorul global duce la login). Intai semnalul: el verifica „cine sunt eu” din cache.
        signalSessionLost({ source: 'socket' });
        qc.removeQueries({ predicate: (query) => query.queryKey[0] !== 'auth' });
        void qc.invalidateQueries({ queryKey: ['auth'] });
      }
    };
    // L1 (audit 2026-08-23): evenimentele tintite noi — clopotelul si listele se
    // actualizeaza live, nu la poll-ul de 30s. Invalidare larga per familie de chei.
    const onClaimClosed = () => {
      qc.invalidateQueries({ queryKey: ['claims'] });
      qc.invalidateQueries({ queryKey: ['quotes'] });
      qc.invalidateQueries({ queryKey: ['requests'] });
      qc.invalidateQueries({ queryKey: ['request'] });
      qc.invalidateQueries({ queryKey: ['marketplace'] });
      qc.invalidateQueries({ queryKey: ['chat'] });
      qc.invalidateQueries({ queryKey: ['billing'] });
      qc.invalidateQueries({ queryKey: ['lifecycle'] });
      qc.invalidateQueries({ queryKey: ['company', 'dashboard-stats'] });
      qc.invalidateQueries({ queryKey: ['notifications'] });
    };
    // E-admin-platform-44: termene apropiate pe preluari (atribuire +30 min, SLA 24h) —
    // lista de preluari si "De facut acum" din dashboardul firmei se refac.
    const onClaimDeadline = () => {
      qc.invalidateQueries({ queryKey: ['claims'] });
      qc.invalidateQueries({ queryKey: ['company', 'dashboard-stats'] });
      qc.invalidateQueries({ queryKey: ['notifications'] });
    };
    const onDelivery = () => {
      qc.invalidateQueries({ queryKey: ['requests'] });
      qc.invalidateQueries({ queryKey: ['request'] });
      qc.invalidateQueries({ queryKey: ['claims'] });
      qc.invalidateQueries({ queryKey: ['fulfillment'] });
      qc.invalidateQueries({ queryKey: ['notifications'] });
    };
    const onCompany = () => {
      qc.invalidateQueries({ queryKey: ['company'] });
      qc.invalidateQueries({ queryKey: ['auth'] });
      qc.invalidateQueries({ queryKey: ['penalties'] });
      qc.invalidateQueries({ queryKey: ['marketplace'] });
      qc.invalidateQueries({ queryKey: ['notifications'] });
    };
    const onBilling = () => {
      qc.invalidateQueries({ queryKey: ['billing'] });
      // D-OR-41: contoarele AI din Ofertare, ca o plata confirmata sa porneasca chatul fara reincarcare (doar ele, nu proiectele)
      qc.invalidateQueries({ queryKey: ['quoting', 'ai-usage'] });
      qc.invalidateQueries({ queryKey: ['quoting', 'ai-chat3d-usage'] });
      qc.invalidateQueries({ queryKey: ['notifications'] });
    };
    const onBell = () => {
      qc.invalidateQueries({ queryKey: ['notifications'] });
    };
    // E-company-24: firma a apasat "Am platit" → lista de plati a adminului se reface
    const onAdminPayments = () => {
      qc.invalidateQueries({ queryKey: ['admin', 'payments'] });
      qc.invalidateQueries({ queryKey: ['notifications'] });
    };
    // E-admin-platform-3: proiect acceptat (raport / raspuns / anulare / termene) — fisa
    // clientului, fisa de lucru a firmei, cazul raportat si lista admin se refac.
    const onProject = () => {
      qc.invalidateQueries({ queryKey: ['requests'] });
      qc.invalidateQueries({ queryKey: ['request'] });
      qc.invalidateQueries({ queryKey: ['quotes'] });
      qc.invalidateQueries({ queryKey: ['claims'] });
      qc.invalidateQueries({ queryKey: ['fulfillment'] });
      qc.invalidateQueries({ queryKey: ['admin', 'requests'] });
      qc.invalidateQueries({ queryKey: ['notifications'] });
    };

    const onNewInArea = () => {
      qc.invalidateQueries({ queryKey: ['marketplace'] });
      qc.invalidateQueries({ queryKey: ['notifications'] });
    };
    // prefixul ['lifecycle'] acopera ['lifecycle','clarifications',…] (client + fisa firmei) si
    // ['lifecycle','request-changes',claimSlotId] (caseta „Cererea a fost modificata”)
    const onClarification = () => {
      qc.invalidateQueries({ queryKey: ['lifecycle'] });
      qc.invalidateQueries({ queryKey: ['requests'] });
      qc.invalidateQueries({ queryKey: ['request'] });
      qc.invalidateQueries({ queryKey: ['claims'] });
      qc.invalidateQueries({ queryKey: ['notifications'] });
    };

    s.on('message.created', onMessage);
    s.on('quote.created', onQuote);
    s.on('quote.updated', onQuote);
    s.on('quote.accepted', onQuote);
    s.on('claim.created', onClaimCreated);
    s.on('request.status_changed', onRequestChange);
    s.on('claim.withdrawn', onClaimClosed);
    s.on('withdrawal.decided', onClaimClosed);
    s.on('withdrawal.reminder', onBell);
    s.on('delivery.marked', onDelivery);
    s.on('delivery.confirmed', onDelivery);
    s.on('delivery.autocompleted', onDelivery);
    s.on('review.created', onDelivery);
    s.on('dispute.decided', onDelivery);
    // e1-2: firma a bifat o etapa de executie → panoul „Ce urmeaza” al clientului se reface
    s.on('execution.stage_updated', onDelivery);
    s.on('request.expired', onRequestChange);
    s.on('request.expiry_reminder', onRequestChange);
    // e4: o firma a renuntat — caseta "Cine vede cererea", oferta, conversatia si intrebarea ei, clopotelul clientului
    s.on('request.company_withdrew', onClaimClosed);
    s.on('claim.assign_warning', onClaimDeadline);
    s.on('sla.expiring_soon', onClaimDeadline);
    s.on('company.approved', onCompany);
    s.on('company.rejected', onCompany);
    s.on('company.suspended', onCompany);
    s.on('company.unsuspended', onCompany);
    s.on('penalty.applied', onCompany);
    // h1 (etapa 11): colegul adaugat in firma → datele firmei, contul si clopotelul
    s.on('company.member_added', onCompany);
    s.on('payment.confirmed', onBilling);
    s.on('subscription.expiring', onBilling);
    // E-company-24: transfer bancar (date de plata, reminder, anulare automata) + "Am platit" (admin)
    s.on('payment.transfer_instructions', onBilling);
    s.on('payment.transfer_reminder', onBilling);
    s.on('payment.auto_cancelled', onBilling);
    s.on('payment.marked_paid', onAdminPayments);
    s.on('company.submitted', onBell);
    s.on('payment.pending', onBell);
    s.on('dispute.opened', onBell);
    // E-admin-platform-15: alerta zilnica ledger vs portofel (admini)
    s.on('credits.ledger_mismatch', onBell);
    s.on('exchange_rate.stale', onBell);
    // a6: cerere publicata fara nicio firma in zona (admini)
    s.on('request.no_coverage', onBell);
    // g4: PDF-urile nu se pot genera (admini, o data pe zi)
    s.on('documents.pdf_failed', onBell);
    s.on('quote.expired', onQuote);
    s.on('quote.extension_requested', onQuote);
    s.on('quote.expired_closed', onClaimClosed);
    // a4: refuzul clientului inchide locul firmei — oferta, preluarile, conversatia si clopotelul se refac
    s.on('quote.declined', onClaimClosed);
    s.on('project.case_opened', onProject);
    s.on('project.case_responded', onProject);
    s.on('project.case_dismissed', onProject);
    s.on('project.cancelled', onProject);
    s.on('project.delivery_reminder', onProject);
    s.on('project.overdue', onProject);
    // g1 (etapa 9): cerere noua in zona firmei → lista marketplace + clopotelul
    s.on('request.new_in_area', onNewInArea);
    // e3 (etapa 9): intrebare / raspuns / editare dupa preluare → fisa cererii, preluarea, clopotelul
    s.on('clarification.asked', onClarification);
    s.on('clarification.answered', onClarification);
    s.on('request.edited_after_claim', onClarification);
    s.on('auth_expired', onAuthExpired);

    return () => {
      disposed = true;
      s.off('message.created', onMessage);
      s.off('quote.created', onQuote);
      s.off('quote.updated', onQuote);
      s.off('quote.accepted', onQuote);
      s.off('claim.created', onClaimCreated);
      s.off('request.status_changed', onRequestChange);
      s.off('claim.withdrawn', onClaimClosed);
      s.off('withdrawal.decided', onClaimClosed);
      s.off('withdrawal.reminder', onBell);
      s.off('delivery.marked', onDelivery);
      s.off('delivery.confirmed', onDelivery);
      s.off('delivery.autocompleted', onDelivery);
      s.off('review.created', onDelivery);
      s.off('dispute.decided', onDelivery);
      s.off('execution.stage_updated', onDelivery);
      s.off('request.expired', onRequestChange);
      s.off('request.expiry_reminder', onRequestChange);
      s.off('request.company_withdrew', onClaimClosed);
      s.off('claim.assign_warning', onClaimDeadline);
      s.off('sla.expiring_soon', onClaimDeadline);
      s.off('company.approved', onCompany);
      s.off('company.rejected', onCompany);
      s.off('company.suspended', onCompany);
      s.off('company.unsuspended', onCompany);
      s.off('penalty.applied', onCompany);
      s.off('company.member_added', onCompany);
      s.off('payment.confirmed', onBilling);
      s.off('subscription.expiring', onBilling);
      s.off('payment.transfer_instructions', onBilling);
      s.off('payment.transfer_reminder', onBilling);
      s.off('payment.auto_cancelled', onBilling);
      s.off('payment.marked_paid', onAdminPayments);
      s.off('company.submitted', onBell);
      s.off('payment.pending', onBell);
      s.off('dispute.opened', onBell);
      s.off('credits.ledger_mismatch', onBell);
      s.off('exchange_rate.stale', onBell);
      s.off('request.no_coverage', onBell);
      s.off('documents.pdf_failed', onBell);
      s.off('quote.expired', onQuote);
      s.off('quote.extension_requested', onQuote);
      s.off('quote.expired_closed', onClaimClosed);
      s.off('quote.declined', onClaimClosed);
      s.off('project.case_opened', onProject);
      s.off('project.case_responded', onProject);
      s.off('project.case_dismissed', onProject);
      s.off('project.cancelled', onProject);
      s.off('project.delivery_reminder', onProject);
      s.off('project.overdue', onProject);
      s.off('request.new_in_area', onNewInArea);
      s.off('clarification.asked', onClarification);
      s.off('clarification.answered', onClarification);
      s.off('request.edited_after_claim', onClarification);
      s.off('auth_expired', onAuthExpired);
    };
  }, [qc]);
}
