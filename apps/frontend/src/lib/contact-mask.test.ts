import { CONTACT_MASK_TOKEN } from '@marketplace/shared';
import { expect, it } from 'vitest';
import { plainContactText } from './contact-mask';

it('semnul pus de server devine trei puncte, oriunde apare; restul textului ramane', () => {
  expect(plainContactText(`Bucătărie ${CONTACT_MASK_TOKEN}, sunați la ${CONTACT_MASK_TOKEN}`)).toBe('Bucătărie …, sunați la …');
  expect(plainContactText('Bucătărie în L')).toBe('Bucătărie în L');
});
