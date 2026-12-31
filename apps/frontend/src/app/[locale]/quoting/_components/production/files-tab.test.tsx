import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NextIntlClientProvider } from 'next-intl';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { production } from '@marketplace/pricing';
import { STOPPED, cutProject } from '@/lib/quoting/cut-fixture';
import { OWN_CABINETS, ownProduction, SAID_SMALL } from '@/lib/quoting/own-production-fixture';
import { CUT_FORMATS, readFileChoices, saveFileChoices } from '@/lib/quoting/production-files';
import { MONEY, sampleProduction } from '@/lib/quoting/production-fixture';
import { productionIndex } from '@/lib/quoting/production-model';
import en from '../../../../../messages/en.json';
import ro from '../../../../../messages/ro.json';

// docs/23: ce e nou in fila „Fișiere” (pachetul, alegerile de tiparire, debitarea in alta parte, telefonul). Descarcarile una cate
// una, starile si versiunile sunt in production-view.test.tsx, neschimbate.
vi.mock('@/i18n/routing', () => ({ Link: ({ children, href }: { children: ReactNode; href: string }) => <a href={href}>{children}</a> }));
const calls: { path: string; body: unknown }[] = [];
vi.mock('@/lib/api', async (orig) => ({
  ...(await orig<typeof import('@/lib/api')>()),
  api: vi.fn(async (path: string, init?: RequestInit) => {
    if (init?.method === 'POST') {
      calls.push({ path, body: JSON.parse(String(init.body)) });
      return { id: 'd1', url: 'https://storage.example.test/x' };
    }
    return path.endsWith('/versions') ? [{ id: 'v4', versionNo: 4, createdAt: '2026-12-10T10:00:00Z', totals: {} }] : { items: [], used: 0, limit: 50 };
  }),
}));
const saved = vi.hoisted(() => ({ files: [] as { name: string; blob: Blob }[] }));
vi.mock('@/lib/download', () => ({ saveBlob: (blob: Blob, name: string) => saved.files.push({ name, blob }) }));
const copied = vi.hoisted(() => ({ text: '' }));
vi.mock('@/lib/clipboard', () => ({ copyText: async (text: string) => { copied.text = text; return true; } }));
const toasts = vi.hoisted(() => ({ list: [] as string[] }));
vi.mock('@/components/ui/toaster', () => {
  const add = (m: string) => toasts.list.push(m);
  return { toast: { error: add, success: add, info: add, warning: add } };
});

import { FilesTab, type FilesTabProps } from './files-tab';

const T = ro.Quoting.production.files;
const opened: string[] = [];
/** fara erori si fara hotarari: nimic de facut inaintea fisierelor */
const clean = (over: Partial<production.ProductionDto> = {}) => {
  const dto = sampleProduction(over);
  dto.model.issues = [];
  for (const m of dto.plan.materials) m.unplaced = [];
  return dto;
};
function show(dto = sampleProduction(), props: Partial<FilesTabProps> = {}, locale: 'ro' | 'en' = 'ro') {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <NextIntlClientProvider locale={locale} messages={locale === 'ro' ? ro : en} timeZone="Europe/Bucharest">
        <FilesTab
          index={productionIndex(dto)} current why={null} projectId="p1" source={dto.versionNo ?? 'draft'} onSource={(s) => opened.push(`source ${s}`)} readOnly={false} draftSaved visuals={{}} cabinetId="cab-C1"
          onShow={(c, p) => opened.push(`${c} ${p}`)} onOpenChecks={() => opened.push('checks')} {...props}
        />
      </NextIntlClientProvider>
    </QueryClientProvider>,
  );
}
beforeEach(() => {
  window.localStorage.clear();
  calls.length = 0;
  opened.length = 0;
  saved.files.length = 0;
  toasts.list.length = 0;
  copied.text = '';
  vi.spyOn(window, 'open').mockReturnValue(null);
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
});

describe('pachetul de productie', () => {
  it('o apasare, o arhiva: numele are numarul si codul; pe o versiune fara hotarari e singurul buton principal', async () => {
    show(clean({ versionNo: 4 }));
    const button = screen.getByTestId('files-pack-download');
    expect([...document.querySelectorAll('.adm-primary')]).toEqual([button]);
    expect(screen.getByTestId('files-pack-name').textContent).toBe('OF-0007_AB12CD34_pachet-productie.zip');
    await userEvent.click(button);
    await waitFor(() => expect(saved.files.map((f) => f.name)).toEqual(['OF-0007_AB12CD34_pachet-productie.zip']));
    expect(toasts.list).toEqual(['Descărcat: OF-0007_AB12CD34_pachet-productie.zip']);
    expect(saved.files[0].blob.type).toBe('application/zip');
  });

  it('inainte de pachet vin hotararile, apoi inghetarea: ele au butonul principal, dar pachetul se poate descarca', async () => {
    const { unmount } = show();
    expect(document.querySelectorAll('.adm-primary')).toHaveLength(1);
    await userEvent.click(screen.getByTestId('station-main'));
    expect(opened).toEqual(['checks']);
    expect(screen.getByTestId('files-pack-download')).toBeEnabled();
    expect(screen.getByTestId('files-pack-blocked').textContent).toBe('2 piese au erori: sunt în listă, dar nu au fișier pentru mașină (C2-02, C3-01).');
    unmount();
    show(clean());
    expect(document.querySelectorAll('.adm-primary')).toHaveLength(1);
    expect(screen.getByTestId('station-main')).toHaveTextContent(T.print.freeze);
    expect(screen.getByTestId('station-draft')).toHaveTextContent('Lucrezi din ciornă.');
    expect(screen.queryByTestId('files-pack-blocked')).toBeNull();
  });

  it('ce nu se poate pune spune de ce si lasa restul; ce scoate omul se tine minte; fara nicio parte nu se descarca', async () => {
    const { unmount } = show();
    await userEvent.selectOptions(screen.getByTestId('files-cnc-format'), 'XXL');
    await userEvent.selectOptions(screen.getByTestId('files-cut-format'), 'cutrite-ptx');
    const card = screen.getByTestId('files-pack');
    expect(card).toHaveTextContent(T.pack.skip.NO_MACHINE);
    expect(card).toHaveTextContent(T.pack.skip.ERRORS);
    expect(screen.getByTestId('files-pack-download')).toBeEnabled();
    await userEvent.click(screen.getByTestId('files-pack-step'));
    expect(screen.getByTestId('files-pack-download')).toBeDisabled();
    unmount();
    show();
    expect(screen.getByTestId('files-pack-step')).not.toBeChecked();
    expect(screen.getByTestId('files-pack-cut')).toBeChecked();
    for (const id of ['cut', 'drill']) await userEvent.click(screen.getByTestId(`files-pack-${id}`));
    expect(screen.getByTestId('files-pack')).toHaveTextContent(T.pack.none);
  });

  it('cat se scrie, butonul lasa locul progresului, iar celelalte asteapta; „Oprește” nu descarca nimic', async () => {
    show(clean({ versionNo: 4 }));
    act(() => screen.getByTestId('files-pack-download').click());
    const progress = await screen.findByTestId('files-progress-pack');
    expect(screen.queryByTestId('files-pack-download')).toBeNull();
    expect(screen.getByTestId('files-cut-download')).toBeDisabled();
    act(() => within(progress).getByTestId('files-stop-pack').click());
    await waitFor(() => expect(toasts.list).toEqual([T.stopped]));
    expect(saved.files).toEqual([]);
    expect(await screen.findByTestId('files-pack-download')).toBeEnabled();
  });
});

