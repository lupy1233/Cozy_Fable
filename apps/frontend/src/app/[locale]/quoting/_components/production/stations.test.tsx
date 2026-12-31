import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NextIntlClientProvider } from 'next-intl';
import type { ComponentType, ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { production } from '@marketplace/pricing';
import { OWN_CABINETS, ownProduction } from '@/lib/quoting/own-production-fixture';
import { MONEY, sampleProduction } from '@/lib/quoting/production-fixture';
import { productionIndex } from '@/lib/quoting/production-model';
import en from '../../../../../messages/en.json';
import ro from '../../../../../messages/ro.json';

// docs/23: statiile deschise din „Flux” care nu au PDF de la server (materiale, cant, livrare) si hartia lor din browser
vi.mock('@/i18n/routing', () => ({ Link: ({ children, href }: { children: ReactNode; href: string }) => <a href={href}>{children}</a> }));
const calls: { path: string; body: unknown }[] = [];
vi.mock('@/lib/api', async (orig) => ({
  ...(await orig<typeof import('@/lib/api')>()),
  api: vi.fn(async (path: string, init?: RequestInit) => {
    if (init?.method === 'POST') calls.push({ path, body: JSON.parse(String(init.body)) });
    return init?.method === 'POST' ? { id: 'd1', kind: 'supplier_needs_csv', url: 'https://storage.example.test/x' } : { items: [], used: 0, limit: 50 };
  }),
}));
const copied = vi.hoisted(() => ({ text: '' }));
vi.mock('@/lib/clipboard', () => ({ copyText: async (text: string) => { copied.text = text; return true; } }));
const toasts = vi.hoisted(() => ({ list: [] as string[] }));
vi.mock('@/components/ui/toaster', () => {
  const add = (m: string) => toasts.list.push(m);
  return { toast: { error: add, success: add, info: add, warning: add } };
});

import { StationDeliver } from './station-deliver';
import { StationEdge } from './station-edge';
import { StationOrder } from './station-order';
import type { StationProps } from './station-props';

const T = ro.Quoting.production;
/** o usa de sticla (se cere gata), o piesa cu alta cota si feronerie, ca sa aiba ce arata toate grupurile */
function answer(over: Partial<production.ProductionDto> = {}): production.ProductionDto {
  const dto = sampleProduction(over);
  const like = dto.model.parts.find((p) => p.id === 'C1-02')!;
  const at = { position: { x: 0, y: 0, z: 0 }, dir: '+x' } as unknown as { position: never; dir: never };
  dto.model.materials.push({ ...dto.model.materials[0], id: 'm-sticla', name: 'Sticlă de probă 4', kind: 'sticla', thickness: 4, sheet: null } as never);
  dto.model.parts.push(
    { ...like, id: 'C1-05', name: 'Spate sertar (tandembox)', kind: 'BOX_BACK', position: undefined, length: 522, width: 94, cutLength: 522, cutWidth: 94, quantity: 2, perCabinet: 2, edges: { L1: '', L2: '0.4', W1: '', W2: '' }, ops: [] } as never,
    { ...like, id: 'C1-06', name: 'Ușă sticlă', kind: 'DOOR', position: undefined, materialId: 'm-sticla', materialName: 'Sticlă de probă 4', thickness: 4, length: 700, width: 296, cutLength: 700, cutWidth: 296, edges: { L1: '', L2: '', W1: '', W2: '' }, ops: [] } as never,
  );
  dto.model.cabinets[0].partIds.push('C1-05', 'C1-06');
  dto.model.cabinets[0].hardware = [
    ...Array.from({ length: 4 }, () => ({ kind: 'LEG' as const, size: 120, drilled: false, ...at })),
    { kind: 'HINGE' as const, variant: 'FULL', drilled: true, ...at },
  ];
  return dto;
}
/** fara erori si fara avertizari: nimic de hotarat inainte */
function clean(over: Partial<production.ProductionDto> = {}) {
  const dto = answer(over);
  dto.model.issues = dto.model.issues.filter((i) => i.severity === 'INFO');
  for (const m of dto.plan.materials) m.unplaced = [];
  return dto;
}

const opened: [string, string | undefined][] = [];
const tabs: string[] = [];
function show(Station: ComponentType<StationProps>, dto = answer(), props: Partial<StationProps> = {}, locale: 'ro' | 'en' = 'ro') {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <NextIntlClientProvider locale={locale} messages={locale === 'ro' ? ro : en} timeZone="Europe/Bucharest">
        <Station index={productionIndex(dto)} onOpenPart={(c, p) => opened.push([c, p])} onBack={() => tabs.push('back')} onOpenTab={(tab) => tabs.push(tab)} {...props} />
      </NextIntlClientProvider>
    </QueryClientProvider>,
  );
}
/** ce ajunge pe hartie: spatiile care nu se rup sunt tot spatii */
const paper = (id: string) => screen.getByTestId(id).textContent!.replace(/\u00a0/g, ' ');

