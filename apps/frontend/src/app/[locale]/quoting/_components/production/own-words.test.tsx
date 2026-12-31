import { production } from '@marketplace/pricing';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { CabinetViewerProps } from '@/components/production3d/cabinet-viewer';
import { ownIndex, OWN_CABINETS, SAID_SMALL } from '@/lib/quoting/own-production-fixture';
import { sampleProduction } from '@/lib/quoting/production-fixture';
import { deliveryRooms } from '@/lib/quoting/production-lists';
import { productionIndex, type ProductionIndex } from '@/lib/quoting/production-model';
import en from '../../../../../messages/en.json';
import ro from '../../../../../messages/ro.json';
import { PartDrawing, useProductionText } from './bits';
import { CabinetsTab } from './cabinets-tab';
import { ChecksTab } from './checks-tab';
import { HardwareList } from './hardware-list';
import { PartDetail } from './part-detail';

/* docs/23 §11 — la firma cu regulile ei ecranul spune aceleasi cuvinte ca fisa tiparita: eurosurub 7 × 50, diblul cupei, grosimea
   adevarata a cantului, glisierele ascunse. Fara ele cuvintele raman cele dinainte. */
const three = vi.hoisted(() => ({ cabinet: null as unknown }));
vi.mock('@/components/production3d/cabinet-viewer', () => ({ CabinetViewer: (props: CabinetViewerProps) => { three.cabinet = props; return null; } }));
vi.mock('@/components/production3d/room-viewer', () => ({ RoomViewer: () => null }));
vi.mock('@/components/production3d/ar-button', () => ({ ArButton: () => null }));
afterEach(cleanup);

const HINGES = { hinges: { screwPattern: 'P45_95', screwDiameterMm: 8, screwDepthMm: 13 } };
const own = (answers: object = {}, cabinets: Record<string, unknown>[] = OWN_CABINETS) => ownIndex(answers as never, {}, cabinets);
const show = (node: ReactNode, locale: 'ro' | 'en' = 'ro') => render(<NextIntlClientProvider locale={locale} messages={locale === 'ro' ? ro : en} timeZone="Europe/Bucharest">{node}</NextIntlClientProvider>);
const find = (index: ProductionIndex, kind: production.BoardKind) => index.dto.model.parts.find((p) => p.kind === kind && p.ops.length > 0)!;
const table = (index: ProductionIndex, kind: production.BoardKind, locale: 'ro' | 'en' = 'ro') => {
  show(<PartDetail index={index} part={find(index, kind)} side={1} onSide={() => {}} highlight={null} onHighlight={() => {}} large />, locale);
  const text = screen.getByTestId('hole-table').textContent!;
  cleanup();
  return text;
};
function Words({ index }: { index: ProductionIndex }) {
  const x = useProductionText(), door = index.dto.model.parts.find((p) => p.kind === 'DOOR')!;
  return <p data-testid="words">{x.edges(door.edges, index.dto.construction)} | {x.issue({ code: 'CONFIRMAT_BLOCKED', severity: 'INFO', message: '', params: { a: 'Fund', b: 'Laterală' } }, index)}</p>;
}
const words = (index: ProductionIndex, locale: 'ro' | 'en' = 'ro') => { show(<Words index={index} />, locale); const text = screen.getByTestId('words').textContent!; cleanup(); return text; };