describe('ce se tipareste', () => {
  const made = async (n: number) => {
    await waitFor(() => expect(calls).toHaveLength(n));
    await waitFor(() => expect(screen.getByTestId('files-print-labels')).toBeEnabled());
    return calls[n - 1].body;
  };

  it('fara nicio alegere cererea e cea de pana acum; cu alegeri pleaca doar ele', async () => {
    show(clean({ versionNo: 4 }));
    await userEvent.click(screen.getByTestId('files-print-sheets'));
    expect(await made(1)).toEqual({ kind: 'production_sheets_pdf' });
    await userEvent.click(screen.getByTestId('files-print-labels'));
    expect(await made(2)).toEqual({ kind: 'production_labels_pdf' });
    // fisele pe statii: doar debitarea si gaurirea
    await userEvent.click(screen.getByTestId('files-sheets-SUMMARY'));
    await userEvent.click(screen.getByTestId('files-sheets-CABINETS'));
    await userEvent.click(screen.getByTestId('files-print-sheets'));
    expect(await made(3)).toEqual({ kind: 'production_sheets_pdf', options: { sheets: ['SAW', 'DRILLING'] } });
    // puse la loc, cererea e iar cea obisnuita
    await userEvent.click(screen.getByTestId('files-sheets-SUMMARY'));
    await userEvent.click(screen.getByTestId('files-sheets-CABINETS'));
    await userEvent.click(screen.getByTestId('files-print-sheets'));
    expect(await made(4)).toEqual({ kind: 'production_sheets_pdf' });
    await userEvent.selectOptions(screen.getByTestId('files-labels-order'), 'SAW');
    await userEvent.click(screen.getByTestId('files-print-labels'));
    expect(await made(5)).toEqual({ kind: 'production_labels_pdf', options: { labels: { order: 'SAW' } } });
    await userEvent.selectOptions(screen.getByTestId('files-labels-order'), 'CABINETS');
    await userEvent.click(screen.getByTestId('files-labels-cut-size'));
    await userEvent.click(screen.getByTestId('files-labels-barcode'));
    await userEvent.click(screen.getByTestId('files-print-labels'));
    expect(await made(6)).toEqual({ kind: 'production_labels_pdf', options: { labels: { cutSize: true, barcodeOnAll: true } } });
    expect(new Set(calls.map((c) => c.path))).toEqual(new Set(['/quoting/projects/p1/versions/4/documents']));
  });

  it('fara nicio parte aleasa fisele nu se fac; etichetele spun cate sunt si pe ce coli', async () => {
    show(clean({ versionNo: 4 }));
    for (const s of ['SUMMARY', 'SAW', 'CABINETS', 'DRILLING']) await userEvent.click(screen.getByTestId(`files-sheets-${s}`));
    expect(screen.getByTestId('files-print-sheets')).toBeDisabled();
    expect(screen.getByTestId('files-print')).toHaveTextContent(T.print.partsNone);
    expect(screen.getByTestId('files-print')).toHaveTextContent('7 etichete de 70 × 37 mm, câte 24 pe coala A4.');
  });
});