beforeEach(() => {
  calls.length = 0;
  opened.length = 0;
  tabs.length = 0;
  toasts.list.length = 0;
  copied.text = '';
  vi.spyOn(window, 'open').mockReturnValue(null);
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
});

describe('Cumpără materiale', () => {
  it('placile planului, cu rezerva aleasa de om; rezerva porneste de la 0 si nu coboara sub el', async () => {
    show(StationOrder);
    const [white, oak] = screen.getAllByTestId('order-material');
    expect(within(white).getByTestId('order-total').textContent).toBe('3 plăci');
    expect(white).toHaveTextContent('Ultima placă: folosită 21 %. Caută întâi un rest.');
    // piesa care nu incape in plan e numita, si pe hartia cu care se merge la cumparat
    expect(white).toHaveTextContent('Nu încap pe placă, deci nu sunt numărate aici: C3-01');
    expect(oak).not.toHaveTextContent('nu sunt numărate');
    expect(paper('order-paper')).toMatch(/PAL alb de probă 18.*Ultima placă: folosită 21 %\. Nu încap pe placă, deci nu sunt numărate aici: C3-01/);
    expect(within(white).getByTestId('order-less')).toBeDisabled();
    await userEvent.click(within(white).getByTestId('order-more'));
    await userEvent.click(within(white).getByTestId('order-more'));
    expect(within(white).getByTestId('order-total').textContent).toMatch(/^5 plăci3 .*2/);
    expect(within(oak).getByTestId('order-total').textContent).toBe('1 placă');
    expect(paper('order-paper')).toContain('5 plăci');
    await userEvent.click(within(white).getByTestId('order-less'));
    expect(within(white).getByTestId('order-total').textContent).toMatch(/^4 plăci/);
  });

  it('cantul: metri fara pierderi, intai cel de 2 mm; adaosul il alege omul si ajunge si pe hartie', async () => {
    show(StationOrder);
    const rows = () => within(screen.getByTestId('order-bands')).getAllByRole('listitem').map((li) => li.textContent!);
    expect(rows()[0]).toMatch(/^Cant de 2 mm.*PAL stejar de probă 18.*4 muchii.*2,6 m$/);
    expect(rows()[1]).toMatch(/^Cant de 0,4 mm.*PAL alb de probă 18/);
    expect(within(screen.getByTestId('order-allowance')).getByRole('radio', { name: /^0\s%$/ })).toBeChecked();
    await userEvent.click(within(screen.getByTestId('order-allowance')).getByRole('radio', { name: /^10\s%$/ }));
    expect(rows()[0]).toMatch(/2,6 m.*2,9 m$/);
    expect(paper('order-paper')).toContain('2,9 m');
  });

  it('piesele gata facute, feroneria din modelul 3D (nu lista de cumparaturi) si ambele numere de placi, pe intelesul omului', () => {
    show(StationOrder);
    expect(screen.getByTestId('order-ready')).toHaveTextContent(/Sticlă de probă 4.*C1-06.*700 × 296/);
    expect(screen.getByTestId('order-hardware')).toHaveTextContent(/Picior.*4 bucăți/);
    expect(screen.getByText(T.order.notShopping, { selector: 'p' })).toBeInTheDocument();
    expect(screen.getByTestId('order-two')).toHaveTextContent('Aici plăcile sunt numărate din planul de debitare, plus rezerva scrisă la fiecare. Necesarul pe furnizor le numără ca în ofertă, fără rezerva de aici, deci numerele pot fi diferite.');
  });

  it('firma cu regulile ei: ce nu are cod se cere separat, pe ecran, pe hartie si in textul copiat', async () => {
    const chest = { ...OWN_CABINETS[2], latime: 900 };
    show(StationOrder, ownProduction({ runners: { ball: 'MATRIX_UM_A30' } }, {}, [chest]));
    const told = ['cod lipsă: cere furnizorului glisieră pentru sarcină mare', 'Bucșă pentru front de sertar, Ø20 × 11,5 mm', T.order.notShoppingOwn, T.order.askApart];
    const card = screen.getByRole('heading', { name: T.order.hardware }).closest('section')!;
    await userEvent.click(screen.getByTestId('order-copy'));
    for (const text of told) expect([text, card.textContent!.includes(text), paper('order-paper').includes(text), copied.text.includes(text)]).toEqual([text, true, true, true]);
    expect(copied.text).toMatch(/- Bucșă pentru front de sertar, Ø20 × 11,5 mm, cod lipsă: cere-l furnizorului: 6 bucăți/);
    // plinta din placa nu e la furnizor, deci fraza veche nu mai are voie sa apara
    expect([card.textContent!, paper('order-paper'), copied.text].some((x) => x.includes(T.order.notShopping))).toBe(false);
    // un cod bun nu cere nimic in plus
    expect(within(card).queryByText(/433\.03/)).toBeNull();
  });

  it('adaosul de cant urmeaza regulile sursei aratate; cel ales de om ramane', async () => {
    const chest = { ...OWN_CABINETS[2], latime: 900 }, of = (extraBandPct: number) => productionIndex(ownProduction({ lists: { extraBandPct } }, {}, [chest]));
    const qc = new QueryClient();
    const page = (index: ReturnType<typeof of>) => (
      <QueryClientProvider client={qc}>
        <NextIntlClientProvider locale="ro" messages={ro} timeZone="Europe/Bucharest">
          <StationOrder index={index} onOpenPart={() => {}} onBack={() => {}} onOpenTab={() => {}} projectId="p1" source="draft" />
        </NextIntlClientProvider>
      </QueryClientProvider>
    );
    const { rerender } = render(page(of(20)));
    const picked = () => within(screen.getByTestId('order-allowance')).getAllByRole('radio').filter((r) => (r as HTMLInputElement).checked || r.getAttribute('aria-checked') === 'true').map((r) => r.textContent || (r as HTMLInputElement).getAttribute('aria-label'));
    const chosen = () => picked().join().replace(/\s/g, '');
    expect(chosen()).toContain('20%');
    rerender(page(of(10)));
    expect(chosen()).toContain('10%');
    await userEvent.click(within(screen.getByTestId('order-allowance')).getByRole('radio', { name: /^15\s%$/ }));
    rerender(page(of(20)));
    expect(chosen()).toContain('15%');
  });

  it('placile nu acopera piesele taiate altfel: numarul lor si drumul spre fiecare', async () => {
    const dto = answer();
    dto.model.issues.push({ code: 'BOX_SYSTEM_BOARDS', severity: 'WARN', cabinetId: 'cab-C1', cabinetNo: 'C1', message: '…' });
    show(StationOrder, dto);
    const note = screen.getByTestId('order-not-counted');
    const told = '2 piese se taie altfel decât în plan, deci plăcile de mai sus pot să nu ajungă.';
    expect(note).toHaveTextContent(told);
    // si pe hartie, si in textul copiat: cine cumpara nu are pagina in fata
    expect(paper('order-paper')).toContain(told);
    await userEvent.click(screen.getByTestId('order-copy'));
    await waitFor(() => expect(copied.text).toContain(told));
    await userEvent.click(within(note).getByRole('button', { name: /C1-05 × 2/ }));
    expect(opened).toEqual([['cab-C1', 'C1-05']]);
  });

  it('necesarul pe furnizor: documentul de azi, din versiunea aratata; din ciorna se cere intai inghetarea', async () => {
    const { unmount } = show(StationOrder, clean({ versionNo: 4 }), { projectId: 'p1', source: 4 });
    const button = screen.getByTestId('order-supplier-download');
    // versiune fara hotarari: e butonul principal al paginii, singurul
    expect(document.querySelectorAll('.adm-primary')).toHaveLength(1);
    expect(button).toHaveClass('adm-primary');
    await userEvent.click(button);
    await waitFor(() => expect(calls).toEqual([{ path: '/quoting/projects/p1/versions/4/documents', body: { kind: 'supplier_needs_csv' } }]));
    await waitFor(() => expect(toasts.list).toEqual([T.order.supplierMade]));
    unmount();
    show(StationOrder, clean(), { projectId: 'p1', source: 'draft' });
    expect(screen.queryByTestId('order-supplier-download')).toBeNull();
    expect(screen.getByTestId('order-supplier')).toHaveTextContent(T.order.supplierFrozen);
    expect(screen.getByTestId('station-draft')).toHaveTextContent('Lucrezi din ciornă. Îngheață versiunea înainte să tai.');
  });

  it('copiaza ca text: numarul, codul si listele; fara titlul proiectului si fara furnizori', async () => {
    const dto = answer();
    for (const m of dto.model.materials) Object.assign(m, { supplier: 'Furnizor X' });
    show(StationOrder, dto);
    await userEvent.click(within(screen.getAllByTestId('order-material')[0]).getByTestId('order-more'));
    await userEvent.click(screen.getByTestId('order-copy'));
    await waitFor(() => expect(toasts.list).toEqual([T.order.copied]));
    expect(copied.text).toContain('OF-0007');
    expect(copied.text).toContain('AB12CD34');
    expect(copied.text).toContain('CIORNĂ, NU PENTRU PRODUCȚIE');
    expect(copied.text).toMatch(/- PAL alb de probă 18, 2800 × 2070 mm: 4 plăci \([^)]*, 1 de rezervă\)\. Nu încap pe placă, deci nu sunt numărate aici: C3-01\n- PAL stejar de probă 18, 2800 × 2070 mm: 1 placă\n/);
    expect(copied.text).toMatch(/CANT \(METRI FĂRĂ PIERDERI\)\n- 2 mm, pentru PAL stejar de probă 18: 2,6 m/);
    expect(copied.text).not.toMatch(/Furnizor X|Proiect de probă|lei/);
  });
});

