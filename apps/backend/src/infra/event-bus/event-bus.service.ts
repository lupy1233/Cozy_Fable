import { InjectQueue } from '@nestjs/bullmq';
import { Injectable, Logger } from '@nestjs/common';
import { Queue } from 'bullmq';
import { randomUUID } from 'node:crypto';
import { safeErrorSummary } from '../../common/logging/safe-error';
import { maskFreeText } from '../../common/privacy/contact-masking';
import { QUEUE_NOTIFICATIONS } from '../queues/queues.module';
import { EventsGateway } from './events.gateway';

export type DomainEvent =
  | 'claim.created'
  | 'claim.withdrawn'
  | 'quote.created'
  | 'quote.updated'
  | 'quote.accepted'
  | 'message.created'
  | 'request.status_changed'
  | 'sla.expiring_soon'
  | 'withdrawal.reminder'
  // L1 notificari tintite (audit 2026-08-23): fiecare moment vizibil utilizatorului are tip
  // distinct + targetUserIds — NU refolosi request.status_changed generic (broadcastul se
  // arunca la persistare). Vezi IMPACT eveniment nou in Codex.
  | 'company.approved'
  | 'company.rejected'
  | 'company.suspended'
  | 'penalty.applied'
  | 'delivery.marked'
  | 'delivery.confirmed'
  | 'review.created'
  | 'request.expired'
  | 'withdrawal.decided'
  | 'payment.confirmed'
  | 'subscription.expiring'
  // Pasul 5 (audit 2026-08-23): iesiri din fundaturi + notificari admin
  | 'delivery.autocompleted'
  | 'company.unsuspended'
  | 'company.submitted'
  | 'payment.pending'
  | 'dispute.opened'
  // Pasul 6 (audit 2026-08-23): moderare + blocari
  | 'dispute.decided'
  // E-admin-platform-3: proiect acceptat blocat / anulat, termene de livrare, oferte expirate
  | 'project.case_opened'
  | 'project.case_responded'
  | 'project.case_dismissed'
  | 'project.cancelled'
  | 'project.delivery_reminder'
  | 'project.overdue'
  | 'quote.expired'
  | 'quote.expired_closed'
  | 'quote.extension_requested'
  // a4 (2026-11-13): clientul a refuzat oferta (doar membrii firmei; clopotel + e-mail)
  | 'quote.declined'
  // E-admin-platform-44: termene apropiate
  | 'request.expiry_reminder'
  | 'claim.assign_warning'
  // E-admin-platform-15: verificarea zilnica ledger vs portofel a gasit neconcordante (admini)
  | 'credits.ledger_mismatch'
  // 2026-12-10: cursul euro de la BNR a ramas vechi (doar adminii; clopotel o data pe zi, fara e-mail)
  | 'exchange_rate.stale'
  // E-company-24: plata prin transfer bancar — date de plata + proforma, reminder, anulare
  // automata (OWNER/MANAGER) si "Am platit" (admini)
  | 'payment.transfer_instructions'
  | 'payment.transfer_reminder'
  | 'payment.auto_cancelled'
  | 'payment.marked_paid'
  // e1-2 (etapa 5): firma a bifat o etapa de executie (doar clientul; clopotel, fara e-mail)
  | 'execution.stage_updated'
  // a6 (etapa 5): cerere publicata fara nicio firma pe raza (doar adminii; clopotel + e-mail)
  | 'request.no_coverage'
  // g4 (etapa 7): un PDF (oferta / proforma / factura) nu s-a putut genera (doar adminii;
  // clopotel o data pe zi, fara e-mail)
  | 'documents.pdf_failed'
  // e4 (etapa 7): o firma a renuntat la preluare — doar clientul (clopotel + e-mail)
  | 'request.company_withdrew'
  // g1 (etapa 9): cererea a fost publicata — doar clientul (e-mail, fara clopotel)
  | 'request.published'
  // PL-3 (D-OR-36): un client a ales ca inspiratie o lucrare din portofoliul firmei — proprietarul si managerii (doar e-mail)
  | 'inspiration.portfolio_used'
  // PL-3: cerere noua prin formularul cu brandul firmei (doar la ea)
  | 'request.direct_received'
  // g1 (etapa 9): cerere noua in zona firmei — membrii firmelor care o vad (clopotel cand
  // le devine vizibila; e-mailul e rezumatul zilnic, nu acest eveniment)
  | 'request.new_in_area'
  // e3 (etapa 9): intrebarea firmei (→ clientul) si raspunsul clientului (→ firma);
  // editarea cererii dupa preluare (→ firmele cu preluare activa). Clopotel + e-mail.
  | 'clarification.asked'
  | 'clarification.answered'
  | 'request.edited_after_claim'
  // h1 (etapa 11): un coleg a fost adaugat in firma — doar colegul adaugat (clopotel + e-mail)
  | 'company.member_added'
  // OR-5: o citire AI (schita / propunere din cerere) s-a terminat — doar cel care a cerut-o (contorul din interfata);
  // fara continut, fara clopotel (actorul nu-si primeste propria notificare)
  | 'quoting.ai_read.completed';

