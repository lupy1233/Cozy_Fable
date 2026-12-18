import { BnrFeedError, ExchangeRateService, RATE_STALE_EVENT, daysBetween } from './exchange-rate.service';

// PO 2026-12-10 — cursul euro–leu de la BNR: scriere idempotenta pe data cursului, cursul vechi
// ramane la orice esec, audit doar la schimbare, un anunt pe zi cand cursul a ramas vechi.

/* eslint-disable @typescript-eslint/no-explicit-any */
type Any = any;

const FEED = (date: string, eur: string) =>
  `<DataSet><Body><Cube date="${date}"><Rate currency="EUR">${eur}</Rate><Rate currency="USD">4.9235</Rate></Cube></Body></DataSet>`;

function xmlResponse(body: string, status = 200): Response {
  return new Response(body, { status, headers: { 'content-type': 'text/xml' } });
}

function harness(stored: Record<string, string>) {
  const rows = new Map(Object.entries(stored));
  const systemSetting = {
    findMany: jest.fn(({ where }: Any) =>
      Promise.resolve((where.key.in as string[]).filter((k) => rows.has(k)).map((key) => ({ key, value: rows.get(key) }))),
    ),
    findUnique: jest.fn(({ where }: Any) =>
      Promise.resolve(rows.has(where.key) ? { key: where.key, value: rows.get(where.key) } : null),
    ),
    upsert: jest.fn(({ where, update }: Any) => {
      rows.set(where.key, update.value);
      return Promise.resolve({ key: where.key, value: update.value });
    }),
  };
  const tx: Any = { systemSetting, user: { findMany: jest.fn().mockResolvedValue([{ id: 'admin1' }, { id: 'admin2' }]) } };
  const prisma: Any = { systemSetting, $transaction: jest.fn((fn: (t: Any) => Promise<unknown>) => fn(tx)) };
  const audit: Any = { log: jest.fn().mockResolvedValue(undefined) };
  const outbox: Any = { record: jest.fn().mockResolvedValue(undefined) };
  const config: Any = { getOrThrow: jest.fn().mockReturnValue('https://curs.bnr.ro/nbrfxrates.xml') };
  return { service: new ExchangeRateService(prisma, audit, outbox, config), rows, audit, outbox, systemSetting };
}

