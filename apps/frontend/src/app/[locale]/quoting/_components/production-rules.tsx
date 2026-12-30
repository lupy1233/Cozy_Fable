'use client';

import { production } from '@marketplace/pricing';
import { Check, ChevronDown, RotateCcw, TriangleAlert } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { memo, useCallback, useEffect, useId, useMemo, useRef, useState, type ComponentType, type MouseEvent, type ReactNode } from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { ActionConfirmDialog } from '../../_components/action-confirm-dialog';
import { sampleSize } from '../rules/how-we-work/_components/sample-cabinet';
import { FilesDrawing, HandDrawing, HandlesDrawing, HingesDrawing, JoineryDrawing, RailsLegsDrawing, RunnersDrawing, ShelvesDrawing, SlidingDrawing, type DrawingProps } from './production-rules-drawings';
import { AskedRule, ChoiceRule, NumberRule, RulesProvider, SwitchRule, type RulesContext } from './production-rules-fields';
import {
  applyPreset, autoValue, changedPaths, CHOICES, groupOf, isUsed, isYesNo, PRESET_KEYS, presetOf, PRESETS, readRule, resetAll, SCREW_HOLE, screwHolds, SECTIONS, tabRules, writeRule,
  type PresetKey, type RulePath, type RuleValue, type Section, type SectionPlan, type TabRules,
} from './production-rules-model';
import { distinct, holesOf, placesOf, sampleCabinet, sampleSideSvg, type SampleKind } from './production-rules-sample';
import { useWidth } from './production/bits';
import { numberText } from './settings-fields';

// Productie — fila „Producție” a regulilor firmei (docs/23): toate cotele dupa care se gauresc placile. Regulile despre cum se
// lucreaza (prinderi, polite, picioare, sertare) se raspund la „Cum lucreaza firma”; aici li se vede raspunsul, langa cotele
// pe care le ating. Se scrie doar cheia schimbata, in sectiunea `production` a firmei (production-rules-model.ts).
const DRAWINGS: Record<string, ComponentType<DrawingProps>> = {
  joinery: JoineryDrawing, shelves: ShelvesDrawing, hinges: HingesDrawing, sliding: SlidingDrawing, runners: RunnersDrawing, handles: HandlesDrawing, railsLegs: RailsLegsDrawing, files: FilesDrawing, hand: HandDrawing,
};
const MIN_FRONT_MM = 18;     // sub cota asta motorul nu pune conectorul langa muchie, ci cu 32 mm mai in spate

