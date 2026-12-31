import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { defaultPieceConfig, type StudioDraftData, type StudioRoom } from '@marketplace/shared';
import { NextIntlClientProvider } from 'next-intl';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { takeDraftContinue } from '@/components/configurator/draft-continue';
import { useConfiguratorStore } from '@/stores/configurator-store';
import { useStudioStore } from '@/stores/studio-store';
import ro from '../../messages/ro.json';
import { sampleRoom } from './sample-room';
import { SendToRequestButton } from './send-to-request';
import { useStudioView } from './studio-view';

// „Adauga in cerere”: mobila model, neatinsa, nu pleaca fara intrebare; orice alt desen pleaca direct, exact ca pana acum.
const push = vi.hoisted(() => vi.fn());
vi.mock('@/i18n/routing', () => ({ useRouter: () => ({ push }) }));

const s = ro.Studio, ask = s.sample.ask;
const firstStudio = useStudioStore.getInitialState(), firstRequest = useConfiguratorStore.getInitialState();
const studio = () => useStudioStore.getState(), request = () => useConfiguratorStore.getState();
const transfer = vi.fn(firstRequest.transferStudio);
const onOwnRoom = vi.fn();

const load = (data: StudioDraftData) => act(() => useStudioStore.setState({ pieces: data.pieces, scenes: data.scenes, activeSceneId: data.activeSceneId, house: data.house }));
const model = () => sampleRoom('Living', (kind) => s.kinds[kind], 1000);
const show = () => render(<NextIntlClientProvider locale="ro" messages={ro}><SendToRequestButton count={9} onOwnRoom={onOwnRoom} /></NextIntlClientProvider>);
const press = (name: string) => userEvent.click(screen.getByRole('button', { name }));
/* ce a intrat in cerere, fara id-urile facute pe loc */
const inRequest = () => request().roomInstances.map((r) => [r.roomType, r.answers.config3d, r.sourceStudio]);
const nothingSent = () => { expect(transfer).not.toHaveBeenCalled(); expect(request().roomInstances).toEqual([]); expect(push).not.toHaveBeenCalled(); };

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  vi.clearAllMocks();
  useStudioStore.setState(firstStudio, true);
  useConfiguratorStore.setState({ ...firstRequest, transferStudio: transfer }, true);
  useStudioView.setState({ sampleAgreed: false });
});

describe('dupa trimitere', () => {
  /* „Ai o cerere inceputa… incepi una noua?” ar sterge mobila trimisa cu o clipa inainte */
  it('formularul se deschide direct, fara sa intrebe daca o ia de la capat; o cerere inceputa ramane langa mobila noua', async () => {
    act(() => request().addRoom('KITCHEN'));
    load({ ...model(), scenes: model().scenes.map((scene) => ({ ...scene, placements: scene.placements.slice(1) })) });
    show();
    await press(s.sendToRequest);
    expect(push).toHaveBeenCalledWith('/requests/new');
    expect(takeDraftContinue()).toBe(true);
    expect(request().roomInstances[0].roomType).toBe('KITCHEN');
    expect(request().roomInstances.length).toBeGreaterThan(1);
  });
});

