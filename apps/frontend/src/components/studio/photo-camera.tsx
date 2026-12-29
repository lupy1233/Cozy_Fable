'use client';

import { useThree } from '@react-three/fiber';
import { useEffect } from 'react';
import { PerspectiveCamera, type Object3D } from 'three';
import { DAYLIGHT } from './daylight';
import { lendCamera, photoFrame } from './studio-photo';
import { useStudioView } from './studio-view';

/* Poza camerei: ce se vede acum, la dimensiune dubla, fara semnele de lucru, cu numele si marimea ei sub imagine. Fara nicio
   sigla: e poza omului. */

/* banda cu numele camerei, in pixeli de ecran */
const BAND = 72;
const fontOf = (variable: string, fallback: string) => `${getComputedStyle(document.body).getPropertyValue(variable).trim() || fallback}, ${fallback}`;

export function PhotoCamera() {
  const get = useThree((s) => s.get);
  useEffect(() => lendCamera((words) => {
    const { gl, scene, camera, size } = get();
    if (gl.getContext().isContextLost() || size.width < 50 || size.height < 50) return null;
    const out = document.createElement('canvas'), ctx = out.getContext('2d');
    if (!ctx) return null;
    const helpers: Object3D[] = [];
    scene.traverse((o) => { if (o.visible && o.userData.helper) { o.visible = false; helpers.push(o); } });
    const lens = camera instanceof PerspectiveCamera ? camera : null, view = lens?.view?.enabled ? { ...lens.view } : null;
    const ratio = gl.getPixelRatio(), frame = photoFrame(size.width, size.height, window.devicePixelRatio);
    try {
      // barele nu sunt in poza: camera sta in mijloc
      lens?.clearViewOffset();
      gl.setPixelRatio(frame.k);
      gl.render(scene, camera);
      const shot = gl.domElement, k = shot.width / size.width, w = Math.round(frame.width * k), h = Math.round(frame.height * k), band = Math.round(BAND * k);
      out.width = w;
      out.height = h + band;
      const { backdrop, ink } = DAYLIGHT[useStudioView.getState().daytime];
      ctx.fillStyle = backdrop;
      ctx.fillRect(0, 0, w, h + band);
      ctx.drawImage(shot, Math.round((shot.width - w) / 2), Math.round((shot.height - h) / 2), w, h, 0, 0, w, h);
      ctx.textAlign = 'center';
      ctx.textBaseline = 'alphabetic';
      ctx.fillStyle = ink[0];
      ctx.font = `${Math.round(24 * k)}px ${fontOf('--font-serif', 'Georgia, serif')}`;
      ctx.fillText(words.name, w / 2, h + Math.round(24 * k), w - 32 * k);
      ctx.fillStyle = ink[1];
      ctx.font = `${Math.round(14 * k)}px ${fontOf('--font-sans', 'system-ui, sans-serif')}`;
      ctx.fillText(words.size, w / 2, h + Math.round(46 * k), w - 32 * k);
    } finally {
      helpers.forEach((o) => { o.visible = true; });
      if (lens && view) lens.setViewOffset(view.fullWidth, view.fullHeight, view.offsetX, view.offsetY, view.width, view.height);
      gl.setPixelRatio(ratio);
      gl.render(scene, camera);
    }
    return out;
  }), [get]);
  return null;
}
