'use client';

import { ChevronRight, TriangleAlert } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { ActionConfirmDialog } from '@/app/[locale]/_components/action-confirm-dialog';
import { Alert } from '@/components/ui/alert';
import { Link } from '@/i18n/routing';
import { NEW_TAB } from './firm-article';
import { agreeAll, agreeChapter, currentValue, decidingNow, fieldsNow, readWith, type FirmRules, type Question, type QuestionChapter } from './registry';
import { presetOf, useAnswerText } from './use-answer-text';

/** ce se confirma dintr-o apasare: tot sau un capitol */
export type AgreeScope = 'ALL' | QuestionChapter;
export const agreeOf = (firm: FirmRules, scope: AgreeScope, typed: ReadonlySet<string>) => (scope === 'ALL' ? agreeAll(firm, typed) : agreeChapter(firm, scope, typed));

interface Props {
  firm: FirmRules;
  scope: AgreeScope | null;
  /** intrebarile cu un raspuns scris si nesalvat: nu se confirma aici, iar fereastra o spune */
  typed: ReadonlySet<string>;
  pending: boolean;
  error: string | null;
  onConfirm: () => void;
  onClose: () => void;
  /** un rand apasat: fereastra se inchide fara sa salveze, iar intrebarea lui se deschide */
  onQuestion: (q: Question) => void;
  /** toate raspunsurile, in lista lor */
  onList: () => void;
  /** un raspuns nesalvat asteapta pe pagina: cota din alta fila se deschide alaturi */
  newTab: boolean;
}

/** Confirmarea mai multor raspunsuri deodata: spune ce se salveaza, din ce cote ies banii si gaurile, ce gauri pornesc si ce ramane de intrebat. */
export function AgreeDialog({ firm, scope, typed, pending, error, onConfirm, onClose, onQuestion, onList, newTab }: Props) {
  const t = useTranslations('Quoting.howWeWork');
  const text = useAnswerText();
  const all = scope === 'ALL', { agreed, left, typed: kept } = scope ? agreeOf(firm, scope, typed) : { agreed: [], left: [], typed: [] };
  return (
    <ActionConfirmDialog
      open={scope !== null}
      onOpenChange={(open) => !open && onClose()}
      title={<span className="block pr-7">{scope && !all ? t('agreeChapter.title', { chapter: t(`chapters.${scope}`) }) : t('agreeAll.title')}</span>}
      tone="primary"
      confirmLabel={t(all ? 'agreeAll.confirm' : 'agreeChapter.confirm')}
      cancelLabel={t('agreeAll.cancel')}
      pendingLabel={t('agreeAll.pending')}
      pending={pending}
      error={error}
      onConfirm={onConfirm}
    >
      <p>{all ? t('agreeAll.body', { count: agreed.length }) : t('agreeChapter.body')}</p>
      {all ? (
        <Numbers firm={firm} typed={typed} brand={agreed.filter((q) => q.certainty === 'brand')} disabled={pending} onQuestion={onQuestion} onList={onList} newTab={newTab} />
      ) : (
        <>
          {/* lista lunga se deruleaza in fereastra ei: butoanele raman pe ecran si pe telefon */}
          <ul tabIndex={0} className={`${SCROLL} space-y-1 px-3 py-2 text-ui`} data-testid="agree-lines">
            {agreed.map((q) => (
              <li key={q.id}>{text.line(firm, q)}</li>
            ))}
          </ul>
        </>
      )}
      {kept.length > 0 && <Alert tone="amber" className="py-2.5" data-testid="agree-typed">{t('agreeAll.typed', { count: kept.length, list: kept.map(text.short).join(', ') })}</Alert>}
      {left.length > 0 && <p className="text-muted-foreground" data-testid="agree-left">{t('agreeChapter.left', { count: left.length, list: left.map(text.short).join(', ') })}</p>}
    </ActionConfirmDialog>
  );
}

const SCROLL = 'max-h-[34dvh] overflow-y-auto rounded-md border border-border focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-walnut';
const ROW = 'flex min-h-11 w-full items-center gap-2 px-3 py-1.5 text-left text-ui transition-colors hover:bg-surface-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-walnut disabled:opacity-60 sm:min-h-9';

/* cotele de citit inainte de confirmare, fiecare cu drumul spre intrebarea ei: intai cele din care ies pretul si gaurile, apoi ce tine de o marca */
function Numbers({ firm, typed, brand, disabled, onQuestion, onList, newTab }: { brand: readonly Question[]; disabled: boolean } & Pick<Props, 'firm' | 'typed' | 'onQuestion' | 'onList' | 'newTab'>) {
  const t = useTranslations('Quoting.howWeWork');
  const rules = useTranslations('Quoting.rulesPage.production');
  const text = useAnswerText();
  const read = readWith(firm), deciding = decidingNow(firm).filter(({ question }) => !question || !typed.has(question.id));
  const inside = (label: string, value: string) => (
    <>
      <span className="min-w-0 flex-1 sm:grid sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] sm:gap-3">
        <span className="block text-muted-foreground">{label}</span>
        <span className="block font-medium">{value}</span>
      </span>
      <ChevronRight className="size-4 shrink-0 text-muted-2" aria-hidden />
    </>
  );
  const row = (q: Question, label: string, value: string) => (
    <li key={q.id}>
      <button type="button" className={ROW} disabled={disabled} onClick={() => onQuestion(q)} data-testid={`agree-row-${q.id}`}>
        {inside(label, value)}
      </button>
    </li>
  );
  /* raspunsul intreg, cand incape intr-un rand; din intrebarile cu mai multe cote, doar cea care hotaraste */
  const decides = ({ path, question: q }: (typeof deciding)[number]) => {
    if (!q)
      return (
        <li key={path}>
          <Link href={`/quoting/rules?tab=production&group=${path.split('.')[0]}`} {...(newTab ? NEW_TAB : {})} className={ROW} data-testid={`agree-row-${path}`}>
            {inside(rules(`fields.${path}.label`), text.amount(Number(currentValue(firm, path)), 'MM'))}
          </Link>
        </li>
      );
    const fields = fieldsNow(q, read), field = fields.length > 1 && !presetOf(q, read) ? fields.find((f) => f.path === path) : undefined;
    return field ? row(q, text.label(path), text.field(field, read(path), read)) : row(q, text.short(q), text.answer(q, read));
  };
  const group = (id: string, title: string, rows: React.ReactNode) => (
    <section aria-labelledby={id}>
      <h3 id={id} className="sticky top-0 border-b border-border bg-surface-2 px-3 py-1.5 text-ui font-medium">
        {title}
      </h3>
      <ul className="divide-y divide-border">{rows}</ul>
    </section>
  );
  return (
    <>
      <div className={`${SCROLL} divide-y divide-border`} data-testid="agree-lines">
        {deciding.length > 0 && group('agree-deciding', t('agreeAll.deciding'), deciding.map(decides))}
        {brand.length > 0 && group('agree-brand', t('agreeAll.brand'), brand.map((q) => row(q, text.short(q), text.answer(q, read))))}
        <button type="button" className={`${ROW} font-medium text-walnut`} disabled={disabled} onClick={onList} data-testid="agree-see-all">
          {t('agreeAll.seeAll')}
        </button>
      </div>
      {brand.length > 0 && (
        <Alert tone="amber" icon={<TriangleAlert />} className="py-2.5">
          {t('agreeAll.scrap')}
        </Alert>
      )}
    </>
  );
}
