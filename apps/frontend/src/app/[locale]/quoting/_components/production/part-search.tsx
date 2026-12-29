'use client';

import { Search, X } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type ReactNode, type RefObject } from 'react';
import { findInProduction, type FindResult, type Found } from '@/lib/quoting/production-find';
import type { Part, ProductionIndex } from '@/lib/quoting/production-model';
import { cn } from '@/lib/utils';
import { useProductionText } from './bits';

// docs/23 — „Caută piesa după cod”, in orice fila: codul de pe eticheta (scris sau scanat), numarul corpului, randul din lista
// furnizorului sau cuvinte. Un cod se deschide doar cand exista intocmai: unul din alt calcul spune ca nu exista, nu arata
// alta piesa. Textul ramane selectat, deci urmatorul cod il inlocuieste.

/** piesa deschisa pe tot ecranul si lista din care vine: „inainte” si „inapoi” merg prin ea */
export interface OpenPart {
  partId: string;
  side: 1 | 2;
  ids: readonly string[];
  of: { word: 'ofCabinet' | 'ofRow' | 'ofResults'; name: string };
}
type Option = Extract<Found, { kind: 'part' | 'cabinet' }>;
const SHOWN_MAX = 40;
// cititorul de coduri scrie ca o tastatura, dar mult mai repede decat un om, si apasa Enter la sfarsit
const SCAN_GAP_MS = 80;
const SCAN_MIN = 3;

const inField = (el: EventTarget | null): boolean => el instanceof Element && !!el.closest('input, textarea, select, [contenteditable="true"], [role="dialog"], [role="menu"]');

export interface PartFinder {
  input: RefObject<HTMLInputElement | null>;
  text: string;
  setText: (text: string) => void;
  result: FindResult;
  options: Option[];
  /** randul de lista gasit (P036): are mai multe piese, deci nu se deschide singur niciuna */
  row: Extract<Found, { kind: 'row' }> | null;
  listOpen: boolean;
  setListOpen: (open: boolean) => void;
  active: number;
  setActive: (i: number) => void;
  /** s-a apasat Enter: daca nu exista, se spune */
  asked: boolean;
  submit: () => void;
  choose: (option: Option) => void;
  /** piesa de pe ecran */
  open: OpenPart | null;
  show: (partId: string, side?: 1 | 2) => void;
  setSide: (side: 1 | 2) => void;
  /** telefon: pagina cautarii, fara nicio piesa aleasa inca */
  sheet: boolean;
  start: () => void;
  close: () => void;
}

