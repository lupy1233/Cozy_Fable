import { describe, expect, it } from 'vitest';
import { pickMessages, type MessageTree } from './pick-messages';

const ALL: MessageTree = {
  Nav: { home: 'Acasa' },
  Legal: { footer: { identity: 'Firma' }, terms: { title: 'Termeni', sections: { a: 'A' } } },
  Quoting: { logout: { ask: 'Iesi?' }, rules: { title: 'Reguli' } },
};

describe('pickMessages', () => {
  it('ia grupurile intregi si grupurile adanci, fara vecinii lor', () => {
    expect(pickMessages(ALL, ['Nav', 'Legal.footer', 'Quoting.logout'])).toEqual({
      Nav: { home: 'Acasa' },
      Legal: { footer: { identity: 'Firma' } },
      Quoting: { logout: { ask: 'Iesi?' } },
    });
  });

  it('doua grupuri adanci din acelasi loc raman impreuna', () => {
    expect(pickMessages(ALL, ['Legal.footer', 'Legal.terms.sections'])).toEqual({
      Legal: { footer: { identity: 'Firma' }, terms: { sections: { a: 'A' } } },
    });
  });

  it('un grup cuprins in altul nu il taie si nu schimba fisierul de texte', () => {
    const before = JSON.stringify(ALL);
    expect(pickMessages(ALL, ['Legal.footer', 'Legal'])).toEqual({ Legal: ALL.Legal });
    expect(JSON.stringify(ALL)).toBe(before);
  });

  it('un nume necunoscut e sarit', () => {
    expect(pickMessages(ALL, ['Nav', 'Lipsa', 'Nav2.x'])).toEqual({ Nav: { home: 'Acasa' } });
  });
});