describe('Cantuiește', () => {
  it('intai cantul de 2 mm; piesele la fel sunt un rand, cu laturile in cuvinte si lungimea lor', async () => {
    show(StationEdge);
    const jobs = within(screen.getByTestId('edge-jobs')).getAllByRole('radio');
    expect(jobs.map((j) => j.textContent!.slice(0, 14))).toEqual(['Cant de 2 mmpe', 'Cant de 0,4 mm']);
    expect(jobs[0]).toBeChecked();
    const door = screen.getByTestId('edge-row');
    expect(door).toHaveTextContent('716 × 596');
    expect(door).toHaveTextContent('de la tăiere 712 × 592');
    expect(door).toHaveTextContent('de jur împrejur');
    await userEvent.click(jobs[1]);
    const rows = screen.getAllByTestId('edge-row');
    // cele patru laterale la fel, din doua corpuri, sunt un singur rand
    expect(rows[0]).toHaveTextContent(/Laterală.*C1-01.*C1-02.*C2-01.*C2-02.*720 × 560.*720.*4 bucăți/);
    expect(within(rows[0]).getByRole('button', { name: /C2-02/ })).toHaveAttribute('data-mark', 'ERROR');
    expect(rows[0]).toHaveTextContent(T.part.stop);
    // sagetile muta alegerea, ca la orice grup de butoane radio
    jobs[1].focus();
    await userEvent.keyboard('{ArrowUp}');
    expect(screen.getAllByTestId('edge-row')).toHaveLength(1);
  });

  it('piesa care nu se taie inca nu arata nici aici cota de taiere, pe ecran si pe hartie', () => {
    const dto = answer(), door = dto.model.parts.find((p) => p.kind === 'DOOR')!;
    dto.model.issues.push({ code: 'SLIDING_DOOR_HEIGHT', severity: 'ERROR', cabinetId: door.cabinetId, cabinetNo: door.cabinetNo, partId: door.id, message: '' });
    show(StationEdge, dto);
    const row = screen.getByTestId('edge-row');
    expect(row).toHaveTextContent(T.part.stop);
    expect(row).toHaveTextContent('716 × 596');
    expect(document.body).not.toHaveTextContent('712 × 592');
  });

  it('desenul e cel de pe eticheta: la o piesa mai lata decat lunga, cantul din fata sta pe latura scurta (F7)', () => {
    const dto = answer();
    // fund de corp ingust: 322 pe fibra, 560 adancime, cant pe latura din fata, de 322
    Object.assign(dto.model.parts.find((p) => p.id === 'C1-03')!, { name: 'Fund (jos)', kind: 'BOTTOM', length: 322, width: 560, cutLength: 322, cutWidth: 560 });
    dto.model.parts = dto.model.parts.filter((p) => p.id === 'C1-03');
    show(StationEdge, dto);
    const row = screen.getByTestId('edge-row');
    expect(row).toHaveTextContent(/322 × 560/);
    const svg = within(row).getByRole('img');
    const rect = svg.querySelector('rect')!;
    const [w, h] = [Number(rect.getAttribute('width')), Number(rect.getAttribute('height'))];
    const band = [...svg.querySelectorAll('line')];
    expect(band).toHaveLength(1);
    const long = (l: Element) => Math.hypot(Number(l.getAttribute('x2')) - Number(l.getAttribute('x1')), Number(l.getAttribute('y2')) - Number(l.getAttribute('y1')));
    // linia cantului e cat latura scurta a desenului (plus un pixel la fiecare capat), nu cat cea lunga
    expect(Math.abs(long(band[0]) - Math.min(w, h) - 2)).toBeLessThan(0.01);
    expect(Math.min(w, h)).toBeLessThan(Math.max(w, h));
    expect(svg.getAttribute('aria-label')).toMatch(/^322/);
  });

  it('cantul subtire: la masina care nu frezeaza muchia piesa iese mai mare, iar pagina o spune; cu frezare are cota finita', async () => {
    const told = async (construction: object) => {
      show(StationEdge, ownProduction({ construction }, {}, [OWN_CABINETS[0]]));
      await userEvent.click(within(screen.getByTestId('edge-jobs')).getAllByRole('radio').at(-1)!);
      const text = screen.getByTestId('edge-facts').textContent!;
      cleanup();
      return text;
    };
    const larger = 'nu e scăzut la tăiere', exact = 'piesa are cota finită';
    expect(await told({ bands: { thinMm: 0.4, premillMm: 0 } })).toContain(larger);
    for (const bands of [{ thinMm: 1, premillMm: 0 }, { thinMm: 1, premillMm: 1 }, { thinMm: 0.4, premillMm: 1 }]) {
      const text = await told({ bands });
      expect([bands, text.includes(exact), text.includes(larger)]).toEqual([bands, true, false]);
    }
  });

  it('hartia are toate felurile de cant, fiecare pe foaia lui; fara cant nu e nimic de tiparit', () => {
    const { unmount } = show(StationEdge);
    const sheets = screen.getByTestId('edge-paper').querySelectorAll('table.adm-pr-pp-sheet');
    expect(sheets).toHaveLength(2);
    for (const s of sheets) expect(s.querySelector('thead')).toHaveTextContent('CIORNĂ, NU PENTRU PRODUCȚIE');
    expect(sheets[0]).toHaveTextContent('Cant de 2 mm');
    expect(sheets[1]).toHaveTextContent('Cant de 0,4 mm');
    unmount();
    const dto = answer();
    for (const p of dto.model.parts) p.edges = { L1: '', L2: '', W1: '', W2: '' };
    show(StationEdge, dto);
    expect(screen.getByText(T.edge.none)).toBeInTheDocument();
    expect(screen.queryByTestId('station-print')).toBeNull();
  });
});

