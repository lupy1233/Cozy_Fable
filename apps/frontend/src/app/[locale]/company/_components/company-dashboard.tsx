'use client';

import { companyProfileUpdateSchema, type CompanyDto } from '@marketplace/shared';
import { useFormatter, useTranslations } from 'next-intl';
import { useState } from 'react';
import { useSubscription } from '@/hooks/use-marketplace';
import { FirmRulesLink } from '../../_components/firm-rules-link';
import { SubscriptionStatusNotice } from '../../marketplace/_components/subscription-status-notice';
import { toast } from '@/components/ui/toaster';
import { apiErrorKey } from '@/lib/error-messages';
import { companyCan } from '@/lib/company-permissions';
import { useUpdateCompanyProfile } from '@/hooks/use-company';
import { FirmSection } from '../../_firm/section';
import { Badge, Btn, BtnLink, FormField, Notice, PageHead, TextInput, type Tone } from '../../admin/_ui';
import { LocationsSection } from './locations-section';
import { OfferPermissionsSection } from './offer-permissions-section';
import { PortfolioSection } from './portfolio-section';
import { BrandedFormSection } from './branded-form-section';
import { SectionNav } from './section-nav';
import { TeamSection } from './team-section';
import { useScrollToHashSection } from './use-scroll-to-hash';

// Starea verificarii firmei, la vedere in antet. Culoarea spune cine are mutarea:
// albastru = asteapta verificarea, verde = in regula, rosu = problema.
const STATUS_TONE: Record<CompanyDto['status'], Tone> = { PENDING_VERIFICATION: 'blue', APPROVED: 'green', REJECTED: 'red', SUSPENDED: 'red' };

export function CompanyDashboard({ company }: { company: CompanyDto }) {
  const t = useTranslations('Company');
  const format = useFormatter();
  // matricea de permisiuni (offerFieldPermissions) ramane doar a proprietarului — verificare inline
  const isOwner = company.myRole === 'OWNER';
  // E-admin-platform-58: permisiunile vin din CompanyDto.permissions (aceleasi roluri ca inainte)
  const canEditProfile = companyCan(company, 'COMPANY_PROFILE_EDIT');
  const canManageMembers = companyCan(company, 'MEMBERS_MANAGE');
  const canManageBilling = companyCan(company, 'BILLING_MANAGE');

  const navItems = [
    { id: 'profile', label: t('profile') },
    { id: 'locations', label: t('locations') },
    { id: 'team', label: t('team') },
    { id: 'portfolio', label: t('portfolio') },
    { id: 'branded-form', label: t('navBrandedForm') },
    { id: 'permissions', label: t('navPermissions') },
  ];

  // h1 (etapa 11): legaturile din „Pregateste-ti firma” (Panou) → /company#sectiune
  useScrollToHashSection();

  return (
    <>
      <PageHead
        title={t('dashboardTitle')}
        note={
          <>
            {t('dashboardSubtitle')} <FirmRulesLink className="adm-textlink">{t('rulesLink')}</FirmRulesLink>
          </>
        }
      >
        <Badge tone={STATUS_TONE[company.status]} dot>
          {t('status')}: {t(`statusValue.${company.status}`)}
        </Badge>
      </PageHead>
      <SectionNav label={t('sectionsNav')} items={navItems} />

      <div className="adm-col">
        {company.status === 'PENDING_VERIFICATION' && <Notice tone="blue">{t('pendingNotice')}</Notice>}
        {company.status === 'REJECTED' && (
          <Notice tone="red">
            {t('rejectedNotice', { reason: company.rejectionReason ?? '' })}{' '}
            <FirmRulesLink anchor="verification" className="adm-textlink">
              {t('rulesReapplyLink')}
            </FirmRulesLink>
          </Notice>
        )}
        {company.status === 'SUSPENDED' && company.suspendedUntil && (
          <Notice tone="red">
            {t('suspendedNotice', {
              until: format.dateTime(new Date(company.suspendedUntil), { dateStyle: 'medium' }),
            })}{' '}
            <FirmRulesLink anchor="suspension" className="adm-textlink">
              {t('rulesSuspensionLink')}
            </FirmRulesLink>
          </Notice>
        )}
        {company.status === 'APPROVED' && <SubscriptionBanner />}

        <FirmSection id="profile" title={t('profile')} aside={company.isVatPayer && <Badge tone="blue">{t('vatPayer')}</Badge>} padded>
          <div>
            <b>{company.name}</b>
            <small>
              {t('cui')}: {company.isVatPayer ? 'RO' : ''}
              {company.cui.replace(/^RO/i, '')} · {t('regComNumber')}: {company.regComNumber}
            </small>
            <small>
              {company.addressText}, {company.city}, {company.county}
            </small>
          </div>
          {canManageBilling && <BillingEmailForm company={company} />}
        </FirmSection>

        <LocationsSection company={company} canManage={canEditProfile} />
        <TeamSection company={company} canManage={canManageMembers} />
        <PortfolioSection company={company} canManage={canEditProfile} />
        <BrandedFormSection canManage={canEditProfile} />
        <OfferPermissionsSection company={company} isOwner={isOwner}>
          {/* OR-4 2c: comutatorul D-OR-26 sta acum pe pagina regulilor din Ofertare; aici ramane trimiterea */}
          <div className="adm-row" data-testid="quoting-costs-moved">
            <div className="adm-grow">
              <b>{t('quotingCostsTitle')}</b>
              <small>{t('quotingCostsMoved')}</small>
            </div>
            <BtnLink href="/quoting/rules">{t('quotingCostsMovedLink')}</BtnLink>
          </div>
        </OfferPermissionsSection>
      </div>
    </>
  );
}

