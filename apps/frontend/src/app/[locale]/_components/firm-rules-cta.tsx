'use client';

import { ArrowRight } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { Link } from '@/i18n/routing';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { FIRM_RULES_PATH } from './firm-rules-link';
import { FIRM_TERMS_PATH } from './legal-sections';

// Cardurile de la finalul paginilor de Termeni. Stau sub sectiuni, in afara textului juridic
// versionat (Legal.*.sections) → fara bump de versiune.
// Design 2026-11: card la finalul articolului, cu buton spre documentul urmator.
function LegalLinkCard({ lead, body, href, label }: { lead: string; body: string; href: string; label: string }) {
  return (
    <Card
      as="aside"
      padding="none"
      className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3 px-6 py-5"
    >
      <p className="max-w-[460px] text-sm text-ink-2">
        <span className="font-semibold text-foreground">{lead}</span> {body}
      </p>
      <Button asChild variant="outline" size="lg" className="h-11">
        <Link href={href}>
          {label}
          <ArrowRight aria-hidden />
        </Link>
      </Button>
    </Card>
  );
}

// 2026-12-04: din Termenii pentru clienti catre Termenii pentru firme (document separat).
export function FirmTermsCta() {
  const t = useTranslations('Legal');
  return (
    <LegalLinkCard
      lead={t('firmTermsCard.lead')}
      body={t('firmTermsCard.body')}
      href={FIRM_TERMS_PATH}
      label={t('firmTerms.title')}
    />
  );
}

// E-company-9: din Termenii pentru firme catre Regulile pentru firme (valorile in vigoare).
export function FirmRulesCta() {
  const t = useTranslations('Legal');
  return (
    <LegalLinkCard
      lead={t('firmRulesCard.lead')}
      body={t('firmRulesCard.body')}
      href={FIRM_RULES_PATH}
      label={t('firmRules.title')}
    />
  );
}