describe('Livrează și Adună corpul', () => {
  it('corpurile pe camere, ce se prinde pe loc si feroneria dupa sablon', () => {
    show(StationDeliver);
    const rooms = screen.getAllByTestId('deliver-room');
    expect(rooms.map((r) => within(r).getByRole('heading', { level: 3 }).textContent)).toEqual(['Bucătărie', 'Hol']);
    expect(within(rooms[1]).getByTestId('deliver-site')).toHaveTextContent(`${T.deliver.wall}C2${T.deliver.loose}C3`);
    expect(screen.getByTestId('deliver-hardware')).toHaveTextContent(/Picior/);
  });

  it('fasiile de cornisa ale camerei nu tin de niciun corp: au randul lor, pe ecran si pe hartie, o singura data', async () => {
    const { unmount } = show(StationDeliver);
    expect(screen.queryByTestId('deliver-strips')).toBeNull();
    unmount();
    const dto = answer();
    dto.model.parts.push({ ...dto.model.parts.find((p) => p.id === 'C1-03')!, id: 'CAM-01', cabinetId: '', cabinetNo: 'CAM', name: 'Fâșie cornișă (2 bucăți, se îmbină)', kind: 'CORNICE', length: 1750, width: 100, quantity: 2 });
    show(StationDeliver, dto);
    const strips = screen.getByTestId('deliver-strips');
    expect(within(strips).getByRole('heading', { level: 3 })).toHaveTextContent(T.deliver.loose);
    expect(within(strips).getByRole('listitem')).toHaveTextContent(/CAM-01.*Fâșie cornișă.*1750 × 100.*2 bucăți/);
    const sheets = [...screen.getByTestId('deliver-paper').querySelectorAll('table.adm-pr-pp-sheet')];
    expect(sheets.map((s) => (s.textContent!.match(/CAM-01/g) ?? []).length)).toEqual([0, 1]);
    const row = [...sheets[1].querySelectorAll('tr')].find((r) => r.textContent!.includes('CAM-01'))!;
    expect(row.querySelectorAll('.adm-pr-pp-tick')).toHaveLength(1);
    expect(row.textContent).toMatch(/Fâșie cornișă.*1750 × 100.*2$/);
  });

  it('taburetul e pe lista de livrare, dar nu are ce prinde la fata locului: sta pe podea', () => {
    const dto = answer();
    dto.model.cabinets[2].shape = 'taburet';
    show(StationDeliver, dto);
    const hall = screen.getAllByTestId('deliver-room')[1];
    expect(within(hall).getAllByTestId('deliver-cabinet').map((c) => c.textContent)).toEqual([expect.stringContaining('C2'), expect.stringContaining('C3')]);
    expect(within(hall).getByTestId('deliver-site')).toHaveTextContent(new RegExp(`^${T.deliver.wall}C2$`));
    expect(paper('deliver-paper')).toContain('C3');
    expect(paper('deliver-paper')).not.toContain(T.deliver.short.loose);
  });

  it('coltarele de suspendare puse dupa sablon se spun pe pagina si pe hartie: nu sunt in lista de feronerie', () => {
    const dto = answer();
    dto.model.issues.push({ code: 'HANGER_TEMPLATE', severity: 'INFO', cabinetId: 'cab-C2', cabinetNo: 'C2', message: '…' });
    show(StationDeliver, dto);
    expect(within(screen.getAllByTestId('deliver-room')[1]).getByTestId('deliver-site')).toHaveTextContent(`${T.deliver.wallHangers}C2`);
    expect(paper('deliver-paper')).toContain(T.deliver.short.wallHangers);
  });

  it('un corp deschis arata ce se strange pentru el: placi cu cote, feronerie, sabloane; apoi drumul in 3D', async () => {
    show(StationDeliver);
    await userEvent.click(within(screen.getAllByTestId('deliver-cabinet')[0]).getByRole('button'));
    expect(screen.getByTestId('collect-cabinet')).toHaveValue('cab-C1');
    const parts = within(screen.getByTestId('collect-parts')).getAllByRole('listitem');
    expect(parts.map((p) => within(p).getAllByRole('button')[0].textContent!.slice(0, 5))).toEqual(['C1-01', 'C1-02', 'C1-03', 'C1-04', 'C1-05', 'C1-06']);
    expect(parts[4]).toHaveTextContent(/522 × 94.*2 bucăți/);
    expect(screen.getByTestId('collect-hardware-list')).toHaveTextContent(/Picior/);
    // feroneria modelului nu e toata: se spune si pe ecran, si pe hartie
    expect(screen.getAllByText(T.collect.hardwareNote)).toHaveLength(2);
    await userEvent.click(screen.getByTestId('collect-3d'));
    expect(opened).toEqual([['cab-C1', undefined]]);
    // nimic de bifat pe ecran: bifele sunt doar pe hartie
    expect(screen.queryByRole('checkbox')).toBeNull();
    expect(screen.getByTestId('collect-paper').querySelectorAll('.adm-pr-pp-tick').length).toBeGreaterThan(6);
    expect(screen.getByTestId('collect-paper').querySelectorAll('.adm-pr-pp-picture svg')).toHaveLength(1);
  });

  it('„Tipărește toate” pune cate o foaie pe corp; foaia unui corp ramane una, oricand s-ar anunta sfarsitul tiparirii', async () => {
    const printed: number[] = [];
    vi.spyOn(window, 'print').mockImplementation(() => void printed.push(sheets()));
    show(StationDeliver);
    await userEvent.click(within(screen.getByTestId('deliver-view')).getByRole('radio', { name: T.deliver.collect }));
    const sheets = () => screen.getByTestId('collect-paper').querySelectorAll('table.adm-pr-pp-sheet').length;
    expect(sheets()).toBe(1);
    await userEvent.click(screen.getByRole('button', { name: T.collect.all }));
    // telefonul poate anunta `afterprint` inainte sa deseneze: foile stau pe loc pana la urmatoarea atingere
    act(() => void window.dispatchEvent(new Event('afterprint')));
    expect(sheets()).toBe(3);
    await userEvent.click(screen.getByRole('button', { name: T.collect.one }));
    await userEvent.click(screen.getByRole('button', { name: T.collect.all }));
    expect(printed).toEqual([3, 1, 3]);
    act(() => void window.dispatchEvent(new KeyboardEvent('keydown', { key: 'p', ctrlKey: true })));
    expect(sheets()).toBe(1);
  });
});

