import { ForbiddenException, HttpException, Inject, Injectable, ServiceUnavailableException } from '@nestjs/common';
import { buildScene, sceneInputFromPriced, type EngineCatalog } from '@marketplace/pricing';
import {
  CHAT3D_FEATURE,
  ERROR_CODES,
  QUOTING_AI_DEFAULT_MODEL,
  QUOTING_AI_MODELS,
  QUOTING_AI_PROVIDER,
  QUOTING_AI_SETTING_KEYS,
  chat3dJsonSchema,
  chat3dRequestSchema,
  chat3dResponseSchema,
  type Chat3dResponse,
  type Chat3dResultDto,
  type Chat3dUsageDto,
  type QuotingDraft,
} from '@marketplace/shared';
import { randomUUID } from 'node:crypto';
import type { CompanyContext } from '../../../common/company-context/company-context';
import { maskFreeText } from '../../../common/privacy/contact-masking';
import { SettingsService } from '../../../common/settings/settings.service';
import { PrismaService } from '../../../infra/prisma/prisma.service';
import { AiMessagesService, type AiUseReservation } from '../../ai-messages/ai-messages.service';
import { CatalogResolverService } from '../catalog-resolver.service';
import { aiCabinetTypeIds, aiMaterialMenu } from '../quoting-ai.mapping';
import { QuotingProjectsService, draftForViewer } from '../quoting-projects.service';
import { QuotingEngineService } from '../engine/quoting-engine.service';
import { bucharestToday, zodOrBadRequest } from '../quoting.helpers';
import { QUOTING_AI_CLIENT, QuotingAiProviderError, type QuotingAiClient } from './quoting-ai.client';
import { applyChat3dOps, type ChatScene } from './quoting-chat3d.apply';
import { chat3dProjectContext, chat3dSystemPrompt, chat3dUserText } from './quoting-chat3d.prompt';

/* OR-7c (docs/20 §OR-7c, D-OR-8 punctul 3) — chatul AI pe 3D. Ordinea unui mesaj (ca citirea schitei, OR-5):
   1. cheia platformei trebuie sa existe — altfel 503 FARA consum (poarta D-OR-13: cheia nu se pune pe productie pana la
      politica de confidentialitate actualizata);
   2. ciorna trimisa se citeste ca la /calculate (cine nu vede costurile primeste extra / montajul stocate) si se calculeaza
      o data INAINTE de consum: o ciorna pe care motorul o refuza nu costa un mesaj;
   3. consum atomic din AI_3D_CHAT (INSERT … ON CONFLICT … WHERE used_count < limit), iar la limita din mesajele cumparate
      (D-OR-41); daca nici ele nu ajung = 403 PLAN_LIMIT_REACHED, fara apel la Claude, si un eveniment REFUSED_LIMIT;
   4. apelul la Claude, in afara oricarei tranzactii; esecul furnizorului (indisponibil, refuz, raspuns taiat, raspuns care
      nu trece schema) → restituirea O SINGURA DATA + eveniment FAILED + 503 AI_PROVIDER_UNAVAILABLE;
   5. raspuns valid → operatiile se aplica pe server prin functiile planificatorului; o operatie care nu se poate aplica →
      nimic aplicat, cu motivul (mesajul ramane numarat). Evenimentul SUCCEEDED (doar id-uri, tokenii si durata) se scrie la
      urma, cand raspunsul e gata de trimis: dupa el stie verificarea orara ce mesaje cumparate da inapoi (D-OR-41).
   Nimic nu se salveaza: ciorna noua se intoarce interfetei, care o pune printr-o editare (un pas de anulare); textul trimis
   si raspunsul brut nu se pastreaza. */

type AnyRec = Record<string, unknown>;
const providerDown = (reason: string) =>
  new ServiceUnavailableException({ code: ERROR_CODES.AI_PROVIDER_UNAVAILABLE, message: 'The AI assistant is not available right now; the message was not counted', details: { reason } });

/** PR-1: eroarea 503 a piscinei de calcul (QUOTING_ENGINE_BUSY / QUOTING_ENGINE_TIMEOUT) */
const isEngineUnavailableHttp = (e: unknown): boolean => {
  if (!(e instanceof ServiceUnavailableException)) return false;
  const code = (e.getResponse() as AnyRec | undefined)?.code;
  return code === ERROR_CODES.QUOTING_ENGINE_BUSY || code === ERROR_CODES.QUOTING_ENGINE_TIMEOUT;
};

