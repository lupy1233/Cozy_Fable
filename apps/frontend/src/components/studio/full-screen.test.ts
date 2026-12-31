import { describe, expect, it } from 'vitest';
import { onFullScreen, type FullScreenNow } from './full-screen';

const page = document.documentElement, camera = document.createElement('div');
const now = (part: Partial<FullScreenNow>) => onFullScreen({ element: null, was: page, page, wanted: false, busy: false, camera: false, ...part });

describe('ecranul complet al Studioului', () => {
  it('vederea camerei telefonului (Android) nu se inchide, oricum ar fi Studioul', () => {
    for (const wanted of [true, false]) expect(now({ element: camera, wanted, camera: true })).toBeNull();
  });

  it('cand camera se deschide din ecran complet, Studioul ramane mare si la intoarcere', () => {
    // browserul iese din ecranul nostru, intra camera, apoi se inchide si ea
    expect(now({ wanted: true, camera: true })).toBeNull();
    expect(now({ element: camera, was: null, wanted: true, camera: true })).toBeNull();
    expect(now({ was: camera, wanted: true })).toBeNull();
  });

  it('iesirea ceruta de om inchide si stratul; un Esc cheltuit pe altceva, nu', () => {
    expect(now({ wanted: true })).toBe('close');
    expect(now({ wanted: true, busy: true })).toBeNull();
  });

  it('daca omul s-a razgandit cat browserul intra, iese inapoi', () => {
    expect(now({ element: page, wanted: false })).toBe('leave');
    expect(now({ element: page, wanted: true })).toBeNull();
  });
});
