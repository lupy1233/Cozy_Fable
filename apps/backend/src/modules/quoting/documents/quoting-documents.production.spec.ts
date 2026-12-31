import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { priceSnapshot, production, resolveCatalog, sampleKitchenL, START_CONSTRUCTION, type EngineCatalog } from '@marketplace/pricing';
import type { DraftJob } from '@marketplace/pricing/dist/compute/draft-compute';
import { ERROR_CODES, QUOTING_DOCUMENT_KINDS, QUOTING_LABEL_ORDERS, QUOTING_PRICED_DOCUMENT_KINDS, QUOTING_PRODUCTION_SECTIONS, type QuotingDocumentKind, type QuotingDocumentOptions } from '@marketplace/shared';
import { BadRequestException, ServiceUnavailableException } from '@nestjs/common';
import { inlineEngineService } from '../../../test/engine-inline';
import { PdfBrowserHolder } from '../../billing/pdf-browser';
import { QuotingProductionService } from '../production/quoting-production.service';
import { QuotingProjectsService } from '../quoting-projects.service';
import { DOCUMENT_FONT_FAMILY } from './document-font';
import { withDocumentFont } from './quoting-documents.html';
import { PRODUCTION_PDF_CLOSE_MS, PRODUCTION_PDF_OPEN_MS, PRODUCTION_PDF_TIMEOUT_MS, QuotingDocumentsService, documentFilename, isPricedKind } from './quoting-documents.service';

/* docs/23 — fisele de productie si etichetele pieselor, fara Chrome si fara baza de date: numele fisierelor, ce intra in
   document (aceeasi intrare ca pagina de productie, deci aceeasi amprenta) si optiunile PDF-ului, doar pentru aceste feluri. */
// un document cere calcule intregi: pe serverul de CI, cu masurarea acoperirii, trec de cele 5 s implicite
jest.setTimeout(60_000);
type Rec = Record<string, unknown>;
const COMPANY = 'firma-1';
const LOGO = 'data:image/png;base64,iVBORw0KGgo=';

