'use client';

import type { Piece3dKind, StudioDraftData } from '@marketplace/shared';
import { useTranslations } from 'next-intl';
import { useEffect, useRef, useState } from 'react';
import { useStudioStore } from '@/stores/studio-store';
import { canStartFurnished, hasSampleFurniture, isSampleRoom, sampleRoom } from './sample-room';

/* Ce se vede la deschiderea Studioului. Cine vine prima data gaseste camera model; oricine are ceva al lui gaseste exact ce a lasat.
   Pana nu se stie care din doua, camera 3D nu se deseneaza: altfel s-ar vedea o clipa o camera goala. */

type Words = (kind: Piece3dKind) => string;
const put = ({ pieces, scenes, activeSceneId }: StudioDraftData) => useStudioStore.setState({ pieces, scenes, activeSceneId });

/** pune camera model daca omul n-are nimic al lui; intoarce daca a pus-o */
export function furnishFirstVisit(roomName: string, pieceName: Words): boolean {
  if (!canStartFurnished(useStudioStore.getState(), useStudioStore.getInitialState().scenes[0].room)) return false;
  put(sampleRoom(roomName, pieceName));
  return true;
}

export interface StudioStart { ready: boolean; furnished: boolean }

export function useStudioStart(): StudioStart {
  const t = useTranslations('Studio');
  const words = useRef(t);
  words.current = t;
  const [start, setStart] = useState<StudioStart>({ ready: false, furnished: false });
  useEffect(() => {
    // fara localStorage (date de site blocate) `persist` lipseste, iar un desen care nu se poate citi nu mai ajunge niciodata in memorie
    const saved = useStudioStore.persist as typeof useStudioStore.persist | undefined;
    let decided = false;
    const decide = () => {
      if (decided || (saved && !saved.hasHydrated() && !useStudioStore.getState().persistenceError)) return;
      // o singura data pe incarcare: reincarcarea facuta de alta fila nu mai schimba nimic
      decided = true;
      setStart({ ready: true, furnished: furnishFirstVisit(words.current('sample.room'), (kind) => words.current(`kinds.${kind}`)) });
    };
    decide();
    const stop = [saved?.onFinishHydration(decide), useStudioStore.subscribe(decide)];
    return () => stop.forEach((off) => off?.());
  }, []);
  return start;
}

/** Cartonasul primei vizite se inchide singur la prima schimbare din camera. Inchiderea scrie si ea in magazin, deci se cheama iar
    ascultatorul: a doua oara gaseste cartonasul inchis si se opreste. */
export function useSeenOnFirstChange(cardOpen: boolean): void {
  useEffect(() => {
    if (!cardOpen) return;
    const { scenes, pieces } = useStudioStore.getState();
    return useStudioStore.subscribe((s) => { if (!s.tutorialSeen && (s.scenes !== scenes || s.pieces !== pieces)) s.setTutorialSeen(true); });
  }, [cardOpen]);
}

/** „Incepe cu o camera goala”: camera de la inceput, cu numele in limba paginii. Pasul inapoi aduce camera model la loc. */
export function startEmpty(roomName: string): void {
  const store = useStudioStore.getState(), [room] = useStudioStore.getInitialState().scenes;
  store.loadSnapshot({ version: 3, pieces: {}, scenes: [{ ...room, name: roomName, placements: [], openings: [] }], activeSceneId: room.id });
  store.setTutorialSeen(true);
}

/** „Incep cu camera mea”, cand omul nu vrea sa trimita mobila model. Cat in Studio e doar camera model, ca la „Incepe cu o camera
    goala”. Daca omul a mai facut ceva (alti pereti, alta marime, alta camera, o piesa a lui), pleaca numai mobila model, restul
    ramane. Si aici un singur pas inapoi aduce totul la loc.
    Intoarce daca s-a golit chiar camera de pe ecran: in planul casei, mobila model poate fi in alta camera. */
export function startOwnRoom(roomName: string): boolean {
  const store = useStudioStore.getState();
  const sample = new Set(store.scenes.filter((s) => hasSampleFurniture(s, store.pieces)).map((s) => s.id));
  if (isSampleRoom(store)) startEmpty(roomName);
  else store.loadSnapshot({ ...store.snapshot(), scenes: store.scenes.map((s) => (sample.has(s.id) ? { ...s, placements: [] } : s)) });
  return sample.has(store.activeSceneId);
}
