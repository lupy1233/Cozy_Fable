import { BadRequestException, ForbiddenException, HttpException, Inject, Injectable, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHmac, randomUUID, timingSafeEqual } from 'node:crypto';
import sharp from 'sharp';
import { salesOfferView, type EngineCatalog } from '@marketplace/pricing';
import {
  ERROR_CODES,
  MAX_DRAFT_CABINETS,
  MAX_DRAFT_ROOMS,
  MAX_QUOTING_PROJECT_FILES,
  QUOTING_AI_DEFAULT_MODEL,
  QUOTING_AI_MAX_IMAGES,
  QUOTING_AI_MODELS,
  QUOTING_AI_PROPOSAL_TTL_MS,
  QUOTING_AI_PROVIDER,
  QUOTING_AI_SETTING_KEYS,
  QUOTING_SKETCH_MAX_BYTES,
  QUOTING_SKETCH_MIME_TYPES,
  aiResponseJsonSchema,
  aiSketchResponseSchema,
  importFingerprint,
  quotingAiImportInputSchema,
  quotingRequestProposalInputSchema,
  quotingSketchReadInputSchema,
  readMaterialNote,
  stableStringify,
  type AiSketchResponse,
  type AiZoneHints,
  type ClaimQuoteContextDto,
  type PresignUploadResultDto,
  type QuotingAiProposalDto,
  type QuotingAiUsageDto,
  type QuotingDraft,
  type QuotingImportResultDto,
  type QuotingSketchDto,
} from '@marketplace/shared';
import { Prisma, type QuotingProject } from '@prisma/client';
import type { CompanyContext } from '../../../common/company-context/company-context';
import { getIdempotentOperation, lockIdempotentOperation, saveIdempotentResult } from '../../../common/idempotency/idempotent-operation';
import { maskFreeText } from '../../../common/privacy/contact-masking';
import { SettingsService } from '../../../common/settings/settings.service';
import { EventBusService } from '../../../infra/event-bus/event-bus.service';
import { PrismaService } from '../../../infra/prisma/prisma.service';
import { runTx } from '../../../infra/prisma/tx';
import { StorageService } from '../../../infra/storage/storage.service';
import { AiMessagesService, type AiUseReservation } from '../../ai-messages/ai-messages.service';
import { UploadsService } from '../../uploads/uploads.service';
import { CatalogResolverService } from '../catalog-resolver.service';
import { aiCabinetTypeIds, mapAiResponse, type AiMappedRoom } from '../quoting-ai.mapping';
import { QuotingImportService } from '../quoting-import.service';
import type { GivenRoom } from '../quoting-import.room';
import { QuotingProjectsService } from '../quoting-projects.service';
import { QuotingEngineService } from '../engine/quoting-engine.service';
import { bucharestToday, zodOrBadRequest } from '../quoting.helpers';
import { QUOTING_AI_CLIENT, QuotingAiProviderError, type QuotingAiClient, type QuotingAiImage } from './quoting-ai.client';
import { aiSystemPrompt, aiUserText } from './quoting-ai.prompt';

/* OR-5 (D-OR-8, D-OR-13, D-OR-31…33; docs/19 §3.11, §3.12, §6) — citirea schitei si propunerea din cerere.
   Ordinea unei citiri (§3.11):
   1. cheia platformei si modelul (din Admin) trebuie sa existe — altfel 503 FARA consum;
   2. consum atomic din AI_SKETCH_READS (INSERT … ON CONFLICT … WHERE used_count < limit), iar la limita din mesajele cumparate
      (D-OR-41, AiMessagesService.reserve); daca nici ele nu ajung = 403 PLAN_LIMIT_REACHED, fara apel la Claude, si un
      eveniment REFUSED_LIMIT;
   3. apelul la Claude, in afara oricarei tranzactii;
   4. orice esec dupa consum (furnizorul, refuzul, raspunsul taiat, raspunsul care nu trece schema, o imagine care nu se
      poate citi) → restituirea O SINGURA DATA, de unde s-a luat, + eveniment FAILED + 503 AI_PROVIDER_UNAVAILABLE;
   5. succes → eveniment SUCCEEDED (doar id-uri, tokenii si durata) si propunerea semnata.
   Date personale: la Claude pleaca schitele firmei si mentiunile ei (mascate); din cerere doar raspunsurile din formular
   (lista alba, textele mascate, fara contacte / adresa); pozele clientului DOAR cu comutatorul din Admin pornit (D-OR-13).
   Nu se pastreaza nici textul trimis, nici imaginile, nici raspunsul brut: propunerea se intoarce firmei semnata (HMAC) si
   revine la „Adauga”; serverul verifica semnatura si evenimentul SUCCEEDED, apoi o mapeaza din nou pe catalogul de acum. */

