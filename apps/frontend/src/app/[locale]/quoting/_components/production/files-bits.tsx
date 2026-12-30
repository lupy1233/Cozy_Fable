'use client';

import type { production } from '@marketplace/pricing';
import { ChevronDown, TriangleAlert, type LucideIcon } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useEffect, useId, useRef, type ReactNode } from 'react';
import { cutFormats, ownCutFormat, type CutFormat, type FileRun, type MadeFile, type SizeBasis } from '@/lib/quoting/production-files';
import type { ProductionIndex } from '@/lib/quoting/production-model';
import { Badge, SelectInput } from '../../../admin/_ui';
import { Segmented } from './bits';

// docs/23 — bucatile filei „Fișiere”: grupul (card pe ecran lat, rand care se deschide pe telefon), campurile, observatiile si
// alegerea formatului de debitare, aceeasi in grup si pe pagina „Debitare în altă parte”.

export type JobKind = 'pack' | 'cnc' | 'cut' | 'router' | 'step';
/** un singur fisier se face odata; progresul se vede in locul butonului care l-a pornit */
export interface FileJobs {
  busy: boolean;
  run: (kind: JobKind, make: (r: FileRun) => MadeFile | Promise<MadeFile>) => void;
  progress: (kind: JobKind) => ReactNode;
}
export interface FileState { tone: 'green' | 'orange' | 'silver'; text: string }
/** pe telefon un singur grup e deschis; pe ecran lat toate */
export interface Folding { phone: boolean; open: string | null; onOpen: (id: string | null) => void }

/** numele si observatiile formatelor vin din texte; un format nou se vede cu cele din motor */
export function useFormatText() {
  const t = useTranslations('Quoting.production.files');
  return {
    label: (kind: 'cncLabels' | 'cncMachines' | 'cutLabels', id: string, own: string) => (t.has(`${kind}.${id}`) ? t(`${kind}.${id}`) : own),
    note: (kind: 'cncNotes' | 'cutNotes', id: string, own: string) => (t.has(`${kind}.${id}`) ? t(`${kind}.${id}`) : own),
  };
}

/** cota scrisa in fisier. „Fara cantul de 2 mm” e adevarat doar fara regulile firmei: cu ele se scade cat spun ele */
export function useSizeText(index: ProductionIndex) {
  const t = useTranslations('Quoting.production.files.cut');
  return (size: SizeBasis): string => (size === 'CUT' && index.dto.construction ? t('ownCUT') : t(size));
}

export function FileGroup({ id, title, hint, Icon, state, folding, wide = false, children }: { id: string; title: string; hint: string; Icon: LucideIcon; state: FileState; folding: Folding; wide?: boolean; children: ReactNode }) {
  const body = useId();
  const box = useRef<HTMLElement>(null);
  const { phone, open, onOpen } = folding;
  const shown = !phone || open === id;
  // grupul deschis inainte se inchide deasupra lui: titlul celui apasat ramane pe ecran
  useEffect(() => {
    if (phone && open === id) box.current?.scrollIntoView?.({ block: 'nearest' });
  }, [phone, open, id]);
  const name = (
    <>
      <span className="adm-pr-ff-icon" aria-hidden>
        <Icon size={20} />
      </span>
      <span className="adm-pr-ff-name">{title}</span>
      <Badge tone={state.tone}>{state.text}</Badge>
    </>
  );
  return (
    <section ref={box} className="adm-pr-ff-group" data-id={id} data-wide={wide || undefined} data-open={shown || undefined} aria-label={title} data-testid={`files-${id}`}>
      <h3>
        {phone ? (
          <button type="button" aria-expanded={shown} aria-controls={body} onClick={() => onOpen(shown ? null : id)}>
            {name}
            <ChevronDown size={18} aria-hidden />
          </button>
        ) : (
          name
        )}
      </h3>
      <div id={body} hidden={!shown} className="adm-pr-ff-body">
        <p className="adm-pr-ff-hint">{hint}</p>
        {children}
      </div>
    </section>
  );
}

export function Labelled({ label, narrow = false, children }: { label: string; narrow?: boolean; children: ReactNode }) {
  return (
    <div className="adm-pr-ff-field" data-narrow={narrow || undefined}>
      <span aria-hidden>{label}</span>
      {children}
    </div>
  );
}

export function Choose({ value, onChange, label, testId, children }: { value: string; onChange: (v: string) => void; label: string; testId: string; children: ReactNode }) {
  return (
    <SelectInput value={value} onChange={(e) => onChange(e.target.value)} aria-label={label} boxClassName="adm-pr-ff-select" data-testid={testId}>
      {children}
    </SelectInput>
  );
}

/** textul ramane negru (galbenul pe alb nu se citeste la soare), doar semnul e colorat */
export function Warn({ children, testId, bad = false }: { children: ReactNode; testId?: string; bad?: boolean }) {
  return (
    <p className="adm-pr-ff-warn" data-bad={bad || undefined} data-testid={testId}>
      <TriangleAlert size={17} aria-hidden />
      <span>{children}</span>
    </p>
  );
}

/** textele lungi stau stranse: se citesc o data, inainte de prima placa */
export function Fold({ title, children }: { title: string; children: ReactNode }) {
  return (
    <details className="adm-pr-ff-fold">
      <summary>
        {title}
        <ChevronDown size={16} aria-hidden />
      </summary>
      <div>{children}</div>
    </details>
  );
}

export function CutChoice({ index, format, size, onFormat, onSize, testId }: { index: ProductionIndex; format: CutFormat; size: SizeBasis; onFormat: (id: string) => void; onSize: (size: SizeBasis) => void; testId: string }) {
  const t = useTranslations('Quoting.production.files');
  const { label } = useFormatText();
  const sizeText = useSizeText(index);
  // formatul cerut de firma in regulile ei e primul si se vede ca e al ei
  const own = ownCutFormat(index);
  return (
    <>
      <Labelled label={t('format')}>
        <Choose value={format.id} onChange={onFormat} label={t('format')} testId={`${testId}-format`}>
          {cutFormats(index).map((f) => (
            <option key={f.id} value={f.id}>
              {f.id === own ? t('recommended', { name: label('cutLabels', f.id, f.label) }) : label('cutLabels', f.id, f.label)}
            </option>
          ))}
        </Choose>
      </Labelled>
      <Labelled label={t('cut.sizeLabel')}>
        {format.sizes.length > 1 ? (
          <Segmented label={t('cut.sizeLabel')} value={size} options={format.sizes.map((s: production.SizeBasis) => ({ value: s, label: sizeText(s) }))} onChange={onSize} testId={`${testId}-size`} stack />
        ) : (
          <span className="adm-pr-ff-only" data-testid={`${testId}-size`}>
            {sizeText(size)}
          </span>
        )}
      </Labelled>
    </>
  );
}