describe('hartia din browser', () => {
  const STATIONS = [[StationOrder, 'order-paper'], [StationEdge, 'edge-paper'], [StationDeliver, 'deliver-paper']] as const;

  it('numarul, statia, sursa si codul in capul fiecarei foi; „CIORNĂ” doar din ciorna; titlul proiectului niciodata', () => {
    for (const [Station, id] of STATIONS) {
      const draft = show(Station);
      for (const head of screen.getByTestId(id).querySelectorAll('thead')) {
        expect(head.textContent, id).toContain('CIORNĂ, NU PENTRU PRODUCȚIE');
        expect(head.textContent, id).toContain('OF-0007');
        expect(head.textContent, id).toContain('AB12CD34');
      }
      expect(paper(id), id).not.toContain('Proiect de probă');
      draft.unmount();
      const frozen = show(Station, answer({ versionNo: 4 }));
      expect(paper(id), id).not.toContain('CIORNĂ');
      expect(paper(id), id).toContain('Versiunea 4');
      frozen.unmount();
      // foaia pleaca odata cu pagina
      expect(document.querySelector('.adm-pr-pp'), id).toBeNull();
    }
  });

  it('browserul tipareste foaia, nu ecranul; cu statia intr-o fila ascunsa, tipareste ca inainte', () => {
    const { container, unmount } = show(StationOrder);
    act(() => void window.dispatchEvent(new Event('beforeprint')));
    expect(document.body).toHaveAttribute('data-adm-print');
    // `afterprint` poate veni inainte de desenat: nu schimba nimic
    act(() => void window.dispatchEvent(new Event('afterprint')));
    expect(document.body).toHaveAttribute('data-adm-print');
    container.hidden = true;
    act(() => void window.dispatchEvent(new Event('beforeprint')));
    expect(document.body).not.toHaveAttribute('data-adm-print');
    container.hidden = false;
    act(() => void window.dispatchEvent(new Event('beforeprint')));
    unmount();
    expect(document.body).not.toHaveAttribute('data-adm-print');
  });

  it('cu doua pagini deschise in file diferite, iese doar foaia celei care se vede', () => {
    const first = show(StationDeliver);
    const second = show(StationOrder);
    const now = () => [...document.querySelectorAll('.adm-pr-pp[data-now] > [data-testid]')].map((e) => e.getAttribute('data-testid'));
    first.container.hidden = true;
    act(() => void window.dispatchEvent(new Event('beforeprint')));
    expect(now()).toEqual(['order-paper']);
    first.container.hidden = false;
    second.container.hidden = true;
    act(() => void window.dispatchEvent(new Event('beforeprint')));
    expect(now()).toEqual(['deliver-paper']);
    expect(document.body).toHaveAttribute('data-adm-print');
    // niciuna nu se vede: browserul tipareste ce e pe ecran, ca inainte
    first.container.hidden = true;
    act(() => void window.dispatchEvent(new Event('beforeprint')));
    expect(now()).toEqual([]);
    expect(document.body).not.toHaveAttribute('data-adm-print');
  });

  it('dintr-un calcul vechi sau dintr-un proiect cu conflict nu iese nicio hartie: scrie de ce', () => {
    for (const [Station, id] of STATIONS) {
      for (const [props, why] of [[{ stale: true }, T.print.stale], [{ filesOff: T.files.conflict }, T.files.conflict]] as const) {
        const page = show(Station, answer(), props);
        expect(screen.getByTestId('station-stale').textContent, id).toBe(why);
        expect(screen.getByTestId('station-print'), id).toBeDisabled();
        // nici din meniul browserului
        expect(screen.queryByTestId(id), id).toBeNull();
        page.unmount();
      }
    }
  });

  it('un singur buton principal pe pagina, iar cat sunt hotarari de luat, acela duce la ele', async () => {
    const dto = answer();
    for (const [Station, id] of STATIONS) {
      const page = show(Station, dto);
      const main = document.querySelectorAll('.adm-primary');
      expect(main, id).toHaveLength(1);
      expect(main[0], id).toHaveAttribute('data-testid', 'station-main');
      await userEvent.click(main[0]);
      page.unmount();
    }
    expect(tabs).toEqual(['checks', 'checks', 'checks']);
  });
});

