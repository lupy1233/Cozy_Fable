import { BadRequestException, Injectable, Logger, ServiceUnavailableException, type OnModuleDestroy } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PricingInputError, type CutListV2, type EngineCatalog, type production, type supplyNeedsV2 } from '@marketplace/pricing';
import type { DraftJob } from '@marketplace/pricing/dist/compute/draft-compute';
import { ERROR_CODES, type QuotingDraft } from '@marketplace/shared';
import { enginePoolOptions, engineConfigSchema } from '../../../config/engine-config';
import { EngineBusyError, EnginePool, EngineTimeoutError } from './engine-pool';

/* PR-1 (docs/20 §PR-1) — singura cale prin care serverul calculeaza o ciorna: piscina de workeri (engine-pool.ts).
   Erorile piscinei devin 503 (QUOTING_ENGINE_BUSY cu Retry-After / QUOTING_ENGINE_TIMEOUT), erorile de intrare ale
   motorului acelasi 400 ca inainte (VALIDATION_ERROR, details.pricing). Cheia limitei pe firma = companyId. */

type AnyRec = Record<string, unknown>;
type EngineInput = Pick<EngineCatalog, 'catalog' | 'resolved'> & { warnings?: string[] };
export type SupplyNeeds = ReturnType<typeof supplyNeedsV2>;

export const ENGINE_BUSY_RETRY_AFTER_SEC = 5;

/** datele motorului care pleaca la worker: doar ce citeste calculul (fara randurile catalogului: Decimal / Date) */
export const engineData = (eng: EngineInput) => ({ catalog: eng.catalog, resolved: eng.resolved, warnings: eng.warnings ?? [] });

/** eroarea piscinei sau a motorului → raspunsul HTTP (ce nu e al lor ramane neschimbat) */
export function engineHttpError(e: unknown): unknown {
  if (e instanceof PricingInputError) {
    return new BadRequestException({ code: ERROR_CODES.VALIDATION_ERROR, message: e.message, details: { pricing: e.code } });
  }
  if (e instanceof EngineBusyError) {
    return new ServiceUnavailableException({
      code: ERROR_CODES.QUOTING_ENGINE_BUSY,
      message: 'The calculation server is busy; try again in a few seconds',
      details: { reason: e.reason, retryAfterSec: ENGINE_BUSY_RETRY_AFTER_SEC },
    });
  }
  if (e instanceof EngineTimeoutError) {
    return new ServiceUnavailableException({
      code: ERROR_CODES.QUOTING_ENGINE_TIMEOUT,
      message: 'The calculation took too long and was stopped',
      details: { reason: e.reason, limitMs: e.limitMs },
    });
  }
  return e;
}

@Injectable()
export class QuotingEngineService implements OnModuleDestroy {
  private readonly logger = new Logger(QuotingEngineService.name);
  readonly pool: EnginePool;

  constructor(config: ConfigService) {
    // valorile sunt deja validate la pornire (config.schema.ts); aici doar citite, cu aceleasi valori implicite
    const cfg = engineConfigSchema.parse({
      QUOTING_ENGINE_WORKERS: config.get('QUOTING_ENGINE_WORKERS'),
      QUOTING_ENGINE_TIMEOUT_MS: config.get('QUOTING_ENGINE_TIMEOUT_MS'),
      QUOTING_ENGINE_QUEUE_MAX: config.get('QUOTING_ENGINE_QUEUE_MAX'),
      QUOTING_ENGINE_COMPANY_MAX: config.get('QUOTING_ENGINE_COMPANY_MAX'),
      QUOTING_ENGINE_MAX_HEAP_MB: config.get('QUOTING_ENGINE_MAX_HEAP_MB'),
    });
    this.pool = new EnginePool(enginePoolOptions(cfg));
  }

  onModuleDestroy() {
    return this.pool.close();
  }

  private async run<T>(job: DraftJob, companyId: string, timeoutMs?: number): Promise<T> {
    try {
      return await this.pool.run<T>(job, { key: companyId, timeoutMs });
    } catch (e) {
      if (e instanceof EngineBusyError || e instanceof EngineTimeoutError) {
        this.logger.warn(`engine ${e.name} reason=${e.reason} kind=${job.kind} company=${companyId}`);
      }
      throw engineHttpError(e);
    }
  }

  /** un calcul complet: debitare (placile din nesting), pretul pe placi intregi, avertizarile catalogului */
  price(draft: QuotingDraft, eng: EngineInput, today: string, companyId: string, opts: { timeoutMs?: number } = {}): Promise<AnyRec> {
    return this.run({ kind: 'price', draft, eng: engineData(eng), today }, companyId, opts.timeoutMs);
  }

  /** OR-7c: doar pretul (fara lista de debitare), pentru geometria corpurilor */
  geometry(draft: QuotingDraft, eng: EngineInput, today: string, companyId: string): Promise<AnyRec> {
    return this.run({ kind: 'geometry', draft, eng: engineData(eng), today }, companyId);
  }

  /** lista de debitare a unei ciorne (cu nesting) */
  cutList(draft: QuotingDraft, eng: EngineInput, today: string, companyId: string): Promise<CutListV2> {
    return this.run({ kind: 'cutList', draft, eng: engineData(eng), today }, companyId);
  }

  /** necesarul pe furnizor, cu placile din nesting; `rules` = regulile de productie, din care se stie codul glisierelor */
  supplyNeeds(draft: QuotingDraft, eng: EngineInput, today: string, companyId: string, rules?: production.ProductionRulesInput): Promise<SupplyNeeds> {
    return this.run({ kind: 'supplyNeeds', draft, eng: engineData(eng), today, ...(rules ? { rules } : {}) }, companyId);
  }

  /** docs/23: modelul 3D exact al corpurilor, gaurile si planul de debitare; raspunsul nu are niciun pret */
  production(draft: QuotingDraft, eng: EngineInput, today: string, companyId: string, rules: production.ProductionRulesInput): Promise<production.ProductionResult> {
    return this.run({ kind: 'production', draft, eng: engineData(eng), today, rules }, companyId);
  }

  /** docs/23: pagina HTML a unui document de productie (fise / etichete); PDF-ul il face Chrome, in afara piscinei */
  productionDocument(
    document: 'sheets' | 'labels',
    draft: QuotingDraft,
    eng: EngineInput,
    today: string,
    companyId: string,
    rules: production.ProductionRulesInput,
    info: production.ProductionDocumentInfo,
    options?: production.ProductionDocumentOptions,
  ): Promise<string> {
    return this.run({ kind: 'productionDocument', document, draft, eng: engineData(eng), today, rules, info, ...(options ? { options } : {}) }, companyId);
  }
}
