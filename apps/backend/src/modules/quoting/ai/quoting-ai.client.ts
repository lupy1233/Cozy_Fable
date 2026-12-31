import Anthropic from '@anthropic-ai/sdk';
import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { aiKeyConfigured } from '../../ai-messages/ai-key';

/* OR-5 (D-OR-8): singurul loc care vorbeste cu Claude. Cheia e a platformei (ANTHROPIC_API_KEY), modelul vine din Admin.
   - streaming + finalMessage: bucatariile mari dau raspunsuri lungi (max_tokens mare). Tot apelul, cu reincercarile lui, are o
     limita sub cea a site-ului (QUOTING_AI_DEADLINE_MS): un raspuns venit dupa ce pagina a primit deja eroarea ar ramane platit
     si pierdut (D-OR-41);
   - gandire adaptiva, efort medium (implicitul Opus 5.5, scris explicit), iesire structurata (json_schema);
   - modelele 5.6 pot incheia cu stop_reason 'schema_enforcement_failed' (raspunsul nu respecta schema): serviciile il trateaza
     ca raspuns invalid, fara sa citeasca JSON-ul;
   - fallback pe server (server-side-fallback-2026-07-01, fallbacks: 'default') la modelele care il au: la un refuz al
     clasificatoarelor raspunsul vine de la modelul de rezerva, nu se pierde citirea;
   - nu se jurnalizeaza nici textul trimis, nici imaginile, nici raspunsul (docs/19 §3.11): doar codul erorii.
   Testele nu folosesc clasa asta: injecteaza un QuotingAiClient fals cu raspunsuri inregistrate. */

export const QUOTING_AI_CLIENT = Symbol('QUOTING_AI_CLIENT');
export const QUOTING_AI_MAX_TOKENS = 64_000;
// proxy-ul site-ului taie cererea la 330 s (`proxyTimeout` in apps/frontend/next.config.mjs); 50 s raman pentru poze, inainte, si
// pentru calculul pretului, dupa (motorul are limita lui de 30 s)
export const QUOTING_AI_DEADLINE_MS = 280_000;
// modelele care accepta fallbacks: 'default' (skill claude-api)
const FALLBACK_MODELS = new Set(['claude-opus-5-6', 'claude-sonnet-5-6', 'claude-opus-5-5', 'claude-sonnet-5-5', 'claude-fable-5-2']);

export interface QuotingAiImage {
  mediaType: 'image/jpeg' | 'image/png' | 'image/webp';
  base64: string;
}
export interface QuotingAiCall {
  model: string;
  system: string;
  text: string;
  images: QuotingAiImage[];
  schema: Record<string, unknown>;
}
export interface QuotingAiResult {
  /** textul JSON al raspunsului (null daca nu e) */
  json: string | null;
  stopReason: string | null;
  model: string;
  inputTokens: number;
  outputTokens: number;
}
export type QuotingAiFailure = 'NOT_CONFIGURED' | 'UNAVAILABLE' | 'TIMEOUT';
export class QuotingAiProviderError extends Error {
  constructor(readonly reason: QuotingAiFailure, readonly status: number | null = null) {
    super(`AI provider ${reason}${status ? ` (${status})` : ''}`);
  }
}

type UsageLike = { input_tokens?: number | null; output_tokens?: number | null; cache_read_input_tokens?: number | null; cache_creation_input_tokens?: number | null };
type MessageLike = { content: { type: string; text?: string }[]; stop_reason?: string | null; model: string; usage: UsageLike & { iterations?: UsageLike[] | null } };
const tokensIn = (u: UsageLike) => (u.input_tokens ?? 0) + (u.cache_read_input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0);

/**
 * Raspunsul final al unui stream. La un refuz in mijlocul raspunsului, fallback-ul de pe server pastreaza bucata deja
 * scrisa, pune un bloc `fallback` si modelul de rezerva continua textul in blocuri noi: JSON-ul = toate blocurile text, in
 * ordine. Tokenii = toate incercarile (`usage.iterations`), nu doar ultima; `model` = modelul care a raspuns.
 */
export function resultFromMessage(msg: MessageLike): QuotingAiResult {
  const texts = msg.content.filter((b) => b.type === 'text' && typeof b.text === 'string').map((b) => b.text as string);
  const its = msg.usage.iterations?.length ? msg.usage.iterations : [msg.usage];
  return {
    json: texts.length ? texts.join('') : null,
    stopReason: msg.stop_reason ?? null,
    model: msg.model,
    inputTokens: its.reduce((a, u) => a + tokensIn(u), 0),
    outputTokens: its.reduce((a, u) => a + (u.output_tokens ?? 0), 0),
  };
}

export interface QuotingAiClient {
  configured(): boolean;
  call(input: QuotingAiCall): Promise<QuotingAiResult>;
}

@Injectable()
export class AnthropicQuotingAiClient implements QuotingAiClient {
  private readonly log = new Logger('QuotingAi');
  private client: Anthropic | null = null;
  /** doar testul o schimba */
  protected deadlineMs = QUOTING_AI_DEADLINE_MS;

  constructor(private readonly config: ConfigService) {}

  configured(): boolean {
    return aiKeyConfigured(this.config);
  }

  private sdk(): Anthropic {
    const apiKey = this.config.get<string>('ANTHROPIC_API_KEY');
    if (!apiKey) throw new QuotingAiProviderError('NOT_CONFIGURED');
    // reincercarile SDK-ului (429 / 5xx / conexiune) raman pornite; `timeout` masoara doar pana incepe raspunsul
    this.client ??= new Anthropic({ apiKey, maxRetries: 2, timeout: this.deadlineMs });
    return this.client;
  }

  async call(input: QuotingAiCall): Promise<QuotingAiResult> {
    const client = this.sdk();
    const content: Anthropic.Beta.Messages.BetaContentBlockParam[] = [
      ...input.images.map((img) => ({ type: 'image' as const, source: { type: 'base64' as const, media_type: img.mediaType, data: img.base64 } })),
      { type: 'text' as const, text: input.text },
    ];
    const fallback = FALLBACK_MODELS.has(input.model);
    try {
      const stream = client.beta.messages.stream(
        {
          model: input.model,
          max_tokens: QUOTING_AI_MAX_TOKENS,
          thinking: { type: 'adaptive' },
          output_config: { effort: 'medium', format: { type: 'json_schema', schema: input.schema } },
          system: input.system,
          messages: [{ role: 'user', content }],
          ...(fallback ? { betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' as const } : {}),
        },
        { signal: AbortSignal.timeout(this.deadlineMs) },
      );
      return resultFromMessage(await stream.finalMessage());
    } catch (e) {
      // doar clasa si codul HTTP, fara mesajul (poate cita din cerere)
      const status = e instanceof Anthropic.APIError ? (e.status ?? null) : null;
      this.log.warn(`Claude call failed: ${e instanceof Error ? e.constructor.name : 'unknown'}${status ? ` ${status}` : ''}`);
      throw new QuotingAiProviderError(e instanceof Anthropic.APIUserAbortError ? 'TIMEOUT' : 'UNAVAILABLE', status);
    }
  }
}
