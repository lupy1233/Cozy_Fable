import { BNR_FEED_MAX_CHARS, isPlausibleEurRonRate, parseBnrEurRate } from './bnr-feed';

// Fluxul real BNR (curs.bnr.ro/nbrfxrates.xml) din 2026-12-09, scurtat la cateva monede.
const REAL_FEED = `<?xml version="1.0" encoding="utf-8"?>
<DataSet xmlns="https://www.bnr.ro/xsd" xmlns:xsi="https://www.w3.org/2001/XMLSchema-instance" xsi:schemaLocation="https://curs.bnr.ro/xsd/nbrfxrates.xsd"><Header><Publisher>National Bank of Romania</Publisher><PublishingDate>2026-12-09</PublishingDate><MessageType>DR</MessageType></Header><Body><Subject>Reference rates</Subject><OrigCurrency>RON</OrigCurrency><Cube date="2026-12-09"><Rate currency="AED">1.3406</Rate><Rate currency="DKK">0.7157</Rate><Rate currency="EGP">0.0910</Rate><Rate currency="EUR">5.3494</Rate><Rate currency="GBP">6.4126</Rate><Rate currency="HUF" multiplier="100">1.4520</Rate><Rate currency="USD">4.9235</Rate></Cube></Body></DataSet>`;

const feed = (cubes: string) => `<DataSet><Body>${cubes}</Body></DataSet>`;

describe('parseBnrEurRate', () => {
  it('citeste cursul euro si data din fluxul real', () => {
    expect(parseBnrEurRate(REAL_FEED)).toEqual({ rate: 5.3494, date: '2026-12-09' });
  });

  it('nu confunda euro cu alta moneda (USD, lira egipteana)', () => {
    const xml = feed('<Cube date="2026-12-09"><Rate currency="USD">4.9235</Rate><Rate currency="EGP">0.0910</Rate></Cube>');
    expect(parseBnrEurRate(xml)).toBeNull();
  });

  it('tine cont de multiplicator, daca BNR ar publica euro la 100 de unitati', () => {
    const xml = feed('<Cube date="2026-12-09"><Rate currency="EUR" multiplier="100">534.94</Rate></Cube>');
    expect(parseBnrEurRate(xml)).toEqual({ rate: 5.3494, date: '2026-12-09' });
  });

  it('din mai multe zile o alege pe cea mai noua', () => {
    const xml = feed(
      '<Cube date="2026-12-08"><Rate currency="EUR">5.3401</Rate></Cube>' +
      '<Cube date="2026-12-09"><Rate currency="EUR">5.3494</Rate></Cube>' +
      '<Cube date="2026-12-07"><Rate currency="EUR">5.3300</Rate></Cube>',
    );
    expect(parseBnrEurRate(xml)).toEqual({ rate: 5.3494, date: '2026-12-09' });
  });

  it.each([
    ['document gol', ''],
    ['pagina HTML in loc de flux (redirect spre prima pagina)', '<html><body>BNR</body></html>'],
    ['data imposibila', feed('<Cube date="2026-13-40"><Rate currency="EUR">5.3494</Rate></Cube>')],
    ['curs zero', feed('<Cube date="2026-12-09"><Rate currency="EUR">0.0000</Rate></Cube>')],
    ['curs aberant', feed('<Cube date="2026-12-09"><Rate currency="EUR">534.94</Rate></Cube>')],
    ['curs negativ', feed('<Cube date="2026-12-09"><Rate currency="EUR">-5.3494</Rate></Cube>')],
    ['curs care nu e numar', feed('<Cube date="2026-12-09"><Rate currency="EUR">abc</Rate></Cube>')],
    ['multiplicator zero', feed('<Cube date="2026-12-09"><Rate currency="EUR" multiplier="0">5.3494</Rate></Cube>')],
  ])('respinge: %s', (_name, xml) => {
    expect(parseBnrEurRate(xml)).toBeNull();
  });

  it('respinge un document mult mai mare decat fluxul BNR', () => {
    const xml = feed('<Cube date="2026-12-09"><Rate currency="EUR">5.3494</Rate></Cube>') + ' '.repeat(BNR_FEED_MAX_CHARS);
    expect(parseBnrEurRate(xml)).toBeNull();
  });
});

describe('isPlausibleEurRonRate', () => {
  it.each([1, 4.5, 5.3494, 20])('accepta %p', (v) => expect(isPlausibleEurRonRate(v)).toBe(true));
  it.each([0, 0.99, 20.01, -5, NaN, Infinity])('respinge %p', (v) => expect(isPlausibleEurRonRate(v)).toBe(false));
});