type AnyRec = Record<string, unknown>;
type DraftCabinet = QuotingDraft['corpuri'][number];
const FEATURE = 'AI_SKETCH_READS' as const;
const IMAGE_MAX_SIDE = 1568;
// cat din raspunsurile cererii pleaca la AI (textul JSON, dupa mascare)
const CONTEXT_MAX_CHARS = 24_000;
// cheile raspunsurilor care nu pleaca niciodata (contact / adresa / fisiere / 3D): pe CUVINTE intregi ale cheii (camelCase,
// snake_case), nu pe subsiruri — „ventilation” sau „profile” raman. Formularele camerelor nu cer date de contact; textele
// libere trec prin mascare (telefoanele, e-mailurile, linkurile), iar id-urile de fisiere nu pleaca.
const SKIP_KEY_WORDS = new Set(['phone', 'telefon', 'tel', 'mobile', 'email', 'mail', 'address', 'adresa', 'contact', 'name', 'nume', 'street', 'strada', 'gps', 'lat', 'lng', 'latitude', 'longitude', 'attachment', 'attachments', 'photo', 'photos', 'poza', 'poze', 'file', 'files', 'config3d', 'kitchen3d', 'scene', 'scenes']);
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export function skipAnswerKey(key: string): boolean {
  const words = key.replace(/([a-z0-9])([A-Z])/g, '$1 $2').toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
  return words.some((w) => SKIP_KEY_WORDS.has(w));
}
/** id-urile de fisiere din raspunsurile unei camere (pasii de tip fisiere tin id-urile atasamentelor cererii) */
export function fileIdsInAnswers(v: unknown, out = new Set<string>(), depth = 0): Set<string> {
  if (depth > 4) return out;
  if (typeof v === 'string' && UUID_RE.test(v)) out.add(v);
  else if (Array.isArray(v)) v.forEach((x) => fileIdsInAnswers(x, out, depth + 1));
  else if (v && typeof v === 'object') Object.values(v as AnyRec).forEach((x) => fileIdsInAnswers(x, out, depth + 1));
  return out;
}

const providerDown = (reason: string) => new ServiceUnavailableException({ code: ERROR_CODES.AI_PROVIDER_UNAVAILABLE, message: 'The AI reader is not available right now; the read was not counted', details: { reason } });
const proposalInvalid = (message: string) => new BadRequestException({ code: ERROR_CODES.QUOTING_AI_PROPOSAL_INVALID, message });
const sketchInvalid = (attachmentIds: string[]) =>
  new BadRequestException({ code: ERROR_CODES.QUOTING_SKETCH_INVALID, message: 'Sketches must be scanned images of this project', details: { attachmentIds } });

interface ReadTarget {
  projectId: string | null;
  requestId: string | null;
  claimSlotId: string | null;
  recipeSet: 'v1' | 'v2';
  materiale?: QuotingDraft['materiale'];
}

/** textul cererii pentru AI: lista alba, textele mascate, fara contacte / adresa / fisiere */
export function requestContextForAi(claim: ClaimQuoteContextDto, roomIds: readonly string[]): string {
  const clean = (v: unknown, depth: number): unknown => {
    if (typeof v === 'string') return UUID_RE.test(v) ? undefined : maskFreeText(v).slice(0, 600);
    if (typeof v === 'number' || typeof v === 'boolean') return v;
    if (depth > 3 || v === null || v === undefined) return undefined;
    if (Array.isArray(v)) return v.slice(0, 40).map((x) => clean(x, depth + 1)).filter((x) => x !== undefined);
    if (typeof v === 'object') {
      const out: AnyRec = {};
      for (const [k, x] of Object.entries(v as AnyRec)) {
        if (skipAnswerKey(k)) continue;
        const c = clean(x, depth + 1);
        if (c !== undefined) out[k] = c;
      }
      return Object.keys(out).length ? out : undefined;
    }
    return undefined;
  };
  const wanted = new Set(roomIds);
  const rooms = (claim.detail.rooms ?? [])
    .filter((r) => wanted.has(r.id))
    .map((r) => ({
      tip: r.roomType,
      lungimeM: r.lengthM ?? null,
      latimeM: r.widthM ?? null,
      inaltimeM: r.heightM ?? null,
      ...(r.approxLengthM != null ? { lungimeAproxM: r.approxLengthM } : {}),
      ...(r.needsDesignHelp ? { vreaAjutorLaProiectare: true } : {}),
      raspunsuri: clean(r.answers ?? {}, 0) ?? {},
      piese: (r.items ?? []).slice(0, 40).map((it) => ({
        nume: maskFreeText(it.name ?? '').slice(0, 200),
        material: it.material ?? null,
        sisteme: it.systems ?? null,
        descriere: maskFreeText(it.description ?? '').slice(0, 600),
        cantitate: it.quantity ?? 1,
      })),
    }));
  const text = JSON.stringify({ descriere: maskFreeText(claim.detail.description ?? '').slice(0, 2_000), camere: rooms });
  return text.length > CONTEXT_MAX_CHARS ? text.slice(0, CONTEXT_MAX_CHARS) : text;
}

