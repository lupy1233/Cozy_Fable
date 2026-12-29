'use client';

import { useEffect, useState } from 'react';

// Mostra de lemn a finisajelor: aceeasi fibra ca pe piesa din 3D (showroom-wood), calculata o
// singura data pe pagina, pe procesor, in bucati de cateva milisecunde, ca butoanele sa raspunda
// intre timp. Fara al doilea context WebGL; merge si fara 3D. Pana e gata se vede culoarea simpla.

// 0,64 m de-a curmezisul fibrei si 2,56 m in lungul ei, din care o mostra arata cativa zeci de cm
const TONES = { width: 384, height: 192 };
const SAMPLE = { width: 176, height: 112 };

async function run<T>(steps: Generator<void, T>): Promise<T> {
  for (;;) {
    const until = performance.now() + 6;
    let step = steps.next();
    while (!step.done && performance.now() < until) step = steps.next();
    if (step.done) return step.value;
    await new Promise((resolve) => setTimeout(resolve));
  }
}

let tones: Promise<Uint8Array> | null = null;
const pictures = new Map<string, Promise<string | null>>();

async function draw(color: string): Promise<string | null> {
  const canvas = document.createElement('canvas');
  const context = canvas.getContext('2d');
  if (!context || typeof context.putImageData !== 'function') return null;
  const wood = await import('@/lib/ar/wood-image');
  tones ??= run(wood.woodTones(TONES.width, TONES.height));
  const pixels = await run(wood.woodPixels(await tones, color));
  const board = document.createElement('canvas');
  board.width = TONES.width;
  board.height = TONES.height;
  board.getContext('2d')!.putImageData(new ImageData(pixels, TONES.width, TONES.height), 0, 0);
  // fibra culcata: scandura se intoarce un sfert de cerc si se vede la marimea ei
  canvas.width = SAMPLE.width;
  canvas.height = SAMPLE.height;
  context.translate(SAMPLE.width, 0);
  context.rotate(Math.PI / 2);
  context.drawImage(board, 20, 0, 150, 120, 0, 0, SAMPLE.height, SAMPLE.width);
  return canvas.toDataURL('image/jpeg', 0.86);
}

export function woodSample(color: string): Promise<string | null> {
  let picture = pictures.get(color);
  if (!picture) {
    // un esec lasa culoarea simpla; urmatoarea deschidere a ecranului incearca din nou
    picture = draw(color).catch(() => { pictures.delete(color); return null; });
    pictures.set(color, picture);
  }
  return picture;
}

export function useWoodSample(color: string | null): string | null {
  const [picture, setPicture] = useState<{ color: string; url: string } | null>(null);
  useEffect(() => {
    if (!color) return;
    let gone = false;
    void woodSample(color).then((url) => { if (!gone && url) setPicture({ color, url }); });
    return () => { gone = true; };
  }, [color]);
  return picture && picture.color === color ? picture.url : null;
}
