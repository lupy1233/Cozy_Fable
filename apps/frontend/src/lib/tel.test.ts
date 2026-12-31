import { expect, it } from 'vitest';
import { telHref } from './tel';

it('numarul scris de om devine o legatura care suna', () => {
  expect(telHref('0722 123.456')).toBe('tel:0722123456');
  expect(telHref('+40 (722) 123-456')).toBe('tel:+40722123456');
});
