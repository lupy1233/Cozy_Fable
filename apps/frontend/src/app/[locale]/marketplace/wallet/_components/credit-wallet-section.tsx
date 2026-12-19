'use client';

import type { CreditWalletDto } from '@marketplace/shared';
import { ArrowRight } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { FirmSection } from '../../../_firm/section';
import { BtnLink, Loading, Notice, Pair } from '../../../admin/_ui';

// Portofelul de credite: soldul disponibil sus, mare; rezervate + total alaturi.
export function CreditWalletSection({
  pending,
  wallet,
  canBuy,
  readOnlyNote,
}: {
  pending: boolean;
  wallet: CreditWalletDto | undefined;
  /** OWNER/MANAGER: apare actiunea "Cumpara credite" (ancora la pachete) */
  canBuy: boolean;
  /** angajat: nota ca doar proprietarul/managerul cumpara si vede comenzile */
  readOnlyNote: boolean;
}) {
  const t = useTranslations('Marketplace');
  const tb = useTranslations('Billing');

  return (
    <FirmSection id="credits" title={t('wallet.title')} padded>
      {pending ? (
        <Loading rows={3} className="adm-inner" />
      ) : wallet ? (
        <div className="adm-two adm-balance">
          <div className="adm-stack">
            <small>{t('wallet.available')}</small>
            <span className="adm-bignum adm-huge">{wallet.available}</span>
            {canBuy && (
              <div className="adm-actions">
                <a href="#packages" className="adm-btn adm-primary">
                  {tb('buyCredits')}
                </a>
              </div>
            )}
          </div>
          <div className="adm-stack">
            <div className="adm-pairs">
              <Pair name={t('wallet.reserved')}>{wallet.reserved}</Pair>
              <Pair name={t('wallet.totalHeld')}>{wallet.balance + wallet.reserved}</Pair>
            </div>
            <small>{t('wallet.reservedHint')}</small>
            {/* preluarile au pagina lor; de aici doar trimiterea */}
            <div>
              <BtnLink variant="link" href="/marketplace/claims">
                {t('myClaims.goToPage')} <ArrowRight size={16} />
              </BtnLink>
            </div>
          </div>
        </div>
      ) : (
        <p>{t('wallet.none')}</p>
      )}
      {readOnlyNote && <Notice tone="blue">{t('wallet.readOnlyNote')}</Notice>}
    </FirmSection>
  );
}