describe('debitarea in alta parte', () => {
  const text = () => screen.getByTestId('outside-message').textContent!;
  /** cum se numesc in mesaj niste piese: randul din lista care le are si cate bucati din el */
  const rowsOf = (dto: production.ProductionDto, ids: string[]) =>
    production.cutLines(dto.model).filter((l) => l.fromSheet).flatMap((l) => {
      const n = l.parts.filter((p) => ids.includes(p.id)).reduce((s, p) => s + p.quantity, 0);
      return n ? [`${l.code} (${n} din ${l.quantity})`] : [];
    }).join(', ');

  it('randurile fisierului, cu bucati; fiecare cod o singura data; hartia de primire e completa', async () => {
    const dto = sampleProduction();
    show(dto);
    await userEvent.click(screen.getByTestId('files-outside'));
    const lines = production.cutLines(dto.model);
    const rows = screen.getAllByTestId('outside-row');
    expect(rows.map((r) => r.textContent!.slice(0, 4))).toEqual(lines.map((l) => l.code));
    const codes = rows.flatMap((r) => within(r).getAllByRole('button').map((b) => b.textContent!.slice(0, 5)));
    expect([...codes].sort()).toEqual(dto.model.parts.map((p) => p.id).sort());
    expect(rows[1]).toHaveTextContent(/P002Laterală.*720 × 560.*4 bucăți/);
    const paper = screen.getByTestId('outside-paper');
    expect(paper.querySelectorAll('.adm-pr-pp-tick')).toHaveLength(lines.length);
    expect(paper.querySelector('thead')).toHaveTextContent('CIORNĂ, NU PENTRU PRODUCȚIE');
    // inapoi, focusul e pe butonul care a deschis pagina
    await userEvent.click(screen.getByTestId('files-outside-back'));
    await waitFor(() => expect(screen.getByTestId('files-outside')).toHaveFocus());
  });

  it('mesajul: cotele alese, placile din plan, codurile de asteptat; fara titlul proiectului; nimic nu pleaca singur', async () => {
    const dto = sampleProduction();
    dto.model.issues.push({ code: 'BOX_SYSTEM_BOARDS', severity: 'WARN', cabinetId: 'cab-C1', cabinetNo: 'C1', message: '…' });
    Object.assign(dto.model.parts.find((p) => p.id === 'C1-03')!, { kind: 'BOX_BACK', name: 'Spate sertar (tandembox)' });
    show(dto);
    await userEvent.click(screen.getByTestId('files-outside'));
    expect(text()).toContain('Vă trimit lista de debitare pentru OF-0007, codul calculului AB12CD34.');
    expect(text()).toContain('Cotele din fișier sunt finite, cu cantul inclus');
    expect(text()).toContain('În planul nostru ies: PAL alb de probă 18: 3 plăci; PAL stejar de probă 18: 1 placă.');
    // codul din fisier e al randului, iar un rand poate avea si piese bune: se spune cate din el
    expect(rowsOf(dto, ['C2-02'])).toMatch(/^P\d+ \(1 din 4\)$/);
    expect(text()).toContain(`Nu tăiați încă: ${rowsOf(dto, ['C2-02', 'C3-01'])}.`);
    expect(text()).toContain(`Nu tăiați la cota din listă: ${rowsOf(dto, ['C1-03'])}.`);
    expect(text()).not.toMatch(/undefined|Proiect de probă/);
    // cotele alese aici sunt cele ale listei: se schimba si mesajul, si randurile
    await userEvent.click(within(screen.getByTestId('outside-cut-size')).getByRole('radio', { name: T.cut.CUT }));
    expect(text()).toContain('nu mai scădeți nimic');
    expect(screen.getAllByTestId('outside-row').at(-1)).toHaveTextContent('712 × 592finită 716 × 596');
    await userEvent.click(screen.getByTestId('outside-copy'));
    await waitFor(() => expect(copied.text).toBe(text()));
    expect(calls).toEqual([]);
    await userEvent.click(screen.getByTestId('outside-download'));
    await waitFor(() => expect(saved.files[0]?.name).toMatch(/^OF-0007_AB12CD34_.*cote-de-taiere\.csv$/));
  });

  it('fiecare cod din mesaj e scris si in fisierul ales, altfel cine taie nu gaseste piesele', async () => {
    const dto = cutProject([STOPPED, { code: 'RUNNER_BOX_SIDES', params: { max: 16, t: 18 } }]).dto;
    dto.model.parts.find((p) => p.id === 'C1-06')!.kind = 'BOX_SIDE';
    for (const f of CUT_FORMATS) {
      // cu o piesa cu eroare, planul pentru fierastrau nu se face deloc: ramane doar cea cu alta cota
      const own = f.needsPlan ? { ...dto, model: { ...dto.model, issues: dto.model.issues.filter((i) => i.severity !== 'ERROR') } } : dto;
      window.localStorage.clear();
      saveFileChoices({ cut: f.id });
      const page = show(own);
      await userEvent.click(screen.getByTestId('files-outside'));
      expect(screen.getByTestId('outside-cut-format'), f.id).toHaveValue(f.id);
      const told = text().split('\n').filter((l) => l.startsWith('Nu tăiați'));
      const codes = told.flatMap((l) => l.match(/\b[CP]\d+(?:-\d+)?/g) ?? []);
      expect([told.length, codes.length], f.id).toEqual(f.needsPlan ? [1, 1] : [2, 2]);
      const file = production.cutFile(f.id, own.model, { plan: own.plan, title: 'Proba', jobName: 'PROBA' });
      for (const code of codes) expect(file, `${f.id} ${code}`).toContain(code);
      // si codul cerut pe piese e cel din fisier
      expect(text(), f.id).toContain(f.needsPlan ? T.outside.keepParts : T.outside.keep);
      page.unmount();
    }
  });

  it('ce se cere gata facut (sticla, MDF vopsit) nu se numara la primire si nu e numit in mesaj: acolo nu se taie', async () => {
    const dto = clean();
    dto.model.materials.push({ ...dto.model.materials[0], id: 'm-sticla', name: 'Sticlă de probă 4', kind: 'sticla', thickness: 4, sheet: null } as never);
    dto.model.parts.push({ ...dto.model.parts[3], id: 'C1-05', name: 'Ușă sticlă', materialId: 'm-sticla', materialName: 'Sticlă de probă 4', quantity: 2 });
    // si e oprita de o eroare
    dto.model.issues = [{ code: 'HOLE_OUTSIDE', severity: 'ERROR', cabinetId: 'cab-C1', cabinetNo: 'C1', partId: 'C1-05', params: { d: 5, board: 'Ușă' }, message: '…' }];
    show(dto);
    await userEvent.click(screen.getByTestId('files-outside'));
    const lines = production.cutLines(dto.model);
    const [glass] = lines.filter((l) => !l.fromSheet);
    const cut = lines.filter((l) => l.fromSheet);
    expect(glass.parts.map((p) => p.id)).toEqual(['C1-05']);
    expect(screen.getAllByTestId('outside-row').map((r) => r.textContent!.slice(0, 4))).toEqual(cut.map((l) => l.code));
    const paper = screen.getByTestId('outside-paper');
    expect(paper.querySelectorAll('.adm-pr-pp-tick')).toHaveLength(cut.length);
    expect(paper).not.toHaveTextContent(/C1-05|Sticlă de probă/);
    // 7 bucati, nu 9: totalul de sus se poate atinge la primire
    for (const el of [screen.getByTestId('files-outside-page').querySelector('header')!, paper.querySelector('thead')!]) expect(el).toHaveTextContent('7 piese');
    expect(text()).not.toContain('Nu tăiați');
  });

  it('Optimik are amandoua cotele in fisier: mesajul le numeste pe coloane si nu cere sa se mai scada cantul', async () => {
    const dto = clean();
    saveFileChoices({ cut: 'optimik', size: 'FINISHED' });
    const { unmount } = show(dto);
    await userEvent.click(screen.getByTestId('files-outside'));
    expect(text()).toContain(T.outside.sizeBoth);
    expect(text()).not.toContain('scădeți');
    const [head, ...rows] = production.cutFile('optimik', dto.model, { size: 'FINISHED' }).trim().split('\r\n').map((r) => r.split(';'));
    for (const own of [T, en.Quoting.production.files]) {
      const named = own.outside.sizeBoth.match(/\b(?:Cut)?(?:Length|Width)\b/g)!;
      expect(new Set(named)).toEqual(new Set(['Length', 'Width', 'CutLength', 'CutWidth']));
      for (const column of named) expect(head).toContain(column);
    }
    // usa cu cant de 2 mm de jur imprejur: cota de taiere e deja in fisier
    const door = rows.find((r) => r[head.indexOf('Length')] === '716')!;
    expect(['Width', 'CutLength', 'CutWidth'].map((c) => door[head.indexOf(c)])).toEqual(['596', '712', '592']);
    unmount();
    // la formatele cu o singura pereche de cote, randul ramane cel dinainte
    saveFileChoices({ cut: 'cutlist-optimizer', size: 'FINISHED' });
    show(dto);
    await userEvent.click(screen.getByTestId('files-outside'));
    expect(text()).toContain(T.outside.sizeFINISHED);
  });

  it('OptiCut si Cut Rite PNX nu spun pe ce laturi e cantul: au doar cotele de taiere, si cand inainte era aleasa cota finita', async () => {
    for (const id of ['opticut', 'cutrite-pnx'] as const) {
      saveFileChoices({ cut: id, size: 'FINISHED' });
      const page = show(clean());
      expect(screen.getByTestId('files-cut-size'), id).toHaveTextContent(new RegExp(`^${T.cut.CUT}$`));
      await userEvent.click(screen.getByTestId('files-outside'));
      expect(within(screen.getByTestId('outside-cut-size')).queryByRole('radio'), id).toBeNull();
      expect(text(), id).toContain(T.outside.sizeCUT);
      expect(screen.getAllByTestId('outside-row').at(-1), id).toHaveTextContent('712 × 592finită 716 × 596');
      page.unmount();
    }
  });

  it('inainte sa trimita, omul vede ce e de hotarat sau de inghetat; etichetele in ordinea listei, doar dintr-o versiune', async () => {
    const { unmount } = show();
    await userEvent.click(screen.getByTestId('files-outside'));
    expect(screen.getByTestId('station-open')).toBeInTheDocument();
    expect(screen.getByTestId('files-outside-page')).toHaveTextContent(T.outside.draft);
    expect([...document.querySelectorAll('.adm-primary')]).toEqual([screen.getByTestId('station-main')]);
    expect(screen.getByTestId('outside-labels')).toBeDisabled();
    unmount();
    show(clean({ versionNo: 4 }));
    await userEvent.click(screen.getByTestId('files-outside'));
    // nimic de facut inainte: lista e treaba paginii
    expect([...document.querySelectorAll('.adm-primary')]).toEqual([screen.getByTestId('outside-download')]);
    await userEvent.click(screen.getByTestId('outside-labels'));
    await waitFor(() => expect(calls).toEqual([{ path: '/quoting/projects/p1/versions/4/documents', body: { kind: 'production_labels_pdf', options: { labels: { order: 'SUPPLIER' } } } }]));
  });
});

