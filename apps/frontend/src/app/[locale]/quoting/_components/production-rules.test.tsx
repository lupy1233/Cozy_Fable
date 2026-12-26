import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { production } from '@marketplace/pricing';
import { productionRulesSchema } from '@marketplace/shared';
import { NextIntlClientProvider } from 'next-intl';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import en from '../../../../messages/en.json';
import ro from '../../../../messages/ro.json';
import { ProductionRules } from './production-rules';
import {
  applyPreset, autoValue, changedOnly, changedPaths, CHOICES, DEFAULTS, fullRules, isNullable, isUsed, isWhole, limitsOf, presetOf, PRESET_KEYS, readRule, RULE_PATHS, sameRules, SECTIONS, writeRule,
  type QuoteJoinery, type RulePath, type Rules, type RulesInput,
} from './production-rules-model';
import { FilesDrawing, HandlesDrawing, HingesDrawing, JoineryDrawing, RailsLegsDrawing, RunnersDrawing, ShelvesDrawing, SlidingDrawing } from './production-rules-drawings';
import { distinct, holesOf, sampleCabinet, sampleModel } from './production-rules-sample';

// Productie — fila „Producție” a regulilor firmei: se salveaza doar ce difera de implicit, variantele se recunosc, limitele
// opresc salvarea pe nume, iar desenele arata locul gaurilor din motor.

// multe taste si multe campuri: pe un calculator incarcat 5 secunde nu ajung
vi.setConfig({ testTimeout: 30_000 });

const T = ro.Quoting.rulesPage.production;
const leaf = (o: unknown, path: string): unknown => path.split('.').reduce<unknown>((x, k) => (x as Record<string, unknown> | undefined)?.[k], o);
// toate alegerile pornite: fiecare camp conteaza
const EVERYTHING = {
  joinery: { dowels: 'ALL', boxJoint: 'CONFIRMAT' }, hinges: { screwPattern: 'P45_95' }, runners: { ball: 'BALL_45', box: 'LEGRABOX_40' }, handles: { holes: 'BAR', drawer: 'TOP' }, rails: { holes: 'PINS32' }, legs: { holes: 'AXILO_PRESS' },
} satisfies RulesInput;

function Harness({ stored, onChange, disabled = false, joinery = 'confirmat', onInvalid }: { stored?: unknown; onChange?: (v: RulesInput) => void; disabled?: boolean; joinery?: QuoteJoinery; onInvalid?: (f: string[]) => void }) {
  const [value, setValue] = useState<unknown>(stored);
  return (
    <ProductionRules
      value={value}
      disabled={disabled}
      joinery={joinery}
      onInvalid={onInvalid}
      onChange={(v) => {
        setValue(v);
        onChange?.(v);
      }}
    />
  );
}
const show = (props: Parameters<typeof Harness>[0] = {}, messages: typeof ro = ro, locale = 'ro') =>
  render(
    <NextIntlClientProvider locale={locale} messages={messages} timeZone="Europe/Bucharest">
      <Harness {...props} />
    </NextIntlClientProvider>,
  );
async function retype(testId: string, text: string) {
  const input = screen.getByTestId(testId);
  await userEvent.clear(input);
  await userEvent.type(input, text);
  return input;
}