describe('ExchangeRateService', () => {
  const fetchMock = jest.fn();
  const realFetch = global.fetch;
  beforeEach(() => {
    fetchMock.mockReset();
    global.fetch = fetchMock as Any;
  });
  afterAll(() => {
    global.fetch = realFetch;
  });

  it('curs nou → scrie cursul si data, o intrare in audit cu markerul jobului', async () => {
    fetchMock.mockResolvedValue(xmlResponse(FEED('2026-12-09', '5.3494')));
    const h = harness({ eur_ron_rate: '5.2', eur_ron_rate_date: '' });
    await expect(h.service.refreshFromBnr()).resolves.toEqual({ status: 'UPDATED', rate: 5.3494, date: '2026-12-09' });
    expect(h.rows.get('eur_ron_rate')).toBe('5.3494');
    expect(h.rows.get('eur_ron_rate_date')).toBe('2026-12-09');
    expect(h.audit.log).toHaveBeenCalledTimes(1);
    expect(h.audit.log).toHaveBeenCalledWith(expect.objectContaining({
      action: 'SETTING_UPDATED',
      entityId: 'eur_ron_rate',
      userAgent: 'bnr-rate',
      userId: null,
      before: { key: 'eur_ron_rate', value: '5.2' },
      after: { key: 'eur_ron_rate', value: '5.3494', date: '2026-12-09' },
    }));
  });

  it('fluxul e cerut fara urmarirea redirecturilor si cu limita de timp', async () => {
    fetchMock.mockResolvedValue(xmlResponse(FEED('2026-12-09', '5.3494')));
    await harness({}).service.refreshFromBnr();
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('https://curs.bnr.ro/nbrfxrates.xml');
    expect(init.redirect).toBe('error');
    expect(init.signal).toBeInstanceOf(AbortSignal);
  });

  it('acelasi curs din aceeasi zi → nimic scris, nimic in audit (rulari repetate)', async () => {
    fetchMock.mockImplementation(() => Promise.resolve(xmlResponse(FEED('2026-12-09', '5.3494'))));
    const h = harness({ eur_ron_rate: '5.2', eur_ron_rate_date: '' });
    await h.service.refreshFromBnr();
    await expect(h.service.refreshFromBnr()).resolves.toEqual({ status: 'UNCHANGED', rate: 5.3494, date: '2026-12-09' });
    expect(h.systemSetting.upsert).toHaveBeenCalledTimes(2); // doar prima rulare: curs + data
    expect(h.audit.log).toHaveBeenCalledTimes(1);
  });

  it('un curs scris de mana (fara data) e inlocuit la prima citire, chiar daca valoarea coincide', async () => {
    fetchMock.mockResolvedValue(xmlResponse(FEED('2026-12-09', '5.3494')));
    const h = harness({ eur_ron_rate: '5.3494', eur_ron_rate_date: '' });
    await expect(h.service.refreshFromBnr()).resolves.toMatchObject({ status: 'UPDATED' });
    expect(h.rows.get('eur_ron_rate_date')).toBe('2026-12-09');
  });

  it('un flux mai vechi decat cursul pastrat nu ne duce inapoi', async () => {
    fetchMock.mockResolvedValue(xmlResponse(FEED('2026-12-08', '5.3401')));
    const h = harness({ eur_ron_rate: '5.3494', eur_ron_rate_date: '2026-12-09' });
    await expect(h.service.refreshFromBnr()).resolves.toMatchObject({ status: 'UNCHANGED' });
    expect(h.rows.get('eur_ron_rate')).toBe('5.3494');
    expect(h.systemSetting.upsert).not.toHaveBeenCalled();
  });

  it('actualizarea ceruta de un admin ii poarta id-ul in audit', async () => {
    fetchMock.mockResolvedValue(xmlResponse(FEED('2026-12-09', '5.3494')));
    const h = harness({ eur_ron_rate: '5.2' });
    await h.service.refreshFromBnr({ userId: 'admin1' });
    expect(h.audit.log).toHaveBeenCalledWith(expect.objectContaining({ userId: 'admin1', role: 'ADMIN' }));
  });

  it.each([
    ['raspuns 502', () => Promise.resolve(xmlResponse('bad gateway', 502)), 'HTTP'],
    ['retea cazuta / redirect / timp depasit', () => Promise.reject(new TypeError('fetch failed')), 'NETWORK'],
    ['pagina HTML in loc de flux', () => Promise.resolve(xmlResponse('<html>BNR</html>')), 'FORMAT'],
    ['curs aberant in flux', () => Promise.resolve(xmlResponse(FEED('2026-12-09', '534.94'))), 'FORMAT'],
    ['document urias', () => Promise.resolve(xmlResponse('x'.repeat(300_000))), 'FORMAT'],
  ])('esec (%s) → cursul pastrat ramane neatins', async (_name, respond, reason) => {
    fetchMock.mockImplementation(respond);
    const h = harness({ eur_ron_rate: '5.3494', eur_ron_rate_date: '2026-12-09' });
    await expect(h.service.refreshFromBnr()).rejects.toMatchObject({ reason });
    await expect(h.service.refreshFromBnr()).rejects.toBeInstanceOf(BnrFeedError);
    expect(h.rows.get('eur_ron_rate')).toBe('5.3494');
    expect(h.rows.get('eur_ron_rate_date')).toBe('2026-12-09');
    expect(h.systemSetting.upsert).not.toHaveBeenCalled();
    expect(h.audit.log).not.toHaveBeenCalled();
  });

  describe('runDaily', () => {
    const now = new Date('2026-12-10T11:15:00Z'); // 13:15 Bucuresti

    it('citire reusita → fara anunt', async () => {
      fetchMock.mockResolvedValue(xmlResponse(FEED('2026-12-09', '5.3494')));
      const h = harness({ eur_ron_rate: '5.2', eur_ron_rate_date: '' });
      await expect(h.service.runDaily(now)).resolves.toMatchObject({ status: 'UPDATED' });
      expect(h.outbox.record).not.toHaveBeenCalled();
    });

    it('esec cu un curs inca proaspat (weekend, o zi libera) → arunca eroarea, fara anunt', async () => {
      fetchMock.mockRejectedValue(new TypeError('fetch failed'));
      const h = harness({ eur_ron_rate: '5.3494', eur_ron_rate_date: '2026-12-04' }); // 6 zile
      await expect(h.service.runDaily(now)).rejects.toBeInstanceOf(BnrFeedError);
      expect(h.outbox.record).not.toHaveBeenCalled();
    });

    it('curs ramas vechi → un anunt pe zi catre admini, apoi arunca eroarea ca jobul sa fie reluat', async () => {
      fetchMock.mockRejectedValue(new TypeError('fetch failed'));
      const h = harness({ eur_ron_rate: '5.3494', eur_ron_rate_date: '2026-12-03' }); // 7 zile
      await expect(h.service.runDaily(now)).rejects.toBeInstanceOf(BnrFeedError);
      expect(h.outbox.record).toHaveBeenCalledTimes(1);
      expect(h.outbox.record).toHaveBeenCalledWith(
        expect.anything(),
        `${RATE_STALE_EVENT}:2026-12-10`,
        RATE_STALE_EVENT,
        { checkedOn: '2026-12-10', rateDate: '2026-12-03', ageDays: 7 },
        ['admin1', 'admin2'],
      );
    });

    it('fluxul raspunde, dar BNR nu a mai publicat de mult → anunt, fara eroare', async () => {
      fetchMock.mockResolvedValue(xmlResponse(FEED('2026-12-01', '5.3300')));
      const h = harness({ eur_ron_rate: '5.3300', eur_ron_rate_date: '2026-12-01' });
      await expect(h.service.runDaily(now)).resolves.toMatchObject({ status: 'UNCHANGED' });
      expect(h.outbox.record).toHaveBeenCalledTimes(1);
    });

    it('nicio citire reusita vreodata + esec → anunt (cursul afisat nu vine de la BNR)', async () => {
      fetchMock.mockRejectedValue(new TypeError('fetch failed'));
      const h = harness({ eur_ron_rate: '5.2', eur_ron_rate_date: '' });
      await expect(h.service.runDaily(now)).rejects.toBeInstanceOf(BnrFeedError);
      expect(h.outbox.record).toHaveBeenCalledWith(
        expect.anything(), expect.any(String), RATE_STALE_EVENT,
        { checkedOn: '2026-12-10', rateDate: null, ageDays: null },
        expect.any(Array),
      );
    });
  });

  it('daysBetween numara zile calendaristice', () => {
    expect(daysBetween('2026-12-09', '2026-12-10')).toBe(1);
    expect(daysBetween('2026-12-31', '2027-01-02')).toBe(2);
    expect(daysBetween('2026-12-10', '2026-12-10')).toBe(0);
  });
});