describe('dintr-un calcul care nu mai e cel de acum', () => {
  it('nu se descarca si nu se tipareste nimic, nici pachetul, nici lista de trimis; motivul scrie pe amandoua paginile', async () => {
    show(sampleProduction(), { current: false, why: T.conflict });
    expect(screen.getByTestId('files-stale').textContent).toBe(T.conflict);
    for (const id of ['files-pack-download', 'files-cut-download']) expect(screen.getByTestId(id), id).toBeDisabled();
    await userEvent.click(screen.getByTestId('files-outside'));
    expect(screen.getByTestId('files-stale').textContent).toBe(T.conflict);
    for (const id of ['outside-download', 'outside-copy', 'outside-print']) expect(screen.getByTestId(id), id).toBeDisabled();
    expect(screen.queryByTestId('outside-paper')).toBeNull();
  });
});

describe('pe telefon', () => {
  it('grupurile stau stranse si se deschid pe rand; starea lor se vede din titlu', async () => {
    const wide = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'clientWidth');
    Object.defineProperty(HTMLElement.prototype, 'clientWidth', { configurable: true, get: () => 360 });
    try {
      show();
      const group = (id: string) => screen.getByTestId(`files-${id}`);
      const title = (id: string) => within(group(id)).getAllByRole('button', { hidden: false })[0];
      for (const id of ['cut', 'cnc', 'router', 'step', 'print']) expect(title(id), id).toHaveAttribute('aria-expanded', 'false');
      // piesele cu erori sunt in lista: randul strans nu are voie sa spuna „gata”
      expect(title('cut')).toHaveAccessibleName(/Listă de debitare\s*\d+ de verificat/);
      expect(title('step')).toHaveAccessibleName(/gata/);
      expect(title('cnc')).toHaveAccessibleName(/2 piese lipsă/);
      expect(screen.getByTestId('files-cut-download')).not.toBeVisible();
      await userEvent.click(title('cut'));
      expect(screen.getByTestId('files-cut-download')).toBeVisible();
      await userEvent.click(title('cnc'));
      expect(screen.getByTestId('files-cut-download')).not.toBeVisible();
      expect(screen.getByTestId('files-cnc-download')).toBeVisible();
      await userEvent.click(title('cnc'));
      expect(screen.getByTestId('files-cnc-download')).not.toBeVisible();
    } finally {
      if (wide) Object.defineProperty(HTMLElement.prototype, 'clientWidth', wide);
      else delete (HTMLElement.prototype as { clientWidth?: number }).clientWidth;
    }
  });
});

describe('in engleza', () => {
  it('fila, pagina de trimis si hartia ei nu au cuvinte romanesti si nici bani', async () => {
    const RO = /Quoting\.|Laterală|Poliță|Ușă|bucăți|plăci|Tipăre|Descarc|Ciornă|CIORNĂ|Codul|SPATE|FAȚĂ|lei|€|undefined/;
    const dto = sampleProduction({ versionNo: 4 });
    show(dto, {}, 'en');
    const text = () => [...dto.model.materials.map((m) => m.name), ...dto.model.cabinets.map((c) => c.name)].reduce((s, own) => s.replaceAll(own, ''), document.body.textContent!);
    expect(text().match(RO)?.[0]).toBeUndefined();
    expect(screen.queryAllByText(MONEY)).toEqual([]);
    await userEvent.click(screen.getByTestId('files-outside'));
    // fiecare format are fraza lui despre cote si despre codul de scris pe piese
    for (const f of CUT_FORMATS) {
      await userEvent.selectOptions(screen.getByTestId('outside-cut-format'), f.id);
      expect(text().match(RO)?.[0], f.id).toBeUndefined();
      expect(screen.queryAllByText(MONEY), f.id).toEqual([]);
    }
  });
});