/* ------------------------------ modelul ------------------------------ */
describe('regulile de productie — ce se salveaza', () => {
  it('implicitele inseamna o sectiune goala; o valoare schimbata se salveaza singura; intoarsa la implicit dispare', () => {
    expect(changedOnly(fullRules(undefined))).toEqual({});
    const moved = writeRule(DEFAULTS, 'joinery.frontMm', 40);
    expect(changedOnly(moved)).toEqual({ joinery: { frontMm: 40 } });
    expect(changedOnly(writeRule(moved, 'joinery.frontMm', 37))).toEqual({});
    // o sectiune salvata cu valori egale cu implicitul e tot una cu {}
    expect(sameRules({ joinery: { frontMm: 37 }, legs: {} }, undefined)).toBe(true);
    expect(sameRules({ joinery: { frontMm: 38 } }, {})).toBe(false);
  });

  it('orice regula schimbata trece de schema serverului, la ambele limite si la fiecare optiune', () => {
    for (const path of RULE_PATHS) {
      const values = CHOICES[path] ?? [...limitsOf(path), ...(isNullable(path) ? [null] : [])];
      for (const v of values) expect(productionRulesSchema.safeParse(changedOnly(writeRule(DEFAULTS, path, v))).success, `${path} = ${v}`).toBe(true);
    }
    expect(isWhole('shelves.extraPositions')).toBe(true);
    expect(productionRulesSchema.safeParse({ shelves: { extraPositions: 2.5 } }).success).toBe(false);
  });

  it('fiecare regula a motorului are exact un camp, cu nume in ambele limbi; fiecare optiune are urmarea ei scrisa', () => {
    const placed = SECTIONS.flatMap((s) => [...s.main, ...s.more]);
    expect([...placed].sort()).toEqual([...RULE_PATHS].sort());
    for (const path of RULE_PATHS) {
      const isChoice = typeof readRule(DEFAULTS, path) === 'string';
      expect(CHOICES[path] !== undefined, path).toBe(isChoice);
      if (!isChoice) expect(production.PRODUCTION_RULE_LIMITS[path], path).toBeDefined();
      for (const m of [ro, en]) {
        const field = leaf(m.Quoting.rulesPage.production.fields, path) as { label: string; options?: Record<string, { label: string; text: string }> };
        expect(field.label, path).toBeTruthy();
        expect(Object.keys(field.options ?? {}).sort(), path).toEqual([...(CHOICES[path] ?? [])].sort());
        for (const o of Object.values(field.options ?? {})) expect(o.label && o.text, path).toBeTruthy();
      }
    }
  });

  it('variantele: fiecare se recunoaste dupa ce e aleasa; o cota schimbata nu mai e nicio varianta; restul cotelor raman', () => {
    for (const key of PRESET_KEYS) expect(presetOf(applyPreset(fullRules(EVERYTHING), key)), key).toBe(key);
    expect(presetOf(DEFAULTS)).toBe('AS_QUOTED');
    expect(presetOf(writeRule(DEFAULTS, 'joinery.frontMm', 50))).toBeNull();
    const kept = applyPreset(writeRule(DEFAULTS, 'joinery.camDistanceMm', 24), 'SYMMETRIC');
    expect(changedOnly(kept)).toEqual({ joinery: { system: 'ECCENTRIC', grid: 'SYMMETRIC', camDistanceMm: 24 } });
  });
});