// memo: fila sta montata si ascunsa langa celelalte doua; o litera scrisa acolo nu mai trece prin toate campurile de aici
export const ProductionRules = memo(function ProductionRules({
  value,
  saved,
  advanced,
  onChange,
  onInvalid,
  onLeave,
  disabled,
  visible = true,
}: {
  // sectiunea `production` din formular (poate lipsi: {} = regulile de pornire)
  value: unknown;
  // aceeasi sectiune, asa cum e pe server
  saved?: unknown;
  // sectiunea veche `advanced`: valorile mutate la intrebari conteaza pana le confirma firma
  advanced?: unknown;
  onChange: (next: Section) => void;
  // campurile care opresc salvarea, pe nume (bara de salvare le spune si de pe alta fila)
  onInvalid?: (fields: string[]) => void;
  // apasarea pe un drum spre alta pagina (formularul o opreste cat are schimbari nesalvate)
  onLeave?: (e: MouseEvent) => void;
  disabled: boolean;
  // fila ascunsa ramane montata, dar nu calculeaza si nu deseneaza nimic
  visible?: boolean;
}) {
  const t = useTranslations('Quoting.rulesPage.production');
  const locale = useLocale();
  const tab = useMemo(() => tabRules(value, advanced), [value, advanced]);
  const { rules, construction } = tab;
  // doua scrieri in aceeasi clipa pornesc una de la alta, nu de la valoarea veche
  const latest = useRef(tab);
  latest.current = tab;
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set([SECTIONS[0]!.key]));
  const [focus, setFocus] = useState<RulePath | null>(null);
  const [hover, setHover] = useState<RulePath | null>(null);
  const [mistyped, setBad] = useState<ReadonlySet<RulePath>>(new Set());
  // doua cote bune fiecare in parte, dar nu impreuna. Salvate asa de dinainte, doar se spune: restul paginii se poate salva
  const loose = !screwHolds(tab), stopped = useMemo(() => loose && screwHolds(tabRules(saved, advanced)), [loose, saved, advanced]);
  const bad = useMemo<ReadonlySet<RulePath>>(() => (stopped ? new Set([...mistyped, SCREW_HOLE]) : mistyped), [mistyped, stopped]), toFix = loose && !stopped ? new Set([...bad, SCREW_HOLE]) : bad;
  const [confirming, setConfirming] = useState(false);
  // o varianta sau „toate la pornire” reface campurile: un text gresit nu ramane sub o valoare buna
  const [round, setRound] = useState(0);

  // legaturile din verificarile productiei duc chiar la grupa buna: /quoting/rules?tab=production&group=sliding
  const root = useRef<HTMLDivElement>(null);
  const wanted = useRef<string | null>(null);
  useEffect(() => {
    const group = new URLSearchParams(window.location.search).get('group');
    if (!group || !SECTIONS.some((x) => x.key === group)) return;
    wanted.current = group;
    setOpen(new Set([group]));
  }, []);
  useEffect(() => {
    // dupa ce grupa s-a deschis si fila se vede: inainte, locul ei in pagina e altul
    if (!visible || !wanted.current || !open.has(wanted.current)) return;
    const section = root.current?.querySelector<HTMLElement>(`[data-testid="production-group-${wanted.current}"]`);
    wanted.current = null;
    section?.scrollIntoView?.({ block: 'start' });
    section?.querySelector('button')?.focus({ preventScroll: true });
  }, [visible, open]);

  const commit = useCallback(
    (next: Section) => {
      latest.current = tabRules(next, advanced);
      onChange(next);
    },
    [onChange, advanced],
  );
  const write = useCallback((path: RulePath, v: RuleValue) => commit(writeRule(latest.current, saved, path, v)), [commit, saved]);
  const report = useCallback((path: RulePath, isBad: boolean) => {
    setBad((s) => {
      if (s.has(path) === isBad) return s;
      const n = new Set(s);
      if (isBad) n.add(path);
      else n.delete(path);
      return n;
    });
  }, []);
  const setActive = useCallback((path: RulePath | null, from: 'focus' | 'hover') => (from === 'focus' ? setFocus : setHover)(path), []);

  const names = useMemo(() => [...bad].map((p) => t(`fields.${p}.label`)), [bad, t]);
  useEffect(() => {
    onInvalid?.(names);
  }, [names, onInvalid]);

  const fmt = (v: number) => numberText(Math.round(v * 100) / 100, locale);
  const joineryName = t(`quoteJoinery.${tab.joinery}`);
  const how = useTranslations('Quoting.howWeWork'), size = how('size', sampleSize('base'));
  // ce iese din calcul pentru randul politei: motorul trece la urmatorul pas de 32 mm cand polita e mai retrasa
  const sample = useMemo(() => (visible ? sampleCabinet('base', tab) : null), [visible, tab]);
  const shelfRow = useMemo(() => distinct(holesOf(sample?.side, 'SHELF_PIN').map((h) => h.x))[0] ?? null, [sample]);
  // cota ceruta de firma se foloseste unde are loc: sub camp scrie unde a ajuns pe corpul de proba
  const places = useMemo(() => Object.fromEntries(Object.entries(placesOf(sample)).map(([name, v]) => [name, v === null ? '–' : numberText(Math.round(v * 100) / 100, locale)])), [sample, locale]);
  const values: RulesContext['values'] = {
    joinery: joineryName,
    positions: 1 + 2 * rules.shelves.extraPositions,
    shelfRow: shelfRow === null ? '–' : fmt(shelfRow),
    cupCentre: fmt(rules.hinges.cupEdgeMm + rules.hinges.cupDiameterMm / 2),
    camAuto: fmt(autoValue(rules, 'joinery.camDepthMm')),
    cupAuto: fmt(autoValue(rules, 'hinges.cupDepthMm')),
    dowelRoom: fmt(rules.joinery.dowelFaceDepthMm + rules.joinery.dowelEdgeDepthMm),
    end: fmt(construction.joints.endMm),
    step: fmt(construction.joints.maxStepMm),
    legBehind: fmt(production.LEG_BEHIND_PLINTH_MM),
    ...places,
  };
  const context: RulesContext = { tab, disabled, values, write, report, setActive, onLeave };
  const preset = presetOf(rules);
  const changed = changedPaths(tab).length;
  // fiecare desen asculta de campurile grupei lui: cursorul de scris dintr-o grupa nu opreste desenul alteia
  const activeIn = (section: SectionPlan) => [focus, hover].find((p) => p !== null && section.groups.includes(groupOf(p))) ?? null;

  // lamuririle care depind de valori
  const notes: Partial<Record<RulePath, ReactNode>> = {};
  const forced = rules.joinery.system === 'AUTO' ? null : rules.joinery.system === 'CONFIRMAT' ? 'confirmat' : 'demontabil';
  if (forced && forced !== tab.joinery) {
    // textul ramane inchis la culoare: chihlimbarul pe alb nu se citeste destul la marimea asta
    notes['joinery.system'] = (
      <span className="flex gap-2 rounded-lg bg-amber-soft px-3 py-2 text-foreground" data-testid="production-other-joinery">
        <TriangleAlert className="mt-0.5 size-3.5 shrink-0 text-amber" aria-hidden />
        <span>{t('notes.otherJoinery', { joinery: joineryName })}</span>
      </span>
    );
  }
  if (rules.joinery.system === 'CONFIRMAT') {
    // cotele excentricului raman la vedere: programul le foloseste unde surubul nu are loc
    notes['joinery.camDistanceMm'] = `${t('notes.fallbackOnly')} ${t('fields.joinery.camDistanceMm.hint')}`;
    notes['joinery.camFace'] = t('notes.fallbackOnly');
  }
  if (loose) notes[SCREW_HOLE] = <span role="alert" className="font-medium text-crimson">{how('problems.SCREW_HOLD')}</span>;
  if (rules.joinery.frontMm < MIN_FRONT_MM) notes['joinery.frontMm'] = t('notes.frontMoved', { value: fmt(rules.joinery.frontMm + 32) });
  if (rules.handles.drawer !== 'TOP') notes['handles.drawerTopMm'] = t('notes.pullOutOnly');

  const field = (path: RulePath) => (CHOICES[path] ? <ChoiceRule key={path} path={path} note={notes[path]} /> : isYesNo(path) ? <SwitchRule key={path} path={path} /> : <NumberRule key={`${path}-${round}`} path={path} note={notes[path]} />);

  return (
    <RulesProvider value={context}>
      {/* bara „Salvează” sta lipita jos: un camp ajuns acolo cu Tab ar ramane sub ea */}
      <div ref={root} className="space-y-4 [&_button]:scroll-mb-32 [&_input]:scroll-mb-32" data-testid="production-rules">
        <p className="max-w-3xl text-ui text-muted-foreground">{t('intro')}</p>

        <Presets
          current={preset}
          values={values}
          disabled={disabled}
          onPick={(key) => {
            commit(applyPreset(latest.current, saved, key));
            setRound((n) => n + 1);
          }}
        />

        {SECTIONS.map((section) => (
          <RuleSection
            key={section.key}
            section={section}
            tab={tab}
            bad={toFix}
            recap={recapOf(section, tab, t, fmt)}
            open={open.has(section.key)}
            onToggle={() =>
              setOpen((s) => {
                const n = new Set(s);
                if (n.has(section.key)) n.delete(section.key);
                else n.add(section.key);
                return n;
              })
            }
            field={field}
            drawing={(Drawing) => visible && <Drawing tab={tab} active={activeIn(section)} />}
          />
        ))}
        <ExampleSection tab={tab} size={size} />

        {!disabled && (
          <div className="flex justify-end">
            <Button type="button" size="sm" variant="outline" className="max-lg:h-11" disabled={changed === 0 && bad.size === 0} onClick={() => setConfirming(true)} data-testid="production-reset-all">
              <RotateCcw /> {t('resetAll')}
            </Button>
          </div>
        )}
        <ActionConfirmDialog
          open={confirming}
          onOpenChange={setConfirming}
          title={t('resetTitle')}
          confirmLabel={t('resetConfirm')}
          cancelLabel={t('resetCancel')}
          pendingLabel={t('resetConfirm')}
          pending={false}
          error={null}
          onConfirm={() => {
            commit(resetAll(latest.current, saved));
            setRound((n) => n + 1);
            setConfirming(false);
          }}
        >
          <p>{t('resetBody', { n: changed })}</p>
        </ActionConfirmDialog>
      </div>
    </RulesProvider>
  );
});