// docs/23 §11: ce vede in plus firma cu regulile ei de constructie; fara ele pagina ramane cea de pana acum
describe('la firma cu regulile ei', () => {
  const blobText = (blob: Blob): Promise<string> => new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result));
    r.onerror = () => reject(r.error);
    r.readAsText(blob);
  });
  const field = (name: string) => screen.getByLabelText(name) as HTMLInputElement;
  const WHITE = 'PAL alb de probă 18 mm';
  const download = async (n: number) => {
    await userEvent.click(screen.getByTestId('files-cut-download'));
    await waitFor(() => expect(saved.files).toHaveLength(n));
    return saved.files[n - 1];
  };

  it('foaia .xls e prima, recomandata si aleasa; o alegere dinainte de reguli nu trece peste raspunsul firmei', async () => {
    saveFileChoices({ cut: 'opticut', size: 'FINISHED' });
    show(ownProduction());
    const select = screen.getByTestId('files-cut-format') as HTMLSelectElement;
    expect(select).toHaveValue('sheet14-xls');
    expect([...select.options].slice(0, 3).map((o) => o.textContent)).toEqual([`${T.cutLabels['sheet14-xls']}, recomandat`, T.cutLabels['sheet14-csv'], T.cutLabels['supplier-csv']]);
    expect(select.options).toHaveLength(2 + CUT_FORMATS.length);
    expect(screen.getByTestId('files-cut-size')).toHaveTextContent(new RegExp(`^${T.cut.ownCUT}$`));
    expect(screen.getByTestId('files-pack')).toHaveTextContent(`${T.cutLabels['sheet14-xls']} · ${T.cut.ownCUT}`);
    const file = await download(1);
    expect([file.name, file.blob.type]).toEqual(['OF-0007_AB12CD34_lista-debitare_14-coloane_cote-de-taiere.xls', 'application/vnd.ms-excel']);
    // alt format se poate alege oricand si se tine minte separat
    await userEvent.selectOptions(select, 'optimik');
    expect(readFileChoices()).toMatchObject({ cut: 'opticut', ownCut: 'optimik' });
    expect(screen.queryByTestId('files-boards')).toBeNull();
  });

  it('codul placii se corecteaza pe pagina, ajunge in fisier si se tine minte; un cod gresit ramane nescris', async () => {
    const { unmount } = show(ownProduction());
    expect(screen.getAllByTestId('files-board')).toHaveLength(3);
    expect(screen.getByTestId('files-boards-unknown')).toHaveTextContent('La o placă nu știm codul: în listă e acum numele materialului.');
    expect(within(screen.getByTestId('files-cut')).getByText('1 de verificat')).toBeInTheDocument();
    await userEvent.selectOptions(screen.getByTestId('files-cut-format'), 'sheet14-csv');
    expect(field(WHITE)).toHaveValue('PAL_ALB_DE_PROBA_18_MM');
    await userEvent.clear(field(WHITE));
    await userEvent.type(field(WHITE), 'w1000, st9{Enter}');
    expect(screen.getByRole('alert')).toHaveTextContent(T.sheet.invalid);
    expect(await blobText((await download(1)).blob)).toContain(',PAL_ALB_DE_PROBA_18_MM,');
    await userEvent.clear(field(WHITE));
    await userEvent.type(field(WHITE), 'w1000_st9{Enter}');
    expect(field(WHITE)).toHaveValue('W1000_ST9');
    expect(screen.queryByTestId('files-boards-unknown')).toBeNull();
    expect(screen.queryByRole('alert')).toBeNull();
    const text = await blobText((await download(2)).blob);
    expect(text).toContain(',W1000_ST9,');
    expect(text).not.toContain('PAL_ALB');
    unmount();
    show(ownProduction());
    expect(field(WHITE)).toHaveValue('W1000_ST9');
    await userEvent.click(screen.getByTestId('files-board-reset'));
    expect(field(WHITE)).toHaveValue('PAL_ALB_DE_PROBA_18_MM');
    // butonul apasat a disparut: focusul e pe placa lui, nu pierdut in pagina
    expect(document.activeElement).toContainElement(field(WHITE));
    expect(document.activeElement).not.toBe(document.body);
    // numele poate fi chiar codul folosit de firma: atunci il confirma, fara sa-l scrie din nou
    await userEvent.click(screen.getByTestId('files-board-keep'));
    expect(screen.queryByTestId('files-boards-unknown')).toBeNull();
    expect(field(WHITE)).toHaveValue('PAL_ALB_DE_PROBA_18_MM');
    // campul golit = codul citit de aplicatie
    await userEvent.clear(field(WHITE));
    await userEvent.tab();
    expect(field(WHITE)).toHaveValue('PAL_ALB_DE_PROBA_18_MM');
    expect(screen.getByTestId('files-boards-unknown')).toBeInTheDocument();
  });

  it('ce nu are loc in foaie se spune langa buton, cu randul si codul piesei', async () => {
    const dto = ownProduction({ machine: { bandLengthMm: 200 } });
    dto.model.parts.find((p) => p.id === 'C3-01')!.thickness = 36;
    show(dto);
    const note = '3 piese sunt prea mici pentru mașina de cant. Cota din listă e bună, dar cantul se pune pe o bucată mai mare, care se taie apoi la cotă: 2 LEG_F (C2-04), 2 LEG_S (C2-05), 2 PLINTA (C2-08).';
    expect(screen.getByTestId('files-cut-band-first')).toHaveTextContent(note);
    const doubled = screen.getByTestId('files-sheet-note');
    expect(doubled).toHaveTextContent('1 piesă nu are rând în listă: placa de 36 mm se lipește din două. Adaug-o de mână, cu adaosul pe care îl lași la lipire.');
    await userEvent.click(within(doubled).getByRole('button', { name: /C3-01/ }));
    expect(opened).toEqual(['corp-3 C3-01']);
    // lista pentru furnizor o spune pe randul piesei, deci nu se repeta aici
    await userEvent.selectOptions(screen.getByTestId('files-cut-format'), 'supplier-csv');
    expect(screen.queryByTestId('files-cut-band-first')).toBeNull();
    // celelalte formate nu au coloana de observatii: se spune tot aici, cu codul piesei
    await userEvent.selectOptions(screen.getByTestId('files-cut-format'), 'optimik');
    expect(screen.getByTestId('files-cut-band-first')).toHaveTextContent('la cotă: C2-04, C2-05, C2-08.');
  });

  it('piesa mica fata de limita pusa de noi: pagina cere verificarea, nu spune ca masina firmei nu o ia', () => {
    const dto = ownProduction({ machine: { bandLengthMm: 200 } });
    for (const i of dto.model.issues) if (i.code === 'PART_BAND_SMALL' && i.partId !== 'C2-08') i.params = { ...i.params, reason: 'ASSUMED' };
    show(dto);
    expect(screen.getByTestId('files-cut-band-ask')).toHaveTextContent('2 piese sunt mici: verifică dacă mașina ta de cant le ia. Dacă nu, cantul se pune pe o bucată mai mare, care se taie apoi la cotă: 2 LEG_F (C2-04), 2 LEG_S (C2-05).');
    expect(screen.getByTestId('files-cut-band-first')).toHaveTextContent('1 piesă e prea mică pentru mașina de cant.');
  });

  it('corpul cu aparat e provizoriu: se spune langa buton la formatele fara observatii, si pe pagina de trimis', async () => {
    const drawers = OWN_CABINETS[2] as { optiuni: object }, oven = { ...drawers, tip: 'buc_corp_cuptor', sertare: 1, optiuni: { ...drawers.optiuni, nisa: 590 } };
    const { unmount } = show(ownProduction({}, {}, [OWN_CABINETS[0]!, oven]));
    const said = 'Corpul C2 e provizoriu: verifică nișa pe fișa aparatului înainte de tăiere.';
    expect(screen.getByTestId('files-cut-provisional')).toHaveTextContent(said);
    await userEvent.selectOptions(screen.getByTestId('files-cut-format'), 'optimik');
    expect(screen.getByTestId('files-cut-provisional')).toHaveTextContent(said);
    // lista pentru furnizor o spune pe randul fiecarei piese
    await userEvent.selectOptions(screen.getByTestId('files-cut-format'), 'supplier-csv');
    expect(screen.queryByTestId('files-cut-provisional')).toBeNull();
    await userEvent.selectOptions(screen.getByTestId('files-cut-format'), 'optimik');
    await userEvent.click(screen.getByTestId('files-outside'));
    expect(screen.getByTestId('files-cut-provisional')).toHaveTextContent(said);
    unmount();
    // doua corpuri, in engleza; fara aparat, nimic
    const two = show(ownProduction({}, {}, [oven, oven]), {}, 'en');
    expect(screen.getByTestId('files-cut-provisional')).toHaveTextContent('Cabinets C1, C2 are provisional: check the niche on the appliance data sheet before cutting.');
    two.unmount();
    show(ownProduction());
    expect(screen.queryByTestId('files-cut-provisional')).toBeNull();
  });

  it('programele: numele explicat pe o piesa adevarata, dialectul spus omeneste, piesele de gaurit de mana cu motivul', async () => {
    show(ownProduction({ machine: { dialect: 'STANDARD', ...SAID_SMALL } }));
    expect(screen.getByTestId('files-cnc-names')).toHaveTextContent('PL_ST0101 = Laterală, stânga, corpul 1, piesa 1.');
    const dialect = screen.getByTestId('files-cnc-dialect');
    expect(dialect).toHaveTextContent('găurile din capătul din dreapta au XM, iar gaura străpunsă are exact grosimea plăcii, fără cei 2 mm în plus din regulile firmei.');
    // trimite la intrebarea si la pagina cu numele lor
    for (const own of [ro, en]) for (const name of [own.Quoting.howWeWork.title, own.Quoting.howWeWork.q.machine.dialect.short]) for (const kind of ['dialectSTANDARD', 'dialectWEEKE'] as const) expect(own.Quoting.production.files.cnc[kind]).toMatch(new RegExp(`[„“]${name}”`));
    for (const own of [ro, en]) for (const name of [own.Quoting.howWeWork.title, own.Quoting.howWeWork.q.machine.passes.short]) expect(own.Quoting.production.issues.BELOW_FORMAT).toMatch(new RegExp(`[„“]${name}”`));
    const left = screen.getByTestId('files-cnc-left');
    expect(left).toHaveTextContent('2 piese rămân fără fișier');
    expect(left).toHaveTextContent('Piesa de 144 × 80 mm e mai mică decât primește mașina de găurit (150 × 60 mm): se găurește de mână.');
    expect(left).toHaveTextContent(T.cnc.leftMachine);
    // nicio piesa nu are erori, deci fraza despre ele lipseste
    expect(left).not.toHaveTextContent(T.cnc.leftHint);
    // la celelalte formate, cat trece gaura de placa vine din regula: nu se scrie inca o data pe pagina
    await userEvent.selectOptions(screen.getByTestId('files-cnc-format'), 'CIX');
    expect(screen.queryByTestId('files-cnc-dialect')).toBeNull();
    expect(screen.queryByTestId('files-cnc-through')).toBeNull();
    expect(screen.getByTestId('files-cnc-through-rule')).toHaveTextContent('Gaura străpunsă trece cu 2 mm de placă, după regulile firmei.');
  });

  it('raspunsul care da fisiere si la celelalte formate: cu el nu mai ramane nicio piesa pe dinafara, iar drumul la intrebare e langa motiv', async () => {
    const LEGS = { legs: { holes: 'AXILO_PRESS' } };
    show(ownProduction(LEGS), { canEditRules: true });
    await userEvent.selectOptions(screen.getByTestId('files-cnc-format'), 'KDT');
    expect(within(screen.getByTestId('files-cnc-below')).getByRole('link', { name: T.cnc.dialectLink })).toHaveAttribute('href', '/quoting/rules/how-we-work?q=machine.passes');
    cleanup();
    show(ownProduction({ ...LEGS, machine: { onePass: false } }));
    expect(screen.queryByTestId('files-cnc-under')).toBeNull();
    await userEvent.selectOptions(screen.getByTestId('files-cnc-format'), 'KDT');
    expect(screen.queryByTestId('files-cnc-below')).toBeNull();
  });

  it('cine poate schimba regulile are drumul direct la intrebarea despre programe', () => {
    show(ownProduction(), { canEditRules: true });
    expect(within(screen.getByTestId('files-cnc-dialect')).getByRole('link', { name: T.cnc.dialectLink })).toHaveAttribute('href', '/quoting/rules/how-we-work?q=machine.dialect');
    cleanup();
    show(ownProduction());
    expect(within(screen.getByTestId('files-cnc-dialect')).queryByRole('link')).toBeNull();
    cleanup();
    /* o versiune are regulile ei: raspunsul de azi nu ii schimba programele, deci pagina spune ca trebuie una noua */
    const draft = ownProduction();
    show({ ...draft, source: 'VERSION', versionNo: 1, rulesSource: 'VERSION' }, { canEditRules: true });
    expect(screen.getByTestId('files-cnc-dialect')).toHaveTextContent(T.cnc.dialectFrozen);
    cleanup();
    show({ ...draft, source: 'VERSION', versionNo: 1, rulesSource: 'COMPANY' }, { canEditRules: true });
    expect(screen.getByTestId('files-cnc-dialect')).not.toHaveTextContent(T.cnc.dialectFrozen);
  });

  it('la pornire, forma programelor de pe Weeke si Excitech, neprobate pe o masina; formatele care nu pot scrie gauri de dedesubt spun ce e de ales', async () => {
    show(ownProduction({ machine: SAID_SMALL, legs: { holes: 'AXILO_PRESS' } }));
    expect(screen.getByTestId('files-cnc-dialect')).toHaveTextContent(/^Programele au forma celor de pe Weeke și Excitech, dar nu au rulat încă pe o mașină/);
    expect(screen.getByTestId('files-cnc-ready')).toHaveTextContent('15 programe pentru 15 bucăți');
    /* gaurile de dedesubt se spun inainte de descarcare, pentru masina care nu le poate da */
    expect(screen.getByTestId('files-cnc-under')).toHaveTextContent('3 piese au găuri pe fața de jos, scrise în același program. Dacă mașina ta nu găurește de dedesubt, răspunde „Nu” la „Ambele fețe dintr-o trecere”.');
    await userEvent.selectOptions(screen.getByTestId('files-cnc-format'), 'KDT');
    expect(screen.queryByTestId('files-cnc-under')).toBeNull();
    /* doar cele trei funduri au gauri pe ambele fete */
    expect(screen.getByTestId('files-cnc-ready')).toHaveTextContent('12 programe pentru 12 bucăți');
    /* acelasi motiv la toate trei: o singura fraza, iar traversele prea mici raman in lista lor */
    expect(screen.getByTestId('files-cnc-left')).toHaveTextContent('5 piese rămân fără fișier');
    expect(screen.getByTestId('files-cnc-below')).toHaveTextContent('3 piese au găuri pe fața de jos, iar formatul acesta nu le poate scrie. Răspunde „Nu” la „Ambele fețe dintr-o trecere”: placa se întoarce, iar piesele primesc fișier. Până atunci nu le scana codul la mașină: fișierul lipsește.');
    expect(screen.getByTestId('files-cnc-left')).not.toHaveTextContent('C1-03');
    expect(screen.getByTestId('files-cnc-left')).toHaveTextContent('C2-04');
    expect(within(screen.getByTestId('files-cnc-below')).queryByRole('link')).toBeNull();
  });

  it('cand masina nu ia nicio piesa, pagina si pachetul spun motivul, nu ca lipsesc gaurile', () => {
    show(ownProduction({ machine: { maxLengthMm: 500, maxWidthMm: 300, ...SAID_SMALL } }));
    expect(screen.getByTestId('files-cnc-ready')).toHaveTextContent(T.cnc.stopped);
    expect(screen.getByTestId('files-cnc-download')).toBeDisabled();
    expect(screen.getByTestId('files-pack')).toHaveTextContent(T.pack.skip.STOPPED);
  });

  it('debitarea in alta parte: randurile foii, cotele fara „2 mm”, placile cu rezerva firmei, etichetele pe corpuri', async () => {
    const dto = ownProduction({}, { versionNo: 4 });
    show(dto);
    await userEvent.click(screen.getByTestId('files-outside'));
    const rows = screen.getAllByTestId('outside-row');
    expect(rows[0]).toHaveTextContent(/^1 PL_STLaterală.*732 × 530/);
    expect(new Set(rows.flatMap((r) => within(r).getAllByRole('button').map((b) => b.textContent))).size).toBe(dto.model.parts.length > 40 ? 40 : dto.model.parts.length);
    const text = screen.getByTestId('outside-message').textContent!;
    expect(text).toContain(T.outside.ownCUT);
    expect(text).toContain('numărul corpului și codul din coloana PANOU (de exemplu 1 PL_ST)');
    // aceleasi numere ca la „Cumpără materiale”
    const boards = production.orderList(dto.model, dto.plan, dto.rules, dto.construction).sheets;
    expect(boards.every((m) => m.withExtra === m.sheets + 1)).toBe(true);
    for (const m of boards) expect(text).toContain(`${m.name}: ${m.sheets + 1} plăci (${m.sheets} din plan, 1 de rezervă)`);
    expect(text).not.toMatch(/2 mm|P001/);
    expect(screen.getByTestId('outside-receive')).toHaveTextContent(T.outside.receiveSheet);
    expect(screen.getByTestId('outside-paper')).toHaveTextContent('2 LEG_F');
    await userEvent.click(screen.getByTestId('outside-labels'));
    await waitFor(() => expect(calls).toEqual([{ path: '/quoting/projects/p1/versions/4/documents', body: { kind: 'production_labels_pdf' } }]));
    // celelalte formate raman cu codurile lor, dar tot fara „2 mm”
    await userEvent.selectOptions(screen.getByTestId('outside-cut-format'), 'optimik');
    await userEvent.click(within(screen.getByTestId('outside-cut-size')).getByRole('radio', { name: T.cut.FINISHED }));
    expect(screen.getByTestId('outside-message')).toHaveTextContent(T.outside.ownBoth);
    expect(screen.getByTestId('outside-message')).toHaveTextContent('P001, P002');
    expect(screen.getAllByTestId('outside-row')[0]).toHaveTextContent(/^P001/);
  });

  it('cote finite la alta firma: mesajul spune cat se scade pe fiecare cant, dupa freza masinii, nu „scădeți cantul”', async () => {
    const send = async (own: Parameters<typeof ownProduction>[0]) => {
      const dto = ownProduction(own);
      show(dto);
      await userEvent.click(screen.getByTestId('files-outside'));
      await userEvent.selectOptions(screen.getByTestId('outside-cut-format'), 'supplier-csv');
      await userEvent.click(within(screen.getByTestId('outside-cut-size')).getByRole('radio', { name: T.cut.FINISHED }));
      const text = screen.getByTestId('outside-message').textContent!;
      cleanup();
      return { dto, text };
    };
    const { dto, text } = await send({});
    expect(text).toContain('Dacă doar tăiați: pe fiecare muchie cu cant de 2 mm scădeți 1 mm; pe fiecare muchie cu cant de 1 mm nu scădeți nimic.');
    // cine asculta mesajul ajunge chiar la cotele de taiere ale aplicatiei
    const off = { '': 0, '0.4': 0, 2: 1 } as Record<string, number>;
    for (const p of dto.model.parts.filter((q) => q.cutLength)) expect([p.length - off[p.edges.W1] - off[p.edges.W2], p.width - off[p.edges.L1] - off[p.edges.L2]], p.id).toEqual([p.cutLength, p.cutWidth]);
    // freza ia mai mult decat pune cantul subtire: placa se taie mai mare
    expect((await send({ construction: { bands: { thinMm: 0.4 } } })).text).toContain('pe fiecare muchie cu cant de 0,4 mm adăugați 0,6 mm');
  });

  it('pe pagina de trimis se spun si acolo piesele fara rand, placile fara cod si piesele de cantuit intai', async () => {
    const dto = ownProduction({ machine: { bandLengthMm: 200 } });
    dto.model.parts.find((p) => p.id === 'C3-01')!.thickness = 36;
    show(dto);
    await userEvent.click(screen.getByTestId('files-outside'));
    expect(screen.getByTestId('outside-unknown')).toHaveTextContent('La o placă nu știm codul din coloana TEXTURA: în listă e numele materialului. Codul se scrie pe pagina „Fișiere”, la „Listă de debitare”.');
    // locul unde se scrie are chiar numele acestea, in amandoua limbile
    for (const own of [ro, en]) for (const name of [own.Quoting.production.tabs.files, own.Quoting.production.files.cut.title]) expect(own.Quoting.production.files.sheet.unknownOutside).toMatch(new RegExp(`[„“]${name}”`));
    expect(screen.getByTestId('files-sheet-note')).toHaveTextContent('1 piesă nu are rând în listă');
    expect(screen.getAllByTestId('outside-row').some((r) => r.textContent!.includes('C3-01'))).toBe(false);
    expect(screen.getByTestId('files-cut-band-first')).toHaveTextContent('2 LEG_F (C2-04)');
    await userEvent.selectOptions(screen.getByTestId('outside-cut-format'), 'optimik');
    for (const id of ['outside-unknown', 'files-sheet-note']) expect(screen.queryByTestId(id), id).toBeNull();
  });

  it('piesele cu erori si cele cu alta cota nu au rand in foaie: pagina le spune, mesajul catre cine taie nu le numeste', async () => {
    const dto = ownProduction();
    const stop = (partId: string): production.ProductionIssue => ({ code: 'HOLE_OUTSIDE', severity: 'ERROR', cabinetId: 'corp-3', cabinetNo: 'C3', partId, params: { d: 5, board: 'Laterală' }, message: '…' });
    const pieces = (...ids: string[]) => ids.reduce((n, id) => n + dto.model.parts.find((p) => p.id === id)!.quantity, 0);
    dto.model.issues = [stop('C3-14'), stop('C3-13'), stop('C3-01'), { code: 'BOX_SYSTEM_SIZES', severity: 'WARN', cabinetId: 'corp-3', cabinetNo: 'C3', partId: 'C3-18', params: {}, message: '…' }];
    show(dto);
    expect(pieces('C3-01', 'C3-13', 'C3-14')).toBe(4);
    const said = () => screen.getAllByTestId('files-sheet-note').map((n) => [n.dataset.code, n.textContent!.split('.')[0]]);
    expect(Object.fromEntries(said())).toEqual({ STOPPED: '4 piese au erori, deci nu au rând în listă', OTHER_SIZE: '1 piesă nu se taie la cota calculată, deci nu are rând în listă' });
    expect(screen.getByTestId('files-pack-blocked')).toHaveTextContent('4 piese au erori: nu au rând în listă și nici fișier pentru mașină (C3-01, C3-13, C3-14).');
    // o singura data: cele doua randuri obisnuite („sunt in lista”, „alta cota decat in lista”) nu sunt adevarate aici
    for (const id of ['files-cut-errors', 'files-cut-other-sizes']) expect(screen.queryByTestId(id), id).toBeNull();
    await userEvent.click(screen.getByTestId('files-outside'));
    expect(said()).toHaveLength(2);
    const rows = screen.getAllByTestId('outside-row').map((r) => r.textContent!);
    for (const id of ['C3-01', 'C3-13', 'C3-14', 'C3-18']) expect(rows.some((r) => r.includes(id)), id).toBe(false);
    expect(screen.getByTestId('outside-message')).not.toHaveTextContent('Nu tăiați încă');
    // la celelalte liste piesele sunt in fisier, deci se numesc, cu cate bucati din rand
    await userEvent.selectOptions(screen.getByTestId('outside-cut-format'), 'supplier-csv');
    expect(screen.getByTestId('outside-message')).toHaveTextContent(/Nu tăiați încă: P\d{3} \(\d+ din \d+\)/);
  });

  it('cand nicio piesa nu are rand, lista nu se descarca', () => {
    const dto = ownProduction();
    dto.model.issues = [{ code: 'JOINT_BROKEN', severity: 'ERROR', message: '…' }];
    show(dto);
    expect(screen.getByTestId('files-cut-blocked')).toHaveTextContent(T.cut.noRows);
    expect(screen.getByTestId('files-cut-download')).toBeDisabled();
    expect(screen.getByTestId('files-sheet-note').dataset.code).toBe('STOPPED');
  });

  it('ordinea etichetelor numeste lista cu P001 pe numele ei', () => {
    show(ownProduction({}, { versionNo: 4 }));
    expect([...(screen.getByTestId('files-labels-order') as HTMLSelectElement).options].map((o) => o.textContent)).toEqual([T.print.orders.CABINETS, T.print.orders.SAW, T.print.supplierList]);
  });

  it('in engleza nu ramane niciun cuvant romanesc, cu toate observatiile pe ecran', async () => {
    const RO = /Quoting\.|Laterală|Poliță|Ușă|bucăți|plăci|Placa|Piesa|Tipăre|Descarc|Ciornă|CIORNĂ|Codul|SPATE|FAȚĂ|lei|€|undefined/;
    const dto = ownProduction({ machine: { dialect: 'WEEKE', bandLengthMm: 200 } }, { versionNo: 4 });
    dto.model.parts.find((p) => p.id === 'C3-01')!.thickness = 36;
    dto.model.parts.find((p) => p.id === 'C3-02')!.cutLength = 0;
    dto.model.materials.push({ ...dto.model.materials.find((m) => m.id === 'spate')!, id: 'negru', name: 'HDF negru 3 mm' });
    Object.assign(dto.model.parts.find((p) => p.id === 'C3-20')!, { materialId: 'negru', materialName: 'HDF negru 3 mm' });
    show(dto, {}, 'en');
    expect(screen.getAllByTestId('files-sheet-note').map((n) => n.dataset.code).sort()).toEqual(['DOUBLED', 'NO_SIZE', 'SAME_TEXTURE']);
    const text = () => dto.model.materials.map((m) => m.name).reduce((s, own) => s.replaceAll(own, ''), document.body.textContent!);
    for (const id of ['MPR', 'CIX', 'KDT', 'DXF']) {
      await userEvent.selectOptions(screen.getByTestId('files-cnc-format'), id);
      expect(text().match(RO)?.[0], id).toBeUndefined();
    }
    await userEvent.click(screen.getByTestId('files-outside'));
    for (const id of ['sheet14-xls', 'sheet14-csv', 'optimik']) {
      await userEvent.selectOptions(screen.getByTestId('outside-cut-format'), id);
      expect(text().match(RO)?.[0], id).toBeUndefined();
      expect(screen.queryAllByText(MONEY), id).toEqual([]);
    }
  });

  it('fara regulile firmei nu apare nimic din toate astea', () => {
    show(sampleProduction({ versionNo: 4 }));
    for (const id of ['files-boards', 'files-sheet-note', 'files-cut-band-first', 'files-cnc-names', 'files-cnc-dialect', 'files-cnc-through-rule']) expect(screen.queryByTestId(id), id).toBeNull();
    expect([...(screen.getByTestId('files-cut-format') as HTMLSelectElement).options].map((o) => o.textContent)).toEqual(CUT_FORMATS.map((f) => T.cutLabels[f.id]));
    expect([...(screen.getByTestId('files-labels-order') as HTMLSelectElement).options].map((o) => o.textContent)).toContain(T.print.orders.SUPPLIER);
    expect(OWN_CABINETS).toHaveLength(3);
  });
});