/* ------------------------------ corpurile de proba ------------------------------ */
describe('regulile de productie — desenele arata ce face motorul', () => {
  const bottomRow = (rules: RulesInput, joinery: QuoteJoinery = 'demontabil') => {
    const side = sampleCabinet('base', fullRules(rules), joinery)!.side;
    return distinct(holesOf(side, 'CAM_BOLT_FACE', 'CONFIRMAT_FACE').filter((h) => h.y > side.h / 2).map((h) => h.x));
  };
  it('primul si ultimul conector, dupa varianta', () => {
    expect(bottomRow({})).toEqual([37, 517]);
    expect(bottomRow({ joinery: { grid: 'SYMMETRIC' } })).toEqual([37, 523]);
    expect(bottomRow({ joinery: { system: 'CONFIRMAT' } })).toEqual([50, 510]);
    // „ca in oferta”: imbinarea vine din regula firmei
    expect(bottomRow({}, 'confirmat')).toEqual([50, 510]);
  });
  it('sub 18 mm motorul muta conectorul cu 32 mm (nota de sub camp spune acelasi numar)', () => {
    for (const frontMm of [15, 17]) expect(bottomRow({ joinery: { frontMm } })[0]).toBe(frontMm + 32);
    expect(bottomRow({ joinery: { frontMm: 18 } })[0]).toBe(18);
    expect(bottomRow({ joinery: { frontMm: 15, grid: 'SYMMETRIC' } })[0]).toBe(47);
  });
  it('randul politei iese sub polita, pe grila', () => {
    const row = (frontMm: number) => distinct(holesOf(sampleCabinet('base', fullRules({ shelves: { frontMm } }), 'confirmat')!.side, 'SHELF_PIN').map((h) => h.x))[0];
    expect([row(37), row(50), row(20)]).toEqual([69, 50, 52]);
  });
  it('glisierele: fara gauri dupa sablon, cu cotele sistemului ales altfel; manerul, bara si picioarele la fel', () => {
    expect(holesOf(sampleCabinet('ballDrawers', DEFAULTS, 'confirmat')!.side, 'RUNNER')).toEqual([]);
    const on = fullRules(EVERYTHING);
    const metal = sampleCabinet('metalDrawers', on, 'confirmat')!;
    expect(distinct(holesOf(metal.side, 'RUNNER').map((h) => h.x))).toEqual([19, 37, 69, 261, 293]);
    expect(metal.runnerLength).toBe(500);
    const base = sampleCabinet('base', on, 'confirmat')!;
    const handle = holesOf(base.door, 'HANDLE').sort((a, b) => a.y - b.y);
    expect(handle.map((h) => [base.door!.w - h.x, h.y])).toEqual([[40, 50], [40, 178]]);
    expect(holesOf(base.bottom, 'LEG')).toHaveLength(16);
    expect(holesOf(sampleCabinet('wardrobe', on, 'confirmat')!.side, 'RAIL')).toHaveLength(2);
    expect(base.shelf!.front).toBe(30);
  });
  it('„automat” = adancimile motorului la placa de 18', () => {
    expect(autoValue(DEFAULTS, 'joinery.camDepthMm')).toBe(13.5);
    expect(autoValue(DEFAULTS, 'hinges.cupDepthMm')).toBe(13);
  });
  it('laturile iesite identice (o singura piesa in motor) raman in desen', () => {
    for (const rules of [{ shelves: { holes: 'NONE' } }, { joinery: { grid: 'SYMMETRIC', dowels: 'NONE' } }] satisfies RulesInput[]) {
      for (const kind of ['base', 'ballDrawers', 'metalDrawers', 'wardrobe'] as const) {
        for (const joinery of ['confirmat', 'demontabil'] as const) expect(holesOf(sampleCabinet(kind, fullRules(rules), joinery)?.side, 'CAM_BOLT_FACE', 'CONFIRMAT_FACE').length, `${kind} ${joinery}`).toBeGreaterThan(3);
      }
    }
  });
  it('la „Confirmat”, la un corp cu spatele la vedere, motorul pune excentric: cotele lui raman la vedere, cu lamurirea lor', () => {
    const confirmat = fullRules({ joinery: { system: 'CONFIRMAT' } });
    // lateralul la vedere nu mai schimba imbinarea: panoul lui se pune la urma, peste capetele suruburilor
    expect(sampleModel('base', confirmat, 'confirmat', { lateralaVazutaSt: true }).issues.map((i) => i.code)).not.toContain('CONFIRMAT_BLOCKED');
    const cam = (r: Rules) => sampleModel('base', r, 'confirmat', { spateVazut: true }).parts.flatMap((p) => p.ops).flatMap((o) => (o.kind === 'HOLE' && o.purpose === 'CAM' ? [`${o.p} ${o.q}`] : []));
    expect(sampleModel('base', confirmat, 'confirmat', { spateVazut: true }).issues.map((i) => i.code)).toContain('CONFIRMAT_BLOCKED');
    expect(cam(confirmat).length).toBeGreaterThan(0);
    expect(cam(writeRule(confirmat, 'joinery.camDistanceMm', 24))).not.toEqual(cam(confirmat));
    show({ stored: { joinery: { system: 'CONFIRMAT' } } });
    expect(screen.getByTestId('rule-joinery.camDistanceMm')).toBeInTheDocument();
    expect(screen.getAllByText(new RegExp(T.notes.fallbackOnly))).toHaveLength(2);
    expect(screen.queryByTestId('rule-joinery.frontMm')).toBeNull();
  });
  it('un camp ascuns nu schimba nicio gaura din corpurile de proba (deci are dreptul sa fie ascuns)', () => {
    // toate piesele, si la corpurile cu spatele la vedere: acolo confirmatul nu are loc si motorul pune excentric
    const print = (r: Rules) =>
      JSON.stringify((['base', 'ballDrawers', 'metalDrawers', 'wardrobe'] as const).flatMap((k) => [{}, { lateralaVazutaSt: true }, { spateVazut: true }].map((o) => sampleModel(k, r, 'demontabil', o).parts.map((p) => p.ops))));
    const variants: RulesInput[] = [
      { joinery: { system: 'ECCENTRIC' } }, { joinery: { system: 'CONFIRMAT' } }, { joinery: { grid: 'SYMMETRIC', dowels: 'NONE' } }, { shelves: { holes: 'NONE' } }, { shelves: { holes: 'EXACT' } }, { hinges: { plate: 'NONE' } }, { handles: { holes: 'KNOB' } },
    ];
    for (const v of variants) {
      const rules = fullRules(v), before = print(rules);
      for (const path of RULE_PATHS) {
        if (isUsed(rules, path) || CHOICES[path]) continue;
        const [min, max] = limitsOf(path);
        expect(print(writeRule(rules, path, readRule(rules, path) === max ? min : max)) === before, `${JSON.stringify(v)} ${path}`).toBe(true);
      }
    }
  });
});

