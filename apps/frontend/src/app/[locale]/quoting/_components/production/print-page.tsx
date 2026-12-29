'use client';

import { useLocale, useTranslations } from 'next-intl';
import { Fragment, useEffect, useMemo, useState, type ReactNode, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import type { ProductionIndex } from '@/lib/quoting/production-model';

// docs/23 — hartia care iese direct din browser, pentru statiile fara PDF de la server (materiale, cant, livrare, adunarea unui
// corp). Foaia sta mereu in pagina, ascunsa: si cine tipareste din meniul browserului primeste foaia, cu „CIORNĂ” pe ea, nu o
// poza taiata a ecranului. Capul (proiect, statie, versiune, cod, data) e in <thead>, deci se repeta pe fiecare pagina.
// Titlul proiectului nu ajunge pe hartie (poate avea numele clientului, D-OR-37): doar numarul.

const MARK = 'admPrint';

/** `shownIn` = pagina careia ii e foaia. Filele raman montate cand sunt ascunse, deci pot fi mai multe foi in document: se
 * tipareste doar a paginii care se vede; cand niciuna nu se vede, browserul tipareste ca inainte */
export function PrintPage({ shownIn, children, testId }: { shownIn: RefObject<HTMLElement | null>; children: ReactNode; testId?: string }) {
  const [host, setHost] = useState<HTMLElement | null>(null);
  useEffect(() => {
    const el = document.createElement('div');
    el.className = 'adm adm-pr-pp';
    el.hidden = true;
    document.body.append(el);
    setHost(el);
    const release = () => {
      delete el.dataset.now;
      if (!document.querySelector('.adm-pr-pp[data-now]')) delete document.body.dataset[MARK];
    };
    // alegerea ramane pana la tiparirea urmatoare: pe ecran semnele nu schimba nimic, iar un telefon poate anunta `afterprint`
    // inainte sa deseneze foaia
    const choose = () => {
      if (!shownIn.current || shownIn.current.closest('[hidden]')) return release();
      el.dataset.now = '';
      document.body.dataset[MARK] = '1';
    };
    window.addEventListener('beforeprint', choose);
    return () => {
      window.removeEventListener('beforeprint', choose);
      el.remove();
      release();
    };
  }, [shownIn]);
  return host && createPortal(<div data-testid={testId}>{children}</div>, host);
}

export interface PrintColumn {
  label: string;
  /** latimea, in procente din foaie */
  width: number;
  align?: 'right' | 'center';
}

/** o foaie: tabelul cu capul repetat. Foaia urmatoare incepe pe pagina noua */
export function PrintSheet({ index, station, heading, facts, columns, tight = false, children }: { index: ProductionIndex; station: string; heading?: ReactNode; facts?: readonly (string | null | false | undefined)[]; columns: readonly PrintColumn[]; /** randuri mai stranse, cand foaia trebuie sa incapa pe o pagina */ tight?: boolean; children: ReactNode }) {
  const t = useTranslations('Quoting.production');
  const locale = useLocale();
  const today = useMemo(() => new Intl.DateTimeFormat(locale === 'en' ? 'en-GB' : 'ro-RO', { day: '2-digit', month: '2-digit', year: 'numeric' }).format(new Date()), [locale]);
  const { projectNumber, versionNo, fingerprint } = index.dto;
  const own = facts?.filter(Boolean).join(' · ');
  return (
    <table className="adm-pr-pp-sheet" data-tight={tight || undefined}>
      <colgroup>
        {columns.map((c) => (
          <col key={c.label} style={{ width: `${c.width}%` }} />
        ))}
      </colgroup>
      <thead>
        <tr>
          <td colSpan={columns.length} className="adm-pr-pp-head">
            {versionNo === null && <p className="adm-pr-pp-draft">{t('print.draft')}</p>}
            <p className="adm-pr-pp-line">
              <b>{t('print.head', { number: projectNumber, what: station })}</b>
              <span>{[versionNo === null ? t('calc.draft') : t('calc.version', { n: versionNo }), t('fingerprint', { code: fingerprint }), t('print.date', { date: today })].join(' · ')}</span>
            </p>
            {heading && <h2>{heading}</h2>}
            {own && <p className="adm-pr-pp-facts">{own}</p>}
          </td>
        </tr>
        <tr>
          {columns.map((c) => (
            <th key={c.label} scope="col" data-align={c.align}>
              {c.label}
            </th>
          ))}
        </tr>
      </thead>
      {children}
    </table>
  );
}

/** titlul unei parti din foaie, peste toata latimea; ramane lipit de primul ei rand. `picture` = desenul, in dreapta titlului */
export function PrintPart({ title, note, span, picture }: { title: string; note?: string | null; span: number; picture?: ReactNode }) {
  return (
    <tr className="adm-pr-pp-part">
      <th colSpan={span} scope="colgroup">
        {picture ? (
          <span className="adm-pr-pp-picture">
            {title}
            {picture}
          </span>
        ) : (
          title
        )}
        {note && <small>{note}</small>}
      </th>
    </tr>
  );
}

/** codurile unui rand, mai mic: un cod nu se rupe intre doua randuri. Cu `marks`, langa cod scrie si ca piesa nu se taie asa */
export function PrintCodes({ parts, marks }: { parts: readonly { id: string; quantity: number }[]; marks?: ProductionIndex }) {
  const t = useTranslations('Quoting.production.part');
  return (
    <small>
      {parts.map((p, i) => {
        const mark = marks?.cutMark(p.id);
        return (
          <Fragment key={p.id}>
            {i > 0 && ', '}
            <span className="adm-pr-st-whole">{p.quantity > 1 ? `${p.id} × ${p.quantity}` : p.id}</span>
            {mark && ` (${t(mark === 'ERROR' ? 'stop' : 'otherwise')})`}
          </Fragment>
        );
      })}
    </small>
  );
}

/** patratul de bifat cu pixul; pe ecran nu exista (nimic nu se tine minte) */
export const PrintTick = () => <span className="adm-pr-pp-tick" />;
