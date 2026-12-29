import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NextIntlClientProvider } from 'next-intl';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { production } from '@marketplace/pricing';
import { STOPPED, cutProject } from '@/lib/quoting/cut-fixture';
import { CUT_FORMATS, saveFileChoices } from '@/lib/quoting/production-files';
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