/* ------------------------------ variantele gata facute ------------------------------ */
/* cota din textul variantei e chiar cea pe care o scrie ea */
const frontOf = (key: PresetKey): number => { const own: Partial<Record<RulePath, unknown>> = PRESETS[key]; return Number(own['joinery.frontMm'] ?? 0); };
function Presets({ current, values, disabled, onPick }: { current: PresetKey | null; values: RulesContext['values']; disabled: boolean; onPick: (key: PresetKey) => void }) {
  const t = useTranslations('Quoting.rulesPage.production.presets');
  const id = useId();
  return (
    <section aria-labelledby={id}>
      <div className="mb-2 flex min-h-6 flex-wrap items-center gap-x-3 gap-y-1">
        <h2 id={id} className="text-sm font-semibold">
          {t('title')}
        </h2>
        {current === null && (
          <span className="flex items-center gap-2 text-meta text-muted-foreground" data-testid="production-preset-own">
            <Badge tone="walnut">{t('own')}</Badge>
            {t('ownText')}
          </span>
        )}
      </div>
      <div role="radiogroup" aria-labelledby={id} className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
        {PRESET_KEYS.map((key) => {
          const on = current === key;
          return (
            <label
              key={key}
              className={cn(
                'relative flex min-h-11 flex-col gap-1 rounded-xl border p-3.5 transition-colors has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-walnut',
                on ? 'border-walnut bg-walnut-soft/60' : 'border-border bg-surface',
                disabled ? 'cursor-default' : !on && 'cursor-pointer hover:border-walnut/50',
              )}
            >
              <input type="radio" name={id} value={key} checked={on} disabled={disabled} onChange={() => onPick(key)} className="absolute size-0 opacity-0" data-testid={`production-preset-${key}`} />
              <span className="flex items-start justify-between gap-2 text-sm font-medium">
                {t(`${key}.title`)}
                <span className={cn('mt-0.5 grid size-4 shrink-0 place-items-center rounded-full border', on ? 'border-walnut bg-walnut text-on-walnut' : 'border-border-2')} aria-hidden>
                  {on && <Check className="size-3" />}
                </span>
              </span>
              <span className="text-meta font-normal text-muted-foreground">{t(`${key}.text`, { ...values, front: frontOf(key) })}</span>
            </label>
          );
        })}
      </div>
    </section>
  );
}

