import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

vi.mock('./renders.generated', () => ({
  RENDERS: {
    'kitchen-wide': { width: 2400, height: 1600, hash: 'aaaa1111', widths: [480, 1200, 2000], tone: '#c8b59a', blur: 'data:image/webp;base64,AAAA' },
    'kitchen-tall': { width: 1200, height: 1500, hash: 'bbbb2222', widths: [480, 800], tone: '#c8b59a' },
  },
}));

const { firstRender, hasRender, RenderPicture, renderUrl, SafeRender } = await import('./render-picture');
type Name = Parameters<typeof renderUrl>[0];
const WIDE = 'kitchen-wide' as Name;
const TALL = 'kitchen-tall' as Name;

describe('RenderPicture', () => {
  it('ofera AVIF, apoi WebP, pe toate latimile, si se incarca abia cand se apropie de ecran', () => {
    const { container } = render(<RenderPicture name={WIDE} alt="Bucătărie" sizes="50vw" />);
    const img = screen.getByRole('img', { name: 'Bucătărie' });
    expect(img.getAttribute('loading')).toBe('lazy');
    expect(img.getAttribute('width')).toBe('2400');
    expect(img.getAttribute('height')).toBe('1600');
    expect(img.getAttribute('srcset')).toBe(
      '/renders/kitchen-wide.aaaa1111.480.webp 480w, /renders/kitchen-wide.aaaa1111.1200.webp 1200w, /renders/kitchen-wide.aaaa1111.2000.webp 2000w',
    );
    const sources = [...container.querySelectorAll('source')];
    expect(sources).toHaveLength(1);
    expect(sources[0].getAttribute('type')).toBe('image/avif');
    expect(sources[0].getAttribute('srcset')).toContain('kitchen-wide.aaaa1111.1200.avif 1200w');
    expect(document.querySelector('link[rel="preload"]')).toBeNull();
  });

  it('pe telefon foloseste incadrarea inalta, iar imaginea principala se cere din capul paginii', () => {
    const { container } = render(<RenderPicture name={WIDE} phone={TALL} alt="" sizes="60vw" phoneSizes="100vw" priority />);
    const phone = [...container.querySelectorAll('source')].filter((s) => s.getAttribute('media') === '(max-width: 767px)');
    expect(phone.map((s) => s.getAttribute('type'))).toEqual(['image/avif', 'image/webp']);
    expect(phone[0].getAttribute('srcset')).toContain('kitchen-tall.bbbb2222.800.avif 800w');
    const img = container.querySelector('img');
    expect(img?.getAttribute('loading')).toBe('eager');
    expect(img?.getAttribute('alt')).toBe('');
    const preloads = [...document.querySelectorAll('link[rel="preload"][as="image"]')];
    expect(preloads.map((l) => l.getAttribute('media'))).toEqual(['(min-width: 768px)', '(max-width: 767px)']);
  });

  it('adresa pentru o latime = cel mai mic fisier destul de mare', () => {
    expect(renderUrl(WIDE, 600)).toBe('/renders/kitchen-wide.aaaa1111.1200.webp');
    expect(renderUrl(WIDE, 9000, 'avif')).toBe('/renders/kitchen-wide.aaaa1111.2000.avif');
  });
});

describe('SafeRender', () => {
  it('ia primul nume publicat si nu cade daca lipsesc toate', () => {
    const { container, rerender } = render(<SafeRender name={['room-kitchen', 'kitchen-wide']} phone="nu-exista" alt="" sizes="50vw" />);
    expect(container.querySelector('img')?.getAttribute('src')).toContain('kitchen-wide');
    expect(container.querySelector('source[media]')).toBeNull();
    rerender(<SafeRender name="nu-exista" alt="" sizes="50vw" fallback={<p>fără imagine</p>} />);
    expect(container.textContent).toBe('fără imagine');
    // nume mostenite de orice obiect: nu sunt imagini
    expect(hasRender('toString')).toBe(false);
    expect(firstRender(['constructor', 'kitchen-tall'])).toBe('kitchen-tall');
  });
});
