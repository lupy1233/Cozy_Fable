import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { production } from '@marketplace/pricing';
import { productionRulesSchema } from '@marketplace/shared';
import { NextIntlClientProvider } from 'next-intl';
import { useState, type ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';
import en from '../../../../messages/en.json';
import ro from '../../../../messages/ro.json';
import { ProductionRules } from './production-rules';
import {
  applyPreset, autoValue, changedPaths, CHOICES, choicesOf, editsOf, isBlankable, isNullable, isUsed, isWhole, isYesNo, limitsOf, presetOf, PRESETS, PRESET_KEYS, readRule, resetAll, RULE_PATHS, SECTIONS, tabRules, writeRule,
  type QuoteJoinery, type RulePath, type RuleValue, type Section, type TabRules,
} from './production-rules-model';
import { FilesDrawing, HandDrawing, HandlesDrawing, HingesDrawing, JoineryDrawing, RailsLegsDrawing, RunnersDrawing, ShelvesDrawing, SlidingDrawing } from './production-rules-drawings';
import { distinct, holesOf, placesOf, sampleCabinet, sampleModel } from './production-rules-sample';

// Productie — fila „Producție” a regulilor firmei: arata valorile dupa care se lucreaza (raspunsurile firmei peste cele de pornire),
// scrie doar cheia schimbata si nu pierde nimic din ce nu arata; variantele se recunosc, limitele opresc salvarea pe nume, iar
// desenele arata locul gaurilor din motor.

// multe taste si multe campuri: pe un calculator incarcat 5 secunde nu ajung
vi.setConfig({ testTimeout: 30_000 });
vi.mock('@/i18n/routing', () => ({ Link: ({ children, ...p }: { children: ReactNode; href: string }) => <a {...p}>{children}</a> }));

const T = ro.Quoting.rulesPage.production;
const leaf = (o: unknown, path: string): unknown => path.split('.').reduce<unknown>((x, k) => (x as Record<string, unknown> | undefined)?.[k], o);
// toate alegerile pornite: fiecare camp conteaza
const EVERYTHING = {
  construction: { drawers: { box: 'BALL' } },
  joinery: { dowels: 'ALL', boxJoint: 'CONFIRMAT' }, hinges: { screwPattern: 'P45_95' }, runners: { ball: 'BALL_45', box: 'LEGRABOX_40' }, handles: { holes: 'BAR', drawer: 'TOP' }, rails: { holes: 'PINS32' }, legs: { holes: 'AXILO_PRESS' },
};
// si lucrul de mana, tot scris, si cotele care se pot muta
const FILLED = {
  ...EVERYTHING, shelves: { rearMm: 60 }, legs: { holes: 'AXILO_PRESS', frontMm: 140, frontOtherMm: 90, rearMm: 50, sideMm: 70 }, hand: { countersinkMm: 10, backScrewStepMm: 120, wallFixFromMm: 1800, worktopFromBelow: true },
};
// pe grila de 32, cu excentrice: cotele grilei conteaza
const GRID = { joinery: { system: 'ECCENTRIC', grid: 'SNAP32', frontMm: 37, rearMm: 20, dowels: 'RAILS' } };
const on = (section: Section): TabRules => tabRules(section);
const write = (section: Section, path: RulePath, value: RuleValue): Section => writeRule(tabRules(section), {}, path, value);

function Harness({ stored, onChange, disabled = false, onInvalid, saved = stored }: { stored?: Section; saved?: Section; onChange?: (v: Section) => void; disabled?: boolean; onInvalid?: (f: string[]) => void }) {
  const [value, setValue] = useState<unknown>(stored);
  return (
    <ProductionRules
      value={value}
      saved={saved}
      disabled={disabled}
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
// fila cu datele date, fara stare: ce arata, nu ce scrie
const Page = (p: { value: Section; advanced?: Section; disabled?: boolean; onLeave?: (e: never) => void }) => (
  <NextIntlClientProvider locale="ro" messages={ro} timeZone="Europe/Bucharest">
    <ProductionRules value={p.value} saved={p.value} advanced={p.advanced} disabled={!!p.disabled} onChange={vi.fn()} onLeave={p.onLeave as never} />
  </NextIntlClientProvider>
);
async function retype(testId: string, text: string) {
  const input = screen.getByTestId(testId);
  await userEvent.clear(input);
  await userEvent.type(input, text);
  return input;
}

/* ------------------------------ modelul ------------------------------ */
describe('regulile de productie — ce se scrie', () => {
  it('fara nimic scris se lucreaza dupa pornire; o valoare schimbata se scrie singura; intoarsa la pornire dispare', () => {
    expect(changedPaths(on({}))).toEqual([]);
    const moved = write({}, 'joinery.camDistanceMm', 24);
    expect(moved).toEqual({ joinery: { camDistanceMm: 24 } });
    expect(changedPaths(on(moved))).toEqual(['joinery.camDistanceMm']);
    expect(write(moved, 'joinery.camDistanceMm', 34)).toEqual({});
  });

  it('restul sectiunii ramane neatins: raspunsurile de la „Cum lucreaza firma”, lista, masina, „mai tarziu” si cheile pe care fila nu le stie', () => {
    const rest = {
      construction: { carcass: { railWidthMm: 80 }, joints: { screw: 'EURO' } }, lists: { format: 'XLS' }, machine: { maxLengthMm: 2500 }, later: ['lists.barcode'],
      joinery: { seen: 'CUP25', boxJoint: 'MINIFIX' }, hinges: { endMm: 100 }, viitor: { ceva: 1 },
    };
    const next = write(rest, 'joinery.camDistanceMm', 24);
    expect(next).toEqual({ ...rest, joinery: { ...rest.joinery, camDistanceMm: 24 } });
    expect(editsOf(rest, next)).toEqual({ production: { joinery: { camDistanceMm: 24 } } });
    expect(editsOf(rest, rest)).toBeNull();
    // si „toate la pornire”, si variantele ating doar cheile filei
    for (const s of [resetAll(on(next), rest), applyPreset(on(rest), rest, 'SYMMETRIC')]) {
      const { joinery: _j, ...others } = s, { joinery: _r, ...before } = rest;
      expect(others).toEqual(before);
      expect(s.joinery).toMatchObject(rest.joinery);
    }
  });

  it('o intrebare la care firma a raspuns ramane raspunsa si cand valoarea ajunge la pornire; o cota neraspunsa nu devine raspuns', () => {
    const saved = { hinges: { endMm: 120 } };
    expect(writeRule(on(saved), saved, 'hinges.endMm', 100)).toEqual({ hinges: { endMm: 100 } });
    expect(resetAll(on(saved), saved)).toEqual({ hinges: { endMm: 100 } });
    // scrisa abia acum si intoarsa: firma nu a raspuns
    expect(writeRule(on(saved), {}, 'hinges.endMm', 100)).toEqual({});
    // cotele fara intrebare nu au ce raspuns sa tina
    expect(writeRule(on({ handles: { spacingMm: 160 } }), { handles: { spacingMm: 160 } }, 'handles.spacingMm', 128)).toEqual({});
  });

  it('ce pleaca la server: doar cheile schimbate si cele scoase, si trece de schema lui', () => {
    const saved = { handles: { holes: 'BAR', spacingMm: 160 }, legs: { rearMm: 50 } };
    expect(editsOf(saved, { handles: { holes: 'BAR' }, legs: { rearMm: 60 } })).toEqual({ production: { legs: { rearMm: 60 } }, unset: ['handles.spacingMm'] });
    expect(editsOf(undefined, { hand: { backScrewStepMm: null } })).toEqual({ production: { hand: { backScrewStepMm: null } } });
    expect(production.applyAnswers(saved, editsOf(saved, { handles: { holes: 'BAR' }, legs: { rearMm: 60 } })!)).toEqual({ handles: { holes: 'BAR' }, legs: { rearMm: 60 } });
  });

  it('orice regula schimbata trece de schema serverului, la ambele limite si la fiecare optiune', () => {
    for (const path of RULE_PATHS) {
      const values: readonly RuleValue[] = (CHOICES[path] as readonly string[] | undefined) ?? (isYesNo(path) ? [true, null] : [...limitsOf(path), ...(isNullable(path) || isBlankable(path) ? [null] : [])]);
      for (const v of values) expect(productionRulesSchema.safeParse(write({}, path, v)).success, `${path} = ${v}`).toBe(true);
    }
    expect(isWhole('shelves.extraPositions')).toBe(true);
    expect(productionRulesSchema.safeParse({ shelves: { extraPositions: 2.5 } }).success).toBe(false);
    expect(productionRulesSchema.safeParse(FILLED).success).toBe(true);
  });

  it('nicio regula de gaurire a motorului nu ramane pe dinafara: are camp in fila sau se vede raspunsul intrebarii ei', () => {
    const fields = SECTIONS.flatMap((s) => [...s.main, ...s.more]), asked = SECTIONS.flatMap((s) => s.asked);
    expect(new Set(fields).size).toBe(fields.length);
    expect(new Set(asked).size).toBe(asked.length);
    const behind = asked.flatMap((id) => production.questionById(id)!.paths as string[]);
    const all = [...Object.entries(production.START_PRODUCTION_RULES).flatMap(([g, keys]) => Object.keys(keys as object).map((k) => `${g}.${k}`)), ...production.OPTIONAL_PRODUCTION_RULES];
    expect(all.filter((p) => !(fields as string[]).includes(p) && !behind.includes(p))).toEqual([]);
    // regulile fara intrebare se pot schimba doar de aici
    for (const p of production.RULES_WITHOUT_QUESTION) expect(fields, p).toContain(p);
    // un rand de raspuns are rost doar daca are si o regula fara camp aici
    for (const id of asked) expect(production.questionById(id)!.paths.some((p) => !(fields as string[]).includes(p)), id).toBe(true);
  });

  it('fiecare camp are nume in ambele limbi; fiecare optiune are urmarea ei scrisa', () => {
    const { start } = on({});
    for (const path of RULE_PATHS) {
      const isChoice = typeof readRule(start, path) === 'string';
      expect(CHOICES[path] !== undefined, path).toBe(isChoice);
      if (!isChoice) expect(production.PRODUCTION_RULE_LIMITS[path] !== undefined || isYesNo(path), path).toBe(true);
      for (const m of [ro, en]) {
        const field = leaf(m.Quoting.rulesPage.production.fields, path) as { label: string; options?: Record<string, { label: string; text: string }> };
        expect(field.label, path).toBeTruthy();
        expect(Object.keys(field.options ?? {}).sort(), path).toEqual([...(CHOICES[path] ?? [])].sort());
        for (const o of Object.values(field.options ?? {})) expect(o.label && o.text, path).toBeTruthy();
      }
    }
  });

  it('variantele: fiecare se recunoaste dupa ce e aleasa; o cota schimbata nu mai e nicio varianta; restul cotelor raman', () => {
    for (const key of PRESET_KEYS) expect(presetOf(on(applyPreset(on(EVERYTHING), {}, key)).rules), key).toBe(key);
    expect(presetOf(on({}).rules)).toBe('AS_QUOTED');
    expect(presetOf(on(write(GRID, 'joinery.frontMm', 50)).rules)).toBe('ECCENTRIC');
    // salvata cand primul excentric era la 37: ramane a firmei, cu gaurile ei, dar nu mai e varianta gata facuta
    expect(presetOf(on(GRID).rules)).toBeNull();
    const kept = applyPreset(on(write({}, 'joinery.camDistanceMm', 24)), {}, 'SYMMETRIC');
    expect(kept).toEqual({ joinery: { system: 'ECCENTRIC', grid: 'SYMMETRIC', dowels: 'RAILS', camDistanceMm: 24 } });
    expect(readRule(on(kept).rules, 'joinery.frontMm')).toBe(50);
    // peste cea veche se scrie cota noua
    expect(on(applyPreset(on(GRID), GRID, 'ECCENTRIC')).rules.joinery.frontMm).toBe(50);
  });
  it('variantele: textul spune chiar cota pe care o scrie varianta', () => {
    for (const [locale, messages] of [['ro', ro], ['en', en]] as const) {
      const { unmount } = show({}, messages as typeof ro, locale);
      for (const key of PRESET_KEYS) {
        const own: Record<string, unknown> = PRESETS[key], text = screen.getByTestId(`production-preset-${key}`).closest('label')!.textContent!;
        if (own['joinery.frontMm']) expect(text, `${locale} ${key}`).toContain(`${String(own['joinery.frontMm'])} mm`);
        expect(text).not.toContain('{');
      }
      unmount();
    }
  });

  it('variantele incercate la rand nu se aduna: ce a pus una si nu cere urmatoarea se intoarce la ce era salvat, altfel la pornire', () => {
    const tour = (saved: Section, ...keys: (typeof PRESET_KEYS)[number][]) => keys.reduce<Section>((s, key) => applyPreset(on(s), saved, key), saved);
    expect(tour({}, 'ECCENTRIC', 'SYMMETRIC', 'CONFIRMAT', 'AS_QUOTED')).toEqual({});
    // diblurile raspunse de firma raman ale ei
    const answered = { construction: { joints: { screw: 'CAM' } }, joinery: { dowels: 'ALL' } };
    expect(tour(answered, 'ECCENTRIC', 'AS_QUOTED')).toEqual(answered);
    // salvate tot de o varianta, si de cea veche, cu primul la 37: nu raman pe ascuns la eurosurub
    for (const frontMm of [37, 50]) expect(on(tour({ joinery: { ...GRID.joinery, frontMm } }, 'AS_QUOTED')).rules.joinery, String(frontMm)).toMatchObject({ system: 'AUTO', grid: 'EVEN', dowels: 'NONE', frontMm: 50 });
  });

  it('glisiera care nu se potriveste cu cutia firmei nu se poate alege; cea aleasa deja ramane la vedere', () => {
    const list = (s: Section) => choicesOf(on(s), 'runners.ball');
    expect(list({})).toEqual(['TEMPLATE', 'MATRIX_UM_A30']);
    expect(list({ construction: { drawers: { box: 'BALL' } } })).toEqual(['TEMPLATE', 'BALL_45']);
    // glisiera cu bile scrisa inainte de intrebarea despre cutie: cutia se deduce din ea
    expect(list({ runners: { ball: 'BALL_45' } })).toEqual(['TEMPLATE', 'BALL_45']);
    // glisiera altei cutii: motorul lucreaza dupa sablon, deci asta se si arata; una pe care o mai citeste ramane in lista
    const ball = (runner: string) => ({ construction: { drawers: { box: 'BALL' } }, runners: { ball: runner } });
    expect([readRule(on(ball('MATRIX_UM_A30')).rules, 'runners.ball'), list(ball('MATRIX_UM_A30'))]).toEqual(['TEMPLATE', ['TEMPLATE', 'BALL_45']]);
    expect(list(ball('TANDEM_560H'))).toEqual(['TEMPLATE', 'BALL_45', 'TANDEM_560H']);
  });
});

describe('lucrul de mana', () => {
  it('golit: cota cu pornire se scrie „nu” (null), cea fara pornire dispare cu totul', () => {
    expect(RULE_PATHS.filter(isYesNo)).toEqual(['hand.worktopFromBelow']);
    expect(write({}, 'hand.backScrewStepMm', null)).toEqual({ hand: { backScrewStepMm: null } });
    expect(on({ hand: { backScrewStepMm: null } }).rules.hand).not.toHaveProperty('backScrewStepMm', 100);
    expect(write({ hand: { backScrewStepMm: null } }, 'hand.backScrewStepMm', 100)).toEqual({});
    expect(write({ hand: { countersinkMm: 10 } }, 'hand.countersinkMm', null)).toEqual({});
    expect(write({ hand: { worktopFromBelow: true, countersinkMm: 10 } }, 'hand.worktopFromBelow', null)).toEqual({ hand: { countersinkMm: 10 } });
  });

  it('nu misca nicio gaura si niciun program', () => {
    const all = (section: Section) =>
      (['base', 'ballDrawers', 'metalDrawers', 'wardrobe'] as const).map((kind) => {
        const model = sampleModel(kind, on(section))!;
        return { parts: model.parts, programs: model.parts.map((p) => production.programsFor(p, on(section).rules.files)) };
      });
    const { hand: _words, ...holes } = FILLED;
    expect(all(FILLED)).toEqual(all(holes));
  });
});

/* ------------------------------ corpurile de proba ------------------------------ */
describe('regulile de productie — desenele arata ce face motorul', () => {
  // prinderile fundului: laterala sta pe el, deci se gauresc in fund, prin dreptul lateralei din stanga
  const bottomRow = (section: Section, joinery?: QuoteJoinery) => {
    const bottom = sampleCabinet('base', on(section), joinery)!.bottom!;
    return distinct(holesOf(bottom, 'CAM_BOLT_FACE', 'CONFIRMAT_FACE').filter((h) => h.x < bottom.w / 2).map((h) => h.y));
  };
  const pick = (key: (typeof PRESET_KEYS)[number]) => applyPreset(on({}), {}, key);
  it('prima si ultima prindere, dupa varianta', () => {
    expect(bottomRow({})).toEqual([50, 480]);
    expect(bottomRow({}, 'demontabil')).toEqual([50, 480]);
    expect(bottomRow({ construction: { joints: { endMm: 60, maxStepMm: 200 } } })).toEqual([60, 196.7, 333.3, 470].map((v) => expect.closeTo(v, 0)));
    expect(bottomRow(pick('CONFIRMAT'))).toEqual([50, 480]);
    expect(bottomRow(pick('ECCENTRIC'))).toEqual([50, 498]);
    expect(bottomRow(pick('SYMMETRIC'))).toEqual([50, 480]);
  });
  it('variantele cu excentric nu iau locul gaurilor glisierei Matrix, nici la cel mai de jos sertar', () => {
    const matrix: Section = { runners: { ball: 'MATRIX_UM_A30' } }, runner = (section: Section) => holesOf(sampleCabinet('ballDrawers', on(section))!.side, 'RUNNER').length;
    expect(runner(matrix)).toBeGreaterThan(0);
    for (const key of PRESET_KEYS) expect(runner(applyPreset(on(matrix), matrix, key)), key).toBe(runner(matrix));
    // cu primul excentric la 37, ca inainte, se pierdea chiar gaura din fata a sertarului de jos
    expect(runner({ ...matrix, ...GRID })).toBeLessThan(runner(matrix));
  });
  it('„ca in oferta” urmeaza prinderea raspunsa de firma, iar desenul o poate arata si pe cealalta', () => {
    const kinds = (section: Section, joinery?: QuoteJoinery) => new Set(holesOf(sampleCabinet('base', on(section), joinery)!.bottom, 'CAM_BOLT_FACE', 'CONFIRMAT_FACE').map((h) => h.purpose));
    expect([...kinds({})]).toEqual(['CONFIRMAT_FACE']);
    expect([...kinds({ construction: { joints: { screw: 'CAM' } } })]).toEqual(['CAM_BOLT_FACE']);
    expect([...kinds({}, 'demontabil')]).toEqual(['CAM_BOLT_FACE']);
  });
  it('fundul intre laterale: prinderile lui se gauresc in laterala', () => {
    const { side } = sampleCabinet('base', on({ construction: { carcass: { bottom: 'BETWEEN_SIDES' } } }))!;
    expect(distinct(holesOf(side, 'CONFIRMAT_FACE').filter((h) => h.y > side.h / 2).map((h) => h.x))).toEqual([50, 480]);
  });
  it('pe grila, sub 18 mm motorul muta conectorul cu 32 mm (nota de sub camp spune acelasi numar)', () => {
    const at = (frontMm: number, grid = 'SNAP32') => bottomRow({ joinery: { ...GRID.joinery, grid, frontMm } })[0];
    for (const frontMm of [15, 17]) expect(at(frontMm)).toBe(frontMm + 32);
    expect(at(18)).toBe(18);
    expect(at(15, 'SYMMETRIC')).toBe(47);
  });
  it('randul politei iese sub polita, pe grila', () => {
    const row = (frontMm: number, setback = 2) => distinct(holesOf(sampleCabinet('base', on({ shelves: { frontMm }, construction: { shelves: { frontMm: setback } } }))!.side, 'SHELF_PIN').map((h) => h.x))[0];
    expect([row(37), row(50), row(20)]).toEqual([37, 50, 20]);
    expect(row(37, 30)).toBe(69);
  });
  it('randul din spate si picioarele: cota firmei unde are loc, altfel locul obisnuit', () => {
    const at = (section: Section) => placesOf(sampleCabinet('base', on(section)));
    expect(at({})).toEqual({ rearRow: 50, legFront: 130, legRear: 80, legSide: 55 });
    expect(at({ shelves: { rearMm: 60 }, legs: { frontMm: 140, rearMm: 50, sideMm: 70 } })).toEqual({ rearRow: 60, legFront: 140, legRear: 50, legSide: 70 });
    // piciorul din fata urmeaza plinta cat timp firma nu scrie alta cota
    expect(at({ construction: { plinth: { setbackKitchenMm: 40 } } }).legFront).toBe(100);
    expect(at({ construction: { plinth: { setbackKitchenMm: 40 } }, legs: { frontMm: 130 } }).legFront).toBe(130);
    // peste mijlocul adancimii corpul s-ar rasturna: ramane cat mai aproape de el
    expect(at({ legs: { frontMm: 300 } }).legFront).toBeLessThan(265);
    expect(at({ shelves: { holes: 'NONE' } }).rearRow).toBeNull();
    expect(placesOf(null)).toEqual({ rearRow: null, legFront: null, legRear: null, legSide: null });
    // dulapul: retragerea plintei din celelalte camere
    expect(placesOf(sampleCabinet('wardrobe', on({}))).legFront).toBe(65);
    expect(placesOf(sampleCabinet('wardrobe', on({ legs: { frontOtherMm: 90 } }))).legFront).toBe(90);
  });
  it('glisierele: fara gauri dupa sablon, cu cotele sistemului ales altfel; manerul, bara si picioarele la fel', () => {
    expect(holesOf(sampleCabinet('ballDrawers', on({}))!.side, 'RUNNER')).toEqual([]);
    const tab = on(EVERYTHING), metal = sampleCabinet('metalDrawers', tab)!;
    expect(distinct(holesOf(metal.side, 'RUNNER').map((h) => h.x))).toEqual([19, 37, 69, 261, 293]);
    expect(metal.runnerLength).toBe(500);
    expect(holesOf(sampleCabinet('ballDrawers', tab)!.side, 'RUNNER').length).toBeGreaterThan(0);
    const base = sampleCabinet('base', tab)!;
    const handle = holesOf(base.door, 'HANDLE').sort((a, b) => a.y - b.y);
    expect(handle.map((h) => [base.door!.w - h.x, h.y])).toEqual([[40, 40], [40, 168]]);
    expect(holesOf(base.bottom, 'LEG')).toHaveLength(16);
    expect(holesOf(sampleCabinet('wardrobe', tab)!.side, 'RAIL')).toHaveLength(2);
    expect(base.shelf!.front).toBe(2);
  });
  it('„automat” = adancimile motorului la placa de 18', () => {
    expect(autoValue(on({}).rules, 'joinery.camDepthMm')).toBe(13.5);
    expect(autoValue(on({}).rules, 'hinges.cupDepthMm')).toBe(13);
  });
  it('laturile iesite identice (o singura piesa in motor) raman in desen', () => {
    for (const section of [{ shelves: { holes: 'NONE' } }, { joinery: { grid: 'SYMMETRIC', dowels: 'NONE' } }] as Section[]) {
      for (const kind of ['base', 'ballDrawers', 'metalDrawers', 'wardrobe'] as const) {
        for (const joinery of ['confirmat', 'demontabil'] as const) expect(holesOf(sampleCabinet(kind, on(section), joinery)?.side, 'CAM_BOLT_FACE', 'CONFIRMAT_FACE').length, `${kind} ${joinery}`).toBeGreaterThan(1);
      }
    }
  });
  it('la euroșurub, la un corp cu spatele la vedere, motorul pune excentric: cotele lui raman la vedere, cu lamurirea lor', () => {
    const confirmat: Section = { joinery: { system: 'CONFIRMAT' } }, back = (s: Section) => sampleModel('base', on(s), undefined, { spateVazut: true })!;
    const cam = (s: Section) => back(s).parts.flatMap((p) => p.ops).flatMap((o) => (o.kind === 'HOLE' && o.purpose === 'CAM' ? [`${o.p} ${o.q}`] : []));
    /* e hotarat asa din start, deci nu se spune ca un surub n-a avut loc */
    expect(back(confirmat).issues.map((i) => i.code)).not.toContain('CONFIRMAT_BLOCKED');
    expect(cam(confirmat).length).toBeGreaterThan(0);
    expect(cam(write(confirmat, 'joinery.camDistanceMm', 24))).not.toEqual(cam(confirmat));
    show({ stored: confirmat });
    expect(screen.getByTestId('rule-joinery.camDistanceMm')).toBeInTheDocument();
    expect(screen.getAllByText(new RegExp(T.notes.fallbackOnly))).toHaveLength(2);
    expect(screen.queryByTestId('rule-joinery.frontMm')).toBeNull();
  });
  it('un camp ascuns nu schimba nicio gaura din corpurile de proba (deci are dreptul sa fie ascuns)', () => {
    // toate piesele, cu ambele prinderi, si la corpurile cu o latura sau cu spatele la vedere: acolo motorul poate pune excentric
    const print = (s: Section) =>
      JSON.stringify((['base', 'ballDrawers', 'metalDrawers', 'wardrobe'] as const).flatMap((k) => (['confirmat', 'demontabil'] as const).flatMap((joinery) => [{}, { lateralaVazutaSt: true }, { spateVazut: true }].map((o) => sampleModel(k, on(s), joinery, o)!.parts.map((p) => p.ops)))));
    const variants: Section[] = [
      {}, { joinery: { system: 'ECCENTRIC' } }, { joinery: { system: 'CONFIRMAT' } }, GRID, { joinery: { system: 'CONFIRMAT', grid: 'SNAP32' } }, { joinery: { grid: 'SYMMETRIC', dowels: 'NONE' } },
      { shelves: { holes: 'NONE' } }, { shelves: { holes: 'EXACT' } }, { hinges: { plate: 'NONE' } }, { handles: { holes: 'KNOB' } },
      { runners: { ball: 'TANDEM_560H' } }, { construction: { drawers: { box: 'BALL' } }, runners: { ball: 'TANDEM_560H' } },
    ];
    for (const v of variants) {
      const { rules, construction } = on(v), before = print(v);
      for (const path of RULE_PATHS) {
        if (isUsed(rules, path, construction.drawers.box) || CHOICES[path]) continue;
        const [min, max] = limitsOf(path);
        /* prima prindere scrisa aici inainte sa aiba intrebarea ei, fara o grila aleasa: ramane a firmei si se vede la intrebare */
        if ((path === 'joinery.frontMm' || path === 'joinery.confirmatEndMm') && !(v.joinery as Section | undefined)?.grid) {
          const cam = rules.joinery.system === 'ECCENTRIC' || (rules.joinery.system === 'AUTO' && construction.joints.screw === 'CAM');
          expect(on(write(v, path, 60)).construction.joints.endMm, `${JSON.stringify(v)} ${path}`).toBe(cam === (path === 'joinery.frontMm') ? 60 : 50);
          continue;
        }
        expect(print(write(v, path, readRule(rules, path) === max ? min : max)) === before, `${JSON.stringify(v)} ${path}`).toBe(true);
      }
    }
  }, 90_000);
  it('TANDEM 560H pe cutia de glisiere ascunse ramane dupa sablon: diametrul si adancimea nu se cer', () => {
    const depth = (s: Section) => { const { rules, construction } = on(s); return isUsed(rules, 'runners.depthMm', construction.drawers.box); };
    expect([depth({ runners: { ball: 'TANDEM_560H' } }), depth({ runners: { ball: 'MATRIX_UM_A30' } }), depth({ runners: { ball: 'BALL_45' } })]).toEqual([false, true, true]);
  });
});

/* ------------------------------ desenele la capetele limitelor ------------------------------ */
const DRAWINGS = { joinery: JoineryDrawing, shelves: ShelvesDrawing, hinges: HingesDrawing, runners: RunnersDrawing, handles: HandlesDrawing, railsLegs: RailsLegsDrawing, sliding: SlidingDrawing, files: FilesDrawing, hand: HandDrawing };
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
        const draw = (tab: TabRules, active: RulePath | null, name: string) => {
          const { container, unmount } = render(
            <NextIntlClientProvider locale={locale} messages={messages} timeZone="Europe/Bucharest">
              <Drawing tab={tab} active={active} />
            </NextIntlClientProvider>,
          );
          const svg = container.querySelector('svg')!;
          for (const f of faults(svg)) wrong.add(`${locale} ${name}: ${f}`);
          // campul pe care se lucreaza aprinde ceva (o alegere „fara” nu are ce)
          if (active && readRule(tab.rules, active) !== 'NONE' && !svg.innerHTML.includes('--walnut')) wrong.add(`${locale} ${name}: nimic aprins`);
          unmount();
        };
        const between = { construction: { carcass: { bottom: 'BETWEEN_SIDES', railWidthMm: 200 }, joints: { screw: 'CAM', maxStepMm: 200 } }, joinery: { dowels: 'NONE', boxJoint: 'DOWEL' } };
        for (const start of [{}, EVERYTHING, FILLED, GRID, between, { ...GRID, construction: between.construction }] as Section[]) {
          draw(on(start), null, section.key);
          for (const path of [...section.main, ...section.more]) {
            // engleza: ajung optiunile (acolo se schimba textele); cotele sunt aceleasi
            const values: readonly RuleValue[] = (CHOICES[path] as readonly string[] | undefined) ?? (isYesNo(path) ? [true, null] : locale === 'ro' ? limitsOf(path) : []);
            for (const v of values) {
              const tab = on(write(start, path, v));
              if (isUsed(tab.rules, path)) draw(tab, path, `${path} = ${v}`);
            }
          }
        }
      }
    }
    expect([...wrong]).toEqual([]);
  }, 90_000);
});