// Banner abonament (L0-D): expira in <= 7 zile → amber; lipsa/expirat → mesajul comun h2
// (acelasi ca pe Panou, Marketplace, Preluari si Portofel, cu data expirarii si creditele).
const SUBSCRIPTION_WARN_DAYS = 7;

function SubscriptionBanner() {
  const t = useTranslations('Company');
  const subscription = useSubscription();
  if (subscription.isPending || subscription.isError) return null;
  const sub = subscription.data;
  if (!sub) return <SubscriptionStatusNotice />;
  if (sub.daysLeft > SUBSCRIPTION_WARN_DAYS) return null;
  return (
    <Notice tone="orange" action={<BtnLink href="/marketplace/wallet#subscription">{t('subscriptionBanner.extend')}</BtnLink>}>
      {t('subscriptionBanner.expiring', { tier: sub.tier, n: sub.daysLeft })}
    </Notice>
  );
}

// E-company-24: adresa de facturare optionala (ex. contabilul) — primeste proforma si facturile.
const billingEmailSchema = companyProfileUpdateSchema.pick({ billingEmail: true });

function BillingEmailForm({ company }: { company: CompanyDto }) {
  const t = useTranslations('Company');
  const update = useUpdateCompanyProfile();
  const saved = company.billingEmail ?? '';
  const [value, setValue] = useState(saved);
  const [invalid, setInvalid] = useState(false);
  const apiErr = update.error ? apiErrorKey(update.error) : null;
  const dirty = value.trim().toLowerCase() !== saved;

  const save = () => {
    const parsed = billingEmailSchema.safeParse({ billingEmail: value });
    if (!parsed.success) {
      setInvalid(true);
      return;
    }
    setInvalid(false);
    // gol = stergere
    update.mutate(
      { billingEmail: parsed.data.billingEmail || null },
      {
        onSuccess: (c) => {
          setValue(c.billingEmail ?? '');
          toast.success(t('billingEmail.saved'));
        },
      },
    );
  };

  return (
    <div className="adm-stack adm-tight">
      <div className="adm-inlineform">
        <FormField label={t('billingEmail.label')} hint={t('billingEmail.hint')} error={invalid ? t('billingEmail.invalid') : undefined}>
          <TextInput
            type="email"
            inputMode="email"
            autoComplete="email"
            maxLength={254}
            placeholder={t('billingEmail.placeholder')}
            value={value}
            onChange={(e) => {
              setValue(e.target.value);
              setInvalid(false);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && dirty && !update.isPending) save();
            }}
          />
        </FormField>
        <Btn onClick={save} disabled={update.isPending || !dirty}>
          {t('billingEmail.save')}
        </Btn>
      </div>
      {apiErr && (
        <Notice tone="red" role="alert">
          {t.has(apiErr.key) ? t(apiErr.key) : t('apiErrors.INTERNAL_ERROR')}
        </Notice>
      )}
    </div>
  );
}
