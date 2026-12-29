import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import en from '../../../messages/en.json';
import ro from '../../../messages/ro.json';

vi.mock('next-intl/server', async () => {
  const { createTranslator } = await import('next-intl');
  return {
    getTranslations: async ({ locale, namespace }: { locale: 'ro' | 'en'; namespace: 'Meta' }) =>
      createTranslator({ locale, namespace, messages: locale === 'en' ? en : ro }),
  };
});

const { homeShareImage, pageMetadata } = await import('./metadata');

type OpenGraph = { title?: string; images?: { url: string; width: number; height: number; alt: string }[] };
const og = async (locale: 'ro' | 'en', page: 'home' | 'partners') =>
  (await pageMetadata(locale, page, page === 'home' ? '/' : `/${page}`, { absoluteTitle: page === 'home' })).openGraph as OpenGraph;

describe('poza care insoteste linkul', () => {
  it.each([
    ['ro', '/og/og-home-ro.jpg', ro.Meta.pages.home.title],
    ['en', '/og/og-home-en.jpg', en.Meta.pages.home.title],
  ] as const)('%s: poza in limba paginii, cu titlul ei', async (locale, url, title) => {
    const { images, title: ogTitle } = await og(locale, 'home');
    expect(ogTitle).toBe(title);
    expect(images).toEqual([expect.objectContaining({ url, width: 1200, height: 630, alt: title })]);
  });

  it('si celelalte pagini publice pleaca cu poza, cu titlul lor', async () => {
    expect((await og('ro', 'partners')).images).toEqual([expect.objectContaining({ url: '/og/og-home-ro.jpg', alt: ro.Meta.pages.partners.title })]);
  });

  it.each(['ro', 'en'])('%s: fisierul exista, e JPEG de 1200x630 si are sub 300 kB', (locale) => {
    const file = readFileSync(join(process.cwd(), 'public', homeShareImage(locale).url));
    expect(file.length).toBeLessThan(300 * 1024);
    expect(file.readUInt16BE(0)).toBe(0xffd8);
    // cadrul imaginii (SOF0 / SOF2): inaltimea si latimea stau dupa 5 octeti
    const sof = [0xffc0, 0xffc2].map((m) => file.indexOf(Buffer.from([m >> 8, m & 0xff]))).filter((i) => i > 0)[0];
    expect([file.readUInt16BE(sof + 7), file.readUInt16BE(sof + 5)]).toEqual([1200, 630]);
  });
});

describe('titlurile din cautare si din fila', () => {
  it('studioul si formularul au titlul si descrierea lor, nu pe ale primei pagini', async () => {
    const studio = await pageMetadata('ro', 'studio', '/studio');
    expect(studio.title).toEqual({ absolute: 'Studio 3D: mobilează-ți camera · Cozy Home' });
    expect(studio.description).not.toBe(ro.Meta.pages.home.description);
    expect((await pageMetadata('ro', 'newRequest', '/requests/new')).title).toEqual({ absolute: 'Cerere nouă · Cozy Home' });
    expect((await pageMetadata('en', 'newRequest', '/requests/new')).title).toEqual({ absolute: 'New request · Cozy Home' });
  });

  it('nicio linie lunga in titluri si descrieri', () => {
    expect(JSON.stringify([ro.Meta, en.Meta])).not.toMatch(/[\u2013\u2014]/);
  });
});
