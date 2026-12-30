'use client';

import { useLocale, useTranslations } from 'next-intl';
import { useQuotingCatalog } from '@/hooks/use-quoting';
import { Link } from '@/i18n/routing';
import type { Question, ReadAnswer } from './registry';
import type { AnswerText } from './use-answer-text';

// Pretul ia un articol din catalogul firmei, oricare ar fi raspunsul: langa intrebare se vede care, ca omul sa observe pe loc cand cele
// doua nu se potrivesc (glisiera cu bile la cutia cu glisiere ascunse, cantul de 0,4 la raspunsul de 1 mm).
interface Needed { role: string; name: 'runner' | 'box' | 'band'; /** cota raspunsului pe care o are si articolul */ mm?: unknown }
const runner = (read: ReadAnswer): Needed => (read('construction.drawers.box') === 'METAL' ? { role: 'DRAWER_BOX_SYSTEM', name: 'box' } : { role: 'DRAWER_BALL_SLIDE', name: 'runner' });
export const ARTICLES: Record<string, (read: ReadAnswer) => Needed> = {
  'bands.bodyMm': (read) => ({ role: 'EDGE_BAND_THIN', name: 'band', mm: read('construction.bands.thinMm') }),
  'bands.frontMm': (read) => ({ role: 'EDGE_BAND_THICK', name: 'band', mm: read('construction.bands.thickMm') }),
  'drawers.kind': runner,
  'drawers.runner': runner,
};

/** nimic, cand intrebarea nu tine de un articol, firma nu l-a ales sau omul nu vede catalogul */
export function FirmArticle({ q, read, text, canEdit, newTab }: { q: Question; read: ReadAnswer; text: AnswerText; canEdit: boolean; newTab: boolean }) {
  const needed = ARTICLES[q.id]?.(read);
  return needed ? <Article {...needed} text={text} canEdit={canEdit} newTab={newTab} /> : null;
}

function Article({ role, name, mm, text, canEdit, newTab }: Needed & { text: AnswerText; canEdit: boolean; newTab: boolean }) {
  const t = useTranslations('Quoting.howWeWork.article');
  const locale = useLocale();
  const { data } = useQuotingCatalog('v2');
  const id = data?.roleDefaults[role], item = id ? data?.items.find((x) => x.id === id) : undefined;
  if (!item) return null;
  const has = item.thicknessMm, differs = typeof mm === 'number' && has !== null && Math.abs(has - mm) > 0.05;
  return (
    <p className="text-ui" data-testid="question-article">
      {t(name)} <b className="font-medium">{locale === 'en' && item.nameEn ? item.nameEn : item.name}</b>
      {item.supplierCode ? ` (${item.supplierCode})` : ''}.{' '}
      {differs && <span className="text-brass-ink">{t('differs', { has: text.amount(has, 'MM'), wanted: text.amount(mm, 'MM') })} </span>}
      {canEdit && (
        <Link href="/quoting/catalog" {...(newTab ? NEW_TAB : {})} className="font-medium text-walnut underline underline-offset-2">
          {t('change')}
        </Link>
      )}
    </p>
  );
}
/** cu un raspuns nesalvat pe ecran, alta pagina se deschide alaturi: raspunsul nu se pierde */
export const NEW_TAB = { target: '_blank', rel: 'noopener' } as const;