describe('statia singura', () => {
  it('se arata doar cu primele trei proprietati, fara server si fara memoria cererilor', () => {
    for (const [Station, id, name] of [[StationOrder, 'order-paper', T.flow.station.order], [StationEdge, 'edge-paper', T.flow.station.edge], [StationDeliver, 'deliver-paper', T.flow.station.deliver]] as const) {
      const page = render(
        <NextIntlClientProvider locale="ro" messages={ro} timeZone="Europe/Bucharest">
          <Station index={productionIndex(answer())} onOpenPart={() => {}} onBack={() => {}} />
        </NextIntlClientProvider>,
      );
      expect(screen.getByRole('heading', { level: 2, name }), id).toBeInTheDocument();
      expect(screen.getByTestId(id), id).toBeInTheDocument();
      // fara `onOpenTab` hotararile se spun, dar nu au buton care n-ar duce nicaieri
      expect(screen.getByTestId('station-open'), id).toBeInTheDocument();
      expect(screen.queryByTestId('station-main'), id).toBeNull();
      page.unmount();
    }
  });
});

describe('textele', () => {
  it('fiecare fel de feronerie din motor are nume in ambele limbi', () => {
    for (const kind of production.HARDWARE_KINDS) for (const m of [ro, en]) expect((m.Quoting.production.hardware.name as Record<string, string>)[kind], kind).toBeTruthy();
  });
});

