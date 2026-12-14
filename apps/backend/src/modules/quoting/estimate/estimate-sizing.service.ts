import { Injectable, Logger } from '@nestjs/common';
import {
  CLAIM_COST_SETTING_KEYS,
  ESTIMATE_SIZING_SETTING_KEYS,
  estimateSizingReady,
  resolveClaimCostRules,
  resolveEstimateSizingRules,
  sizingFromEstimate,
  type EstimateSizingRules,
  type ProjectSize,
  type SizingSource,
} from '@marketplace/shared';
import { safeErrorSummary } from '../../../common/logging/safe-error';
import { PrismaService } from '../../../infra/prisma/prisma.service';
import { ClientPriceRangeService } from './client-price-range.service';
import { RequestEstimateService } from './request-estimate.service';
import type { EstimateRoomInput } from './request-to-draft';

/* OR-8b (docs/20 §OR-8, D-OR-20 „Da, inlocuieste punctajul”) — comutatorul din Admin (system_settings.sizing_source).
   - SCORE (implicit) sau pragurile incomplete: exact scorul de azi; piscina nu se atinge (publicarea nu se schimba deloc).
   - ESTIMATE: volumul (orele) si valoarea (lei, catalogul comun) se calculeaza INAINTE de tranzactia publicarii / editarii
     (nescrise; randul volumului il scrie coada dupa commit), prin piscina, in paralel, cu timp limitat. Raspunsul PO din
     2026-12-14: marimea si zilele de raspuns din ore (pragurile din Admin), creditele din valoare (credit_value_ron lei pe
     credit, intre claim_cost_min / max); se ingheata pe cerere (project_size, credit_cost, sla_working_days), ca scorul azi.
     Totul sau nimic: orele sau valoarea lipsa (volum PARTIAL / FAILED, catalogul comun fara preturi, produse fara pret),
     piscina ocupata, timpul depasit sau orice eroare → scorul de azi pentru cererea aceea (sizing_source = SCORE). Valoarea nu
     depinde de comutatorul intervalului clientului. Nimic nu rescrie creditele dupa publicare. */

/** cheia piscinei pentru calculul de la publicare (nu e o firma; limita pe cheie il tine departe de calculele firmelor) */
export const PUBLISH_POOL_KEY = 'platform:publish';
/** cat asteapta publicarea volumul si valoarea; peste → scorul de azi. Acelasi timp merge si la piscina (se numara de la
 *  intrarea in coada): lucrarile ramase sunt scoase din coada sau oprite, nu tin locurile cheii si workerii dupa publicare. */
export const PUBLISH_ESTIMATE_TIMEOUT_MS = 5_000;

export interface ScoreSizing {
  score: number;
  size: ProjectSize;
  creditCost: number;
}

export interface FrozenSizing {
  projectSize: ProjectSize;
  creditCost: number;
  sizingSource: SizingSource;
  /** null = zilele de azi (SLA_DAYS[marime]) */
  slaWorkingDays: number | null;
}

/** camerele procesate la publicare → intrarea estimarii (aceleasi raspunsuri care se scriu pe cerere) */
export const publicationRooms = (
  rooms: readonly { roomType: string; answers: unknown; flowVersion: number; needsDesignHelp?: boolean }[],
): EstimateRoomInput[] =>
  rooms.map((r, i) => ({
    id: `p${i}`,
    roomType: r.roomType,
    answers: (r.answers ?? null) as Record<string, unknown> | null,
    flowVersion: r.flowVersion,
    needsDesignHelp: r.needsDesignHelp === true,
  }));

@Injectable()
export class EstimateSizingService {
  private readonly logger = new Logger(EstimateSizingService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly estimates: RequestEstimateService,
    private readonly values: ClientPriceRangeService,
  ) {}

  /** pragurile si comutatorul, citite la fiecare publicare (fara cache, ca ponderile scorului) */
  async rules(): Promise<{ sizing: EstimateSizingRules; cost: { creditValueRon: number; min: number; max: number | null } }> {
    const rows = await this.prisma.systemSetting.findMany({
      where: { key: { in: [...Object.values(ESTIMATE_SIZING_SETTING_KEYS), ...Object.values(CLAIM_COST_SETTING_KEYS)] } },
      select: { key: true, value: true },
    });
    const raw = Object.fromEntries(rows.map((r) => [r.key, r.value]));
    const cost = resolveClaimCostRules(raw);
    return { sizing: resolveEstimateSizingRules(raw), cost: { creditValueRon: cost.creditValueRon, min: cost.min, max: cost.max } };
  }

  /** valorile de inghetat pe cerere la publicare / editare */
  async forPublication(rooms: readonly EstimateRoomInput[], score: ScoreSizing): Promise<FrozenSizing> {
    const fromScore: FrozenSizing = { projectSize: score.size, creditCost: score.creditCost, sizingSource: 'SCORE', slaWorkingDays: null };
    const { sizing, cost } = await this.rules();
    // pragurile incomplete (setare stricata direct in baza): scorul, fara piscina
    if (sizing.source !== 'ESTIMATE' || !estimateSizingReady(sizing)) return fromScore;
    let timer: NodeJS.Timeout | undefined;
    try {
      const timeout = new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error('PUBLISH_ESTIMATE_TIMEOUT')), PUBLISH_ESTIMATE_TIMEOUT_MS);
      });
      const work = Promise.all([this.estimates.computeVolume(rooms, null, PUBLISH_POOL_KEY, 'publicare', { timeoutMs: PUBLISH_ESTIMATE_TIMEOUT_MS }),
        this.values.valueForCredits(rooms, PUBLISH_POOL_KEY, { timeoutMs: PUBLISH_ESTIMATE_TIMEOUT_MS }),
      ]);
      // calculul ramas dupa timp: respingerea lui nu trebuie sa iasa necaptata
      work.catch(() => undefined);
      const [{ volume }, value] = await Promise.race([work, timeout]);
      const r = sizingFromEstimate(volume, value, sizing, cost);
      if (!r) return fromScore;
      return { projectSize: r.size, creditCost: r.creditCost, sizingSource: 'ESTIMATE', slaWorkingDays: r.slaWorkingDays };
    } catch (e) {
      // publicarea nu pica si nu asteapta: scorul de azi
      this.logger.warn(`OR-8b: estimarea la publicare a esuat, se foloseste scorul: ${safeErrorSummary(e)}`);
      return fromScore;
    } finally {
      if (timer) clearTimeout(timer);
    }
  }
}
