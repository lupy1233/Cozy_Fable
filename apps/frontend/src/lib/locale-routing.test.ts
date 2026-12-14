import { describe, expect, it } from 'vitest';
import { routesThroughIntl } from './locale-routing';

describe('routesThroughIntl', () => {
  it('trimite radacina si rutele cu limba prin next-intl', () => {
    expect(routesThroughIntl('/')).toBe(true);
    expect(routesThroughIntl('/ro')).toBe(true);
    expect(routesThroughIntl('/en/requests')).toBe(true);
  });

  it('PL-3: linkul public /f/<slug> fara limba trece prin next-intl (redirect spre /ro/f/<slug>, nu 404)', () => {
    expect(routesThroughIntl('/f/mobila-proba')).toBe(true);
    expect(routesThroughIntl('/f/mobila-proba/')).toBe(true);
  });

  it('restul rutelor fara limba merg mai departe neschimbate', () => {
    expect(routesThroughIntl('/xyz')).toBe(false);
    expect(routesThroughIntl('/f')).toBe(false);
    expect(routesThroughIntl('/f/a/b')).toBe(false);
    expect(routesThroughIntl('/footer')).toBe(false);
    expect(routesThroughIntl('/robots')).toBe(false);
  });
});
