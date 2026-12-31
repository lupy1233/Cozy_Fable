import { createHash } from 'node:crypto';
import { applyDecorators, UseGuards, type ExecutionContext } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { clientIpSourceOf, type ClientIpSource } from '../../common/http/client-ip';
import { UserThrottlerGuard } from '../../common/throttler/client-ip-throttler.guard';

// OR-4 punctul 1, runda 2 (R6, hotarat de coordonator): rutele pe care spatiul de lucru le cheama des au limita pe
// MEMBRU (cheie pe id-ul utilizatorului, UserThrottlerGuard dupa JWT), pe minut si separat pe ruta. Garda globala
// (ClientIpThrottlerGuard, inaintea JWT, fara membru) numara pe IP doar ca plafon de siguranta:
// - cu IP-ul din antetul de incredere (TRUSTED_CLIENT_IP_HEADER): un birou cu ~20 de membri in spatele aceluiasi IP,
//   fiecare la limita lui, trece;
// - fara antet, IP-ul proxy-ului e al tuturor vizitatorilor (contorul e al platformei): plafonul e doar impotriva unui
//   val de cereri (100 de membri la limita lor), limita reala ramane cea pe membru.
// Limitele pe membru stau peste ce trimite interfata (docs/19, „Limitele spatiului de lucru”):
// - calculul si inghetarea: 20 (interfata: cel mult 15 calcule pe minut, cu 3 s intre ele);
// - salvarea ciornei: 60 (salvarea automata pleaca la 1,5 s dupa ultima editare, cel mult ~40 pe minut); aceeasi limita, cu contorul
//   ei, la raspunsurile firmei (docs/23 §11): o apasare = o cerere, si cand confirma toate intrebarile deodata;
// - accesul: 30 (o citire pe minut pe fila si la revenirea in fereastra);
// - proiectul si datele motorului: 30 / 20 (la deschidere, la revenirea in fereastra, dupa un conflict, la 10 min);
// - documentele (OR-4 2b): 10 generari pe minut (fiecare porneste Chrome pentru PDF sau recalculeaza debitarea).
export const QUOTING_MEMBER_LIMITS = { pricing: 20, draftSave: 60, access: 30, projectRead: 30, engineRead: 20, documents: 10, aiRead: 6, aiChat: 10 } as const;
export const QUOTING_OFFICE_IP_MEMBERS = 20;
export const QUOTING_SHARED_IP_MEMBERS = 100;
export const QUOTING_THROTTLE_TTL_MS = 60_000;

type LimitRequest = { user?: { sub?: string }; clientIpSource?: ClientIpSource };
export type QuotingLimit = ((context: ExecutionContext) => number) & { perMember: number };

// Limita pe cerere: membrul (dupa JWT) are limita lui; fara membru (garda globala) plafonul pe IP.
export function quotingMemberLimit(perMember: number): QuotingLimit {
  const fn = (context: ExecutionContext): number => {
    const req = context.switchToHttp().getRequest<LimitRequest>();
    if (req.user?.sub) return perMember;
    return perMember * (clientIpSourceOf(req) === 'header' ? QUOTING_OFFICE_IP_MEMBERS : QUOTING_SHARED_IP_MEMBERS);
  };
  return Object.assign(fn, { perMember });
}

export const quotingPricingLimit = quotingMemberLimit(QUOTING_MEMBER_LIMITS.pricing);
export const quotingDraftSaveLimit = quotingMemberLimit(QUOTING_MEMBER_LIMITS.draftSave);
export const quotingAccessLimit = quotingMemberLimit(QUOTING_MEMBER_LIMITS.access);
export const quotingProjectReadLimit = quotingMemberLimit(QUOTING_MEMBER_LIMITS.projectRead);
export const quotingEngineReadLimit = quotingMemberLimit(QUOTING_MEMBER_LIMITS.engineRead);

// OR-4 etapa 2a, runda 1: estimarea pe metru (POST /projects/:id/estimate) e acelasi calcul al motorului ca /calculate,
// deci acelasi buget: cele doua rute numara in acelasi contor (pe membru si in plafonul pe IP). Fara un contor comun,
// cheia limitatorului contine numele rutei si fiecare ruta ar avea limita ei (40 de calcule pe minut in loc de 20).
export const QUOTING_PRICING_BUCKET = 'quoting-pricing';

// Limita pe membru + plafonul pe IP pe o ruta. Garda per membru se adauga DUPA garzile rutei / clasei. Cu `bucket`, rutele
// care il dau impart acelasi contor (cheia: contorul, numele limitei si membrul / IP-ul — fara clasa si metoda).
export function QuotingMemberThrottle(limit: QuotingLimit, bucket?: string) {
  const generateKey = bucket
    ? (_context: ExecutionContext, tracker: string, name: string) => createHash('sha256').update(`${bucket}-${name}-${tracker}`).digest('hex')
    : undefined;
  return applyDecorators(Throttle({ default: { limit, ttl: QUOTING_THROTTLE_TTL_MS, ...(generateKey ? { generateKey } : {}) } }), UseGuards(UserThrottlerGuard));
}
// OR-4 2b: generarea documentelor (Chrome pentru PDF, motorul pentru debitare / necesar) — 10 pe minut pe membru; interfata
// genereaza un document la un clic
export const quotingDocumentsLimit = quotingMemberLimit(QUOTING_MEMBER_LIMITS.documents);
// OR-5: citirile AI (schita / propunerea din cerere) — 6 pe minut pe membru, contor comun; limita lunara e oricum a planului
export const QUOTING_AI_BUCKET = 'quoting-ai';
export const quotingAiReadLimit = quotingMemberLimit(QUOTING_MEMBER_LIMITS.aiRead);
// OR-7c: mesajele chatului AI pe 3D — 10 pe minut pe membru, contorul lor (un mesaj = o cerere a omului; limita lunara
// AI_3D_CHAT e a planului)
export const QUOTING_AI_CHAT_BUCKET = 'quoting-ai-chat';
export const quotingAiChatLimit = quotingMemberLimit(QUOTING_MEMBER_LIMITS.aiChat);