/* ------------------------------ o grupa de reguli ------------------------------ */
function RuleSection({
  section,
  tab,
  bad,
  recap,
  open,
  onToggle,
  field,
  drawing,
}: {
  section: SectionPlan;
  tab: TabRules;
  bad: ReadonlySet<RulePath>;
  recap: string;
  open: boolean;
  onToggle: () => void;
  field: (path: RulePath) => ReactNode;
  drawing: (Drawing: ComponentType<DrawingProps>) => ReactNode;
}) {
  const t = useTranslations('Quoting.rulesPage.production');
  const id = useId();
  const [more, setMore] = useState(false);
  const { rules } = tab;
  const used = (p: RulePath) => isUsed(rules, p, tab.construction.drawers.box), main = section.main.filter(used), rest = section.more.filter(used);
  // o valoare schimbata al carei camp nu conteaza acum (deci nu se vede) nu se numara: n-ai avea unde sa o cauti
  const changed = section.groups.flatMap((g) => changedPaths(tab, g)).filter(used).length;
  const wrong = [...section.main, ...section.more].some((p) => bad.has(p)), wrongMore = section.more.some((p) => bad.has(p));
  const Drawing = DRAWINGS[section.key]!;
  return (
    <Card
      testId={`production-group-${section.key}`}
      title={t(`groups.${section.key}`)}
      recap={recap}
      open={open}
      onToggle={onToggle}
      wrong={wrong}
      badge={wrong ? <Badge tone="crimson">{t('toFix')}</Badge> : changed > 0 && <Badge tone="walnut">{t('changed', { n: changed })}</Badge>}
    >
      <div className="grid gap-x-8 gap-y-4 px-4 pb-4 pt-3 lg:grid-cols-[minmax(0,1fr)_minmax(0,400px)]">
        <div className="self-start lg:sticky lg:top-3 lg:order-2 lg:py-2">{open && drawing(Drawing)}</div>
        <div className="min-w-0 divide-y divide-border lg:order-1">
          {t.has(`about.${section.key}`) && <p className="pb-2.5 pt-1 text-ui text-muted-foreground">{t(`about.${section.key}`)}</p>}
          {section.asked.length > 0 && <div className="divide-y divide-border">{section.asked.map((id) => <AskedRule key={id} id={id} />)}</div>}
          {main.map(field)}
          {rest.length > 0 && (
            <div>
              <button
                type="button"
                aria-expanded={more}
                aria-controls={`${id}-more`}
                onClick={() => setMore((v) => !v)}
                className="flex min-h-11 w-full items-center gap-2 py-2 !text-left text-ui text-walnut focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-walnut"
                data-testid={`production-more-${section.key}`}
              >
                <ChevronDown className={cn('size-4 shrink-0 transition-transform', more && 'rotate-180')} aria-hidden />
                {t('more', { n: rest.length })}
                {wrongMore && !more && <Badge tone="crimson">{t('toFix')}</Badge>}
              </button>
              <div id={`${id}-more`} hidden={!more} className="divide-y divide-border border-t border-border">
                {rest.map(field)}
              </div>
            </div>
          )}
        </div>
      </div>
    </Card>
  );
}