/** nota proiectului: descrierea, ipotezele si intrebarile pentru client ale citirii — o data pe citire (marcata cu id-ul ei) */
export function withAiNote(note: string | undefined, readId: string, r: AiSketchResponse): { note?: string } {
  const mark = `[AI ${readId.slice(0, 8)}]`;
  const cur = note ?? '';
  if (cur.includes(mark)) return {};
  const lines = [
    r.descriereGenerala.trim(),
    ...r.ipoteze.map((x) => `- ${x}`),
    ...(r.intrebariClient.length ? ['?', ...r.intrebariClient.map((x) => `- ${x}`)] : []),
  ].filter(Boolean);
  if (!lines.length) return {};
  const block = maskFreeText([mark, ...lines].join('\n'));
  const next = (cur ? `${cur}\n\n` : '') + block;
  return { note: next.slice(0, 10_000) };
}

@Injectable()
export class QuotingAiService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
    private readonly settings: SettingsService,
    // D-OR-41: limita lunara a planului, apoi mesajele cumparate
    private readonly aiMessages: AiMessagesService,
    private readonly resolver: CatalogResolverService,
    private readonly projects: QuotingProjectsService,
    private readonly imports: QuotingImportService,
    private readonly uploads: UploadsService,
    private readonly storage: StorageService,
    private readonly events: EventBusService,
    @Inject(QUOTING_AI_CLIENT) private readonly client: QuotingAiClient,
    // PR-1: pretul propus se calculeaza in piscina de workeri
    private readonly engine: QuotingEngineService,
  ) {}

  /* ------------------------------------------------------------------ contorul ------------------------------------------------------------------ */

  async usage(ctx: CompanyContext): Promise<QuotingAiUsageDto> {
    return {
      ...(await this.aiMessages.usage(ctx.companyId, FEATURE)),
      configured: this.client.configured(),
      clientPhotosEnabled: await this.settings.getBool(QUOTING_AI_SETTING_KEYS.clientPhotos, false),
    };
  }

  private async model(): Promise<string> {
    const m = await this.settings.getString(QUOTING_AI_SETTING_KEYS.model, QUOTING_AI_DEFAULT_MODEL);
    return (QUOTING_AI_MODELS as readonly string[]).includes(m) ? m : QUOTING_AI_DEFAULT_MODEL;
  }

  /* ------------------------------------------------------------------ schitele firmei ------------------------------------------------------------------ */

  // schita = atasament QUOTING_PROJECT al proiectului fara rand in quoting_documents (documentele generate au rand)
  private async sketchRows(projectId: string, ids?: string[]) {
    const docs = await this.prisma.quotingDocument.findMany({ where: { projectId }, select: { attachmentId: true } });
    const docIds = docs.map((d) => d.attachmentId);
    return this.prisma.attachment.findMany({
      where: { entityType: 'QUOTING_PROJECT', entityId: projectId, mimeType: { in: [...QUOTING_SKETCH_MIME_TYPES] }, ...(docIds.length ? { id: { notIn: docIds, ...(ids ? { in: ids } : {}) } } : ids ? { id: { in: ids } } : {}) },
      orderBy: { createdAt: 'asc' },
    });
  }

  async listSketches(ctx: CompanyContext, projectId: string): Promise<{ items: QuotingSketchDto[]; used: number; limit: number }> {
    await this.projects.requireProject(ctx, projectId);
    const rows = await this.sketchRows(projectId);
    const dtos = await this.uploads.toAttachmentDtos(rows);
    const used = await this.prisma.attachment.count({ where: { entityType: 'QUOTING_PROJECT', entityId: projectId } });
    return {
      items: dtos.map((d) => ({ id: d.id, filename: d.filename, mimeType: d.mimeType, sizeBytes: d.sizeBytes, status: d.status, url: d.downloadUrl, createdAt: d.createdAt ?? new Date().toISOString() })),
      used,
      limit: MAX_QUOTING_PROJECT_FILES,
    };
  }

  /** incarcarea unei schite: acelasi lacat si aceeasi limita de 50 ca documentele proiectului (D-OR-28) */
  async presignSketch(ctx: CompanyContext, projectId: string, raw: unknown): Promise<PresignUploadResultDto> {
    await this.projects.requireProject(ctx, projectId);
    const b = (raw ?? {}) as AnyRec;
    const input = { filename: String(b.filename ?? '').slice(0, 200) || 'schita', mimeType: String(b.mimeType ?? ''), sizeBytes: Number(b.sizeBytes) };
    if (!(QUOTING_SKETCH_MIME_TYPES as readonly string[]).includes(input.mimeType)) {
      throw new BadRequestException({ code: ERROR_CODES.FILE_TYPE_NOT_ALLOWED, message: 'Sketches must be JPEG, PNG or WebP images' });
    }
    if (!Number.isInteger(input.sizeBytes) || input.sizeBytes <= 0 || input.sizeBytes > QUOTING_SKETCH_MAX_BYTES) {
      throw new BadRequestException({ code: ERROR_CODES.FILE_TOO_LARGE, message: 'Invalid sketch size' });
    }
    try {
      return await this.uploads.presign('QUOTING_PROJECT', projectId, input, MAX_QUOTING_PROJECT_FILES);
    } catch (e) {
      if (e instanceof HttpException && (e.getResponse() as AnyRec)?.code === ERROR_CODES.FILE_LIMIT_REACHED) {
        throw new BadRequestException({ code: ERROR_CODES.QUOTING_PROJECT_FILES_LIMIT, message: `The project already has ${MAX_QUOTING_PROJECT_FILES} files; delete one to add another`, details: { limit: MAX_QUOTING_PROJECT_FILES } });
      }
      throw e;
    }
  }

  async confirmSketch(ctx: CompanyContext, projectId: string, attachmentId: string) {
    await this.projects.requireProject(ctx, projectId);
    const [row] = await this.sketchRows(projectId, [attachmentId]);
    if (!row) throw new NotFoundException({ code: ERROR_CODES.NOT_FOUND, message: 'Sketch not found' });
    return this.uploads.confirm('QUOTING_PROJECT', projectId, attachmentId);
  }

  async deleteSketch(ctx: CompanyContext, projectId: string, attachmentId: string): Promise<{ id: string }> {
    await this.projects.requireProject(ctx, projectId);
    const [row] = await this.sketchRows(projectId, [attachmentId]);
    if (!row) throw new NotFoundException({ code: ERROR_CODES.NOT_FOUND, message: 'Sketch not found' });
    await this.uploads.remove('QUOTING_PROJECT', projectId, attachmentId);
    return { id: attachmentId };
  }

  /* ------------------------------------------------------------------ citirea ------------------------------------------------------------------ */

  private async imagesOf(rows: { storageKey: string; mimeType: string }[]): Promise<QuotingAiImage[]> {
    const out: QuotingAiImage[] = [];
    for (const r of rows.slice(0, QUOTING_AI_MAX_IMAGES)) {
      const bytes = await this.storage.getObjectBytes(r.storageKey, QUOTING_SKETCH_MAX_BYTES * 2);
      // latura lunga ≤ 1568 px (cat foloseste modelul); JPEG ca sa ramana mic
      const img = await sharp(bytes, { limitInputPixels: 80_000_000 }).rotate().resize({ width: IMAGE_MAX_SIDE, height: IMAGE_MAX_SIDE, fit: 'inside', withoutEnlargement: true }).jpeg({ quality: 85 }).toBuffer();
      out.push({ mediaType: 'image/jpeg', base64: img.toString('base64') });
    }
    return out;
  }

  private sign(companyId: string, readId: string, issuedAt: number, target: string, response: AiSketchResponse, hints: AiZoneHints): string {
    const secret = this.config.getOrThrow<string>('JWT_ACCESS_SECRET');
    const key = createHmac('sha256', secret).update('quoting-ai-proposal:v1').digest();
    return createHmac('sha256', key).update(stableStringify({ companyId, readId, issuedAt, target, response, hints })).digest('hex');
  }

  private async event(data: { id?: string; companyId: string; userId: string; target: ReadTarget; attachmentIds: string[]; model: string; status: 'SUCCEEDED' | 'FAILED' | 'REFUSED_LIMIT'; inputTokens?: number; outputTokens?: number; durationMs?: number }) {
    await this.prisma.aiUsageEvent.create({
      data: {
        ...(data.id ? { id: data.id } : {}),
        companyId: data.companyId,
        userId: data.userId,
        featureKey: FEATURE,
        projectId: data.target.projectId,
        requestId: data.target.requestId,
        attachmentIds: data.attachmentIds,
        provider: QUOTING_AI_PROVIDER,
        model: data.model,
        status: data.status,
        inputTokens: data.inputTokens ?? null,
        outputTokens: data.outputTokens ?? null,
        durationMs: data.durationMs ?? null,
      },
    });
  }

  /** O citire: consum → Claude → restituire la esec. `loadImages` ruleaza dupa consum (o imagine stricata se restituie). */
  private async read(
    ctx: CompanyContext,
    userId: string,
    target: ReadTarget,
    opts: { note: string; context?: string; attachmentIds: string[]; loadImages: () => Promise<QuotingAiImage[]>; clientPhotosSent: boolean },
  ): Promise<QuotingAiProposalDto> {
    // 1. fara cheie sau fara model: nimic nu se consuma
    if (!this.client.configured()) throw providerDown('NOT_CONFIGURED');
    const model = await this.model();

    // 2. consumul atomic (corect si la apeluri simultane); id-ul citirii leaga miscarea de mesaje cumparate de evenimentul ei
    const readId = randomUUID();
    let reserved: AiUseReservation;
    try {
      reserved = await this.aiMessages.reserve(ctx.companyId, FEATURE, readId);
    } catch (e) {
      if (e instanceof ForbiddenException && (e.getResponse() as AnyRec)?.code === ERROR_CODES.PLAN_LIMIT_REACHED) {
        await this.event({ companyId: ctx.companyId, userId, target, attachmentIds: opts.attachmentIds, model, status: 'REFUSED_LIMIT' });
      }
      throw e;
    }

    const started = Date.now();
    // modelul care a raspuns (dupa un fallback de pe server poate fi altul decat cel din Admin)
    let servedModel = model;
    let failedLogged = false;
    let refunded = false;
    const fail = async (reason: string, tokens?: { inputTokens: number; outputTokens: number }) => {
      if (!failedLogged) {
        failedLogged = true;
        await this.event({ id: readId, companyId: ctx.companyId, userId, target, attachmentIds: opts.attachmentIds, model: servedModel, status: 'FAILED', ...tokens, durationMs: Date.now() - started }).catch(() => undefined);
      }
      // „nu s-a numarat” doar dupa ce restituirea a reusit; o a doua incercare, apoi eroarea urca (500, fara mesajul mincinos)
      if (!refunded) {
        const refund = () => this.aiMessages.refund(reserved);
        await refund().catch(refund);
        refunded = true;
      }
      return providerDown(reason);
    };

    let response: AiSketchResponse;
    let eng: EngineCatalog;
    let hints: AiZoneHints;
    let rooms: AiMappedRoom[];
    let tokens = { inputTokens: 0, outputTokens: 0 };
    try {
      const images = await opts.loadImages();
      eng = await this.resolver.resolve(ctx.companyId, target.recipeSet);
      hints = readMaterialNote(opts.note);
      const result = await this.client.call({
        model,
        system: aiSystemPrompt(),
        text: aiUserText({ eng, note: maskFreeText(opts.note), hints, context: opts.context, imageCount: images.length }),
        images,
        schema: aiResponseJsonSchema(aiCabinetTypeIds()),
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
      const valid = aiSketchResponseSchema.safeParse(parsed);
      if (!valid.success) throw await fail('INVALID_RESPONSE', tokens);
      response = valid.data;
      // propunerea trebuie sa fie o ciorna valida INAINTE de a numara citirea (altfel „Adauga” ar pica pe o citire platita)
      try {
        rooms = mapAiResponse(response, hints, eng, readId, 'preview');
        this.projects.validateDraft({ camere: rooms.map((r) => r.room), corpuri: rooms.flatMap((r) => r.cabinets), extra: [], ajustari: {} });
      } catch {
        throw await fail('INVALID_RESPONSE', tokens);
      }
    } catch (e) {
      if (e instanceof HttpException) throw e;
      throw await fail(e instanceof QuotingAiProviderError ? e.reason : 'UNAVAILABLE', tokens);
    }

    const durationMs = Date.now() - started;
    const issuedAt = Date.now();
    const targetKey = target.projectId && !target.claimSlotId ? `project:${target.projectId}` : `claim:${target.claimSlotId}`;
    const { rooms: roomDtos, totalSale } = await this.priced(ctx.companyId, rooms, eng, target.materiale);
    const usage = await this.usage(ctx);
    // 5. succesul, cand propunerea e gata de trimis: evenimentul (doar id-uri, tokeni, durata) e si dovada pentru „Adauga”. Mesajele
    // cumparate ale unei citiri fara el se dau inapoi firmei (AiMessagesService.refundLost, D-OR-41)
    await this.event({ id: readId, companyId: ctx.companyId, userId, target, attachmentIds: opts.attachmentIds, model: servedModel, status: 'SUCCEEDED', ...tokens, durationMs });
    await this.events
      .publish('quoting.ai_read.completed', { companyId: ctx.companyId, readId, projectId: target.projectId, actorUserId: userId }, [userId])
      .catch(() => undefined);
    return {
      readId,
      issuedAt,
      token: this.sign(ctx.companyId, readId, issuedAt, targetKey, response, hints),
      model: servedModel,
      response,
      hints,
      rooms: roomDtos,
      // textele modelului, mascate si in dialog (in proiect intra doar mascate)
      description: maskFreeText(response.descriereGenerala),
      extra: response.extra.map((e) => ({ ...e, nume: maskFreeText(e.nume) })),
      assumptions: response.ipoteze.map((x) => maskFreeText(x)),
      clientQuestions: response.intrebariClient.map((x) => maskFreeText(x)),
      totalSale,
      usage,
      clientPhotosSent: opts.clientPhotosSent,
    };
  }

  /** pretul de vanzare propus, pe corp (fara montaj / transport / discount; fara costuri — D-OR-26) */
  private async priced(companyId: string, rooms: AiMappedRoom[], eng: EngineCatalog, materiale?: QuotingDraft['materiale']) {
    const probe: QuotingDraft = { camere: rooms.map((r) => r.room), corpuri: rooms.flatMap((r) => r.cabinets), extra: [], ajustari: {}, ...(materiale ? { materiale } : {}) };
    let saleOf = new Map<string, number>();
    let toComplete = new Set<string>();
    if (probe.corpuri.length) {
      // pretul propus e informativ: un calcul care pica nu strica o citire reusita (corpurile raman fara pret).
      // PR-1: la fel cand piscina de calcul e ocupata sau calculul depaseste timpul — citirea platita nu se pierde.
      try {
        const calc = await this.engine.price(probe, eng, bucharestToday(), companyId);
        const sales = salesOfferView(calc);
        saleOf = new Map((sales.cabinets ?? []).map((c) => [c.cabinetId, Math.round(c.sale * c.quantity * 100) / 100]));
        toComplete = new Set((sales.toComplete ?? []).map((t) => t.cabinetId));
      } catch {
        toComplete = new Set(probe.corpuri.map((c) => c.id));
      }
    }
    let totalSale = 0;
    const out = rooms.map((r) => ({
      ...r.dto,
      cabinets: r.dto.cabinets.map((c, i) => {
        const id = r.cabinets[i].id;
        const sale = toComplete.has(id) ? null : (saleOf.get(id) ?? null);
        if (sale !== null) totalSale += sale;
        return { ...c, sale };
      }),
    }));
    return { rooms: out, totalSale: Math.round(totalSale * 100) / 100 };
  }

  async readSketch(ctx: CompanyContext, userId: string, raw: unknown): Promise<QuotingAiProposalDto> {
    const input = zodOrBadRequest(quotingSketchReadInputSchema, raw, 'sketch read');
    const project = await this.projects.requireProject(ctx, input.projectId);
    const rows = await this.sketchRows(project.id, input.attachmentIds);
    const bad = input.attachmentIds.filter((id) => !rows.some((r) => r.id === id && r.status === 'SAFE'));
    if (bad.length) throw sketchInvalid(bad);
    const draft = this.projects.storedDraft(project);
    return this.read(
      ctx,
      userId,
      { projectId: project.id, requestId: project.requestId, claimSlotId: null, recipeSet: project.recipeSet as 'v1' | 'v2', materiale: draft.materiale },
      { note: input.note, attachmentIds: rows.map((r) => r.id), loadImages: () => this.imagesOf(rows), clientPhotosSent: false },
    );
  }

  async proposeFromRequest(ctx: CompanyContext, userId: string, raw: unknown): Promise<QuotingAiProposalDto> {
    const input = zodOrBadRequest(quotingRequestProposalInputSchema, raw, 'request proposal');
    const { claim } = await this.imports.loadClaim(ctx, userId, input.claimSlotId);
    const known = new Set((claim.detail.rooms ?? []).map((r) => r.id));
    const unknown = input.roomIds.filter((id) => !known.has(id));
    if (unknown.length) throw new BadRequestException({ code: ERROR_CODES.VALIDATION_ERROR, message: 'Unknown request rooms', details: { roomIds: unknown } });
    const project = await this.imports.findClaimProject(ctx, input.claimSlotId);
    // D-OR-13: pozele / schitele clientului pleaca DOAR cu comutatorul din Admin pornit (citit acum, la fiecare apel)
    const photos = await this.settings.getBool(QUOTING_AI_SETTING_KEYS.clientPhotos, false);
    // doar pozele camerelor alese (id-urile din raspunsurile lor), dintre atasamentele cererii
    const roomFiles = new Set<string>();
    for (const r of claim.detail.rooms ?? []) if (input.roomIds.includes(r.id)) fileIdsInAnswers(r.answers, roomFiles);
    const photoRows = photos
      ? await this.prisma.attachment.findMany({
          where: {
            id: { in: (claim.detail.attachments ?? []).map((a) => a.id).filter((id) => roomFiles.has(id)) },
            status: 'SAFE',
            mimeType: { in: [...QUOTING_SKETCH_MIME_TYPES] },
          },
          orderBy: { createdAt: 'asc' },
          take: QUOTING_AI_MAX_IMAGES,
        })
      : [];
    return this.read(
      ctx,
      userId,
      {
        projectId: project?.id ?? null,
        requestId: claim.requestId,
        claimSlotId: input.claimSlotId,
        recipeSet: (project?.recipeSet ?? 'v2') as 'v1' | 'v2',
        materiale: project ? this.projects.storedDraft(project).materiale : undefined,
      },
      {
        note: input.note,
        context: requestContextForAi(claim, input.roomIds),
        attachmentIds: photoRows.map((r) => r.id),
        loadImages: () => this.imagesOf(photoRows),
        clientPhotosSent: photoRows.length > 0,
      },
    );
  }

  /* ------------------------------------------------------------------ „Adauga” ------------------------------------------------------------------ */

  async importProposal(ctx: CompanyContext, userId: string, raw: unknown): Promise<QuotingImportResultDto> {
    const input = zodOrBadRequest(quotingAiImportInputSchema, raw, 'AI import');
    const targetKey = input.projectId ? `project:${input.projectId}` : `claim:${input.claimSlotId}`;
    const expected = Buffer.from(this.sign(ctx.companyId, input.readId, input.issuedAt, targetKey, input.response, input.hints), 'hex');
    const given = Buffer.from(input.token, 'hex');
    if (expected.length !== given.length || !timingSafeEqual(expected, given)) throw proposalInvalid('The proposal signature does not match');
    if (Date.now() - input.issuedAt > QUOTING_AI_PROPOSAL_TTL_MS || input.issuedAt > Date.now() + 60_000) throw proposalInvalid('The proposal expired; read the sketch again');
    const ev = await this.prisma.aiUsageEvent.findFirst({ where: { id: input.readId, companyId: ctx.companyId, featureKey: FEATURE, status: 'SUCCEEDED' } });
    if (!ev) throw proposalInvalid('Unknown AI read');

    const claimCtx = input.claimSlotId ? await this.imports.loadClaim(ctx, userId, input.claimSlotId) : null;
    if (claimCtx && ev.requestId !== claimCtx.claim.requestId) throw proposalInvalid('The proposal belongs to another request');
    if (input.projectId && ev.projectId !== input.projectId) throw proposalInvalid('The proposal belongs to another project');

    return runTx(this.prisma, 'write', async (tx) => {
      await lockIdempotentOperation(tx);
      let project: QuotingProject;
      if (input.claimSlotId) {
        await this.imports.lockClaimSlot(tx, ctx, input.claimSlotId);
        const existing = await this.imports.findClaimProject(ctx, input.claimSlotId, tx);
        project = await this.imports.claimProject(tx, ctx, userId, input.claimSlotId, claimCtx!.claim, claimCtx!.requestVersion, existing);
      } else {
        const locked = await tx.$queryRaw<{ id: string }[]>`
          SELECT "id" FROM "quoting_projects" WHERE "id" = ${input.projectId} AND "company_id" = ${ctx.companyId} AND "deleted_at" IS NULL FOR UPDATE`;
        if (!locked.length) throw new NotFoundException({ code: ERROR_CODES.QUOTING_PROJECT_NOT_FOUND, message: 'Quoting project not found' });
        project = await this.projects.requireProject(ctx, input.projectId!, tx);
      }

      // maparea se refac pe catalogul de ACUM (un id disparut intre timp nu se scrie)
      const eng = await this.resolver.resolve(ctx.companyId, project.recipeSet as 'v1' | 'v2', tx);
      const batchId = randomUUID();
      const rooms = mapAiResponse(input.response, input.hints, eng, input.readId, batchId);
      const wanted = new Set(input.keys);
      const draft = this.projects.storedDraft(project);
      const rows = await tx.quotingImportSource.findMany({ where: { projectId: project.id, sourceKey: { in: input.keys } } });
      const present = new Set(draft.corpuri.map((c) => String(((c as AnyRec).sursa as AnyRec | undefined)?.cheie ?? '')));
      const taken = new Set(draft.corpuri.map((c) => c.id));
      const roomIds = new Set(draft.camere.map((r) => r.id));
      const camere = [...draft.camere];
      const corpuri = [...draft.corpuri];
      const writes: { key: string; fingerprint: string; cabinetIds: string[]; roomId: string }[] = [];
      const created = new Set<string>();
      const unknownKeys = new Set(input.keys);
      for (const r of rooms) {
        for (const c of r.cabinets) {
          const key = String((c.sursa as AnyRec).cheie);
          if (!wanted.has(key)) continue;
          unknownKeys.delete(key);
          // al doilea „Adauga” al aceleiasi propuneri nu dubleaza: corpul cu cheia lui e inca in proiect
          if (present.has(key)) continue;
          let id = c.id;
          let n = 2;
          while (taken.has(id)) id = `${c.id}~${n++}`;
          taken.add(id);
          corpuri.push({ ...c, id } as DraftCabinet);
          if (!roomIds.has(r.room.id)) {
            camere.push(r.room);
            roomIds.add(r.room.id);
            created.add(r.room.id);
          }
          writes.push({ key, fingerprint: importFingerprint(c), cabinetIds: [id], roomId: r.room.id });
        }
      }
      if (unknownKeys.size) throw proposalInvalid('Some keys are not in the proposal');
      if (corpuri.length > MAX_DRAFT_CABINETS) throw new BadRequestException({ code: ERROR_CODES.VALIDATION_ERROR, message: 'Too many cabinets in the project' });
      if (camere.length > MAX_DRAFT_ROOMS) throw new BadRequestException({ code: ERROR_CODES.VALIDATION_ERROR, message: 'Too many rooms in the project' });

      let draftRevision = project.draftRevision;
      if (writes.length) {
        const nextDraft = this.projects.validateDraft({ ...draft, camere, corpuri, ...withAiNote(draft.note, input.readId, input.response) });
        const up = await tx.quotingProject.update({ where: { id: project.id }, data: { draft: nextDraft as unknown as Prisma.InputJsonValue, draftRevision: { increment: 1 } } });
        draftRevision = up.draftRevision;
        const rowByKey = new Map(rows.map((r) => [r.sourceKey, r]));
        for (const w of writes) {
          // ce camera a facut lotul: la anulare pleaca doar daca firma nu a schimbat-o (quoting-import.room.ts)
          const room = created.has(w.roomId) ? nextDraft.camere.find((r) => r.id === w.roomId) : undefined;
          const given: GivenRoom = { id: w.roomId, ...(room ? { created: room } : {}) };
          const data = { requestVersion: null, fingerprint: w.fingerprint, batchId, status: 'ADDED' as const, cabinetIds: w.cabinetIds, previousState: { given } as unknown as Prisma.InputJsonValue };
          if (rowByKey.has(w.key)) await tx.quotingImportSource.update({ where: { id: rowByKey.get(w.key)!.id }, data });
          else await tx.quotingImportSource.create({ data: { projectId: project.id, sourceKey: w.key, ...data } });
        }
      }
      const out: QuotingImportResultDto = { id: project.id, projectId: project.id, batchId: writes.length ? batchId : null, added: writes.length, updated: 0, cabinets: writes.length, draftRevision };
      if (getIdempotentOperation()?.transactional) await saveIdempotentResult(tx, out);
      return out;
    });
  }
}