/* ------------------------------ desenele la capetele limitelor ------------------------------ */
const DRAWINGS = { joinery: JoineryDrawing, shelves: ShelvesDrawing, hinges: HingesDrawing, runners: RunnersDrawing, handles: HandlesDrawing, railsLegs: RailsLegsDrawing, sliding: SlidingDrawing, files: FilesDrawing };
// ce iese din desen, ce are marime negativa si ce etichete se calca (latimea textului e aproximata, ca in desen)
function faults(svg: SVGSVGElement): string[] {
  const [, , W, H] = svg.getAttribute('viewBox')!.split(' ').map(Number) as [number, number, number, number];
  const out: string[] = /NaN|undefined|Infinity/.test(svg.outerHTML) ? ['NaN'] : [];
  const n = (e: Element, a: string) => Number(e.getAttribute(a) ?? 0);
  const down = (e: Element) => Number(/translate\(0 (\d+)\)/.exec(e.closest('[transform]')?.getAttribute('transform') ?? '')?.[1] ?? 0);
  const box = (what: string, e: Element, x1: number, y1: number, x2: number, y2: number) => {
    const b = { what, x1, x2, y1: y1 + down(e), y2: y2 + down(e) };
    if (b.x1 < -0.5 || b.y1 < -0.5 || b.x2 > W + 0.5 || b.y2 > H + 0.5 || x2 < x1 || y2 < y1) out.push(`${what} in afara: ${[b.x1, b.y1, b.x2, b.y2].map(Math.round)}`);
    return b;
  };
  svg.querySelectorAll('rect').forEach((e) => box('rect', e, n(e, 'x'), n(e, 'y'), n(e, 'x') + n(e, 'width'), n(e, 'y') + n(e, 'height')));
  svg.querySelectorAll('circle').forEach((e) => box('circle', e, n(e, 'cx') - n(e, 'r'), n(e, 'cy') - n(e, 'r'), n(e, 'cx') + n(e, 'r'), n(e, 'cy') + n(e, 'r')));
  svg.querySelectorAll('line').forEach((e) => box('line', e, Math.min(n(e, 'x1'), n(e, 'x2')), Math.min(n(e, 'y1'), n(e, 'y2')), Math.max(n(e, 'x1'), n(e, 'x2')), Math.max(n(e, 'y1'), n(e, 'y2'))));
  const texts = [...svg.querySelectorAll('text')].map((e) => {
    const text = e.textContent ?? '', w = [...text].reduce((s, c) => s + (/[\s.,:;·()|il]/.test(c) ? 3.1 : /[A-ZĂÂÎȘȚmw]/.test(c) ? 8 : 6), 0);
    const x = n(e, 'x') - (e.getAttribute('text-anchor') === 'middle' ? w / 2 : e.getAttribute('text-anchor') === 'end' ? w : 0);
    return box(`„${text}”`, e, x, n(e, 'y') - 8, x + w, n(e, 'y') + 1);
  });
  texts.forEach((a, i) => texts.slice(i + 1).forEach((b) => Math.min(a.x2, b.x2) - Math.max(a.x1, b.x1) > 1 && Math.min(a.y2, b.y2) - Math.max(a.y1, b.y1) > 1 && out.push(`${a.what} peste ${b.what}`)));
  return out;
}
describe('desenele regulilor', () => {
  it('la ambele limite ale fiecarei cote si la fiecare optiune: nimic nu iese din desen, nicio eticheta peste alta, campul ales se aprinde', () => {
    const wrong = new Set<string>();
    for (const [locale, messages] of [['ro', ro], ['en', en]] as const) {
      for (const section of SECTIONS) {
        const Drawing = DRAWINGS[section.key as keyof typeof DRAWINGS];
        const draw = (rules: Rules, active: RulePath | null, name: string) => {
          const { container, unmount } = render(
            <NextIntlClientProvider locale={locale} messages={messages} timeZone="Europe/Bucharest">
              <Drawing rules={rules} joinery="demontabil" active={active} />
            </NextIntlClientProvider>,
          );
          const svg = container.querySelector('svg')!;
          for (const f of faults(svg)) wrong.add(`${locale} ${name}: ${f}`);
          // campul pe care se lucreaza aprinde ceva (o alegere „fara” nu are ce)
          if (active && readRule(rules, active) !== 'NONE' && !svg.innerHTML.includes('--walnut')) wrong.add(`${locale} ${name}: nimic aprins`);
          unmount();
        };
        for (const start of [DEFAULTS, fullRules(EVERYTHING), fullRules({ joinery: { system: 'CONFIRMAT', dowels: 'NONE', boxJoint: 'DOWEL' } })]) {
          draw(start, null, section.key);
          for (const path of [...section.main, ...section.more]) {
            // engleza: ajung optiunile (acolo se schimba textele); cotele sunt aceleasi
            for (const v of CHOICES[path] ?? (locale === 'ro' ? limitsOf(path) : [])) {
              const rules = writeRule(start, path, v);
              if (isUsed(rules, path)) draw(rules, path, `${path} = ${v}`);
            }
          }
        }
      }
    }
    expect([...wrong]).toEqual([]);
  }, 90_000);
});