describe('camera model, neatinsa', () => {
  it('intreaba inainte sa trimita ceva; X si Escape nu trimit si nu schimba nimic', async () => {
    load(model());
    const { scenes, pieces } = studio();
    show();
    for (const close of [() => press(ro.Accessibility.close), () => userEvent.keyboard('{Escape}')]) {
      await press(s.sendToRequest);
      const dialog = await screen.findByRole('dialog', { name: ask.title });
      expect(dialog).toHaveTextContent(ask.body);
      nothingSent();
      await close();
      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
      nothingSent();
    }
    expect([studio().scenes, studio().pieces]).toEqual([scenes, pieces]);
    expect(onOwnRoom).not.toHaveBeenCalled();
  });

  it('„Trimite-o asa” trimite chiar desenul de pe ecran, ca pana acum, si nu mai intreaba a doua oara', async () => {
    load(model());
    show();
    await press(s.sendToRequest);
    await press(ask.send);
    expect(transfer.mock.calls).toEqual([[studio().snapshot()]]);
    expect(request().roomInstances).toHaveLength(9);
    expect(request().studioScenes?.map((x) => x.scene)).toEqual(model().scenes);
    expect([request().phase, request().startMode]).toEqual(['cart', 'STANDARD']);
    expect(push.mock.calls).toEqual([['/requests/new']]);
    expect(onOwnRoom).not.toHaveBeenCalled();

    const sent = inRequest();
    await press(s.sendToRequest);
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(push).toHaveBeenCalledTimes(2);
    expect(inRequest()).toEqual(sent);
  });

  it('„Incep cu camera mea” nu trimite nimic si lasa pagina sa faca loc camerei omului', async () => {
    load(model());
    show();
    await press(s.sendToRequest);
    await press(ask.own);
    expect(onOwnRoom).toHaveBeenCalledOnce();
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    nothingSent();
  });

  it('butonul plin e cel cu camera omului', async () => {
    load(model());
    show();
    await press(s.sendToRequest);
    expect(screen.getByRole('button', { name: ask.own })).toHaveClass('bg-walnut');
    expect(screen.getByRole('button', { name: ask.send })).not.toHaveClass('bg-walnut');
  });

  it('alti pereti, alta podea sau alta usa nu inseamna ca omul vrea mobila', async () => {
    const data = model();
    Object.assign(data.scenes[0], { name: 'Sufragerie', openings: [], room: { ...data.scenes[0].room, wallColor: 'CREM', floorColor: 'NUC' } });
    load(data);
    show();
    await press(s.sendToRequest);
    expect(await screen.findByRole('dialog', { name: ask.title })).toBeTruthy();
    nothingSent();
  });

  it('in planul casei pleaca toate camerele: intreaba si cand camera model nu e cea deschisa', async () => {
    const data = model(), [living] = data.scenes;
    const own = { id: 'dormitor', name: 'Dormitor', room: living.room, openings: [], placements: [{ id: 'pat', pieceId: 'pat', x: 0, z: 0, rotation: 0 as const }] };
    const pieces = { ...data.pieces, pat: { id: 'pat', name: 'Pat', kind: 'BED' as const, config: defaultPieceConfig('BED'), updatedAt: 1 } };
    load({ version: 3, pieces, scenes: [living, own], activeSceneId: own.id });
    show();
    // fara casa pleaca doar camera deschisa, a omului
    await press(s.sendToRequest);
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(inRequest()).toHaveLength(1);

    transfer.mockClear();
    act(() => studio().enableHouse());
    await press(s.sendToRequest);
    expect(await screen.findByRole('dialog', { name: ask.title })).toBeTruthy();
    expect(transfer).not.toHaveBeenCalled();
  });

  // peretii adusi mai aproape imping mobila, iar departati la loc nu o mai aduc inapoi (stores/studio-store.ts): nu omul a mutat-o
  const sizes: [string, Partial<StudioRoom>[]][] = [
    ['mai ingusta', [{ widthM: 4 }]],
    ['mai putin adanca', [{ depthM: 3.5 }]],
    ['cu cursorul tras prea departe si intors putin', [{ depthM: 3.7 }, { depthM: 3.4 }, { depthM: 3.5 }]],
    ['cu cursorul tras si adus inapoi la marimea dinainte', [{ depthM: 3.5 }, { depthM: 3.8 }]],
    ['intai mai mica, apoi mai mare decat la inceput', [{ widthM: 3.7 }, { depthM: 3.4 }, { widthM: 4.5 }, { depthM: 4.5 }]],
  ];
  it.each(sizes)('camera facuta pe masura omului, %s: intreaba la fel', async (_how, steps) => {
    load(model());
    const { placements } = studio().scenes[0];
    act(() => { for (const size of steps) expect(studio().setRoom(size)).toBe(true); });
    expect(studio().scenes[0].placements).not.toEqual(placements);
    show();
    await press(s.sendToRequest);
    expect(await screen.findByRole('dialog', { name: ask.title })).toBeTruthy();
    nothingSent();
  });
});

describe('desenul omului pleaca fara intrebare', () => {
  // 10 cm spre spatele camerei, din locul in care e acum
  const back = (id: string) => { const p = studio().scenes[0].placements.find((x) => x.id === id)!; expect(studio().movePlacement(id, p.x, p.z - 0.1)).toBe(true); };
  const changes: [string, () => void][] = [
    ['o piesa mutata', () => studio().movePlacement('loc-taburet', 0.5, 1.4)],
    // peretii au impins deja mobila; ce muta omul dupa aceea ramane alegerea lui
    ['o piesa mutata in camera mai mica', () => { studio().setRoom({ depthM: 3.5 }); back('loc-taburet'); }],
    ['o piesa mutata in camera adusa inapoi la marimea ei', () => { studio().setRoom({ depthM: 3.5 }); studio().setRoom({ depthM: 3.8 }); back('loc-taburet'); }],
    ['canapeaua trasa putin de la perete', () => studio().movePlacement('loc-canapea', -1.5, 0.6)],
    ['o piesa rotita', () => studio().rotatePlacement('loc-taburet')],
    ['o piesa scoasa', () => studio().removePlacement('loc-taburet')],
    ['o piesa de alta marime', () => { const p = studio().pieces['model-taburet']; studio().savePiece({ ...p, config: { ...p.config, widthM: 0.6, depthM: 0.6 } }); }],
  ];
  it.each(changes)('%s', async (_what, change) => {
    load(model());
    act(change);
    show();
    await press(s.sendToRequest);
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(transfer.mock.calls).toEqual([[studio().snapshot()]]);
    expect(push).toHaveBeenCalledWith('/requests/new');
  });

  it('o camera goala spune ce lipseste, ca pana acum', async () => {
    show();
    await press(s.sendToRequest);
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(transfer).toHaveBeenCalledOnce();
    expect(push).not.toHaveBeenCalled();
  });
});