@Injectable()
export class QuotingChat3dService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly settings: SettingsService,
    // D-OR-41: limita lunara a planului, apoi mesajele cumparate
    private readonly aiMessages: AiMessagesService,
    private readonly resolver: CatalogResolverService,
    private readonly projects: QuotingProjectsService,
    @Inject(QUOTING_AI_CLIENT) private readonly client: QuotingAiClient,
    // PR-1: geometria corpurilor (scena) se calculeaza in piscina de workeri
    private readonly engine: QuotingEngineService,
  ) {}

  async usage(ctx: CompanyContext): Promise<Chat3dUsageDto> {
    return { ...(await this.aiMessages.usage(ctx.companyId, CHAT3D_FEATURE)), configured: this.client.configured() };
  }

  private async model(): Promise<string> {
    const m = await this.settings.getString(QUOTING_AI_SETTING_KEYS.model, QUOTING_AI_DEFAULT_MODEL);
    return (QUOTING_AI_MODELS as readonly string[]).includes(m) ? m : QUOTING_AI_DEFAULT_MODEL;
  }

  private async event(data: { id?: string; companyId: string; userId: string; projectId: string; model: string; status: 'SUCCEEDED' | 'FAILED' | 'REFUSED_LIMIT'; inputTokens?: number; outputTokens?: number; durationMs?: number }) {
    await this.prisma.aiUsageEvent.create({
      data: {
        ...(data.id ? { id: data.id } : {}),
        companyId: data.companyId,
        userId: data.userId,
        featureKey: CHAT3D_FEATURE,
        projectId: data.projectId,
        provider: QUOTING_AI_PROVIDER,
        model: data.model,
        status: data.status,
        inputTokens: data.inputTokens ?? null,
        outputTokens: data.outputTokens ?? null,
        durationMs: data.durationMs ?? null,
      },
    });
  }

  /** scena ciornei (geometria corpurilor din motor + asezarea pe pereti), aceeasi ca in spatiul de lucru */
  private sceneOf(eng: EngineCatalog, today: string, companyId: string) {
    return async (draft: QuotingDraft): Promise<ChatScene> => {
      const result = await this.engine.geometry(draft, eng, today, companyId);
      const input = sceneInputFromPriced(draft, result, (c) => String(c.nume ?? ''));
      return { rooms: buildScene(input.rooms, input.cabinets), cabinets: input.cabinets };
    };
  }

  async send(ctx: CompanyContext, userId: string, projectId: string, raw: unknown): Promise<Chat3dResultDto> {
    const input = zodOrBadRequest(chat3dRequestSchema, raw, 'chat message');
    // 1. fara cheie: nimic nu se consuma
    if (!this.client.configured()) throw providerDown('NOT_CONFIGURED');
    const project = await this.projects.requireProject(ctx, projectId);
    // 2. ciorna, asa cum o vede serverul; calculul ei (o ciorna refuzata de motor → 400, fara consum)
    const { draft, viewCosts } = this.projects.workingDraft(ctx, project, input.draft);
    const roomId = input.roomId && draft.camere.some((r) => r.id === input.roomId) ? input.roomId : null;
    const eng = await this.resolver.resolve(ctx.companyId, project.recipeSet as 'v1' | 'v2');
    const today = bucharestToday();
    const sceneOf = this.sceneOf(eng, today, ctx.companyId);
    // PR-1: piscina ocupata sau timp depasit aici → 503, inainte de consum
    const scene = await sceneOf(draft);
    const model = await this.model();

    // 3. consumul atomic; id-ul mesajului leaga miscarea de mesaje cumparate de evenimentul ei
    const id = randomUUID();
    let reserved: AiUseReservation;
    try {
      reserved = await this.aiMessages.reserve(ctx.companyId, CHAT3D_FEATURE, id);
    } catch (e) {
      if (e instanceof ForbiddenException && (e.getResponse() as AnyRec)?.code === ERROR_CODES.PLAN_LIMIT_REACHED) {
        await this.event({ companyId: ctx.companyId, userId, projectId, model, status: 'REFUSED_LIMIT' });
      }
      throw e;
    }

    const started = Date.now();
    let servedModel = model;
    let failedLogged = false;
    let refunded = false;
    const fail = async (reason: string, tokens?: { inputTokens: number; outputTokens: number }) => {
      if (!failedLogged) {
        failedLogged = true;
        await this.event({ id, companyId: ctx.companyId, userId, projectId, model: servedModel, status: 'FAILED', ...tokens, durationMs: Date.now() - started }).catch(() => undefined);
      }
      if (!refunded) {
        const refund = () => this.aiMessages.refund(reserved);
        await refund().catch(refund);
        refunded = true;
      }
      return providerDown(reason);
    };

    // 4. apelul
    let response: Chat3dResponse;
    let tokens = { inputTokens: 0, outputTokens: 0 };
    try {
      const result = await this.client.call({
        model,
        system: chat3dSystemPrompt(),
        text: chat3dUserText(chat3dProjectContext(draft, scene, eng, roomId), input.message),
        images: [],
        schema: chat3dJsonSchema(aiCabinetTypeIds()),
      });
      tokens = { inputTokens: result.inputTokens, outputTokens: result.outputTokens };
      if (result.model) servedModel = result.model;
      if (result.stopReason === 'refusal') throw await fail('REFUSED', tokens);
      if (result.stopReason === 'max_tokens') throw await fail('TRUNCATED', tokens);
      if (result.stopReason === 'schema_enforcement_failed') throw await fail('INVALID_RESPONSE', tokens);
      let parsed: unknown;
      try {
        parsed = result.json ? JSON.parse(result.json) : null;
      } catch {
        parsed = null;
      }
      const valid = chat3dResponseSchema.safeParse(parsed);
      if (!valid.success) throw await fail('INVALID_RESPONSE', tokens);
      response = valid.data;
    } catch (e) {
      if (e instanceof HttpException) throw e;
      throw await fail(e instanceof QuotingAiProviderError ? e.reason : 'UNAVAILABLE', tokens);
    }

    // 5. raspunsul AI a venit; operatiile se aplica pe server, toate sau niciuna. Evenimentul SUCCEEDED se scrie abia cand raspunsul e
    // gata de trimis: mesajele cumparate ale unei folosiri fara el se dau inapoi firmei (AiMessagesService.refundLost, D-OR-41)
    const durationMs = Date.now() - started;
    const succeeded = () => this.event({ id, companyId: ctx.companyId, userId, projectId, model: servedModel, status: 'SUCCEEDED', ...tokens, durationMs });
    const materials = new Map(aiMaterialMenu(eng, Number.MAX_SAFE_INTEGER).map((m) => [m.id, m.group] as const));
    let applied: Awaited<ReturnType<typeof applyChat3dOps>>;
    try {
      applied = await applyChat3dOps(draft, response.operatii, { scene: sceneOf, isUnavailable: isEngineUnavailableHttp, materials, typeIds: new Set(aiCabinetTypeIds()), activeRoomId: roomId, own: eng.resolved.rules.construction }, (d) => this.projects.validateDraft(d));
    } catch (e) {
      // PR-1 (docs/20 §PR-1 regula 5): serverul de calcul ocupat dupa raspunsul AI e vina serverului, nu a firmei — consumul
      // se restituie (evenimentul ramane SUCCEEDED: tokenii au fost folositi), raspunsul e 503-ul piscinei. La fel orice alta eroare de
      // aici: o operatie refuzata nu ajunge in catch, deci firma ar ramane fara raspuns pe un mesaj platit
      const refund = () => this.aiMessages.refund(reserved);
      // o baza de date care pica de doua ori nu schimba raspunsul; fara eveniment, mesajele cumparate le da inapoi verificarea orara
      await refund().catch(refund).then(succeeded).catch(() => undefined);
      throw e;
    }
    const usage = await this.usage(ctx);
    await succeeded();
    const reply = maskFreeText(response.raspuns).trim();
    if (!applied.ok) {
      return { id, reply, status: 'REFUSED', ops: [], refusal: { index: applied.index, op: applied.op, reason: applied.reason, cabinetId: applied.cabinetId }, draft: null, usage };
    }
    if (!applied.changed) return { id, reply, status: 'NO_CHANGE', ops: [], refusal: null, draft: null, usage };
    return { id, reply, status: 'APPLIED', ops: applied.applied, refusal: null, draft: draftForViewer(applied.draft, viewCosts), usage };
  }
}