// cardul care se deschide; continutul ramane montat si strans (un camp gresit din el tine salvarea oprita)
function Card({ testId, title, recap, badge, wrong = false, open, onToggle, children }: { testId: string; title: string; recap: string; badge?: ReactNode; wrong?: boolean; open: boolean; onToggle: () => void; children: ReactNode }) {
  const id = useId();
  return (
    <section className={cn('scroll-mt-24 rounded-xl border bg-surface', wrong ? 'border-crimson/50' : 'border-border')} data-testid={testId}>
      <h2>
        <button
          type="button"
          aria-expanded={open}
          aria-controls={id}
          onClick={onToggle}
          className="flex min-h-14 w-full items-center gap-3 rounded-xl px-4 py-2.5 !text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-walnut"
        >
          <span className="min-w-0 flex-1">
            <span className="block text-sm font-semibold">{title}</span>
            <span className="block font-sans text-meta font-normal tracking-normal text-muted-foreground">{recap}</span>
          </span>
          {badge}
          <ChevronDown className={cn('size-4 shrink-0 text-muted-foreground transition-transform', open && 'rotate-180')} aria-hidden />
        </button>
      </h2>
      <div id={id} hidden={!open} className="border-t border-border">
        {children}
      </div>
    </section>
  );
}

/* ------------------------------ proba pe un corp intreg ------------------------------ */
const EXAMPLES: SampleKind[] = ['base', 'ballDrawers', 'metalDrawers'];
function ExampleSection({ tab, size }: { tab: TabRules; size: string }) {
  const t = useTranslations('Quoting.rulesPage.production.example');
  const locale = useLocale();
  const name = useId();
  const [open, setOpen] = useState(false);
  const [kind, setKind] = useState<SampleKind>('base');
  const [box, width] = useWidth<HTMLDivElement>(720);
  const partName = t('side'), boardName = t('board');
  const svg = useMemo(
    () => (open ? sampleSideSvg(kind, tab, { widthPx: Math.max(360, width), locale: locale === 'en' ? 'en' : 'ro', partName, boardName }) : null),
    [open, kind, tab, width, locale, partName, boardName],
  );
  return (
    <Card testId="production-example" title={t('title')} recap={t('recap')} open={open} onToggle={() => setOpen((v) => !v)}>
      <div className="space-y-3 px-4 pb-4 pt-3">
        <div role="radiogroup" aria-label={t('choose')} className="flex flex-wrap gap-2">
          {EXAMPLES.map((k) => (
            <label
              key={k}
              className={cn(
                'relative inline-flex min-h-8 cursor-pointer items-center rounded-full border px-3 text-xs font-normal transition-colors has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-walnut max-lg:min-h-11',
                kind === k ? 'border-walnut bg-walnut text-on-walnut' : 'border-border-2 bg-surface hover:bg-walnut-soft',
              )}
            >
              <input type="radio" name={name} value={k} checked={kind === k} onChange={() => setKind(k)} className="absolute size-0 opacity-0" data-testid={`production-example-${k}`} />
              {t(`kinds.${k}`)}
            </label>
          ))}
        </div>
        {/* SVG-ul vine din pachetul nostru, din date inventate; textele lui sunt cele de pe fisa tiparita */}
        <div ref={box} className="mx-auto w-full max-w-[860px] [&>svg]:h-auto [&>svg]:w-full" data-testid="production-example-drawing" {...(svg ? { dangerouslySetInnerHTML: { __html: svg } } : { children: open ? <p className="text-ui text-muted-foreground">{t('missing')}</p> : null })} />
        <p className="text-meta text-muted-foreground">{t('note', { size })}</p>
      </div>
    </Card>
  );
}

