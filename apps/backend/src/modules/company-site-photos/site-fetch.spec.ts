import * as http from 'node:http';
import type { AddressInfo } from 'node:net';
import { gzipSync } from 'node:zlib';
import { isFetchableUrl, isPublicAddress, SiteFetcher, SiteFetchError } from './site-fetch';
import { extractPageLinks, imageKey } from './site-html';

// D-E15-3: serverul de proba e „ostil”: redirectionari spre reteaua interna, corpuri prea mari, raspunsuri care nu se termina.
describe('isPublicAddress', () => {
  it.each([
    '127.0.0.1', '127.8.8.8', '0.0.0.0', '10.1.2.3', '172.16.0.1', '172.31.255.255', '192.168.1.1', '169.254.169.254',
    '100.64.0.1', '198.18.0.1', '224.0.0.1', '255.255.255.255',
    '::', '::1', '::ffff:127.0.0.1', '::ffff:8.8.8.8', '::ffff:7f00:1', 'fd12:3456::1', 'fc00::1', 'fe80::1', 'ff02::1',
    '64:ff9b::7f00:1', '2002:7f00:1::', '2001::1', '2001:db8::1', 'nu-e-ip', '',
  ])('refuza %s', (ip) => expect(isPublicAddress(ip)).toBe(false));

  it.each(['8.8.8.8', '172.32.0.1', '100.128.0.1', '2606:4700::1111', '2a00:1450::1'])('accepta %s', (ip) =>
    expect(isPublicAddress(ip)).toBe(true));
});

describe('isFetchableUrl', () => {
  it.each([
    'http://127.0.0.1/', 'http://2130706433/', 'http://0x7f000001/', 'http://017700000001/', 'http://[::1]/', 'http://localhost/',
    'http://redis.railway.internal/', 'http://imprimanta.local/', 'http://firma.ro:6379/', 'http://a:b@firma.ro/', 'ftp://firma.ro/', 'file:///etc/passwd',
  ])('refuza %s', (url) => expect(isFetchableUrl(new URL(url))).toBe(false));
  it('accepta un site obisnuit', () => expect(isFetchableUrl(new URL('https://firma.ro/portofoliu'))).toBe(true));
});

describe('SiteFetcher', () => {
  let server: http.Server;
  let port = 0;
  const hits: string[] = [];
  const addresses: Record<string, string[]> = {
    'firma.test': ['127.0.0.1'],
    'intern.test': ['10.0.0.5'],
    'amestec.test': ['8.8.8.8', '127.0.0.1'],
    'gol.test': [],
  };
  let resolved = 0;
  // doar firma.test are voie la serverul local; restul trec prin regula reala
  const fetcher = () =>
    new SiteFetcher({
      resolve: async (host) => {
        resolved += 1;
        if (!addresses[host]) throw new Error('ENOTFOUND');
        return addresses[host].map((address) => ({ address, family: 4 }));
      },
      isAllowedAddress: (ip, host) => host === 'firma.test' || isPublicAddress(ip),
      portFor: () => port,
    });
  const options = { maxBytes: 10_000, timeoutMs: 1500, accept: '*/*' };
  const reason = async (url: string, over: Partial<typeof options> = {}) => {
    try {
      await fetcher().get(url, { ...options, ...over });
      return 'OK';
    } catch (e) {
      expect(e).toBeInstanceOf(SiteFetchError);
      return (e as SiteFetchError).reason;
    }
  };

  beforeAll(async () => {
    server = http.createServer((req, res) => {
      hits.push(`${req.headers.host} ${req.url}`);
      const send = (status: number, headers: http.OutgoingHttpHeaders, body?: string | Buffer) => {
        res.writeHead(status, headers);
        res.end(body);
      };
      switch (req.url) {
        case '/ok': return send(200, { 'Content-Type': 'text/html' }, `<p>${req.headers.cookie ?? 'fara cookie'}</p>`);
        case '/mutat': return send(302, { Location: '/ok' });
        case '/spre-intern': return send(302, { Location: 'http://intern.test/secret' });
        case '/spre-ip': return send(302, { Location: 'http://127.0.0.1:3001/api/v1/health' });
        case '/spre-fisier': return send(302, { Location: 'file:///etc/passwd' });
        case '/cerc': return send(302, { Location: '/cerc' });
        case '/mare-declarat': return send(200, { 'Content-Length': 5_000_000 });
        case '/mare': {
          res.writeHead(200);
          const timer = setInterval(() => res.write(Buffer.alloc(4000)), 2);
          res.on('close', () => clearInterval(timer));
          return undefined;
        }
        case '/arhiva-bomba': return send(200, { 'Content-Encoding': 'gzip' }, gzipSync(Buffer.alloc(5_000_000)));
        case '/arhiva': return send(200, { 'Content-Encoding': 'gzip' }, gzipSync('salut'));
        case '/incet': res.writeHead(200); res.write('x'); return undefined;
        case '/taiat': res.writeHead(200, { 'Content-Length': 100 }); res.write('x'); setTimeout(() => res.destroy(), 20); return undefined;
        default: return send(404, {});
      }
    });
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
    port = (server.address() as AddressInfo).port;
  });
  afterAll(async () => {
    server.closeAllConnections();
    await new Promise((r) => server.close(r));
  });

  it('citeste pagina, urmeaza o redirectionare si dezarhiveaza', async () => {
    const page = await fetcher().get('http://firma.test/mutat', options);
    expect(page.url).toBe('http://firma.test/ok');
    expect(page.body.toString()).toContain('fara cookie');
    expect((await fetcher().get('http://firma.test/arhiva', options)).body.toString()).toBe('salut');
  });

  it.each([
    ['http://firma.test/spre-intern', 'BLOCKED_ADDRESS'],
    ['http://firma.test/spre-ip', 'BLOCKED_ADDRESS'],
    ['http://firma.test/spre-fisier', 'BLOCKED_ADDRESS'],
    ['http://intern.test/', 'BLOCKED_ADDRESS'],
    // macar o adresa interna → refuz, chiar daca prima e publica
    ['http://amestec.test/', 'BLOCKED_ADDRESS'],
    ['http://gol.test/', 'UNREACHABLE'],
    ['http://nu-exista.test/', 'UNREACHABLE'],
    ['http://firma.test/cerc', 'UNREACHABLE'],
    ['http://firma.test/lipsa', 'HTTP'],
    ['http://firma.test/mare-declarat', 'TOO_LARGE'],
    ['http://firma.test/mare', 'TOO_LARGE'],
    ['http://firma.test/arhiva-bomba', 'TOO_LARGE'],
    ['http://firma.test/taiat', 'UNREACHABLE'],
  ])('%s → %s', async (url, expected) => expect(await reason(url)).toBe(expected));

  it('un raspuns care nu se termina e oprit la timp', async () => {
    const started = Date.now();
    expect(await reason('http://firma.test/incet', { timeoutMs: 300 })).toBe('UNREACHABLE');
    expect(Date.now() - started).toBeLessThan(1400);
  });

  it('numele interne nu ajung niciodata la server, iar DNS-ul se intreaba o data pe conexiune', async () => {
    expect(hits.some((h) => h.startsWith('intern.test') || h.startsWith('amestec.test') || h.startsWith('127.'))).toBe(false);
    resolved = 0;
    await fetcher().get('http://firma.test/ok', options);
    expect(resolved).toBe(1);
  });
});