describe('ecranul la firma cu regulile ei', () => {
  it('gaurile: eurosurub 7 × 50 si diblul cupei, in ambele limbi', () => {
    const index = own(HINGES);
    expect(table(index, 'BOTTOM')).toContain('euroșurub 7 × 50, față');
    expect(table(index, 'BOTTOM', 'en')).toContain('7 × 50 confirmat screw, face');
    expect([table(index, 'DOOR').includes('diblul cupei'), table(index, 'DOOR', 'en').includes('hinge cup dowel')]).toEqual([true, true]);
    for (const kind of ['BOTTOM', 'SIDE', 'DOOR'] as const) expect(table(index, kind)).not.toMatch(/confirmat|șurub balama/i);
  });
  it('gaurile de pe fata dinspre masa se spun', () => {
    /* fundul cu locasurile picioarelor: ele sunt pe fata de jos */
    const index = own({ legs: { holes: 'AXILO_PRESS' } }), below = index.dto.model.parts.find((p) => index.programsOf(p.id).some((x) => x.drills.some((d) => d.below)));
    expect(below).toBeDefined();
    show(<PartDetail index={index} part={below!} side={1} onSide={() => {}} highlight={null} onHighlight={() => {}} large />);
    expect(screen.getByTestId('hole-table')).toHaveTextContent('dinspre masă');
  });
  it('desenul unei piese fara gauri sta ca pe eticheta ei', () => {
    const index = own(), bare = index.dto.model.parts.filter((p) => !p.ops.length);
    expect(bare.length).toBeGreaterThan(0);
    for (const part of bare) {
      show(<PartDrawing index={index} part={part} program={null} />);
      const words = [...screen.getByTestId('part-drawing').querySelectorAll('[data-word]')].map((g) => [g.getAttribute('data-word'), g.querySelector('text')!.textContent]);
      expect(Object.fromEntries(words), part.id).toEqual(production.edgePicture(part, index.dto.rules.files).words);
      cleanup();
    }
  });
  it('acelasi cod, alt motiv: fraza spune ce e de facut in cazul acela', () => {
    const Say = ({ params }: { params: Record<string, string | number> }) => {
      const x = useProductionText();
      return <p data-testid="why">{x.issue({ code: 'RUNNER_CODE_MISSING', severity: 'WARN', message: '…', params }, own())}</p>;
    };
    const say = (params: Record<string, string | number>, locale: 'ro' | 'en' = 'ro') => { show(<Say params={params} />, locale); const text = screen.getByTestId('why').textContent!; cleanup(); return text; };
    expect(say({ reason: 'HEAVY', length: 500, width: 1200 })).toMatch(/^Glisiera de 500 mm la un corp lat de 1\.?200 mm nu are cod\./);
    expect(say({ reason: 'UNDER_OVEN', length: 500, width: 600 })).toContain('cere altă glisieră decât cea obișnuită');
    expect(say({ reason: 'UNDER_OVEN_NO_BOX', length: 500, width: 600, room: 48, least: 82 }, 'en')).toContain('has only 48 mm for the box');
    // un motiv nou, fara fraza lui: textul general al codului
    expect(say({ reason: 'ALTUL' })).toBe(ro.Quoting.production.issues.RUNNER_CODE_MISSING);
  });
  it('gaurile din avertizari au numele lor in ambele limbi', () => {
    const Say = ({ code, params }: { code: string; params: Record<string, string | number> }) => <p data-testid="hole">{useProductionText().issue({ code, severity: 'ERROR', message: '…', params } as never, own())}</p>;
    const say = (code: string, params: Record<string, string | number>, locale: 'ro' | 'en') => { show(<Say code={code} params={params} />, locale); const text = screen.getByTestId('hole').textContent!; cleanup(); return text; };
    const touch = { board: 'Laterală stânga', a: 'balama', b: 'canal bolț' }, cut = { t: 16, hole: 'suport poliță', made: 13, asked: 15 };
    expect([say('HOLES_COLLIDE', touch, 'ro'), say('HOLE_DEPTH_CUT', cut, 'ro')]).toEqual([expect.stringContaining('(balama și canal bolț)'), expect.stringContaining('cerută pentru suport poliță')]);
    expect([say('HOLES_COLLIDE', touch, 'en'), say('HOLE_DEPTH_CUT', cut, 'en')]).toEqual([expect.stringContaining('(hinge cup and bolt hole)'), expect.stringContaining('asked for shelf pin does not fit')]);
    /* fiecare nume pe care il scrie motorul se regaseste */
    for (const name of ['excentric', 'confirmat', 'diblu', 'glisieră', 'carcasă prindere', 'locaș Rafix']) expect(production.holeOfName(name), name).toBeDefined();
  });
  it('cantul are grosimea firmei, iar avertizarea numeste eurosurubul', () => {
    expect(words(own())).toMatch(/^L1 2 mm, L2 2 mm, W1 2 mm, W2 2 mm \| Euroșurubul dintre „Fund” și „Laterală”/);
    expect(words(own({ construction: { bands: { thickMm: 1.3 } } }))).toContain('L1 1,3 mm');
    expect(words(own(), 'en')).toMatch(/\| The confirmat screw between “/);
  });
  it('feroneria: ce se monteaza, cu codul lungimii; la sablon, sablonul ei', () => {
    const rows = (index: ProductionIndex) => production.orderList(index.dto.model, index.dto.plan, index.dto.rules, index.dto.construction).hardware;
    const text = (index: ProductionIndex, locale: 'ro' | 'en' = 'ro') => { show(<HardwareList rows={rows(index)} own={!!index.dto.construction} testId="hw" />, locale); const said = screen.getByTestId('hw').textContent!; cleanup(); return said; };
    const chosen = own({ runners: { ball: 'MATRIX_UM_A30' } });
    expect(text(chosen)).toMatch(/Euroșurub 7 × 50.*Glisiere ascunse500 mm, cod 433\.03\.755/);
    expect(text(chosen, 'en')).toMatch(/7 × 50 confirmat screw.*Hidden runners500 mm, code 433\.03\.755/);
    expect(text(own())).toContain('găurile glisierei: după șablonul ei');
    expect(text(chosen)).not.toContain('Confirmat');
  });
  it('ce nu are cod sau articol se spune la randul lui, iar articolul care nu se potriveste cu cutia taiata, la fel', () => {
    const row = (over: object) => ({ kind: 'RUNNER' as const, variant: null, size: 500, drilled: true, fromSet: false, unit: 'PAIR' as const, count: 3, cabinets: [], ...over });
    const said = (over: object, locale: 'ro' | 'en' = 'ro') => { show(<HardwareList rows={[row(over)]} own testId="hw" />, locale); const text = screen.getByTestId('hw').textContent!; cleanup(); return text; };
    expect(said({ hidden: true, missing: 'HEAVY' })).toContain('Glisiere ascunse500 mm, cod lipsă: cere furnizorului glisieră pentru sarcină mare');
    expect(said({ missing: 'UNDER_OVEN' }, 'en')).toContain('code missing: ask the supplier for a runner for the drawer under the oven');
    expect(said({ side: true, priced: 'Matrix UM A30', mismatch: 'HIDDEN' })).toContain('Glisiere cu bile500 mm, în preț: Matrix UM A30, nu se potrivesc: cutia e tăiată pentru glisiere cu bile, iar în preț sunt glisiere ascunse');
    expect(said({ hidden: true, priced: 'Ball 45', mismatch: 'SIDE' }, 'en')).toContain('they do not fit: the box is cut for hidden runners, but the price has ball-bearing runners');
    expect([said({ kind: 'RAFIX', notPriced: 'CATALOG' }), said({ kind: 'RAFIX', notPriced: 'CATALOG' }, 'en')].map((x) => /fără articol în catalog|no article in the catalogue/.test(x))).toEqual([true, true]);
    expect([said({ kind: 'CAM', notPriced: 'PRICE' }), said({ kind: 'CAM', notPriced: 'PRICE' }, 'en')].map((x) => [/nu e în preț|not in the price/.test(x), /articol|article/.test(x)])).toEqual([[true, false], [true, false]]);
    show(<HardwareList rows={[]} fittings={[{ kind: 'FRONT_BUSHING', count: 6, cabinets: [] }]} own testId="hw" />);
    expect(screen.getByTestId('hw')).toHaveTextContent('Bucșă pentru front de sertar, Ø20 × 11,5 mmcod lipsă: cere-l furnizorului6 bucăți');
  });
  it('limita masinii pusa de noi: o stire cu titlul „Verifică mașina ta” si drumul la intrebare; dupa raspuns, avertizare', () => {
    const props = { onShow: () => {}, onDraft: () => {}, onRules: () => {}, onHinges: () => {}, onProject: () => {}, canEditRules: true, readOnly: false, solved: null, size: 'L' as const };
    const rail = (index: ReturnType<typeof own>) => { show(<ChecksTab {...props} index={index} />); return screen.getAllByTestId('check-row').find((r) => r.dataset.code === 'PART_DRILL_SMALL')!; };
    const guess = rail(own());
    expect([guess.dataset.severity, guess.textContent!.includes(ro.Quoting.production.checks.yourMachine), guess.textContent!.includes('Limita mașinii de găurit, 150 × 60 mm, e pusă de noi. Primești fișierul')]).toEqual(['INFO', true, true]);
    expect(guess.querySelector('[data-testid="check-fix"]')!.getAttribute('href')).toContain('/quoting/rules/how-we-work?q=machine.minPartMm');
    cleanup();
    const said = rail(own({ machine: SAID_SMALL }));
    expect([said.dataset.severity, said.textContent!.includes(ro.Quoting.production.issueTitles.PART_DRILL_SMALL), said.textContent!.includes('găurește-o de mână')]).toEqual(['WARN', true, true]);
    cleanup();
  });
  it('corpul cu aparat e provizoriu: in lista de corpuri, in titlul lui si la verificari, cu cota nisei', () => {
    const drawers = OWN_CABINETS[2] as { optiuni: object }, oven = { ...drawers, tip: 'buc_corp_cuptor', sertare: 1, optiuni: { ...drawers.optiuni, nisa: 590 } };
    const index = own({}, [OWN_CABINETS[0]!, oven]), [plain, waiting] = index.dto.model.cabinets, props = { index, onShow: () => {}, onDraft: () => {}, onRules: () => {}, onHinges: () => {}, onProject: () => {} };
    expect([index.provisional.map((i) => i.cabinetNo), index.stateOf(waiting!.id)]).toEqual([['C2'], 'WARN']);
    expect(index.totals.warnings).toBe(index.dto.model.issues.filter((i) => i.severity === 'WARN').length + index.tooBig.length + 1);
    for (const [locale, word, said] of [['ro', 'provizoriu', 'Nișa are 564 × 590 mm: verific-o pe fișa aparatului înainte de tăiere.'], ['en', 'provisional', 'The niche is 564 × 590 mm: check it on the appliance data sheet before cutting.']] as const) {
      show(
        <QueryClientProvider client={new QueryClient()}>
          <CabinetsTab index={index} stale={false} visuals={{}} cabinet={waiting!} part={null} side={1} onSide={() => {}} onCabinet={() => {}} onPart={() => {}} highlight={null} onHighlight={() => {}} onOpenDrilling={() => {}} choices={null}
            size="L" room={{ projectId: 'p1', draft: { camere: [], corpuri: [] } as never, cabinets: [] }} detail onDetail={() => {}} />
        </QueryClientProvider>,
        locale,
      );
      expect(screen.getAllByTestId('production-cabinet').map((row) => row.textContent!.includes(word))).toEqual([false, true]);
      expect(document.querySelector('.adm-pr-cb-size')).toHaveTextContent(new RegExp(` · ${word}$`));
      cleanup();
      show(<ChecksTab {...props} size="L" canEditRules readOnly={false} solved={null} />, locale);
      const row = screen.getAllByTestId('check-row').find((r) => r.dataset.code === 'NICHE_UNCHECKED')!;
      expect([row.closest('[data-group]')!.getAttribute('data-group'), row.textContent!.includes(said), row.querySelector('[data-testid="check-show"]')!.textContent]).toEqual(['cut', true, 'C2']);
      cleanup();
    }
    expect([plain!.niche, own().provisional]).toEqual([undefined, []]);
  });
  it('3D-ul primeste regulile de constructie: din ele vin cotele montajului', () => {
    const index = own(), cabinet = index.dto.model.cabinets[0]!;
    show(
      <QueryClientProvider client={new QueryClient()}>
        <CabinetsTab index={index} stale={false} visuals={{}} cabinet={cabinet} part={null} side={1} onSide={() => {}} onCabinet={() => {}} onPart={() => {}} highlight={null} onHighlight={() => {}} onOpenDrilling={() => {}} choices={null}
          size="L" room={{ projectId: 'p1', draft: { camere: [], corpuri: [] } as never, cabinets: [] }} detail onDetail={() => {}} />
      </QueryClientProvider>,
    );
    expect((three.cabinet as CabinetViewerProps).construction).toBe(index.dto.construction);
  });
  it('prinderea de perete: de la inaltimea firmei, iar in camera copilului orice corp', () => {
    const tall = (index: ProductionIndex, roomName?: string) => { if (roomName) for (const c of index.dto.model.cabinets) c.roomName = roomName; return deliveryRooms(index).flatMap((r) => r.tall.map((c) => c.no)); };
    expect(tall(own())).toEqual([]);
    expect(tall(own(), 'Camera copilului')).toEqual(['C1', 'C2', 'C3']);
    expect(tall(own({ hand: { wallFixFromMm: 800 } }))).toEqual(['C1', 'C2', 'C3']);
    expect(tall(own({ hand: { wallFixFromMm: null } }))).toEqual([]);
  });
  it('fara regulile firmei cuvintele raman cele dinainte', () => {
    const index = productionIndex(sampleProduction()), door = index.dto.model.parts.find((p) => p.kind === 'DOOR');
    expect(index.dto.construction).toBeUndefined();
    if (door) expect(words(index)).toContain('Confirmatul dintre „Fund” și „Laterală”');
    show(<HardwareList rows={[{ kind: 'CONFIRMAT', variant: null, size: null, drilled: true, fromSet: false, unit: 'PIECE', count: 4, cabinets: [] }]} testId="hw" />);
    expect(screen.getByTestId('hw')).toHaveTextContent('Confirmat');
  });
});