/* ------------------------------ fila ------------------------------ */
describe('ProductionRules', () => {
  it('la deschidere nu scrie nimic; „ca in oferta” e varianta de pornire si spune imbinarea firmei', () => {
    const onChange = vi.fn();
    show({ onChange });
    expect(onChange).not.toHaveBeenCalled();
    expect(screen.getByTestId('production-preset-AS_QUOTED')).toBeChecked();
    expect(screen.getAllByText(/la tine, de obicei: confirmat\./)).toHaveLength(1);
    expect(screen.queryByTestId('production-preset-own')).toBeNull();
    expect(screen.getByTestId('rule-joinery.frontMm')).toHaveValue('37');
    expect(screen.getByTestId('production-reset-all')).toBeDisabled();
  });

  it('un numar schimbat trimite doar cheia lui; „inapoi la implicit” o scoate', async () => {
    const onChange = vi.fn();
    show({ onChange });
    await retype('rule-joinery.frontMm', '40');
    expect(onChange).toHaveBeenLastCalledWith({ joinery: { frontMm: 40 } });
    expect(screen.getByTestId('production-preset-own')).toBeInTheDocument();
    await userEvent.click(screen.getByTestId('rule-reset-joinery.frontMm'));
    expect(onChange).toHaveBeenLastCalledWith({});
    expect(screen.getByTestId('rule-joinery.frontMm')).toHaveValue('37');
    expect(screen.queryByTestId('rule-reset-joinery.frontMm')).toBeNull();
  });

  it('varianta aleasa umple campurile si se recunoaste', async () => {
    const onChange = vi.fn();
    show({ onChange });
    await userEvent.click(screen.getByTestId('production-preset-SYMMETRIC'));
    expect(onChange).toHaveBeenLastCalledWith({ joinery: { system: 'ECCENTRIC', grid: 'SYMMETRIC' } });
    expect(screen.getByTestId('production-preset-SYMMETRIC')).toBeChecked();
    expect(screen.getByTestId('rule-joinery.grid-SYMMETRIC')).toBeChecked();
    // cota care nu mai conteaza nu se mai arata
    expect(screen.queryByTestId('rule-joinery.rearMm')).toBeNull();
    await userEvent.click(screen.getByTestId('production-preset-CONFIRMAT'));
    expect(screen.queryByTestId('rule-joinery.frontMm')).toBeNull();
    expect(screen.getByTestId('rule-joinery.confirmatEndMm')).toHaveValue('50');
    // grila „simetric” a ramas aleasa dedesubt, dar campul ei nu se vede: se numara doar imbinarea
    expect(onChange).toHaveBeenLastCalledWith({ joinery: { system: 'CONFIRMAT', grid: 'SYMMETRIC' } });
    expect(within(screen.getByTestId('production-group-joinery')).getByText('o schimbare')).toBeInTheDocument();
  });

  it('imbinarea aleasa aici, alta decat cea din oferte: se spune ca pretul numara altceva', async () => {
    show({ joinery: 'confirmat' });
    expect(screen.queryByText(/Prețul numără feroneria din ofertă/)).toBeNull();
    await userEvent.click(screen.getByTestId('production-preset-ECCENTRIC'));
    expect(screen.getByText(/Prețul numără feroneria din ofertă/)).toBeInTheDocument();
  });

  it('o valoare in afara limitelor nu se scrie, spune limitele si campul; o varianta sau resetarea curata si textul gresit', async () => {
    const onChange = vi.fn(), onInvalid = vi.fn();
    show({ onChange, onInvalid });
    onChange.mockClear();
    const input = await retype('rule-joinery.frontMm', '999');
    expect(input).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByRole('alert')).toHaveTextContent('între 15 și 200 mm');
    expect(onInvalid).toHaveBeenLastCalledWith([T.fields.joinery.frontMm.label]);
    expect(within(screen.getByTestId('production-group-joinery')).getByText(T.toFix)).toBeInTheDocument();
    // „99” a trecut, „999” nu: ramane ultima valoare buna, dar textul gresit e la vedere
    expect(onChange).toHaveBeenLastCalledWith({ joinery: { frontMm: 99 } });
    await userEvent.click(screen.getByTestId('rule-reset-joinery.frontMm'));
    expect(input).toHaveValue('37');
    expect(onInvalid).toHaveBeenLastCalledWith([]);

    // textul gresit peste o valoare neschimbata („3” < 15): varianta aleasa il inlocuieste, desi numarul salvat nu s-a miscat
    await retype('rule-joinery.frontMm', '3');
    expect(onInvalid).toHaveBeenLastCalledWith([T.fields.joinery.frontMm.label]);
    await userEvent.click(screen.getByTestId('production-preset-AS_QUOTED'));
    await userEvent.click(screen.getByTestId('production-preset-ECCENTRIC'));
    expect(screen.getByTestId('rule-joinery.frontMm')).toHaveValue('37');
    expect(onInvalid).toHaveBeenLastCalledWith([]);
  });

  it('virgula zecimala; numar intreg la pozitii; „12,” in curs de scriere nu e greseala', async () => {
    const onChange = vi.fn();
    show({ onChange });
    const offset = screen.getByTestId('rule-shelves.supportOffsetMm');
    expect(offset).toHaveValue('2,5');
    await userEvent.clear(offset);
    await userEvent.type(offset, '3,');
    expect(offset).not.toHaveAttribute('aria-invalid');
    await userEvent.type(offset, '25');
    expect(onChange).toHaveBeenLastCalledWith({ shelves: { supportOffsetMm: 3.25 } });
    const extra = await retype('rule-shelves.extraPositions', '2,5');
    expect(extra).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByText(/număr întreg, între 0 și 10/)).toBeInTheDocument();
  });

  it('zecimala rescrisa cifra cu cifra: virgula ramane, textul nu e inlocuit in timp ce se scrie', async () => {
    const onChange = vi.fn();
    show({ onChange });
    const offset = screen.getByTestId('rule-shelves.supportOffsetMm');
    // 2,5 → 2, → 2,3
    await userEvent.type(offset, '{Backspace}');
    expect(offset).toHaveValue('2,');
    await userEvent.type(offset, '3');
    expect(offset).toHaveValue('2,3');
    expect(onChange).toHaveBeenLastCalledWith({ shelves: { supportOffsetMm: 2.3 } });
    // o valoare venita din alta parte (resetarea) inlocuieste textul
    await userEvent.click(screen.getByTestId('rule-reset-shelves.supportOffsetMm'));
    expect(offset).toHaveValue('2,5');
  });

  it('„automat”: comutatorul scrie adancimea de la placa de 18, apoi se poate schimba; inapoi pe automat o scoate', async () => {
    const onChange = vi.fn();
    show({ onChange });
    const depth = screen.getByTestId('rule-joinery.camDepthMm');
    expect(depth).toBeDisabled();
    expect(depth).toHaveValue('13,5');
    const auto = screen.getByRole('switch', { name: `${T.fields.joinery.camDepthMm.label}: automat`, hidden: true });
    await userEvent.click(auto);
    expect(onChange).toHaveBeenLastCalledWith({ joinery: { camDepthMm: 13.5 } });
    expect(depth).toBeEnabled();
    await userEvent.click(auto);
    expect(onChange).toHaveBeenLastCalledWith({});
  });

  it('usile glisante: cota din fisa sistemului e goala pana o scrie firma; scrisa se salveaza, stearsa dispare', async () => {
    const onChange = vi.fn(), onInvalid = vi.fn();
    show({ onChange, onInvalid });
    const group = screen.getByTestId('production-group-sliding'), input = screen.getByTestId('rule-sliding.heightDeductionMm');
    expect(input).toHaveValue('');
    expect(input).toBeEnabled();
    expect(within(group).getByText(T.recap.slidingBlank)).toBeInTheDocument();
    // nu are „automat”: programul nu poate ghici cota
    expect(within(group).queryByRole('switch', { hidden: true })).toBeNull();
    await retype('rule-sliding.heightDeductionMm', '45');
    expect(onChange).toHaveBeenLastCalledWith({ sliding: { heightDeductionMm: 45 } });
    expect(within(group).queryByText(T.recap.slidingBlank)).toBeNull();
    await userEvent.clear(input);
    expect(onChange).toHaveBeenLastCalledWith({});
    expect(input).toHaveValue('');
    expect(input).not.toHaveAttribute('aria-invalid');
    expect(onInvalid).toHaveBeenLastCalledWith([]);
    await retype('rule-sliding.heightDeductionMm', '5');
    expect(input).toHaveAttribute('aria-invalid', 'true');
    expect(within(group).getByRole('alert', { hidden: true })).toHaveTextContent('între 10 și 200 mm');
    // resetarea curata si textul gresit
    await userEvent.type(input, '0');
    expect(onChange).toHaveBeenLastCalledWith({ sliding: { heightDeductionMm: 50 } });
    await userEvent.click(screen.getByTestId('rule-reset-sliding.heightDeductionMm'));
    expect(onChange).toHaveBeenLastCalledWith({});
    expect(input).toHaveValue('');
  });

  it('„toate la implicit” cere confirmare si goleste sectiunea', async () => {
    const onChange = vi.fn();
    show({ onChange, stored: { joinery: { frontMm: 40 }, handles: { holes: 'BAR', spacingMm: 160 } } });
    expect(within(screen.getByTestId('production-group-handles')).getByText('2 schimbări')).toBeInTheDocument();
    await userEvent.click(screen.getByTestId('production-reset-all'));
    expect(onChange).not.toHaveBeenCalled();
    const dialog = await screen.findByRole('dialog');
    expect(dialog).toHaveTextContent('Se schimbă înapoi 3 valori.');
    await userEvent.click(within(dialog).getByRole('button', { name: T.resetConfirm }));
    expect(onChange).toHaveBeenLastCalledWith({});
    expect(screen.getByTestId('rule-joinery.frontMm')).toHaveValue('37');
  });

  it('desenul arata cota campului pe care se lucreaza; grupele se deschid pe rand', async () => {
    show({ joinery: 'demontabil' });
    const drawing = () => screen.getByTestId('rules-drawing');
    const lit = () => [...drawing().querySelectorAll('text[font-weight="600"]')].map((x) => x.textContent);
    expect(lit()).toEqual([]);
    await userEvent.click(screen.getByTestId('rule-joinery.frontMm'));
    expect(lit()).toEqual(['37']);
    await userEvent.click(screen.getByTestId('rule-joinery.camDistanceMm'));
    expect(lit()).toEqual(['34']);
    await retype('rule-joinery.camDistanceMm', '24');
    expect(lit()).toEqual(['24']);
    // grupa stransa nu are desen, dar campurile ei raman montate
    expect(screen.getAllByTestId('rules-drawing')).toHaveLength(1);
    const hinges = screen.getByTestId('production-group-hinges');
    await userEvent.click(within(hinges).getByRole('button', { name: new RegExp(T.groups.hinges) }));
    expect(within(hinges).getByTestId('rules-drawing')).toBeVisible();
    await userEvent.click(screen.getByTestId('rule-hinges.cupEdgeMm'));
    expect([...hinges.querySelectorAll('text[font-weight="600"]')].map((x) => x.textContent)).toEqual(['5', '22,5']);
    // cu cursorul de scris in alta grupa, trecerea cu mouse-ul aprinde totusi cota de aici
    await userEvent.click(screen.getByTestId('rule-joinery.camDistanceMm'));
    await userEvent.hover(screen.getByTestId('rule-hinges.plateSetbackMm'));
    expect([...hinges.querySelectorAll('text[font-weight="600"]')].map((x) => x.textContent)).toEqual(['37']);
  });

  it('toate grupele se deseneaza cu toate gaurile pornite, in ambele limbi, fara chei lipsa', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const { unmount } = show({ stored: EVERYTHING });
    for (const s of SECTIONS.slice(1)) await userEvent.click(within(screen.getByTestId(`production-group-${s.key}`)).getAllByRole('button', { hidden: true })[0]!);
    expect(screen.getAllByTestId('rules-drawing')).toHaveLength(SECTIONS.length);
    expect(screen.getByText('19 · 37 · 69 · 261 · 293 mm din față (lungime 500)')).toBeInTheDocument();
    for (const path of RULE_PATHS as RulePath[]) if (!CHOICES[path]) expect(screen.getByTestId(`rule-${path}`), path).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/Quoting\.rulesPage|\{[a-zA-Z]+\}/);
    unmount();
    show({ stored: EVERYTHING }, en as unknown as typeof ro, 'en');
    await userEvent.click(within(screen.getByTestId('production-example')).getAllByRole('button')[0]!);
    expect(screen.getByTestId('production-example-drawing')).toHaveTextContent(en.Quoting.rulesPage.production.example.side);
    expect(screen.getByRole('heading', { name: en.Quoting.rulesPage.production.presets.title })).toBeInTheDocument();
    expect(screen.getByTestId('rule-shelves.supportOffsetMm')).toHaveValue('2.5');
    expect(document.body.textContent).not.toMatch(/Quoting\.rulesPage|[ăâîșțĂÂÎȘȚ]/);
    expect(error).not.toHaveBeenCalled();
  });

  it('„vezi pe un corp de 600”: laterala adevarata, dupa regulile de acum; se deseneaza doar cat e deschisa', async () => {
    show({ joinery: 'demontabil' });
    const card = screen.getByTestId('production-example'), box = () => screen.getByTestId('production-example-drawing');
    expect(box().innerHTML).toBe('');
    await userEvent.click(within(card).getAllByRole('button')[0]!);
    const holes = (purpose: string) => box().querySelectorAll(`[data-hole][data-purpose="${purpose}"]`).length;
    expect(box().querySelector('svg')).not.toBeNull();
    expect([holes('CAM_BOLT_FACE'), holes('SHELF_PIN'), holes('CONFIRMAT_FACE')]).toEqual([4, 10, 0]);
    await userEvent.click(screen.getByTestId('production-preset-CONFIRMAT'));
    expect(holes('CONFIRMAT_FACE')).toBeGreaterThan(0);
    // sertarele: fara gauri pana se alege glisiera
    await userEvent.click(screen.getByTestId('production-example-ballDrawers'));
    expect(holes('RUNNER')).toBe(0);
    await userEvent.click(screen.getByTestId('rule-runners.ball-BALL_45'));
    expect(holes('RUNNER')).toBe(9);
  });

  it('doar citire: totul se vede, nimic nu se schimba', () => {
    show({ disabled: true, stored: { joinery: { frontMm: 40 } } });
    expect(screen.getByTestId('rule-joinery.frontMm')).toBeDisabled();
    expect(screen.getByTestId('rule-joinery.frontMm')).toHaveValue('40');
    // toate alegerile regulilor; corpul de proba din „Vezi pe un corp de 600” se poate schimba oricand
    const radios = screen.getAllByRole('radio', { hidden: true }).filter((r) => !r.dataset.testid?.startsWith('production-example-'));
    expect(radios.length).toBeGreaterThan(30);
    for (const r of radios) expect(r).toBeDisabled();
    for (const s of screen.getAllByRole('switch', { hidden: true })) expect(s).toBeDisabled();
    expect(screen.queryByTestId('rule-reset-joinery.frontMm')).toBeNull();
    expect(screen.queryByTestId('production-reset-all')).toBeNull();
    expect(changedPaths(fullRules({ joinery: { frontMm: 40 } }))).toEqual(['joinery.frontMm']);
  });
});