export function usePartFinder(index: ProductionIndex | null, phone: boolean, onCabinet: (cabinetId: string) => void): PartFinder {
  const t = useTranslations('Quoting.production');
  const x = useProductionText();
  const input = useRef<HTMLInputElement>(null);
  const [text, write] = useState('');
  const [listOpen, setListOpen] = useState(false);
  const [picked, setActive] = useState<number | null>(null);
  const [asked, setAsked] = useState(false);
  const [chosen, setOpen] = useState<OpenPart | null>(null);
  const [sheet, setSheet] = useState(false);
  // dupa o recalculare, piesa sau vecinele ei pot sa nu mai existe
  const open = useMemo(() => (chosen && index?.parts.has(chosen.partId) ? { ...chosen, ids: chosen.ids.filter((id) => index.parts.has(id)) } : null), [chosen, index]);

  // ce se poate scrie despre o piesa, in limba paginii: numele, felul placii („usa glisanta”, cand numele e doar „Ușă”), partea, corpul
  const textOf = useMemo(() => {
    const known = new Map<string, string>();
    return (p: Part): string => {
      let own = known.get(p.id);
      if (own === undefined) {
        const cabinet = index?.cabinets.get(p.cabinetId);
        own = [x.partName(p), t.has(`kinds.${p.kind}`) ? t(`kinds.${p.kind}`) : '', x.partSide(p), cabinet ? x.cabinetName(cabinet) : ''].join(' ');
        known.set(p.id, own);
      }
      return own;
    };
  }, [index, t, x]);
  const lookUp = useCallback(
    (value: string): FindResult => {
      if (!index) return { code: false, exact: null, more: [] };
      const r = findInProduction(index, value, textOf);
      // „C15-0”, pe drumul spre „C15-08”: se arata piesele corpului, nu „nu există”
      if (r.code && !r.exact && !r.more.length && /[^0-9a-z]0+$/i.test(value)) return { ...r, more: findInProduction(index, value.replace(/[^0-9a-z]0+$/i, ''), textOf).more };
      return r;
    },
    [index, textOf],
  );
  const result = useMemo(() => lookUp(text), [lookUp, text]);
  const row = result.exact?.kind === 'row' ? result.exact : null;
  const options = useMemo(() => [...(result.exact && result.exact.kind !== 'row' ? [result.exact] : []), ...result.more].filter((o): o is Option => o.kind !== 'row').slice(0, SHOWN_MAX), [result]);
  // Enter deschide ce e sigur: codul gasit intocmai sau, la cuvinte, prima piesa. Un cod fara potrivire sau un rand cu mai multe
  // piese nu alege singur nimic
  const sure = result.exact && !row ? 0 : !result.code && options.length ? 0 : -1;
  const active = picked !== null && picked < options.length ? picked : sure;

  const setText = useCallback((value: string) => {
    write(value);
    setActive(null);
    setAsked(false);
    setListOpen(value.trim() !== '');
  }, []);
  const idsOfCabinet = useCallback((partId: string): Pick<OpenPart, 'ids' | 'of'> => {
    const part = index?.parts.get(partId);
    return { ids: part ? index!.partsOf(part.cabinetId).map((p) => p.id) : [partId], of: { word: 'ofCabinet', name: part?.cabinetNo ?? '' } };
  }, [index]);
  const show = useCallback((partId: string, side: 1 | 2 = 1) => setOpen((old) => (old?.ids.includes(partId) ? { ...old, partId, side } : { partId, side, ...idsOfCabinet(partId) })), [idsOfCabinet]);

  // dupa un cod, textul lui ramane selectat, gata de urmatorul: abia dupa desenare, fiindca un cod scanat intra atunci in camp.
  // La atingere campul nu tine focusul: tastatura de pe ecran ar acoperi piesa, iar cititorul merge si fara camp
  const selectNext = useRef(false);
  useLayoutEffect(() => {
    if (!selectNext.current) return;
    selectNext.current = false;
    input.current?.focus();
    input.current?.select();
  });
  const ready = () => {
    if (typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches) input.current?.blur();
    else {
      selectNext.current = true;
      input.current?.select();
    }
  };

  const settle = () => {
    setListOpen(false);
    setAsked(false);
    setActive(null);
  };
  const pick = (option: Option, r: FindResult, value: string) => {
    settle();
    if (option.kind === 'cabinet') {
      setOpen(null);
      setSheet(false);
      onCabinet(option.cabinetId);
      return;
    }
    // lista din care vine: randul P036, cuvintele scrise sau, la un cod, corpul piesei
    const ids = r.more.flatMap((o) => (o.kind === 'part' ? [o.partId] : []));
    const list: Pick<OpenPart, 'ids' | 'of'> = r.exact?.kind === 'row' ? { ids, of: { word: 'ofRow', name: r.exact.code } } : !r.code ? { ids, of: { word: 'ofResults', name: value.trim() } } : idsOfCabinet(option.partId);
    setOpen({ partId: option.partId, side: option.side, ...list });
    ready();
  };
  const submit = () => {
    const option = options[active];
    if (option) pick(option, result, text);
    else {
      setAsked(true);
      setListOpen(text.trim() !== '');
      // un cod care nu e in calcul nu lasa pe ecran piesa dinainte: ar fi luata drept cea scanata
      if (result.code && !row) {
        setOpen(null);
        setSheet(phone);
      }
      input.current?.select();
    }
  };

  // codul scanat cand focusul nu e in niciun camp: cititorul merge din orice loc al paginii
  const scanned = useRef<(value: string) => void>(() => {});
  scanned.current = (value) => {
    if (!index) return;
    write(value);
    const r = lookUp(value);
    if (r.code && r.exact && r.exact.kind !== 'row') return pick(r.exact, r, value);
    setActive(null);
    setAsked(true);
    setOpen(null);
    setSheet(phone);
    setListOpen(true);
    ready();
  };
  const start = useCallback(() => {
    setSheet(phone);
    // campul apare odata cu pagina cautarii (telefon) sau e deja in rand (ecran lat)
    requestAnimationFrame(() => {
      input.current?.focus();
      input.current?.select();
    });
  }, [phone]);
  useEffect(() => {
    let buffer = '';
    let last = 0;
    // „P036”: prima litera a codului e si tasta a playerelor (P porneste derularea). O litera singura asteapta cat e pauza unui
    // cititor: daca vine alta tasta, a fost un cod; daca nu, a apasat-o un om si ajunge acolo unde era focusul
    let held: (() => void) | null = null;
    let timer = 0;
    const passed = new WeakSet<Event>();
    const release = (send: boolean) => {
      window.clearTimeout(timer);
      const letter = held;
      held = null;
      if (send) letter?.();
    };
    const hold = ({ target, key, code, shiftKey }: KeyboardEvent) => {
      held = () => {
        const again = new KeyboardEvent('keydown', { key, code, shiftKey, bubbles: true, cancelable: true });
        passed.add(again);
        target?.dispatchEvent(again);
      };
      timer = window.setTimeout(() => release(true), SCAN_GAP_MS);
    };
    const onKey = (e: KeyboardEvent) => {
      if (passed.has(e)) return;
      if (e.ctrlKey || e.metaKey || e.altKey || e.isComposing || e.defaultPrevented) return;
      // modul la masina are cititorul lui
      if (inField(e.target) || document.querySelector('[data-full="page"], [role="dialog"]')) {
        buffer = '';
        return;
      }
      const now = e.timeStamp || performance.now();
      if (now - last > SCAN_GAP_MS) {
        buffer = '';
        release(true);
      }
      last = now;
      if (e.key === 'Enter') {
        const code = buffer;
        buffer = '';
        if (code.length < SCAN_MIN) return;
        // altfel Enter-ul cititorului ar apasa si butonul pe care e focusul
        e.preventDefault();
        e.stopPropagation();
        scanned.current(code);
      } else if (e.key === '/' && !buffer) {
        e.preventDefault();
        start();
      } else if (e.key.length === 1 && (buffer || e.key !== ' ')) {
        // spatiul apasat de om (pasul urmator, in playere) nu incepe un cod: tasta de dupa el ramane a paginii
        // nici restul codului nu ajunge la tastele playerelor (F deschide modul la masina)
        if (buffer) {
          release(false);
          e.stopPropagation();
        } else if (/[a-z]/i.test(e.key)) {
          e.stopPropagation();
          hold(e);
        }
        buffer += e.key;
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => {
      release(false);
      window.removeEventListener('keydown', onKey, true);
    };
  }, [start]);

  return {
    input, text, setText, result, options, row, listOpen, setListOpen, active, setActive, asked, submit,
    choose: (option) => pick(option, result, text),
    open, show,
    setSide: (side) => setOpen((old) => old && { ...old, side }),
    sheet, start,
    close: () => {
      settle();
      setOpen(null);
      setSheet(false);
    },
  };
}

/* ------------------------------ campul si lista lui ------------------------------ */
export function PartSearch({ index, finder: f, full = false }: { index: ProductionIndex; finder: PartFinder; /** telefon: lista umple pagina de sub camp */ full?: boolean }) {
  const t = useTranslations('Quoting.production');
  const id = useId();
  const listId = `${id}-list`;
  const optionId = (i: number) => `${id}-${i}`;
  const empty = f.text.trim() === '';
  const none = !empty && !f.options.length && !f.row;
  // un cod pe jumatate scris nu e inca o greseala: lipsa lui se spune la Enter; cuvintele fara raspuns, pe loc
  const missing = none && (f.asked || !f.result.code);
  const shown = f.listOpen && (f.options.length > 0 || !!f.row || missing);
  const onKeyDown = (e: ReactKeyboardEvent<HTMLInputElement>) => {
    if (e.nativeEvent.isComposing) return;
    if (e.key === 'Enter') {
      e.preventDefault();
      f.submit();
    } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      if (!f.options.length) return;
      e.preventDefault();
      f.setListOpen(true);
      const n = f.options.length;
      f.setActive(e.key === 'ArrowDown' ? (f.active + 1) % n : (f.active + n - (f.active < 0 ? 0 : 1)) % n);
    } else if (e.key === 'Escape') {
      // intai lista, apoi textul; fara ele, Esc ramane al paginii (inchide piesa sau pagina)
      if (shown) f.setListOpen(false);
      else if (!f.open && !empty) f.setText('');
      else return;
      e.preventDefault();
    }
  };
  return (
    <div className={cn('adm-pr-fi', full && 'adm-pr-fi-full')} onBlur={(e) => !full && !e.currentTarget.contains(e.relatedTarget) && f.setListOpen(false)}>
      <div className="adm-pr-fi-box">
        <Search size={17} aria-hidden />
        <input
          ref={f.input}
          type="text"
          inputMode="text"
          enterKeyHint="search"
          autoComplete="off"
          autoCapitalize="characters"
          autoCorrect="off"
          spellCheck={false}
          value={f.text}
          onChange={(e) => f.setText(e.target.value)}
          onKeyDown={onKeyDown}
          onFocus={(e) => e.currentTarget.select()}
          role="combobox"
          aria-label={t('find.label')}
          aria-autocomplete="list"
          aria-expanded={shown}
          aria-controls={listId}
          aria-activedescendant={shown && f.active >= 0 ? optionId(f.active) : undefined}
          placeholder={t(full ? 'find.placeholder' : 'find.label')}
          title={t('find.hint')}
          data-testid="production-find"
        />
        {empty && !full && <kbd aria-hidden>/</kbd>}
        {!empty && (
          <button
            type="button"
            aria-label={t('find.clear')}
            title={t('find.clear')}
            onClick={() => {
              f.setText('');
              f.input.current?.focus();
            }}
            data-testid="find-clear"
          >
            <X size={16} aria-hidden />
          </button>
        )}
      </div>
      <div className="adm-pr-fi-list" hidden={!shown} data-testid="find-results">
        {f.row && <p className="adm-pr-fi-row">{t(f.row.from === 'supplier' ? 'find.supplier' : 'find.offer', { code: f.row.code })}</p>}
        <ul role="listbox" id={listId} aria-label={t('find.results')}>
          {shown && f.options.map((o, i) => <OptionRow key={o.kind === 'part' ? `${o.partId}-${o.side}` : o.cabinetId} id={optionId(i)} index={index} option={o} active={i === f.active} onChoose={() => f.choose(o)} />)}
        </ul>
        {f.result.more.length >= SHOWN_MAX && <p className="adm-pr-fi-note">{t('find.more')}</p>}
        <p role="status" className="adm-pr-fi-none" hidden={!missing} data-testid="find-none">
          {missing && (f.result.code ? t('find.none', { code: f.text.trim().toUpperCase(), calc: index.dto.fingerprint }) : t('find.noneWords', { text: f.text.trim() }))}
        </p>
      </div>
      {full && !shown && !f.open && <p className="adm-pr-fi-hint">{t('find.hint')}</p>}
    </div>
  );
}

function OptionRow({ id, index, option: o, active, onChoose }: { id: string; index: ProductionIndex; option: Option; active: boolean; onChoose: () => void }) {
  const t = useTranslations('Quoting.production');
  const x = useProductionText();
  const el = useRef<HTMLLIElement>(null);
  useEffect(() => {
    if (active) el.current?.scrollIntoView?.({ block: 'nearest' });
  }, [active]);
  let code: string;
  let name: ReactNode;
  let note: string;
  if (o.kind === 'cabinet') {
    const c = index.cabinets.get(o.cabinetId)!;
    code = c.no;
    name = x.cabinetName(c);
    note = t('find.cabinet');
  } else {
    const p = index.parts.get(o.partId)!;
    const side = x.partSide(p);
    const c = index.cabinets.get(p.cabinetId);
    code = p.id;
    name = `${x.partName(p)}${side ? `, ${side}` : ''}`;
    note = [o.side === 2 ? t('find.side', { n: 2 }) : '', c ? `${c.no} ${x.cabinetName(c)}` : '', p.quantity > 1 ? `× ${p.quantity}` : ''].filter(Boolean).join(' · ');
  }
  return (
    // apasarea nu ia focusul din camp: urmatorul cod se scrie peste cel vechi
    <li ref={el} id={id} role="option" aria-selected={active} onMouseDown={(e) => e.preventDefault()} onClick={onChoose} data-testid="find-option" data-code={code}>
      <b>{code}</b>
      <span>
        {name}
        <small>{note}</small>
      </span>
    </li>
  );
}