function harness(o: { logo?: string | null; frozen?: Rec; pdf?: () => Promise<Uint8Array>; hostile?: string } = {}) {
  const catalog = JSON.parse(readFileSync(join(__dirname, '../../../../../../packages/pricing/test/fixtures/catalog.snapshot.json'), 'utf8'));
  // fiecare text scris de firma (articole, camere, corpuri, id-urile lor, proiect, firma) cu acelasi continut ostil
  const bad = (text: unknown) => (o.hostile ? `${String(text)} ${o.hostile}` : String(text));
  if (o.hostile) for (const list of Object.values(catalog) as Rec[][]) if (Array.isArray(list)) for (const x of list) for (const k of ['nume', 'cod', 'brand', 'furnizor']) if (typeof x[k] === 'string') x[k] = bad(x[k]);
  const base = sampleKitchenL();
  const draft = !o.hostile
    ? base
    : { ...base, camere: base.camere.map((c) => ({ ...c, id: bad(c.id), nume: bad(c.nume) })), corpuri: base.corpuri.map((c) => ({ ...c, id: bad(c.id), cameraId: bad(c.cameraId), nume: bad(c.nume ?? c.tip) })) };
  const eng = { catalog, items: [], resolved: resolveCatalog(catalog, { recipeSet: 'v2' }), warnings: [] } as unknown as EngineCatalog;
  const project = { id: 'p1', companyId: COMPANY, number: bad('OF-2026-0007'), title: bad('Bucătărie <b>de probă</b>'), recipeSet: 'v2', deletedAt: null, draft };
  const version = { id: 'v3', projectId: 'p1', versionNo: 3, data: project.draft, priceSnapshot: { ...priceSnapshot(eng), ...o.frozen }, result: {}, createdAt: new Date('2026-07-22T22:30:00Z') };
  // antetul documentelor firmei are si date de contact: nu trec in documentele de productie
  const rules = { document: { header: { phone: '0700 000 000', email: 'posta-de-proba', address: 'Str. Exemplu 1' } }, production: { joinery: { frontMm: 60 } } };
  const prisma = {
    company: { findUnique: jest.fn(async () => ({ name: bad('Firmă de probă') })) },
    quotingProject: { findFirst: jest.fn(async () => project) },
    quotingProjectVersion: { findUnique: jest.fn(async () => version) },
    outboxEvent: { findFirst: jest.fn(async () => ({ id: 'deja-anuntat' })) },
    // versiunea are deja un document de acelasi fel: se inlocuieste, deci limita de fisiere nu se numara
    quotingDocument: { findUnique: jest.fn(async () => ({ id: 'd1' })) },
  };
  const resolver = { resolve: jest.fn(async () => eng), rulesRow: jest.fn(async () => rules), resolveWithRules: jest.fn(async () => ({ eng, rules })) };
  const { engine, jobs } = inlineEngineService();
  const projects = new QuotingProjectsService(prisma as never, resolver as never, engine);
  const logos = { logoDataUri: jest.fn(async () => (o.logo === undefined ? LOGO : o.logo)) };
  const documents = new QuotingDocumentsService(prisma as never, {} as never, projects, resolver as never, {} as never, engine, logos as never);
  const production = new QuotingProductionService(projects, resolver as never, engine);
  // Chrome inlocuit: tine paginile primite si optiunile cu care s-au randat
  const printed: { html: string; load: Rec; pdf: Rec; closed: boolean; js: boolean }[] = [];
  const browsers = {
    get: async () => ({
      newPage: async () => {
        const p = { html: '', load: {}, pdf: {}, closed: false, js: true };
        printed.push(p);
        return {
          setJavaScriptEnabled: async (on: boolean) => void (p.js = on),
          setContent: async (html: string, options: Rec) => void Object.assign(p, { html, load: options }),
          pdf: async (options: Rec) => {
            p.pdf = options;
            return o.pdf ? o.pdf() : new Uint8Array([37, 80, 68, 70]);
          },
          close: async () => void (p.closed = true),
        };
      },
    }),
    reset: jest.fn(async () => undefined),
    close: jest.fn(async () => undefined),
  };
  // documentele de productie au Chrome-ul lor; in proba, aceeasi inlocuire, numarata separat
  const productionBrowsers = { ...browsers, reset: jest.fn(async () => undefined), close: jest.fn(async () => undefined) };
  Object.assign(documents, { browsers, productionBrowsers });
  const ctx = { companyId: COMPANY, memberRole: 'EMPLOYEE_MANAGED', status: 'APPROVED', quotingAccess: 'READ_ONLY' } as never;
  type Build = (c: never, p: unknown, v: unknown, kind: QuotingDocumentKind, options?: QuotingDocumentOptions) => Promise<{ bytes: Buffer; mimeType: string; filename: string }>;
  const build = (kind: QuotingDocumentKind, options?: QuotingDocumentOptions) => (documents as unknown as { build: Build }).build(ctx, project, version, kind, options);
  return { build, documents, production, jobs, printed, browsers, productionBrowsers, ctx, project, version, prisma };
}
type DocumentJob = Extract<DraftJob, { kind: 'productionDocument' }>;