describe('in engleza', () => {
  it('nicio statie nu are cuvinte romanesti, pe ecran sau pe hartie; nici bani', () => {
    const RO = /Quoting\.|Laterală|Corp |Poliță|Ușă|Cant |bucăți|Placă|plăci|Picior|Balama|Spate|SPATE|FAȚĂ|Ciornă|CIORNĂ|Tipărit|Codul|Fâșie|lei|€/;
    for (const Station of [StationOrder, StationEdge, StationDeliver]) {
      const dto = answer();
      dto.model.parts.push({ ...dto.model.parts.find((p) => p.id === 'C1-03')!, id: 'CAM-01', cabinetId: '', cabinetNo: 'CAM', name: 'Fâșie cornișă', kind: 'CORNICE' });
      const page = show(Station, dto, {}, 'en');
      // numele materialelor si ale camerelor sunt scrise de om: raman cum sunt
      let text = document.body.textContent!;
      for (const own of [...dto.model.materials.map((m) => m.name), ...dto.model.cabinets.flatMap((c) => [c.name, c.roomName ?? ''])].filter(Boolean)) text = text.replaceAll(own, '');
      expect(text.match(RO)?.[0], Station.name).toBeUndefined();
      expect(screen.queryAllByText(MONEY), Station.name).toEqual([]);
      page.unmount();
    }
  });
});
