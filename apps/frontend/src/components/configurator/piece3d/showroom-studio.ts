import { BackSide, BoxGeometry, Color, Mesh, MeshBasicMaterial, PlaneGeometry, PMREMGenerator, Scene, Vector3, type Texture, type WebGLRenderer } from 'three';
import { bakeWood } from './showroom-wood';

/* Studioul foto reflectat de mobila: o camera calda si linistita, o lampa mare in fata stanga, doua benzi inguste care dau
   sclipirea de pe manere si muchii, o lumina moale de sus si un ecran inchis in dreapta, ca fetele lucioase sa aiba ce arata.
   Totul se construieste local (niciun fisier descarcat). Valorile peste 1 = suprafete care lumineaza. */

const ROOM_SIZE: [number, number, number] = [12, 7, 12];
const FOCUS = new Vector3(0, 0.8, 0);
type Card = { size: [number, number]; at: [number, number, number]; color: string; light: number };
const CARDS: readonly Card[] = [
  { size: [3.6, 2.8], at: [-4.2, 3.6, 3.2], color: '#fffaf3', light: 9 },
  { size: [0.7, 4.2], at: [4.8, 1.9, 2], color: '#ffffff', light: 8 },
  { size: [0.6, 4], at: [-3.4, 2, -4.6], color: '#fff9f1', light: 7 },
  { size: [3.2, 3.2], at: [0.4, 5.4, 0.2], color: '#fffcf7', light: 1.6 },
  { size: [2.6, 3.4], at: [2.6, 1.7, 5.4], color: '#4a3c30', light: 0.35 },
];

export function createStudioScene(): { scene: Scene; dispose: () => void } {
  const scene = new Scene(), owned: { dispose: () => void }[] = [];
  const lit = (color: string, light: number, inside = false) => {
    const m = new MeshBasicMaterial({ color: new Color(color).multiplyScalar(light), ...(inside ? { side: BackSide } : {}) });
    owned.push(m);
    return m;
  };
  const shellGeometry = new BoxGeometry(...ROOM_SIZE), wall = lit('#dad8d3', 0.85, true);
  owned.push(shellGeometry);
  const shell = new Mesh(shellGeometry, [wall, wall, lit('#f3efe8', 0.78, true), lit('#c7beb1', 0.7, true), wall, wall]);
  shell.position.y = 2.2;
  scene.add(shell);
  for (const { size, at, color, light } of CARDS) {
    const geometry = new PlaneGeometry(...size), card = new Mesh(geometry, lit(color, light));
    owned.push(geometry);
    card.position.set(...at);
    card.lookAt(FOCUS);
    scene.add(card);
  }
  return { scene, dispose: () => owned.forEach((x) => x.dispose()) };
}

/** aprinde studioul pentru un canvas: harta de reflexii si fibra lemnului (woodUniform) */
export function lightStudio(gl: WebGLRenderer): { environment: Texture; dispose: () => void } {
  const generator = new PMREMGenerator(gl), studio = createStudioScene(), target = generator.fromScene(studio.scene, 0.02), dropWood = bakeWood(gl);
  studio.dispose();
  generator.dispose();
  return { environment: target.texture, dispose: () => { dropWood(); target.dispose(); } };
}