// randul de sub titlu: ce e ales in grupa, fara sa o deschizi
function recapOf(section: SectionPlan, { rules, construction }: TabRules, t: ReturnType<typeof useTranslations>, fmt: (v: number) => string): string {
  const option = (path: RulePath) => t(`fields.${path}.options.${readRule(rules, path)}.label`);
  const { joinery: j, hinges, sliding, runners, handles, rails, legs, hand } = rules;
  switch (section.key) {
    case 'joinery':
      return [option('joinery.system'), option('joinery.grid'), j.grid === 'EVEN' ? t('recap.end', { value: fmt(construction.joints.endMm) }) : j.system === 'CONFIRMAT' ? t('recap.end', { value: fmt(j.confirmatEndMm) }) : t('recap.front', { value: fmt(j.frontMm) })].join(' · ');
    case 'shelves':
      return option('shelves.holes');
    case 'hinges':
      return [t('recap.cup', { d: fmt(hinges.cupDiameterMm), edge: fmt(hinges.cupEdgeMm) }), hinges.plate === 'NONE' ? t('recap.noPlate') : t('recap.plate', { value: fmt(hinges.plateSetbackMm) })].join(' · ');
    case 'sliding':
      return sliding.heightDeductionMm === null ? t('recap.slidingBlank') : t('recap.sliding', { value: fmt(sliding.heightDeductionMm), depth: fmt(sliding.trackDepthMm) });
    case 'runners':
      return runners.ball === runners.box ? option('runners.ball') : t('recap.runners', { ball: option('runners.ball'), box: option('runners.box') });
    case 'handles':
      return handles.holes === 'BAR' ? `${option('handles.holes')} · ${fmt(handles.spacingMm)} mm` : option('handles.holes');
    case 'railsLegs':
      return rails.holes === 'NONE' && legs.holes === 'NONE' ? t('recap.noRailsLegs') : t('recap.railsLegs', { rails: option('rails.holes'), legs: option('legs.holes') });
    case 'hand': {
      const { countersinkMm, backScrewStepMm, wallFixFromMm, worktopFromBelow } = hand ?? {};
      const said = [
        typeof countersinkMm === 'number' && isUsed(rules, 'hand.countersinkMm') && t('recap.countersink', { d: fmt(countersinkMm) }),
        typeof backScrewStepMm === 'number' && t('recap.backScrews', { value: fmt(backScrewStepMm) }),
        typeof wallFixFromMm === 'number' && t('recap.wall', { value: fmt(wallFixFromMm) }),
        worktopFromBelow && t('recap.worktop'),
      ].filter(Boolean);
      return said.length ? said.join(' · ') : t('recap.noHand');
    }
    default:
      return [option('files.flipAxis'), option('files.programSize')].join(' · ');
  }
}
