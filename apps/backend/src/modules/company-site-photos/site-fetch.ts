import { lookup as dnsLookup, type LookupAddress } from 'node:dns';
import * as http from 'node:http';
import * as https from 'node:https';
import { BlockList, isIP, type LookupFunction } from 'node:net';
import { brotliDecompressSync, gunzipSync, inflateSync } from 'node:zlib';
import type { CompanySiteFailure } from '@marketplace/shared';

// D-E15-3: citirea unui site STRAIN de pe server. Adresa o scrie o firma, deci e date nesigure (SSRF): in containerul
// nostru asculta Nest pe 127.0.0.1:3001, iar baza, Redis si stocarea stau in reteaua privata. Reguli:
//  - doar http / https, porturile 80 / 443, doar nume de domeniu (niciodata o adresa IP scrisa direct);
//  - adresa IP se verifica in momentul conectarii, in `lookup`, si conexiunea merge exact pe ea (un DNS care raspunde
//    altceva a doua oara nu ajuta); daca macar o adresa a numelui nu e publica, conexiunea se refuza;
//  - redirectionarile se urmeaza de mana, putine, cu aceleasi verificari la fiecare pas;
//  - plafon de octeti (si dupa dezarhivare) si de timp; nu se trimit cookie-uri sau date de-ale noastre.

export class SiteFetchError extends Error {
  constructor(public readonly reason: CompanySiteFailure | 'TOO_LARGE' | 'HTTP') {
    super(`Site fetch failed (${reason})`);
  }
}

export interface SiteFetchOptions {
  maxBytes: number;
  timeoutMs: number;
  accept: string;
  signal?: AbortSignal;
}

export interface SiteFetchResult {
  url: string; // adresa finala, dupa redirectionari
  contentType: string;
  body: Buffer;
}

export type SiteResolver = (hostname: string) => Promise<LookupAddress[]>;

export interface SiteFetcherDeps {
  resolve?: SiteResolver;
  // doar pentru teste: serverul de proba asculta local, pe un port oarecare
  isAllowedAddress?: (address: string, hostname: string) => boolean;
  portFor?: (hostname: string) => number | undefined;
}

const MAX_REDIRECTS = 4;
export const SITE_USER_AGENT = 'CozyhomeBot/1.0 (+https://cozyhome.ro)';

const blockedV4 = new BlockList();
for (const [net, prefix] of [
  ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12],
  ['192.0.0.0', 24], ['192.0.2.0', 24], ['192.88.99.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15],
  ['198.51.100.0', 24], ['203.0.113.0', 24], ['224.0.0.0', 4], ['240.0.0.0', 4],
] as const) blockedV4.addSubnet(net, prefix, 'ipv4');

// IPv6: lista de permise (2000::/3), din care scoatem tunelurile care ascund o adresa IPv4 si adresele de documentatie
const globalV6 = new BlockList();
globalV6.addSubnet('2000::', 3, 'ipv6');
const blockedV6 = new BlockList();
for (const [net, prefix] of [['2001::', 23], ['2001:db8::', 32], ['2002::', 16], ['3fff::', 20]] as const) {
  blockedV6.addSubnet(net, prefix, 'ipv6');
}

export function isPublicAddress(address: string): boolean {
  const family = isIP(address);
  if (family === 4) return !blockedV4.check(address, 'ipv4');
  if (family === 6) return globalV6.check(address, 'ipv6') && !blockedV6.check(address, 'ipv6');
  return false;
}

export function isFetchableUrl(url: URL): boolean {
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return false;
  if (url.username || url.password || url.port) return false;
  const host = url.hostname;
  if (host.startsWith('[') || isIP(host) !== 0) return false;
  return host.includes('.') && !/\.(?:local|localhost|internal|lan|home|arpa)\.?$/i.test(host);
}

const systemResolve: SiteResolver = (hostname) =>
  new Promise((resolve, reject) => {
    dnsLookup(hostname, { all: true, verbatim: true }, (err, addresses) => (err ? reject(err) : resolve(addresses)));
  });

type Hop = { redirect: string } | { result: SiteFetchResult };

export class SiteFetcher {
  private readonly resolve: SiteResolver;
  private readonly allowed: (address: string, hostname: string) => boolean;
  private readonly portFor?: (hostname: string) => number | undefined;

  constructor(deps: SiteFetcherDeps = {}) {
    this.resolve = deps.resolve ?? systemResolve;
    this.allowed = deps.isAllowedAddress ?? isPublicAddress;
    this.portFor = deps.portFor;
  }

