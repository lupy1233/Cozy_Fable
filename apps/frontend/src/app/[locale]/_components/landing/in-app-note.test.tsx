import { render } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { InAppNote } from './in-app-note';

const agent = (ua: string) => vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue(ua);
const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko)';
const shown = () => render(<InAppNote text="Deschide pagina în Safari." />).container.textContent;

afterEach(() => vi.restoreAllMocks());

describe('langa promisiunea „prin camera telefonului”', () => {
  it.each([
    ['Facebook pe iPhone', `${IPHONE} Mobile/15E148 [FBAN/FBIOS;FBAV/500.0]`],
    ['Instagram pe iPhone', `${IPHONE} Mobile/15E148 Instagram 360.0`],
    ['Facebook pe Android', 'Mozilla/5.0 (Linux; Android 15; Pixel 9; wv) AppleWebKit/537.36 Chrome/131.0 Mobile Safari/537.36 [FB_IAB/FB4A;FBAV/500.0]'],
  ])('%s: spune ca pagina trebuie deschisa in alt browser', (_name, ua) => {
    agent(ua);
    expect(shown()).toContain('Deschide pagina în Safari.');
  });

  it('in Safari si pe calculator nu apare nimic', () => {
    agent(`${IPHONE} Version/18.2 Mobile/15E148 Safari/604.1`);
    expect(shown()).toBe('');
    agent('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0 Safari/537.36');
    expect(shown()).toBe('');
  });
});