describe('documentele de productie (docs/23)', () => {
  it('numele fisierelor: felurile noi au numele lor, cele vechi raman neschimbate', () => {
    expect(Object.fromEntries(QUOTING_DOCUMENT_KINDS.map((k) => [k, documentFilename('OF-2026-0007', 3, k)]))).toEqual({
      offer_pdf: 'OF-2026-0007-v3-oferta.pdf',
      cut_list_csv: 'OF-2026-0007-v3-lista-debitare.csv',
      cutting_plan_pdf: 'OF-2026-0007-v3-plan-taiere.pdf',
      labels_pdf: 'OF-2026-0007-v3-etichete.pdf',
      supplier_needs_csv: 'OF-2026-0007-v3-necesar-furnizori.csv',
      supplier_needs_priced_csv: 'OF-2026-0007-v3-necesar-furnizori-preturi.csv',
      production_sheets_pdf: 'OF-2026-0007-v3-fise-productie.pdf',
      production_labels_pdf: 'OF-2026-0007-v3-etichete-piese.pdf',
    });
  });

  it('numele fisierului spune ce s-a ales la tiparire; o optiune a altui fel nu schimba nimic', () => {
    const name = (kind: QuotingDocumentKind, options?: QuotingDocumentOptions) => documentFilename('OF-2026-0007', 3, kind, options).replace('OF-2026-0007-v3-', '');
    expect(QUOTING_LABEL_ORDERS.map((order) => name('production_labels_pdf', { labels: { order } }))).toEqual(['etichete-piese-pe-corpuri.pdf', 'etichete-piese-ordinea-taierii.pdf', 'etichete-piese-ordinea-furnizorului.pdf']);
    expect(name('production_labels_pdf', { labels: { cutSize: true } })).toBe('etichete-piese-pe-corpuri.pdf');
    expect(QUOTING_PRODUCTION_SECTIONS.map((x) => name('production_sheets_pdf', { sheets: [x] }))).toEqual(['fise-totaluri.pdf', 'fise-debitare.pdf', 'fise-montaj.pdf', 'fise-gaurire.pdf']);
    // aceleasi parti, acelasi nume, oricum au fost bifate
    expect([name('production_sheets_pdf', { sheets: ['DRILLING', 'SAW'] }), name('production_sheets_pdf', { sheets: ['SAW', 'DRILLING'] })]).toEqual(['fise-debitare-gaurire.pdf', 'fise-debitare-gaurire.pdf']);
    for (const kind of QUOTING_DOCUMENT_KINDS) for (const options of [{}, kind === 'production_labels_pdf' ? {} : { labels: { order: 'SAW' as const } }, kind === 'production_sheets_pdf' ? {} : { sheets: ['SAW' as const] }]) {
      expect(name(kind, options)).toBe(name(kind));
    }
  });

  it('listele de optiuni sunt aceleasi in cerere si in motor', () => {
    expect([...QUOTING_LABEL_ORDERS]).toEqual([...production.LABEL_ORDERS]);
    expect([...QUOTING_PRODUCTION_SECTIONS]).toEqual([...production.PRODUCTION_SECTIONS]);
  });

  it('ce s-a ales ajunge din cerere pana in pagina tiparita; fara alegere, lucrarea si pagina raman cele de dinainte', async () => {
    const h = harness();
    // cererea pana la fisier; incarcarea in storage si baza de date nu fac parte din proba
    const uploaded: { key: string }[] = [];
    Object.assign(h.documents, { storage: { putObject: async (key: string) => { uploaded.push({ key }); throw new Error('gata'); } } });
    const ask = (body: unknown) => h.documents.generate(h.ctx, 'u1', 'p1', 3, body).then(() => 'facut', (e: Error) => (e instanceof BadRequestException ? 'refuzat' : e.message));
    const last = () => ({ job: h.jobs[h.jobs.length - 1] as DocumentJob, html: h.printed[h.printed.length - 1].html, file: uploaded[uploaded.length - 1].key.split('/').pop() });

    expect(await ask({ kind: 'production_labels_pdf' })).toBe('gata');
    const plain = last();
    expect(['options' in plain.job, plain.file, plain.html.includes('<b>Placa 1</b>')]).toEqual([false, 'OF-2026-0007-v3-etichete-piese.pdf', false]);

    expect(await ask({ kind: 'production_labels_pdf', options: { labels: { order: 'SAW', cutSize: true, barcodeOnAll: true } } })).toBe('gata');
    const saw = last();
    expect(saw.job.options).toEqual({ labels: { order: 'SAW', cutSize: true, barcodeOnAll: true } });
    expect([saw.file, saw.html.includes('<b>Placa 1</b>'), saw.html.includes('class="saw"')]).toEqual(['OF-2026-0007-v3-etichete-piese-ordinea-taierii.pdf', true, true]);
    // in rest, aceeasi lucrare: aceleasi date, aceleasi reguli, acelasi antet
    expect({ ...saw.job, options: undefined }).toEqual({ ...plain.job, options: undefined });

    expect(await ask({ kind: 'production_sheets_pdf', options: { sheets: ['SAW'] } })).toBe('gata');
    const sheets = last();
    expect([sheets.job.options, sheets.file, sheets.html.includes('<h1>Debitare</h1>'), sheets.html.includes('Desenele de găurire')]).toEqual([{ sheets: ['SAW'] }, 'OF-2026-0007-v3-fise-debitare.pdf', true, false]);

    // optiunea altui document, o valoare necunoscuta: 400, inainte de orice calcul
    const before = h.jobs.length;
    for (const body of [{ kind: 'production_sheets_pdf', options: { labels: { order: 'SAW' } } }, { kind: 'offer_pdf', options: { sheets: ['SAW'] } }, { kind: 'production_labels_pdf', options: { labels: { order: 'PALLET' } } }, { kind: 'production_sheets_pdf', options: { sheets: [] } }]) {
      expect([body, await ask(body)]).toEqual([body, 'refuzat']);
    }
    expect(h.jobs.length).toBe(before);
  });

  it('nu sunt documente cu preturi: le genereaza si le vede orice membru', () => {
    for (const k of ['production_sheets_pdf', 'production_labels_pdf'] as const) {
      expect([k, isPricedKind(k), QUOTING_PRICED_DOCUMENT_KINDS.includes(k)]).toEqual([k, false, false]);
    }
  });

  it('fisele si etichetele se calculeaza din exact aceeasi intrare ca pagina de productie a versiunii (aceeasi amprenta)', async () => {
    for (const frozen of [{ production: { joinery: { frontMm: 45 } } }, { production: {} }, {}]) {
      const h = harness({ frozen });
      const page = await h.production.version(h.ctx, 'p1', 3);
      const sheets = await h.build('production_sheets_pdf');
      const labels = await h.build('production_labels_pdf');
      expect([sheets.filename, sheets.mimeType, labels.filename]).toEqual(['OF-2026-0007-v3-fise-productie.pdf', 'application/pdf', 'OF-2026-0007-v3-etichete-piese.pdf']);
      const [onPage, ...inFiles] = h.jobs as [Extract<DraftJob, { kind: 'production' }>, DocumentJob, DocumentJob];
      expect([onPage.kind, ...inFiles.map((j) => [j.kind, j.document])]).toEqual(['production', ['productionDocument', 'sheets'], ['productionDocument', 'labels']]);
      for (const j of inFiles) expect({ draft: j.draft, eng: j.eng, today: j.today, rules: j.rules }).toEqual({ draft: onPage.draft, eng: onPage.eng, today: onPage.today, rules: onPage.rules });
      // versiunea fara sectiune (de dinainte de docs/23) ia regulile de acum ale firmei; celelalte, pe ale lor
      expect([page.rulesSource, onPage.rules]).toEqual('production' in frozen ? ['VERSION', frozen.production] : ['COMPANY', { joinery: { frontMm: 60 } }]);
      expect(onPage.today).toBe('2026-07-23');
    }
  });

  it('antetul: numele si logo-ul firmei, proiectul, versiunea si ziua ei; fara contact si fara client', async () => {
    const h = harness();
    await h.build('production_sheets_pdf');
    const job = h.jobs[0] as DocumentJob;
    expect(job.info).toEqual({ projectNumber: 'OF-2026-0007', versionNo: 3, day: '2026-07-23', companyName: 'Firmă de probă', logoDataUri: LOGO });
    // logo-ul intra doar ca imagine raster incorporata (safeLogo): nimic din retea, nimic care poate rula cod
    for (const logo of [null, 'https://example.test/logo.png', 'data:image/svg+xml;base64,PHN2Zz4=', 'data:image/png;base64,AA"onload="x']) {
      const x = harness({ logo });
      await x.build('production_labels_pdf');
      expect([logo, (x.jobs[0] as DocumentJob).info.logoDataUri]).toEqual([logo, null]);
    }
  });

  it('PDF-ul de productie: coala din @page, fara margini in plus, timp marit; pagina primeste fontul documentelor', async () => {
    const h = harness();
    for (const kind of ['production_sheets_pdf', 'production_labels_pdf'] as const) {
      await h.build(kind);
      const p = h.printed[h.printed.length - 1];
      expect([kind, p.load]).toEqual([kind, { waitUntil: 'load', timeout: PRODUCTION_PDF_TIMEOUT_MS }]);
      expect([kind, p.pdf]).toEqual([kind, {
        format: 'A4', printBackground: true, preferCSSPageSize: true, tagged: false, timeout: PRODUCTION_PDF_TIMEOUT_MS,
        margin: { top: '0mm', bottom: '0mm', left: '0mm', right: '0mm' },
      }]);
      expect([kind, p.js, p.closed]).toEqual([kind, false, true]);
      expect(p.html).toContain(`font-family: "${DOCUMENT_FONT_FAMILY}"`);
    }
  });

  // pagina se deschide in Chrome-ul serverului: un text neescapat ar putea cere adrese din reteaua lui (imagine, iframe, CSS)
  it('textele firmei nu ajung marcaj in pagina: nicio eticheta, niciun atribut, niciun stil si nicio adresa din ele', async () => {
    const hostile = `"'><img src=http://ostil.invalid/a><iframe src=//ostil.invalid></style><script>x</script>&{}); } body { background: url(http://ostil.invalid/b) } /*`;
    const h = harness({ hostile });
    const papers: [QuotingDocumentKind, QuotingDocumentOptions?][] = [
      ['production_sheets_pdf'], ['production_labels_pdf'], ['production_sheets_pdf', { sheets: [...QUOTING_PRODUCTION_SECTIONS] }],
      ...QUOTING_LABEL_ORDERS.map((order): [QuotingDocumentKind, QuotingDocumentOptions] => ['production_labels_pdf', { labels: { order, cutSize: true, barcodeOnAll: true } }]),
    ];
    for (const [kind, options] of papers) {
      await h.build(kind, options);
      const { html } = h.printed[h.printed.length - 1];
      // control: textul chiar e in pagina, escapat
      expect([kind, html.includes('&gt;&lt;img src=http://ostil.invalid/a&gt;')]).toEqual([kind, true]);
      const styles = [...html.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>/g)].map((m) => m[1]);
      // un bloc de stil se citeste intreg, ca in browser; raman etichetele din afara lui
      const tags = [...html.matchAll(/<style\b[^>]*>[\s\S]*?<\/style>|<\/?[a-z][^\s/>]*(?:"[^"]*"|'[^']*'|[^'">])*>/gi)].map((m) => m[0]).filter((t) => !/^<style\b/i.test(t));
      // etichetele paginii sunt doar ale ei, iar textul firmei nu ajunge intr-o adresa, un stil sau un eveniment
      expect([kind, [...new Set(tags.map((t) => /^<\/?([a-z0-9]+)/i.exec(t)![1].toLowerCase()))].filter((t) => ['iframe', 'script', 'object', 'embed', 'link', 'base', 'form'].includes(t))]).toEqual([kind, []]);
      // atributele, luate pe rand cu valoarea lor intreaga (un `src=` dintr-un aria-label ramane text)
      const attributes = tags.flatMap((t) => [...t.matchAll(/\s([^\s=>"'/]+)\s*=\s*("[^"]*"|'[^']*'|[^\s"'>]+)/g)].map((m) => ({ name: m[1].toLowerCase(), value: m[2] })));
      expect([kind, attributes.filter((a) => /^(?:src|srcset|href|xlink:href|style|on.*)$/.test(a.name) && a.value.includes('ostil'))]).toEqual([kind, []]);
      // stilurile: ale paginii plus fontul documentelor; nicio adresa in afara celor incorporate
      expect([kind, styles.length, styles.filter((c) => /url\((?!data:)|<|@import/i.test(c)).length]).toEqual([kind, 2, 0]);
    }
  });

  it('celelalte documente se randeaza ca inainte: A4 cu marginile lor si timpul implicit', async () => {
    const h = harness();
    await h.build('labels_pdf');
    await h.documents.renderPdf('<html></html>');
    expect(h.printed.map((p) => [p.load, p.pdf])).toEqual(
      ['8mm', '14mm'].map((m) => [{ waitUntil: 'load' }, { format: 'A4', printBackground: true, preferCSSPageSize: false, margin: { top: m, bottom: m, left: m, right: m } }]),
    );
  });

  it('planul de taiere: la o versiune facuta dupa regulile firmei scrie cota la care se taie; la una veche, nota de atunci', async () => {
    const old = harness();
    await old.build('cutting_plan_pdf');
    const rules = { ...(old.version.priceSnapshot as unknown as { rules: Rec }).rules, construction: START_CONSTRUCTION };
    const own = harness({ frozen: { rules } });
    await own.build('cutting_plan_pdf');
    const notes = [old, own].map((h) => ['Dimensiuni brute de tăiere (fără cantul de 2 mm).', 'Cotele de tăiere sunt cele finite, minus cantul'].filter((n) => h.printed[0].html.includes(n)));
    expect(notes).toEqual([['Dimensiuni brute de tăiere (fără cantul de 2 mm).'], ['Cotele de tăiere sunt cele finite, minus cantul']]);
  });

  it('Chrome care nu termina la timp → 503 DOCUMENT_RENDER_FAILED, pagina inchisa si Chrome repornit', async () => {
    const h = harness({ pdf: () => Promise.reject(new Error('Timed out after waiting 150000ms')) });
    const e = await h.build('production_sheets_pdf').then(() => null, (x: unknown) => x);
    expect(e).toBeInstanceOf(ServiceUnavailableException);
    expect((e as ServiceUnavailableException).getResponse()).toMatchObject({ code: ERROR_CODES.DOCUMENT_RENDER_FAILED });
    expect(h.printed[0].closed).toBe(true);
    // doar Chrome-ul lor: ofertele care se fac in acel moment nu patesc nimic
    expect([h.productionBrowsers.reset.mock.calls.length, h.browsers.reset.mock.calls.length]).toEqual([1, 0]);
  });

  /* revizia din 25.12: un Chrome incremenit tinea randul tuturor firmelor peste 6 minute (180 s pagina, inca 180 s inchiderea) */
  it.each([
    ['nu mai deschide nicio pagina', () => new Promise(() => undefined), PRODUCTION_PDF_OPEN_MS],
    ['cade la mijloc si nu se mai inchide', async () => ({ setJavaScriptEnabled: async () => undefined, setContent: () => Promise.reject(new Error('Timed out')), close: () => new Promise(() => undefined) }), PRODUCTION_PDF_CLOSE_MS],
  ])('Chrome incremenit (%s): e oprit in cateva secunde, iar urmatoarea firma isi primeste documentul', async (_name, newPage, before) => {
    const h = harness();
    const kill = jest.fn();
    const frozen = { connected: true, newPage, close: () => new Promise(() => undefined), process: () => ({ pid: 2 ** 30, kill }) };
    const good = Object.assign(await h.browsers.get(), { connected: true, close: async () => undefined });
    const launch = jest.fn().mockResolvedValueOnce(frozen).mockResolvedValue(good);
    const holder = new PdfBrowserHolder(launch, PRODUCTION_PDF_CLOSE_MS);
    Object.assign(h.documents, { productionBrowsers: holder });
    type ProductionPdf = { productionPdf(companyId: string, html: () => Promise<string>): Promise<Buffer> };
    const ask = (company: string) => (h.documents as unknown as ProductionPdf).productionPdf(company, async () => '<html><head></head><body>fisa</body></html>');
    jest.useFakeTimers();
    try {
      const done: unknown[] = [];
      void ask('firma-a').catch((e: ServiceUnavailableException) => done.push((e.getResponse() as Rec).code));
      void ask('firma-b').then((pdf) => done.push(pdf.length));
      await jest.advanceTimersByTimeAsync(before - 100);
      expect([done, kill.mock.calls.length]).toEqual([[], 0]);
      await jest.advanceTimersByTimeAsync(PRODUCTION_PDF_CLOSE_MS + 200);
      expect(done.sort()).toEqual([4, ERROR_CODES.DOCUMENT_RENDER_FAILED]);
      expect([kill.mock.calls, launch.mock.calls.length]).toEqual([[['SIGKILL']], 2]);
    } finally {
      jest.useRealTimers();
    }
  });

  it('documentele de productie se fac pe rand; ofertele nu asteapta dupa ele, iar Chrome-ul lor se inchide la urma', async () => {
    const done: string[] = [];
    let running = 0, most = 0;
    const waits: (() => void)[] = [];
    const h = harness({
      pdf: async () => {
        most = Math.max(most, ++running);
        await new Promise<void>((resolve) => waits.push(resolve));
        running--;
        return new Uint8Array([37, 80, 68, 70]);
      },
    });
    const tick = () => new Promise((resolve) => setImmediate(resolve));
    const until = async (n: number) => { for (let i = 0; i < 200 && waits.length < n; i++) await tick(); };
    const first = h.build('production_sheets_pdf').then(() => done.push('fise'));
    await until(1);
    const second = h.build('production_labels_pdf').then(() => done.push('etichete'));
    for (let i = 0; i < 20; i++) await tick();
    // al doilea asteapta (nici nu si-a calculat pagina), o oferta trece imediat
    expect([waits.length, h.jobs.filter((j) => j.kind === 'productionDocument').length]).toEqual([1, 1]);
    // al treilea al aceleiasi firme e refuzat, ca la calcule: 503 cu reincercare
    const third = await h.build('production_labels_pdf').then(() => null, (e: unknown) => e);
    expect((third as ServiceUnavailableException).getResponse()).toMatchObject({ code: ERROR_CODES.QUOTING_ENGINE_BUSY, details: { reason: 'KEY_LIMIT' } });
    const offer = h.documents.renderPdf('<html></html>').then(() => done.push('oferta'));
    await until(2);
    waits[1]();
    await offer;
    expect([done, h.productionBrowsers.close.mock.calls.length]).toEqual([['oferta'], 0]);
    waits[0]();
    await first;
    await until(3);
    expect(h.productionBrowsers.close).not.toHaveBeenCalled();
    waits[2]();
    await second;
    expect([done, most, h.productionBrowsers.close.mock.calls.length, h.browsers.close.mock.calls.length]).toEqual([['oferta', 'fise', 'etichete'], 2, 1, 0]);
  });
});

describe('withDocumentFont', () => {
  it('fontul intra la sfarsitul capului paginii, dupa stilurile ei; o pagina fara cap il primeste la inceput', () => {
    const html = withDocumentFont('<!DOCTYPE html><html><head><style>body { font-family: Arial; }</style></head><body>ș</body></html>');
    expect(html.indexOf('font-family: Arial')).toBeLessThan(html.indexOf('@font-face'));
    expect(html).toMatch(/<\/style><\/head><body>ș<\/body><\/html>$/);
    expect(html.match(/<\/head>/g)).toHaveLength(1);
    expect(withDocumentFont('<p>ș</p>')).toMatch(/^<style>[\s\S]*<\/style><p>ș<\/p>$/);
  });
});