  async get(rawUrl: string, options: SiteFetchOptions): Promise<SiteFetchResult> {
    // un singur ceas pentru tot: DNS, redirectionari si corpul raspunsului
    const deadline = AbortSignal.timeout(options.timeoutMs);
    const signal = options.signal ? AbortSignal.any([deadline, options.signal]) : deadline;
    let url = this.parse(rawUrl);
    for (let hop = 0; hop <= MAX_REDIRECTS; hop += 1) {
      const step = await this.once(url, options, signal);
      if ('result' in step) return step.result;
      url = this.parse(step.redirect, url);
    }
    throw new SiteFetchError('UNREACHABLE');
  }

  private parse(raw: string, base?: URL): URL {
    let url: URL;
    try {
      url = new URL(raw, base);
    } catch {
      throw new SiteFetchError('UNREACHABLE');
    }
    if (!isFetchableUrl(url)) throw new SiteFetchError('BLOCKED_ADDRESS');
    return url;
  }

  // Numele → adrese verificate; conexiunea foloseste raspunsul de aici, fara o a doua cautare DNS.
  private readonly lookup: LookupFunction = (hostname, options, callback) => {
    const fail = (error: Error) => callback(error as NodeJS.ErrnoException, '', 4);
    this.resolve(hostname).then(
      (addresses) => {
        if (addresses.length === 0) return fail(new SiteFetchError('UNREACHABLE'));
        if (addresses.some((a) => !this.allowed(a.address, hostname))) return fail(new SiteFetchError('BLOCKED_ADDRESS'));
        if (options.all) return (callback as unknown as (e: null, a: LookupAddress[]) => void)(null, addresses);
        return callback(null, addresses[0].address, addresses[0].family);
      },
      () => fail(new SiteFetchError('UNREACHABLE')),
    );
  };

  private once(url: URL, options: SiteFetchOptions, signal: AbortSignal): Promise<Hop> {
    return new Promise<Hop>((resolve, reject) => {
      const fail = (error: unknown) => reject(error instanceof SiteFetchError ? error : new SiteFetchError('UNREACHABLE'));
      if (signal.aborted) return fail(null);
      const client = url.protocol === 'https:' ? https : http;
      const req = client.request(
        url,
        {
          method: 'GET',
          agent: false, // fara conexiuni pastrate intre firme
          lookup: this.lookup,
          port: this.portFor?.(url.hostname),
          signal,
          maxHeaderSize: 16 * 1024,
          headers: { 'User-Agent': SITE_USER_AGENT, Accept: options.accept, 'Accept-Encoding': 'gzip, deflate, br' },
        },
        (res) => {
          const status = res.statusCode ?? 0;
          if (status >= 300 && status < 400 && res.headers.location) {
            const redirect = res.headers.location;
            res.destroy();
            return resolve({ redirect });
          }
          if (status !== 200) {
            res.destroy();
            return fail(new SiteFetchError('HTTP'));
          }
          if (Number(res.headers['content-length']) > options.maxBytes) {
            res.destroy();
            return fail(new SiteFetchError('TOO_LARGE'));
          }
          const chunks: Buffer[] = [];
          let size = 0;
          res.on('data', (chunk: Buffer) => {
            size += chunk.length;
            if (size > options.maxBytes) {
              fail(new SiteFetchError('TOO_LARGE'));
              res.destroy();
              return;
            }
            chunks.push(chunk);
          });
          res.on('error', fail);
          res.on('aborted', () => fail(null));
          res.on('end', () => {
            try {
              const body = decode(Buffer.concat(chunks), res.headers['content-encoding'], options.maxBytes);
              resolve({ result: { url: url.href, contentType: String(res.headers['content-type'] ?? '').toLowerCase(), body } });
            } catch {
              fail(new SiteFetchError('TOO_LARGE'));
            }
          });
        },
      );
      req.on('error', fail);
      req.end();
    });
  }
}

// Dezarhivarea are acelasi plafon (o arhiva mica poate ascunde gigaocteti)
function decode(body: Buffer, encoding: string | undefined, maxOutputLength: number): Buffer {
  switch ((encoding ?? 'identity').trim().toLowerCase()) {
    case '':
    case 'identity':
      return body;
    case 'gzip':
    case 'x-gzip':
      return gunzipSync(body, { maxOutputLength });
    case 'deflate':
      return inflateSync(body, { maxOutputLength });
    case 'br':
      return brotliDecompressSync(body, { maxOutputLength });
    default:
      throw new Error('Unsupported content encoding');
  }
}
