'use client';

import type { CompanyPenaltyStatusDto } from '@marketplace/shared';
import { useFormatter, useTranslations } from 'next-intl';
import { firmRulesChunk } from '../../../_components/firm-rules-link';
import { Meter } from '../../../_firm/meter';
import { FirmSection } from '../../../_firm/section';
import { Notice, Pair } from '../../../admin/_ui';

// Penalizari: punctele active fata de pragul de suspendare + evenimentele care inca numara.
export function PenaltiesSection({ status }: { status: CompanyPenaltyStatusDto }) {
  const tp = useTranslations('Penalties');
  const format = useFormatter();
  const atLimit = status.suspended || (status.threshold > 0 && status.activePoints >= status.threshold);

  return (
    <FirmSection id="penalties" title={tp('title')} padded>
      <div className="adm-flex">
        <span className="adm-bignum">{status.activePoints}</span>
        <span>{tp('pointsRest', { threshold: status.threshold })}</span>
      </div>
      <Meter
        value={status.activePoints}
        max={status.threshold}
        tone={atLimit ? 'red' : 'orange'}
        label={tp('points', { active: status.activePoints, threshold: status.threshold })}
      />
      {status.suspended && (
        <Notice tone="red">
          {tp('suspended', {
            until: status.suspendedUntil ? format.dateTime(new Date(status.suspendedUntil), { dateStyle: 'medium' }) : '',
          })}
        </Notice>
      )}
      {status.events.length > 0 && (
        <div className="adm-pairs">
          {status.events.map((e) => (
            <Pair key={e.id} name={tp.has(`rule.${e.ruleKey}`) ? tp(`rule.${e.ruleKey}`) : e.ruleKey}>
              {e.points} {tp('pts')} · {tp('expires')} {format.dateTime(new Date(e.expiresAt), { dateStyle: 'medium' })}
            </Pair>
          ))}
        </div>
      )}
      <p>{tp.rich('rulesLink', { rules: firmRulesChunk('penalties') })}</p>
    </FirmSection>
  );
}
