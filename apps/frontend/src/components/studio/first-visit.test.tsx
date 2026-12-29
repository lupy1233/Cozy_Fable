import { act, render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useStudioStore } from '@/stores/studio-store';
import en from '../../messages/en.json';
import ro from '../../messages/ro.json';
import { furnishFirstVisit, startEmpty, startOwnRoom, useSeenOnFirstChange, useStudioStart } from './first-visit';
import { isSampleRoom, SAMPLE_ROOM_ID } from './sample-room';

const first = useStudioStore.getInitialState();
const now = () => useStudioStore.getState();
const activeRoom = () => now().scenes.find((s) => s.id === now().activeSceneId)!;

beforeEach(() => {
  localStorage.clear();
  useStudioStore.setState({ ...first, tutorialSeen: false, persistenceError: false, recovery: null }, true);
});

function Page() {
  const { ready, furnished } = useStudioStart();
  return <p>{ready ? (furnished ? 'model' : 'a mea') : 'asteapta'}</p>;
}
const open = (messages: typeof ro = ro, locale = 'ro') => render(<NextIntlClientProvider locale={locale} messages={messages}><Page /></NextIntlClientProvider>);

describe('prima vizita in Studio', () => {
  it('gaseste camera model, cu numele in limba paginii', async () => {
    open();
    expect(await screen.findByText('model')).toBeTruthy();
    expect(activeRoom().name).toBe(ro.Studio.sample.room);
    expect(isSampleRoom(now())).toBe(true);
    // nu e un pas de anulat si nu inchide invitatia
    expect(now().history).toHaveLength(0);
    expect(now().tutorialSeen).toBe(false);
  });

  it('a doua vizita, in engleza, cu camera model neatinsa: aceeasi camera, cu nume englezesti', async () => {
    furnishFirstVisit('Living', (kind) => kind);
    open(en as unknown as typeof ro, 'en');
    expect(await screen.findByText('model')).toBeTruthy();
    expect(activeRoom().name).toBe(en.Studio.sample.room);
    expect(Object.values(now().pieces).map((p) => p.name)).toContain(en.Studio.kinds.SOFA);
  });

  it('un desen al omului ramane exact cum era, aceleasi obiecte', async () => {
    furnishFirstVisit('Living', (kind) => kind);
    act(() => now().movePlacement(activeRoom().placements[0].id, 0.4, 0.4));
    const { scenes, pieces } = now();
    open();
    expect(await screen.findByText('a mea')).toBeTruthy();
    expect(now().scenes).toBe(scenes);
    expect(now().pieces).toBe(pieces);
  });

  it('cine a inchis invitatia si si-a golit camera nu o gaseste mobilata la loc', async () => {
    act(() => startEmpty('Camera 1'));
    expect(now().tutorialSeen).toBe(true);
    const { scenes } = now();
    open();
    expect(await screen.findByText('a mea')).toBeTruthy();
    expect(now().scenes).toBe(scenes);
  });

  it('un desen salvat care nu se poate citi: pagina porneste, fara camera model peste el', async () => {
    useStudioStore.setState({ persistenceError: true });
    const { scenes } = now();
    open();
    expect(await screen.findByText('a mea')).toBeTruthy();
    expect(now().scenes).toBe(scenes);
  });
});

describe('cartonasul primei vizite', () => {
  function Card() {
    const open = !useStudioStore((s) => s.tutorialSeen);
    useSeenOnFirstChange(open);
    return <p>{open ? 'cartonas' : 'inchis'}</p>;
  }

  it('se inchide singur la prima schimbare din camera, o singura data', () => {
    furnishFirstVisit('Living', (kind) => kind);
    render(<Card />);
    expect(screen.getByText('cartonas')).toBeTruthy();
    // lumina, panoul sau piesa aleasa nu schimba camera
    act(() => now().setSelected(activeRoom().placements[0].id));
    expect(now().tutorialSeen).toBe(false);
    const heard = vi.fn(), stop = useStudioStore.subscribe(heard);
    act(() => { expect(now().movePlacement('loc-taburet', 0.5, 1.4)).toBe(true); });
    stop();
    expect(screen.getByText('inchis')).toBeTruthy();
    expect(now().tutorialSeen).toBe(true);
    // schimbarea si inchiderea: atat
    expect(heard).toHaveBeenCalledTimes(2);
  });

  it('si la golirea camerei', () => {
    furnishFirstVisit('Living', (kind) => kind);
    render(<Card />);
    act(() => startOwnRoom('Camera 1'));
    expect(screen.getByText('inchis')).toBeTruthy();
    expect(activeRoom().placements).toEqual([]);
  });
});

