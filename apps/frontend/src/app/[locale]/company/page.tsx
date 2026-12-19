'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import {
  companyOnboardingSchema,
  type CompanyDto,
  type CompanyOnboardingInput,
} from '@marketplace/shared';
import { useTranslations } from 'next-intl';
import { forwardRef, type InputHTMLAttributes } from 'react';
import { useForm } from 'react-hook-form';
import { ApiError } from '@/lib/api';
import { apiErrorKey } from '@/lib/error-messages';
import { RoleOnlyScreen, useRequireAuth } from '@/lib/require-auth';
import { useMyCompany, useOnboardCompany } from '@/hooks/use-company';
import { cn } from '@/lib/utils';
import { firmRulesChunk } from '../_components/firm-rules-link';
import { FirmLoading } from '../_firm/firm-loading';
import { Btn, Card, FormField, LoadFailed, Notice, PageHead } from '../admin/_ui';
import { CompanyDashboard } from './_components/company-dashboard';

export default function CompanyPage() {
  // f4: fara sesiune → login cu intoarcere; alt rol → ecranul de acces
  const auth = useRequireAuth('COMPANY_USER');
  const me = auth.me;
  const company = useMyCompany();

  if (auth.status === 'wrongRole') return <RoleOnlyScreen role="COMPANY_USER" />;
  // 'loading' acopera si „cine sunt eu” in eroare (pana pleaca redirectul spre login)
  const loading = auth.status === 'loading' || company.isPending;
  if (!loading) {
    // 404 (NOT_FOUND) = userul nu are inca firma → formular onboarding
    const noCompany = company.isError && company.error instanceof ApiError && company.error.status === 404;
    if (noCompany) return <OnboardingForm />;
    if (company.data) return <CompanyDashboard company={company.data as CompanyDto} />;
  }

  // cat timp ruleaza redirectul (sesiune expirata) raman oasele paginii, nu o eroare
  if (loading) return <FirmLoading />;
  return (
    <LoadFailed
      onRetry={() => {
        void me.refetch();
        void company.refetch();
      }}
    />
  );
}

const TEXT_FIELDS = ['name', 'cui', 'regComNumber', 'addressText', 'county', 'city'] as const;

function OnboardingForm() {
  const t = useTranslations('Company');
  const onboard = useOnboardCompany();

  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<CompanyOnboardingInput>({
    resolver: zodResolver(companyOnboardingSchema),
  });

  const onSubmit = handleSubmit((values) => onboard.mutate(values));
  const apiErr = onboard.error ? apiErrorKey(onboard.error) : null;

  // mesajele schemei sunt chei i18n (Company.validation.*); restul cad pe mesajul generic
  const fieldError = (name: keyof CompanyOnboardingInput) => {
    const message = errors[name]?.message;
    if (!message) return undefined;
    const key = `validation.${message}`;
    return t.has(key) ? t(key) : t('apiErrors.VALIDATION_ERROR');
  };

  const field = (name: keyof CompanyOnboardingInput) => {
    const numeric = !(TEXT_FIELDS as readonly string[]).includes(name);
    return (
      <FormField label={t(name)} error={fieldError(name)}>
        <RefInput type={numeric ? 'number' : 'text'} step={numeric ? 'any' : undefined} {...register(name, numeric ? { valueAsNumber: true } : {})} />
      </FormField>
    );
  };

  return (
    <div className="adm-narrow">
      <PageHead title={t('onboardingTitle')} note={t('onboardingSubtitle')} />
      <Card as="div" className="adm-padded">
        <form onSubmit={onSubmit} className="adm-stack" noValidate>
          {field('name')}
          <div className="adm-two">
            {field('cui')}
            {field('regComNumber')}
          </div>
          <small>{t('cuiVatHint')}</small>
          {field('addressText')}
          <div className="adm-two">
            {field('county')}
            {field('city')}
          </div>
          <div className="adm-two">
            {field('lat')}
            {field('lng')}
          </div>
          {apiErr && (
            <Notice tone="red" role="alert">
              {t.has(apiErr.key) ? t(apiErr.key) : t('apiErrors.INTERNAL_ERROR')}
            </Notice>
          )}
          <p>{t.rich('rulesNotice', { rules: firmRulesChunk(undefined, true) })}</p>
          <div className="adm-actions">
            <Btn type="submit" variant="primary" disabled={onboard.isPending} aria-busy={onboard.isPending}>
              {t('submit')}
            </Btn>
          </div>
        </form>
      </Card>
    </div>
  );
}

// react-hook-form citeste campul prin ref: cutia consolei, cu ref-ul pe <input>
const RefInput = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement> & { invalid?: boolean }>(({ invalid, ...props }, ref) => (
  <div className={cn('adm-field', invalid && 'adm-invalid')}>
    <input ref={ref} aria-invalid={invalid || undefined} {...props} />
  </div>
));
RefInput.displayName = 'RefInput';