describe('extractPageLinks', () => {
  const page = 'https://www.firma.ro/acasa/';
  it('poze: varianta mare, o singura data, fara sigle si iconite', () => {
    const { images } = extractPageLinks(
      `<img src="/img/logo-alb.png"><img src='poza%20unu-300x200.jpg' srcset="poza%20unu-300x200.jpg 300w, poza%20unu-1600x900.jpg 1600w">
       <a href="/mari/bucatarie.jpg"><img src="/mari/bucatarie-150x150.jpg"></a>
       <img data-src="https://cdn.altul.com/x.webp?w=900&amp;q=80" src="data:image/gif;base64,AAAA"><img src="/a.svg">`,
      page,
    );
    expect(images).toEqual([
      'https://www.firma.ro/acasa/poza%20unu-1600x900.jpg',
      'https://www.firma.ro/mari/bucatarie.jpg',
      'https://cdn.altul.com/x.webp?w=900&q=80',
    ]);
  });

  it('pozele servite prin parametri raman separate; marimea nu conteaza', () => {
    const { images } = extractPageLinks(
      '<img srcset="/_next/image?url=%2Fa.jpg&amp;w=640&amp;q=75 640w, /_next/image?url=%2Fa.jpg&amp;w=1920&amp;q=75 1920w"><img src="/_next/image?url=%2Fb.jpg&amp;w=1920&amp;q=75">',
      page,
    );
    expect(images).toEqual(['https://www.firma.ro/_next/image?url=%2Fa.jpg&w=1920&q=75', 'https://www.firma.ro/_next/image?url=%2Fb.jpg&w=1920&q=75']);
    const key = (u: string) => imageKey(new URL(u));
    expect(key('https://firma.ro/x.jpg?w=300')).toBe(key('https://www.firma.ro/x.jpg'));
    expect(key('https://firma.ro/poza.php?id=7&w=300')).toBe(key('https://firma.ro/poza.php?id=7'));
    expect(key('https://firma.ro/poza.php?id=7')).not.toBe(key('https://firma.ro/poza.php?id=8'));
  });

  it('pagini: doar ale aceluiasi site, intai portofoliul', () => {
    const { pages } = extractPageLinks(
      `<a href="/contact">c</a><a href="https://firma.ro/portofoliu/">p</a><a href="https://altul.ro/portofoliu">x</a>
       <a href="javascript:alert(1)">j</a><a href="/pret.pdf">pdf</a><a href="/contact#sus">c2</a>`,
      page,
    );
    expect(pages).toEqual(['https://firma.ro/portofoliu/', 'https://www.firma.ro/contact']);
  });

  it('un HTML facut sa blocheze serverul se citeste repede', () => {
    const started = Date.now();
    extractPageLinks('<img '.repeat(400_000), page);
    extractPageLinks(`<img ${'a'.repeat(2_000_000)}>`, page);
    extractPageLinks(`<img ${'a '.repeat(3900)}>`.repeat(250), page);
    extractPageLinks(`<img ${'a="'.repeat(2600)}>`.repeat(250), page);
    extractPageLinks(`<img ${'a'.repeat(7900)}>`.repeat(250), page);
    expect(Date.now() - started).toBeLessThan(3000);
  });
});