describe('desenele arata locul din motor, nu cota scrisa', () => {
  const texts = (Drawing: typeof ShelvesDrawing, section: Section, active: RulePath | null) => {
    const { container, unmount } = render(
      <NextIntlClientProvider locale="ro" messages={ro} timeZone="Europe/Bucharest">
        <Drawing tab={on(section)} active={active} />
      </NextIntlClientProvider>,
    );
    const lit = [...container.querySelectorAll('text[font-weight="600"]')].map((x) => x.textContent), label = container.querySelector('svg')!.getAttribute('aria-label')!;
    unmount();
    return { lit, label };
  };
  it('randul din spate al politei', () => {
    expect(texts(ShelvesDrawing, {}, 'shelves.rearMm')).toMatchObject({ lit: ['50'], label: expect.stringContaining('cel din spate la 50 mm de muchia din spate') });
    expect(texts(ShelvesDrawing, { shelves: { rearMm: 60 } }, 'shelves.rearMm').lit).toEqual(['60']);
  });
  it('picioarele, fiecare cu cota lui; o cota fara loc arata locul obisnuit', () => {
    const legs = { frontMm: 140, frontOtherMm: 90, rearMm: 50, sideMm: 70 };
    expect(texts(RailsLegsDrawing, {}, 'legs.frontMm').lit).toEqual(['130']);
    expect(texts(RailsLegsDrawing, { legs }, 'legs.frontMm').lit).toEqual(['140']);
    // cealalta camera: dulapul, nu corpul de bucatarie
    expect(texts(RailsLegsDrawing, { legs }, 'legs.frontOtherMm').lit).toEqual(['90']);
    // sub 128 talpa ar intra in plinta retrasa la 70, iar peste mijloc corpul s-ar rasturna
    expect(texts(RailsLegsDrawing, { legs: { frontMm: 60 } }, 'legs.frontMm').lit).toEqual(['128']);
    const pushed = placesOf(sampleCabinet('base', on({ legs: { frontMm: 300 } }))).legFront!;
    expect(texts(RailsLegsDrawing, { legs: { frontMm: 300 } }, 'legs.frontMm').lit).toEqual([String(pushed).replace('.', ',')]);
    expect(texts(RailsLegsDrawing, { legs }, 'legs.rearMm').lit).toEqual(['50']);
    expect(texts(RailsLegsDrawing, { legs }, 'legs.sideMm').lit).toEqual(['70']);
    expect(texts(RailsLegsDrawing, { legs }, null).label).toContain('la 140 mm de față, 50 mm de spate și 70 mm de fața din afară');
  });
  it('manerul usii inalte se masoara de la podea', () => {
    const at = (tallCentreMm: number) => texts(HandlesDrawing, { handles: { holes: 'BAR', tallCentreMm } }, 'handles.tallCentreMm').lit;
    expect([at(1000), at(1200)]).toEqual([['1000'], ['1200']]);
  });
  it('confirmatul: gaura din capatul placii coboara pana la 33, ca in motor', () => {
    expect(texts(JoineryDrawing, { joinery: { confirmatEdgeDepthMm: 20 } }, 'joinery.confirmatEdgeDepthMm').lit).toEqual(['33']);
    const holes = sampleModel('base', on({ joinery: { system: 'CONFIRMAT', confirmatEdgeDepthMm: 20 } }))!.parts.flatMap((p) => p.ops).flatMap((o) => (o.kind === 'HOLE' && o.purpose === 'CONFIRMAT_EDGE' ? [o.depth] : []));
    expect(distinct(holes)).toEqual([33]);
    for (const m of [ro, en]) expect(m.Quoting.rulesPage.production.fields.joinery.confirmatEdgeDepthMm.hint).toMatch(/\b33\b/);
  });
});