// Invarianta 3.5: TOATE evenimentele trec prin publish() —
// emite pe Socket.IO si pune in coada de notificari. Controllerele nu emit direct.
@Injectable()
export class EventBusService {
  private readonly logger = new Logger(EventBusService.name);

  constructor(
    private readonly gateway: EventsGateway,
    @InjectQueue(QUEUE_NOTIFICATIONS) private readonly notificationsQueue: Queue,
  ) {}

  // targetUserIds: daca e dat, evenimentul se emite DOAR catre camerele `user:{id}` ale
  // participantilor (chat/oferte sunt private — invarianta 3.5 + confidentialitate 4.14).
  // Lipsa => no-op privat; doar request.status_changed poate fi public.
  async publish(
    event: DomainEvent,
    payload: Record<string, unknown>,
    targetUserIds?: string[],
    eventId: string = randomUUID(),
  ): Promise<void> {
    const unique = targetUserIds && targetUserIds.length > 0 ? [...new Set(targetUserIds)] : null;
    // Singurul eveniment public este invalidarea listei de cereri. Lipsa
    // destinatarilor unui eveniment privat nu acorda drept de broadcast.
    if (!unique && event !== 'request.status_changed') return;
    // g1 (etapa 9): anuntul „cerere noua in zona” ajunge la firme INAINTE de preluare → titlul
    // (rehidratat brut de outbox) se mascheaza ca in lista din marketplace (fara date de contact).
    // PL-2 (D-OR-34): la fel pentru ORICE eveniment — notificarile si e-mailurile nu se mai pot
    // retrage, iar firmele le pot primi in gratia de retragere gratuita (titlul brut ramane pe fisa).
    if (typeof payload.requestTitle === 'string') {
      payload = { ...payload, requestTitle: maskFreeText(payload.requestTitle) };
    }
    await this.gateway.publishToActiveSessions(event, payload, unique);
    // __targets calatoreste in job ca procesorul de notificari sa stie destinatarii (Sprint 9).
    const jobPayload = { ...payload, ...(unique ? { __targets: unique } : {}), ...(eventId ? { __eventId: eventId } : {}) };
    const job = await this.notificationsQueue.add(event, jobPayload, {
      ...(eventId ? { jobId: `event-${eventId}` } : {}),
      removeOnComplete: 1000,
      attempts: 3,
      backoff: { type: 'exponential', delay: 2000 },
    });
    // Intentul DB ramane incomplet pana la finalizarea consumatorului; replay-ul
    // poate relua si un job care si-a epuizat anterior incercarile automate.
    if (await job.getState() === 'failed') await job.retry();
    this.logger.debug(`published ${event}`);
  }

  // Semnal de sesiune (3.13): socketurile sesiunilor revocate primesc auth_expired.
  // Fara `sids` = toate socketurile contului (schimbare/resetare parola, blocare de admin);
  // cu `sids` = doar socketurile acelor sesiuni (login peste limita de 5, logout).
  // Nu e eveniment de domeniu — nu intra in coada. Nu arunca niciodata.
  async emitAuthExpired(userId: string, sids?: string[]): Promise<void> {
    if (!sids) {
      this.gateway.server?.to(`user:${userId}`).emit('auth_expired');
      this.gateway.server?.in(`user:${userId}`).disconnectSockets(true);
      return;
    }
    if (sids.length === 0) return;
    try {
      await this.gateway.expireSessions(userId, sids);
    } catch (e) {
      this.logger.warn(`auth_expired pe sesiuni a esuat: ${safeErrorSummary(e)}`);
    }
  }
}