describe('„Incepe cu o camera goala”', () => {
  it('lasa o singura camera goala, cu numele obisnuit, iar pasul inapoi aduce camera model', () => {
    furnishFirstVisit('Living', (kind) => kind);
    startEmpty('Camera 1');
    expect(now().scenes).toHaveLength(1);
    expect(activeRoom()).toMatchObject({ name: 'Camera 1', placements: [], openings: [] });
    expect(activeRoom().id).not.toBe(SAMPLE_ROOM_ID);
    expect(now().pieces).toEqual({});
    now().undo();
    expect(isSampleRoom(now())).toBe(true);
  });
});

describe('„Incep cu camera mea”, din intrebarea de la trimitere', () => {
  beforeEach(() => furnishFirstVisit('Living', (kind) => kind));

  it('cu camera model neatinsa face ce face „Incepe cu o camera goala”', () => {
    startOwnRoom('Camera 1');
    const { scenes, pieces, activeSceneId, tutorialSeen } = now();
    now().undo();
    startEmpty('Camera 1');
    expect({ scenes, pieces, activeSceneId, tutorialSeen }).toEqual({ scenes: now().scenes, pieces: now().pieces, activeSceneId: now().activeSceneId, tutorialSeen: true });
    expect(activeRoom()).toMatchObject({ name: 'Camera 1', placements: [], openings: [] });
  });

  it('peretii si marimea alese de om raman: pleaca doar mobila model', () => {
    now().setRoom({ wallColor: 'CREM', wallHeightM: 2.8 });
    const { room, openings } = activeRoom(), { pieces } = now();
    startOwnRoom('Camera 1');
    expect(activeRoom()).toEqual({ id: SAMPLE_ROOM_ID, name: 'Living', room, openings, placements: [] });
    expect(now().pieces).toEqual(pieces);
    now().undo();
    expect(activeRoom().placements).toHaveLength(9);
    expect(activeRoom().room).toEqual(room);
  });

  it('in camera facuta pe masura omului pleaca toata mobila model, desi peretii au impins-o; marimea ramane', () => {
    now().setRoom({ depthM: 3.5 });
    now().setRoom({ depthM: 4 });
    const { room, placements } = activeRoom();
    startOwnRoom('Camera 1');
    expect([activeRoom().room, activeRoom().placements]).toEqual([room, []]);
    now().undo();
    expect([activeRoom().room, activeRoom().placements]).toEqual([room, placements]);
  });

  it('spune daca s-a golit chiar camera de pe ecran, ca mesajul de dupa sa fie adevarat', () => {
    expect(startOwnRoom('Camera 1')).toBe(true);
    now().undo();
    // in planul casei, mobila model e in alta camera decat cea deschisa, iar aceasta ramane cum era: goala sau cu mobila omului
    now().addScene('Dormitor');
    now().enableHouse();
    expect(startOwnRoom('Camera 1')).toBe(false);
    now().undo();
    now().placePiece('model-taburet');
    expect(startOwnRoom('Camera 1')).toBe(false);
    expect(now().scenes.map((s) => s.placements.length)).toEqual([0, 1]);
    // camera model, deschisa in planul casei
    now().undo();
    now().setActiveScene(SAMPLE_ROOM_ID);
    expect(startOwnRoom('Camera 1')).toBe(true);
    expect(now().scenes.map((s) => s.placements.length)).toEqual([0, 1]);
  });

  it('camerele omului nu se pierd', () => {
    now().addScene('Dormitor');
    const mine = activeRoom();
    now().placePiece('model-taburet');
    const placed = activeRoom().placements;
    expect(placed).toHaveLength(1);
    startOwnRoom('Camera 1');
    expect(now().scenes.map((s) => [s.name, s.placements.length])).toEqual([['Living', 0], ['Dormitor', 1]]);
    expect(now().scenes[1]).toEqual({ ...mine, placements: placed });
    expect(now().activeSceneId).toBe(mine.id);
  });
});
