'use client';

import { useTranslations } from 'next-intl';
import { Alert } from '@/components/ui/alert';
import { useQuotingRules } from '@/hooks/use-quoting-settings';
import { Link } from '@/i18n/routing';
import { FIRST_QUESTIONS, firmRules, questionProgress } from './registry';
import { HOW_WE_WORK_PATH, placeQuery } from './use-place';

/** Banda paginii de productie: fisierele ies dupa regulile de pornire, pana raspunde firma. Cele lasate pe mai tarziu se numara si ele:
    gaurile lor lipsesc la fel. Nu apare cand nu mai e nicio intrebare fara raspuns pentru primul corp si nici la cine nu are voie sa vada
    regulile (`canRead` = acces la costuri) */
export function StartRulesBand({ canRead, canEdit }: { canRead: boolean; canEdit: boolean }) {
  const t = useTranslations('Quoting.howWeWork.band');
  const { data } = useQuotingRules(canRead);
  const { open, later } = data ? questionProgress(firmRules(data.sections.production, data.sections.advanced), FIRST_QUESTIONS) : { open: 0, later: 0 };
  if (!open && !later) return null;
  return (
    <Alert tone="info" className="adm-pr-start py-2" data-testid="start-rules-band">
      <div className="flex flex-wrap items-center justify-between gap-x-4">
        <span className="min-w-0 flex-1 basis-64">{t(canEdit ? 'text' : 'readOnly', { count: open + later })}</span>
        <Link href={open ? HOW_WE_WORK_PATH : `${HOW_WE_WORK_PATH}${placeQuery({ view: 'list', filter: 'LATER' })}`} className="inline-flex min-h-11 items-center rounded-md font-medium text-walnut underline underline-offset-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-walnut lg:min-h-8">
          {t(canEdit ? 'open' : 'see')}
        </Link>
      </div>
    </Alert>
  );
}
