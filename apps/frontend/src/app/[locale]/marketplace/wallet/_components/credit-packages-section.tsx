'use client';

import type { CreditPackageDto } from '@marketplace/shared';
import { useTranslations } from 'next-intl';
import { useMoney } from '@/hooks/use-money';
import { firmRulesChunk } from '../../../_components/firm-rules-link';
import { FirmSection } from '../../../_firm/section';
import { Btn, Loading, Notice } from '../../../admin/_ui';

// Cumpara credite — pachetele active, cu pretul fara TVA, pretul pe credit si totalul cu TVA.
export function CreditPackagesSection({
  pending,
  loaded,
  packages,
  stripeEnabled,
  noSubscription,
  payDisabled,
  onBuy,
}: {
  pending: boolean;
  loaded: boolean;
  packages: CreditPackageDto[] | undefined;
  stripeEnabled: boolean;
  /** h2: fara abonament activ pachetele sunt dezactivate, cu "Reactiveaza abonamentul" alaturi */
  noSubscription: boolean;
  payDisabled: boolean;
  onBuy: (pkg: CreditPackageDto) => void;
}) {
  const t = useTranslations('Marketplace');
  const tb = useTranslations('Billing');
  const money = useMoney();

  return (
    <FirmSection
      id="packages"
      title={tb('buyCredits')}
      note={
        <>
          <p>{stripeEnabled ? tb('buyCreditsIntro') : tb('buyCreditsIntroBank')}</p>
          <p>{tb.rich('rulesNotice', { rules: firmRulesChunk('settlement') })}</p>
        </>
      }
      padded
    >
      {/* h2 (decizie PO h2-3): fara abonament activ pachetele sunt oprite (si refuzate de server,
          CREDITS_REQUIRE_ACTIVE_SUBSCRIPTION); reactivarea e chiar langa ele */}
      {noSubscription && (
        <Notice
          tone="orange"
          action={
            <a href="#subscription" className="adm-btn adm-primary">
              {t('subscriptionStatus.reactivate')}
            </a>
          }
        >
          {tb('packagesNeedSubscription')}
        </Notice>
      )}

      {pending && <Loading rows={3} className="adm-inner" />}
      {loaded && packages?.length === 0 && <p>{tb('noPackages')}</p>}
      {packages && packages.length > 0 && (
        <div className="adm-offers">
          {packages.map((p) => {
            // pretul pe credit, din pretul fara TVA al pachetului
            const perCredit = p.credits > 0 ? p.priceRon / p.credits : null;
            return (
              <article key={p.id} className="adm-offer">
                <h3>
                  {p.credits} {t('credits')}
                </h3>
                <div>
                  <b>{tb('priceExVat', { price: money(p.priceRon) })}</b>
                  <small>{tb('totalWithVat', { total: money(p.totalRon), rate: p.vatRate })}</small>
                  {perCredit !== null && <small>{tb('perCredit', { price: money(perCredit) })}</small>}
                </div>
                <Btn
                  className="adm-offerend adm-full"
                  disabled={payDisabled || noSubscription}
                  aria-label={tb('buyPackageAria', { n: p.credits })}
                  onClick={() => onBuy(p)}
                >
                  {tb('buy')}
                </Btn>
              </article>
            );
          })}
        </div>
      )}
    </FirmSection>
  );
}