/* ------------------------------ fila ------------------------------ */
describe('ProductionRules', () => {
  it('la deschidere nu scrie nimic; „ca in oferta” e varianta de pornire si spune prinderea si distantele firmei', () => {
    const onChange = vi.fn();
    show({ onChange });
    expect(onChange).not.toHaveBeenCalled();
    expect(screen.getByTestId('production-preset-AS_QUOTED')).toBeChecked();
    expect(screen.getByTestId('production-preset-AS_QUOTED').closest('label')).toHaveTextContent('la tine: euroșurub (confirmat)), la 50 mm de margini și cel mult 450 mm între prinderi');
    expect(screen.queryByTestId('production-preset-own')).toBeNull();
    // la distante egale cotele grilei nu conteaza; locul prinderilor se raspunde la intrebari
    expect(screen.queryByTestId('rule-joinery.frontMm')).toBeNull();
    expect(screen.getByTestId('asked-joints.endMm')).toHaveTextContent('Prima prindere, de la margine: 50 mm');
    expect(screen.getByTestId('rule-hinges.endMm')).toHaveValue('100');
    expect(screen.getAllByText('Pornire: 34')).toHaveLength(1);
    expect(screen.getByTestId('production-reset-all')).toBeDisabled();
  });

  it('se arata valorile dupa care se lucreaza: raspunsurile firmei si valorile vechi din „Avansat”, pana le confirma', () => {
    const { rerender } = render(<Page value={{ construction: { joints: { endMm: 60, screw: 'CAM' } }, joinery: { camDistanceMm: 24 } }} />);
    expect(screen.getByTestId('asked-joints.endMm')).toHaveTextContent('60 mm');
    expect(screen.getByTestId('asked-joints.hidden')).toHaveTextContent('cu excentric');
    expect(screen.getByTestId('rule-joinery.camDistanceMm')).toHaveValue('24');
    rerender(<Page value={{}} advanced={{ joinery: 'demontabil' }} />);
    expect(screen.getByTestId('asked-joints.hidden')).toHaveTextContent('cu excentric');
    expect(screen.getByTestId('production-preset-AS_QUOTED').closest('label')).toHaveTextContent('la tine: excentric');
  });

  it('prinderile inca neconfirmate: intai ce se face acum, apoi propunerea; confirmate, doar raspunsul', () => {
    const { rerender } = render(<Page value={{}} />);
    const row = (id: string) => screen.getByTestId(`asked-${id}`);
    expect(row('drawers.boxJoint')).toHaveTextContent('fără găuri în programpropunere: cu Minifix și euroșurub');
    expect(row('joints.visible')).toHaveTextContent('propunere: ');
    expect(row('joints.hidden')).not.toHaveTextContent('propunere');
    rerender(<Page value={{ joinery: { boxJoint: 'MINIFIX' } }} />);
    expect(row('drawers.boxJoint')).toHaveTextContent('cu Minifix și euroșurub');
    expect(row('drawers.boxJoint')).not.toHaveTextContent('propunere');
  });

  it('randul de sub „Glisiere” spune glisiera carei cutii e care; aceeasi la amandoua se spune o data', () => {
    const { rerender } = render(<Page value={{ runners: { ball: 'MATRIX_UM_A30' } }} />);
    const group = () => screen.getByTestId('production-group-runners');
    expect(group()).toHaveTextContent('Cutie din plăci: Häfele Matrix Runner UM A, 30 kg · Laterale metalice: După șablon');
    rerender(<Page value={{}} />);
    expect(group()).not.toHaveTextContent('Laterale metalice:');
    expect(within(group()).getAllByText('După șablon')[0]).toBeInTheDocument();
  });

  it('randurile cu raspunsuri duc la intrebarea lor; plecarea trece pe la formular', async () => {
    const onLeave = vi.fn((e: { preventDefault: () => void }) => e.preventDefault());
    const { rerender } = render(<Page value={{}} onLeave={onLeave} />);
    const row = within(screen.getByTestId('asked-hinges.count'));
    expect(row.getByRole('link', { name: 'Schimbă: Balamale, după înălțimea ușii', hidden: true })).toHaveAttribute('href', '/quoting/rules/how-we-work?q=hinges.count');
    await userEvent.click(within(screen.getByTestId('asked-joints.hidden')).getByRole('link'));
    expect(onLeave).toHaveBeenCalledTimes(1);
    // cine nu poate schimba regulile le poate vedea
    rerender(<Page value={{}} disabled />);
    expect(row.getByRole('link', { name: 'Vezi: Balamale, după înălțimea ușii', hidden: true })).toBeInTheDocument();
    // la sertare de metal, prinderea cutiei din placa nu are rost
    rerender(<Page value={{ construction: { drawers: { box: 'METAL' } } }} />);
    expect(screen.queryByTestId('asked-drawers.boxJoint')).toBeNull();
  });

  it('un numar schimbat scrie doar cheia lui; „inapoi la …” o scoate', async () => {
    const onChange = vi.fn();
    show({ onChange });
    await retype('rule-joinery.camDistanceMm', '24');
    expect(onChange).toHaveBeenLastCalledWith({ joinery: { camDistanceMm: 24 } });
    const back = screen.getByTestId('rule-reset-joinery.camDistanceMm');
    expect(back).toHaveTextContent('înapoi la 34');
    await userEvent.click(back);
    expect(onChange).toHaveBeenLastCalledWith({});
    expect(screen.getByTestId('rule-joinery.camDistanceMm')).toHaveValue('34');
    expect(screen.queryByTestId('rule-reset-joinery.camDistanceMm')).toBeNull();
  });

  it('varianta aleasa umple campurile si se recunoaste', async () => {
    const onChange = vi.fn();
    show({ onChange });
    await userEvent.click(screen.getByTestId('production-preset-SYMMETRIC'));
    expect(onChange).toHaveBeenLastCalledWith({ joinery: { system: 'ECCENTRIC', grid: 'SYMMETRIC', dowels: 'RAILS' } });
    expect(screen.getByTestId('production-preset-SYMMETRIC')).toBeChecked();
    expect(screen.getByTestId('rule-joinery.grid-SYMMETRIC')).toBeChecked();
    expect(screen.getByTestId('rule-joinery.frontMm')).toHaveValue('50');
    // cota care nu conteaza la varianta asta nu se arata, nici intrebarile despre distantele egale
    expect(screen.queryByTestId('rule-joinery.rearMm')).toBeNull();
    expect(screen.queryByTestId('asked-joints.endMm')).toBeNull();
    await userEvent.click(screen.getByTestId('production-preset-CONFIRMAT'));
    expect(onChange).toHaveBeenLastCalledWith({ joinery: { system: 'CONFIRMAT' } });
    expect(screen.queryByTestId('rule-joinery.frontMm')).toBeNull();
    expect(screen.getByTestId('asked-joints.endMm')).toBeInTheDocument();
    expect(within(screen.getByTestId('production-group-joinery')).getByText('o schimbare')).toBeInTheDocument();
    // o cota schimbata: valorile nu mai sunt ale niciunei variante
    await userEvent.click(screen.getByTestId('production-preset-ECCENTRIC'));
    await retype('rule-joinery.frontMm', '40');
    expect(screen.getByTestId('production-preset-own')).toBeInTheDocument();
  });

  it('prinderea aleasa aici, alta decat cea din oferte: se spune ca pretul numara altceva', async () => {
    show();
    expect(screen.queryByText(/Prețul numără feroneria din ofertă/)).toBeNull();
    await userEvent.click(screen.getByTestId('production-preset-ECCENTRIC'));
    expect(screen.getByText(/Prețul numără feroneria din ofertă/)).toBeInTheDocument();
  });

  it('o valoare in afara limitelor nu se scrie, spune limitele si campul; o varianta sau resetarea curata si textul gresit', async () => {
    const onChange = vi.fn(), onInvalid = vi.fn();
    show({ onChange, onInvalid, stored: GRID });
    onChange.mockClear();
    const input = await retype('rule-joinery.frontMm', '999');
    expect(input).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByRole('alert')).toHaveTextContent('între 15 și 200 mm');
    expect(onInvalid).toHaveBeenLastCalledWith([T.fields.joinery.frontMm.label]);
    expect(within(screen.getByTestId('production-group-joinery')).getByText(T.toFix)).toBeInTheDocument();
    // „99” a trecut, „999” nu: ramane ultima valoare buna, dar textul gresit e la vedere
    expect(onChange).toHaveBeenLastCalledWith({ joinery: { ...GRID.joinery, frontMm: 99 } });
    await userEvent.click(screen.getByTestId('production-preset-ECCENTRIC'));
    expect(screen.getByTestId('rule-joinery.frontMm')).toHaveValue('50');
    expect(onInvalid).toHaveBeenLastCalledWith([]);

    // textul gresit peste o valoare neschimbata („3” < 15): resetarea il inlocuieste, desi numarul scris nu s-a miscat
    const cam = await retype('rule-joinery.camDistanceMm', '3');
    expect(onInvalid).toHaveBeenLastCalledWith([T.fields.joinery.camDistanceMm.label]);
    await userEvent.click(screen.getByTestId('rule-reset-joinery.camDistanceMm'));
    expect(cam).toHaveValue('34');
    expect(onInvalid).toHaveBeenLastCalledWith([]);
  });

  it('gaura prin placa nu mai larga decat cea din capat: surubul nu tine, deci nu se salveaza; salvata asa de dinainte, doar se spune', async () => {
    const onInvalid = vi.fn(), face = T.fields.joinery.confirmatFaceDiameterMm.label, says = ro.Quoting.howWeWork.problems.SCREW_HOLD;
    show({ onInvalid });
    await userEvent.click(screen.getByTestId('production-more-joinery'));
    expect(screen.queryByText(says)).toBeNull();
    await retype('rule-joinery.confirmatEdgeDiameterMm', '8');
    expect(screen.getByRole('alert')).toHaveTextContent(says);
    expect(onInvalid).toHaveBeenLastCalledWith([face]);
    await retype('rule-joinery.confirmatFaceDiameterMm', '9');
    expect(screen.queryByText(says)).toBeNull();
    expect(onInvalid).toHaveBeenLastCalledWith([]);
    cleanup();
    onInvalid.mockClear();
    show({ onInvalid, stored: { joinery: { confirmatFaceDiameterMm: 6, confirmatEdgeDiameterMm: 6 } } });
    // se vede din capul grupei, chiar daca randul ei sta inchis
    expect(within(screen.getByTestId('production-group-joinery')).getAllByText(T.toFix).length).toBeGreaterThan(0);
    expect(screen.getByText(says)).toBeInTheDocument();
    await retype('rule-joinery.camDistanceMm', '24');
    expect(onInvalid.mock.calls.flat(2)).not.toContain(face);
  });

  it('virgula zecimala; numar intreg la pozitii; „3,” in curs de scriere nu e greseala', async () => {
    const onChange = vi.fn();
    show({ onChange });
    const offset = screen.getByTestId('rule-hinges.cupEdgeMm');
    expect(offset).toHaveValue('5,5');
    await userEvent.clear(offset);
    await userEvent.type(offset, '4,');
    expect(offset).not.toHaveAttribute('aria-invalid');
    await userEvent.type(offset, '25');
    expect(onChange).toHaveBeenLastCalledWith({ hinges: { cupEdgeMm: 4.25 } });
    const extra = await retype('rule-shelves.extraPositions', '2,5');
    expect(extra).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByText(/număr întreg, între 0 și 10/)).toBeInTheDocument();
  });

  it('zecimala rescrisa cifra cu cifra: virgula ramane, textul nu e inlocuit in timp ce se scrie', async () => {
    const onChange = vi.fn();
    show({ onChange });
    const edge = screen.getByTestId('rule-hinges.cupEdgeMm');
    // 5,5 → 5, → 5,3
    await userEvent.type(edge, '{Backspace}');
    expect(edge).toHaveValue('5,');
    await userEvent.type(edge, '3');
    expect(edge).toHaveValue('5,3');
    expect(onChange).toHaveBeenLastCalledWith({ hinges: { cupEdgeMm: 5.3 } });
    // o valoare venita din alta parte (resetarea) inlocuieste textul
    await userEvent.click(screen.getByTestId('rule-reset-hinges.cupEdgeMm'));
    expect(edge).toHaveValue('5,5');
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

  it('picioarele: cota de pornire urmeaza plinta firmei; sub camp scrie unde a ajuns pe corpul de proba', async () => {
    const onChange = vi.fn();
    show({ onChange, stored: { construction: { plinth: { setbackKitchenMm: 60 } } } });
    const group = screen.getByTestId('production-group-railsLegs');
    expect(screen.getByTestId('rule-legs.frontMm')).toHaveValue('120');
    expect(within(group).getByText(/stau la 60 mm în spatele plintei.* În exemplu sunt la 120 mm\./)).toBeInTheDocument();
    expect(within(group).getByText(/În exemplu sunt la 55 mm\./)).toBeInTheDocument();
    await retype('rule-legs.sideMm', '70');
    expect(onChange).toHaveBeenLastCalledWith({ construction: { plinth: { setbackKitchenMm: 60 } }, legs: { sideMm: 70 } });
    expect(within(group).getByText(/În exemplu sunt la 70 mm\./)).toBeInTheDocument();
    // o cota nu poate fi stearsa: fara ea nu s-ar sti unde stau
    await userEvent.clear(screen.getByTestId('rule-legs.sideMm'));
    expect(screen.getByTestId('rule-legs.sideMm')).toHaveAttribute('aria-invalid', 'true');
    await retype('rule-shelves.rearMm', '60');
    expect(within(screen.getByTestId('production-group-shelves')).getByText(/rândul e la 60 mm\./)).toBeInTheDocument();
  });

  it('„Lucrul de mână”: spune ca nu schimba gaurile; golit se scrie „nu”; comutatorul scrie „da” sau scoate cheia; randul de sub titlu spune ce s-a cerut', async () => {
    const onChange = vi.fn();
    show({ onChange });
    const group = screen.getByTestId('production-group-hand');
    expect(within(group).getByText('Apare scris în fișe și la montaj. Nu schimbă găurile din program.')).toBeInTheDocument();
    expect(within(group).getByRole('button', { name: /Spatele: un șurub la 100 mm · De perete: de la 1000 mm/ })).toBeInTheDocument();
    const below = within(group).getByRole('switch', { name: T.fields.hand.worktopFromBelow.label, hidden: true });
    expect(below).not.toBeChecked();
    // lamurirea de sub comutator se aude odata cu el, ca la campurile cu numere
    expect(below).toHaveAccessibleDescription(T.fields.hand.worktopFromBelow.hint);
    await userEvent.click(below);
    expect(onChange).toHaveBeenLastCalledWith({ hand: { worktopFromBelow: true } });
    await retype('rule-hand.countersinkMm', '10,5');
    // firma nu prinde corpurile de perete si nu numara suruburile spatelui
    await userEvent.clear(screen.getByTestId('rule-hand.wallFixFromMm'));
    await userEvent.clear(screen.getByTestId('rule-hand.backScrewStepMm'));
    expect(onChange).toHaveBeenLastCalledWith({ hand: { countersinkMm: 10.5, wallFixFromMm: null, backScrewStepMm: null, worktopFromBelow: true } });
    expect(within(group).getByRole('button', { name: /Teșire Ø10,5 · Blatul: de dedesubt/ })).toBeInTheDocument();
    expect(within(group).getByText('4 schimbări')).toBeInTheDocument();
    await userEvent.click(screen.getByTestId('rule-reset-hand.wallFixFromMm'));
    await userEvent.click(screen.getByTestId('rule-reset-hand.backScrewStepMm'));
    expect(screen.getByTestId('rule-hand.wallFixFromMm')).toHaveValue('1000');
    await userEvent.click(below);
    expect(onChange).toHaveBeenLastCalledWith({ hand: { countersinkMm: 10.5 } });
    // fara eurosurub, tesirea nu are unde sa apara: nici campul, nici in randul de sub titlu
    await userEvent.click(screen.getByTestId('production-preset-ECCENTRIC'));
    expect(screen.queryByTestId('rule-hand.countersinkMm')).toBeNull();
    expect(within(group).queryByText(/Teșire/)).toBeNull();
  });

  it('mia scrisa cu punct, „1.500”, e o mie cinci sute; la regulile sub o mie punctul ramane al zecimalelor', async () => {
    const onChange = vi.fn();
    show({ onChange });
    const wall = screen.getByTestId('rule-hand.wallFixFromMm');
    for (const [text, mm] of [['1.500', 1500], ['1.800', 1800], ['1500', 1500], ['1 500', 1500], ['1500,5', 1500.5], ['750.5', 750.5]] as const) {
      await retype('rule-hand.wallFixFromMm', text);
      expect(onChange, text).toHaveBeenLastCalledWith({ hand: { wallFixFromMm: mm } });
      expect(wall, text).not.toHaveAttribute('aria-invalid');
      expect(wall, text).toHaveValue(text);
    }
    // si asa scrisa, cota trebuie sa fie intre limite
    for (const wrong of ['3.000', '0.500', '1.5', '1,5']) {
      await retype('rule-hand.wallFixFromMm', wrong);
      expect(wall, wrong).toHaveAttribute('aria-invalid', 'true');
    }
    onChange.mockClear();
    await retype('rule-hand.countersinkMm', '1.100');
    expect(screen.getByTestId('rule-hand.countersinkMm')).toHaveAttribute('aria-invalid', 'true');
    await retype('rule-hand.countersinkMm', '10.5');
    expect(onChange).toHaveBeenLastCalledWith({ hand: expect.objectContaining({ countersinkMm: 10.5 }) });
  });

  it('„toate la pornire” cere confirmare si atinge doar cotele filei', async () => {
    const onChange = vi.fn(), construction = { bands: { thinMm: 0.5 } };
    show({ onChange, stored: { construction, joinery: { camDistanceMm: 24, seen: 'CUP25' }, handles: { holes: 'BAR', spacingMm: 160 } } });
    expect(within(screen.getByTestId('production-group-handles')).getByText('2 schimbări')).toBeInTheDocument();
    await userEvent.click(screen.getByTestId('production-reset-all'));
    expect(onChange).not.toHaveBeenCalled();
    const dialog = await screen.findByRole('dialog');
    expect(dialog).toHaveTextContent('Se schimbă înapoi 3 valori.');
    await userEvent.click(within(dialog).getByRole('button', { name: T.resetConfirm }));
    expect(onChange).toHaveBeenLastCalledWith({ construction, joinery: { seen: 'CUP25' } });
    expect(screen.getByTestId('rule-joinery.camDistanceMm')).toHaveValue('34');
  });

  it('desenul arata cota campului pe care se lucreaza; grupele se deschid pe rand', async () => {
    show({ stored: GRID });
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
    expect([...hinges.querySelectorAll('text[font-weight="600"]')].map((x) => x.textContent)).toEqual(['5,5', '23']);
    // cu cursorul de scris in alta grupa, trecerea cu mouse-ul aprinde totusi cota de aici
    await userEvent.click(screen.getByTestId('rule-joinery.camDistanceMm'));
    await userEvent.hover(screen.getByTestId('rule-hinges.plateSetbackMm'));
    expect([...hinges.querySelectorAll('text[font-weight="600"]')].map((x) => x.textContent)).toEqual(['37']);
  });

  it('toate grupele se deseneaza cu toate gaurile pornite, in ambele limbi, fara chei lipsa', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const everything = { ...FILLED, joinery: { ...GRID.joinery, ...FILLED.joinery, system: 'AUTO' } };
    const { unmount } = show({ stored: everything });
    for (const s of SECTIONS.slice(1)) await userEvent.click(within(screen.getByTestId(`production-group-${s.key}`)).getAllByRole('button', { hidden: true })[0]!);
    expect(screen.getAllByTestId('rules-drawing')).toHaveLength(SECTIONS.length);
    expect(screen.getByText('19 · 37 · 69 · 261 · 293 mm din față (lungime 500)')).toBeInTheDocument();
    for (const path of RULE_PATHS as RulePath[]) if (!CHOICES[path]) expect(screen.getByTestId(`rule-${path}`), path).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/Quoting\.|\{[a-zA-Z]+\}|implicit/);
    unmount();
    show({ stored: everything }, en as unknown as typeof ro, 'en');
    await userEvent.click(within(screen.getByTestId('production-example')).getAllByRole('button')[0]!);
    expect(screen.getByTestId('production-example-drawing')).toHaveTextContent(en.Quoting.rulesPage.production.example.side);
    expect(screen.getByRole('heading', { name: en.Quoting.rulesPage.production.presets.title })).toBeInTheDocument();
    expect(screen.getByTestId('rule-hinges.cupEdgeMm')).toHaveValue('5.5');
    expect(document.body.textContent).not.toMatch(/Quoting\.|[ăâîșțĂÂÎȘȚ]/);
    expect(error).not.toHaveBeenCalled();
  });

  it('„vezi pe un corp de 600”: laterala adevarata, dupa regulile de acum; se deseneaza doar cat e deschisa', async () => {
    show({ stored: { construction: { joints: { screw: 'CAM' }, drawers: { box: 'BALL' } } } });
    const card = screen.getByTestId('production-example'), box = () => screen.getByTestId('production-example-drawing');
    expect(box().innerHTML).toBe('');
    await userEvent.click(within(card).getAllByRole('button')[0]!);
    const holes = (purpose: string) => box().querySelectorAll(`[data-hole][data-purpose="${purpose}"]`).length;
    expect(box().querySelector('svg')).not.toBeNull();
    // cate doua prinderi de traversa in fata si in spate; cele ale fundului sunt in fund
    expect([holes('CAM_BOLT_FACE'), holes('SHELF_PIN'), holes('CONFIRMAT_FACE')]).toEqual([4, 10, 0]);
    await userEvent.click(screen.getByTestId('production-preset-CONFIRMAT'));
    expect(holes('CONFIRMAT_FACE')).toBe(4);
    // sertarele: fara gauri pana se alege glisiera
    await userEvent.click(screen.getByTestId('production-example-ballDrawers'));
    expect(holes('RUNNER')).toBe(0);
    await userEvent.click(screen.getByTestId('rule-runners.ball-BALL_45'));
    expect(holes('RUNNER')).toBeGreaterThan(5);
  });

  it('doar citire: totul se vede, nimic nu se schimba', () => {
    show({ disabled: true, stored: { hinges: { endMm: 120 } } });
    expect(screen.getByTestId('rule-hinges.endMm')).toBeDisabled();
    expect(screen.getByTestId('rule-hinges.endMm')).toHaveValue('120');
    // toate alegerile regulilor; corpul de proba din „Vezi pe un corp de 600” se poate schimba oricand
    const radios = screen.getAllByRole('radio', { hidden: true }).filter((r) => !r.dataset.testid?.startsWith('production-example-'));
    expect(radios.length).toBeGreaterThan(30);
    for (const r of radios) expect(r).toBeDisabled();
    for (const s of screen.getAllByRole('switch', { hidden: true })) expect(s).toBeDisabled();
    expect(screen.queryByTestId('rule-reset-hinges.endMm')).toBeNull();
    expect(screen.queryByTestId('production-reset-all')).toBeNull();
  });
});
