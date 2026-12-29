import {
  AmbientLight, BufferAttribute, BufferGeometry, Color, DirectionalLight, Group, HemisphereLight, LinearSRGBColorSpace, Mesh, MeshBasicMaterial,
  MeshStandardMaterial, NeutralToneMapping, PCFShadowMap, PerspectiveCamera, PMREMGenerator, RepeatWrapping, RingGeometry, Scene, ShaderMaterial,
  Shape, ShapeGeometry, Sphere, SRGBColorSpace, Texture, Vector3, WebGLRenderer, WebGLRenderTarget,
} from 'three';
import { createContactShadowResources } from '@/components/configurator/piece3d/showroom-contact-shadow';
import { LAMP_COLOR, METAL_GAIN, ROOM } from '@/components/configurator/piece3d/showroom-gloss';
import { createStudioScene } from '@/components/configurator/piece3d/showroom-studio';
import type { ArMade } from '../ar-file';
import type { ArMesh } from '../ar-model';
import { ease, type Foot, type Place } from './place';

/* Ce se deseneaza peste camera telefonului: mobila la marimea ei, umbra de sub ea, cercul si conturul de pe podea. Cat omul alege
   locul, mobila se vede pe jumatate transparenta; asezata, e intreaga. Un desen al lui (alt canvas decat al paginii), nascut la
   apasare si eliberat cu totul la sfarsit. Culorile, reflexiile si lampile sunt cele din camera din pagina (showroom-rig), ca acelasi
   decor sa arate la fel; cand telefonul masoara lumina camerei, se apropie de ea. */

/** lumina masurata de telefon (modulul WebXR Lighting Estimation) */
export interface LightEstimate {
  sphericalHarmonicsCoefficients: ArrayLike<number>;
  primaryLightDirection: { x: number; y: number; z: number };
  primaryLightIntensity: { x: number; y: number; z: number };
}
/** ce se vede intr-un cadru */
export interface StageView {
  at: Place;
  floor: number;
  /** 1 = omul inca alege locul: ridicata putin si pe jumatate transparenta; 0 = asezata */
  lift: number;
  /** cercul si conturul: la prima asezare (lampa vine din partea omului) sau la o mutare */
  placing: 'first' | 'again' | null;
}

const LIFT_M = 0.045, VEIL = 0.45;
/* lampile camerei din pagina (showroom-rig.tsx), cu o parte din lampa mare trecuta in lumina din jur: fata luminata iese la fel, dar
   umbrele sunt blande, fiindca nu stim dinspre ce parte vine lumina in camera omului */
const LAMP = { from: new Vector3(0.7, 0.62, 1).normalize(), strength: 1 }, FILL = 0.35, AMBIENT = 1.05, BOUNCE = 1;
/* cat de tare trage lumina masurata: telefoanele o masoara fiecare in felul lui, iar mobila nu are voie sa iasa nici neagra, nici arsa */
const LIGHT = { white: 0.45, least: 0.62, most: 1.2, tint: 0.5, turn: 0.45, calm: 900 };
/* umbra, in metri: pana la ce inaltime conteaza mobila si cat iese in afara ei. Doua straturi: unul strans, inchis, chiar sub ea,
   si unul larg si slab, cat o palma in jur. Se estompeaza in pasi care cresc incet: un pas mare din prima lasa dungi */
const SHADE = { far: 0.9, margin: 0.75, tight: [0.004, 0.008, 0.015, 0.027], wide: [0.045, 0.07, 0.105], strength: 0.88, around: 0.42, print: 0.36, pixels: 512 };
const LINE = { gap: 0.03, thick: 0.022, edge: 0.009, corner: 0.05 };
/* placile de pe podea, una peste alta, la cate un milimetru: fara ele s-ar bate pe acelasi loc */
const layer = (n: number): number => 0.002 + n * 0.001;

const pause = (ms = 0) => new Promise<void>((go) => { setTimeout(go, ms); });
/* dupa ce placa video are cifrele, memoria telefonului nu le mai tine */
function forget(this: BufferAttribute): void { (this as { array: unknown }).array = null; }

/** conturul unui dreptunghi cu colturile rotunjite, de grosime `thick`, in planul podelei */
function frameGeometry(width: number, depth: number, thick: number, corner: number): ShapeGeometry {
  const path = (w: number, d: number, r: number) => new Shape().moveTo(-w + r, -d).lineTo(w - r, -d).quadraticCurveTo(w, -d, w, -d + r).lineTo(w, d - r).quadraticCurveTo(w, d, w - r, d).lineTo(-w + r, d).quadraticCurveTo(-w, d, -w, d - r).lineTo(-w, -d + r).quadraticCurveTo(-w, -d, -w + r, -d);
  const shape = path(width / 2 + thick, depth / 2 + thick, corner + thick);
  shape.holes.push(path(width / 2, depth / 2, corner));
  return new ShapeGeometry(shape, 6).rotateX(-Math.PI / 2) as ShapeGeometry;
}

/* forma mobilei pe podea: inchisa, cu ambele straturi, e umbra ei; alba si cu margine clara, e locul pe care il va ocupa */
const printOf = (tight: Texture, wide: Texture, color: number, alpha: string) => new ShaderMaterial({
  transparent: true, depthWrite: false,
  uniforms: { tight: { value: tight }, wide: { value: wide }, tint: { value: new Color().setHex(color, LinearSRGBColorSpace) }, strength: { value: 0 } },
  vertexShader: 'varying vec2 at; void main(){ at = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
  fragmentShader: `uniform sampler2D tight; uniform sampler2D wide; uniform vec3 tint; uniform float strength; varying vec2 at;
    void main(){ float t = texture2D(tight, at).a, w = texture2D(wide, at).a; gl_FragColor = vec4(tint, (${alpha}) * strength); }`,
});
type Lamp = AmbientLight | HemisphereLight | DirectionalLight;

export class Stage {
  private readonly renderer: WebGLRenderer;
  private readonly scene = new Scene();
  private readonly camera = new PerspectiveCamera(60, 1, 0.08, 40);
  /** mobila, cu fata spre +Z (asa vine, ar-file.ts); `ground` = ce sta lipit de podea in locul ei */
  private readonly furniture = new Group();
  private readonly ground = new Group();
  private readonly ring = new Group();
  private readonly outline = new Group();
  private readonly sun = new DirectionalLight(LAMP_COLOR, LAMP.strength);
  private readonly fills = [-1, 1].map(() => new DirectionalLight('#fafaff', FILL));
  private readonly power = new Map<Lamp, { strength: number; color: Color }>();
  private readonly materials: { material: MeshStandardMaterial; opacity: number }[] = [];
  private readonly owned: { dispose: () => void }[] = [];
  /** cat e transparenta, doar fata dinspre om se vede: adancimea se scrie intai */
  private readonly veil = new Group();
  private shade: ShaderMaterial | null = null;
  private print: ShaderMaterial | null = null;
  private reach = 1;
  private level = 1;
  private readonly cast = new Color(1, 1, 1);
  private readonly from = LAMP.from.clone();
  private lampYaw = 0;
  private seen = '';
  private gone = false;

  constructor(private readonly onLost: () => void = () => {}) {
    const canvas = document.createElement('canvas'), renderer = this.renderer = new WebGLRenderer({ canvas, alpha: true, antialias: true, powerPreference: 'high-performance' }), { scene } = this;
    canvas.addEventListener('webglcontextlost', this.lost);
    renderer.toneMapping = NeutralToneMapping;
    renderer.toneMappingExposure = ROOM.exposure;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = PCFShadowMap;
    renderer.shadowMap.autoUpdate = false;

    const generator = new PMREMGenerator(renderer), studio = createStudioScene(), light = generator.fromScene(studio.scene, 0.02);
    studio.dispose();
    generator.dispose();
    this.owned.push(light);
    scene.environment = light.texture;
    scene.environmentIntensity = ROOM.reflections;

    const { sun } = this;
    sun.castShadow = true;
    sun.shadow.mapSize.set(1024, 1024);
    Object.assign(sun.shadow, { radius: 7, bias: -0.0004, normalBias: 0.02 });
    this.owned.push(sun);
    for (const l of [sun, ...this.fills, new AmbientLight('#fffdf9', AMBIENT), new HemisphereLight('#bdb9b2', '#f5eee4', BOUNCE)]) {
      this.power.set(l, { strength: l.intensity, color: l.color.clone() });
      scene.add(l);
      if (l instanceof DirectionalLight) scene.add(l.target);
    }

    const { ring, outline, ground, furniture } = this;
    ring.add(this.flat(new RingGeometry(0.12, 0.19, 48).rotateX(-Math.PI / 2), '#1b130c', 0.4, 3), this.flat(new RingGeometry(0.134, 0.176, 48).rotateX(-Math.PI / 2), '#ffffff', 1, 4));
    ground.add(ring, outline);
    furniture.visible = false;
    scene.add(ground, furniture);
  }
  private readonly lost = (event: Event) => { event.preventDefault(); if (!this.gone) this.onLost(); };
  /* un semn pe podea, vazut si prin mobila; `n` = al catelea de jos in sus */
  private flat(geometry: BufferGeometry, color: string, opacity: number, n: number): Mesh {
    const material = new MeshBasicMaterial({ color, opacity, transparent: true, depthWrite: false, depthTest: false, toneMapped: false }), mesh = new Mesh(geometry, material);
    this.owned.push(geometry, material);
    mesh.position.y = layer(n);
    mesh.renderOrder = 10 + n;
    return mesh;
  }

  /* ------------------------------ sesiunea ------------------------------ */
  async enter(session: XRSession): Promise<void> {
    const { xr } = this.renderer;
    xr.enabled = true;
    xr.setReferenceSpaceType('local');
    await xr.setSession(session);
  }
  space(): XRReferenceSpace { return this.renderer.xr.getReferenceSpace()!; }
  loop(run: (time: number, frame: XRFrame) => void): void { this.renderer.xr.setAnimationLoop(run); }

  /* ------------------------------ mobila ------------------------------ */
  /** pune mobila pe scena, in bucati, cat camera merge deja; intoarce cat ocupa pe podea */
  async dress({ model, pictures }: ArMade): Promise<Foot> {
    const { renderer, furniture, veil, scene, camera } = this, body = new Group(), woods = new Map<string, Texture>();
    const depth = new MeshBasicMaterial({ colorWrite: false, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 2 });
    this.owned.push(depth);
    for (const [color, bytes] of pictures) woods.set(color, await this.wood(bytes));
    for (const mesh of model.meshes) {
      if (this.gone) break;
      const clear = mesh.look.opacity < 1, part = new Mesh(this.geometryOf(mesh, model.size), this.materialOf(mesh, woods.get(mesh.look.color)));
      part.castShadow = !clear;
      part.receiveShadow = true;
      part.renderOrder = clear ? 2 : 1;
      body.add(part);
      if (!clear) veil.add(new Mesh(part.geometry, depth));
      await pause();
    }
    const [w, h, d] = model.size, foot: Foot = { width: w, depth: d };
    if (this.gone) return foot;
    this.reach = Math.hypot(w, h, d) / 2 + 0.05;
    this.shadeOf(body, foot);
    furniture.add(veil, body);
    const { gap, thick, edge, corner } = LINE, inside = { width: foot.width + 2 * gap, depth: foot.depth + 2 * gap };
    this.outline.add(
      this.flat(frameGeometry(inside.width - 2 * edge, inside.depth - 2 * edge, thick + 2 * edge, corner), '#1b130c', 0.4, 1),
      this.flat(frameGeometry(inside.width, inside.depth, thick, corner), '#ffffff', 0.95, 2),
    );
    /* programele placii video se pregatesc acum, cat omul alege locul, nu la asezare */
    renderer.compile(scene, camera);
    while (!this.gone && renderer.info.programs?.some((p) => !(p as unknown as { isReady: () => boolean }).isReady())) await pause(16);
    furniture.visible = true;
    return foot;
  }
  private geometryOf({ points, normals, uvs, faces }: ArMesh, [w, h, d]: readonly [number, number, number]): BufferGeometry {
    const geometry = new BufferGeometry(), set = (name: string, numbers: number[], n: number) => geometry.setAttribute(name, new BufferAttribute(new Float32Array(numbers), n).onUpload(forget));
    set('position', points, 3);
    set('normal', normals, 3);
    if (uvs) set('uv', uvs, 2);
    geometry.setIndex(new BufferAttribute(points.length / 3 > 65_535 ? new Uint32Array(faces) : new Uint16Array(faces), 1).onUpload(forget));
    geometry.boundingSphere = new Sphere(new Vector3(0, h / 2, 0), Math.hypot(w, h, d) / 2 + 0.05);
    this.owned.push(geometry);
    return geometry;
  }
  private materialOf({ look }: ArMesh, wood: Texture | undefined): MeshStandardMaterial {
    const { color, roughness, metal, opacity } = look;
    /* mereu „transparent”: acelasi program si cat se alege locul, si dupa asezare */
    const material = new MeshStandardMaterial({ color: wood ? '#ffffff' : color, map: wood ?? null, roughness, metalness: metal, opacity, transparent: true, depthWrite: opacity === 1 });
    if (metal > 0.5) material.envMap = this.scene.environment;
    this.materials.push({ material, opacity });
    this.owned.push(material);
    return material;
  }
  private async wood(bytes: Uint8Array): Promise<Texture> {
    /* o poza decodata nu mai poate fi intoarsa la incarcare: vine intoarsa din decodare */
    const picture = await createImageBitmap(new Blob([bytes as Uint8Array<ArrayBuffer>], { type: 'image/jpeg' }), { imageOrientation: 'flipY' }), texture = new Texture(picture as unknown as HTMLImageElement);
    texture.flipY = false;
    texture.colorSpace = SRGBColorSpace;
    texture.wrapS = texture.wrapT = RepeatWrapping;
    texture.anisotropy = Math.min(8, this.renderer.capabilities.getMaxAnisotropy());
    texture.needsUpdate = true;
    this.owned.push(texture);
    if (!this.gone) this.renderer.initTexture(texture);
    picture.close();
    return texture;
  }
  /* umbra moale: mobila vazuta de jos, cu atat mai inchisa cu cat e mai aproape de podea, apoi estompata. Se face o data */
  private shadeOf(body: Group, { width, depth }: Foot): void {
    const { renderer } = this, size = Math.max(width, depth) + 2 * SHADE.margin, r = createContactShadowResources(size, SHADE.far, layer(0), SHADE.pixels, '#1f160e'), wide = new WebGLRenderTarget(SHADE.pixels, SHADE.pixels);
    const below = new Scene(), before = renderer.getRenderTarget(), live = renderer.xr.enabled, shadows = renderer.shadowMap.enabled;
    below.add(body);
    below.overrideMaterial = r.depth;
    /* cat merge camera, three ar desena si aici cu ochiul telefonului */
    renderer.xr.enabled = renderer.shadowMap.enabled = false;
    renderer.setRenderTarget(r.target);
    renderer.render(below, r.camera);
    const blur = (step: number, from: WebGLRenderTarget, to: WebGLRenderTarget) => {
      for (const [source, target, x, y] of [[from, r.scratch, 1, 0], [r.scratch, to, 0, 1]] as const) {
        r.blurMaterial.uniforms.source.value = source.texture;
        r.blurMaterial.uniforms.stepUv.value.set((x * step) / size, (y * step) / size);
        renderer.setRenderTarget(target);
        renderer.render(r.quad, r.quadCamera);
      }
    };
    for (const step of SHADE.tight) blur(step, r.target, r.target);
    SHADE.wide.forEach((step, i) => blur(step, i ? wide : r.target, wide));
    renderer.setRenderTarget(before);
    renderer.xr.enabled = live;
    renderer.shadowMap.enabled = shadows;
    for (const x of [r.scratch, r.depth, r.blurMaterial, r.quadGeometry, r.floorMaterial]) x.dispose();
    const maps = [r.target.texture, wide.texture] as const;
    const shade = this.shade = printOf(...maps, 0x1a120b, `1.0 - (1.0 - t * ${SHADE.strength}) * (1.0 - w * ${SHADE.around})`), print = this.print = printOf(...maps, 0xffffff, `smoothstep(0.35, 0.5, t) * ${SHADE.print}`);
    const under = new Mesh(r.floorGeometry, shade), place = new Mesh(r.floorGeometry, print);
    under.position.y = place.position.y = layer(0);
    print.depthTest = false;
    place.renderOrder = 10;
    this.owned.push(r.target, wide, r.floorGeometry, shade, print);
    this.ground.add(under, place);
  }

  /* ------------------------------ lumina ------------------------------ */
  /** apropie incet lumina de cea masurata de telefon; intoarce cat de tare a iesit (1 = lumina linistita din pagina) */
  light({ sphericalHarmonicsCoefficients: around, primaryLightIntensity: main, primaryLightDirection: from }: LightEstimate, dt: number): number {
    /* cat primeste o foaie alba: lumina din jur (primul coeficient) si o parte din lampa cea mai tare */
    const white = new Color(...([[0, main.x], [1, main.y], [2, main.z]] as const).map(([i, key]) => Math.max(0, around[i]) * 0.2821 + Math.max(0, key) * 0.25) as [number, number, number]);
    const sum = 0.2126 * white.r + 0.7152 * white.g + 0.0722 * white.b, go = ease(dt, LIGHT.calm);
    if (!(sum > 0) || !Number.isFinite(sum)) return this.level;
    const tint = (c: number) => Math.min(1.15, Math.max(0.85, 1 + (c / sum - 1) * LIGHT.tint));
    this.level += (Math.min(LIGHT.most, Math.max(LIGHT.least, Math.sqrt(sum / LIGHT.white))) - this.level) * go;
    this.cast.lerp(white.setRGB(tint(white.r), tint(white.g), tint(white.b)), go);
    /* lampa se trage doar pe jumatate spre lumina adevarata: venita toata din spate, fronturile ar ramane in intuneric */
    if (main.x + main.y + main.z > 0) this.from.lerp(this.lamp().lerp(new Vector3(from.x, Math.max(0.3, from.y), from.z).normalize(), LIGHT.turn).normalize(), go);
    return this.level;
  }
  /* lampa din pagina: din fata mobilei, putin din dreapta */
  private lamp(): Vector3 { return LAMP.from.clone().applyAxisAngle(new Vector3(0, 1, 0), this.lampYaw); }
  private shine(at: Vector3): void {
    const { scene, level, cast, power, sun, from, reach } = this;
    scene.environmentIntensity = ROOM.reflections * level;
    for (const { material } of this.materials) material.envMapIntensity = METAL_GAIN * ROOM.reflections * level;
    for (const [light, { strength, color }] of power) { light.intensity = strength * level; light.color.copy(color).multiply(cast); }
    sun.position.copy(at).addScaledVector(from, reach * 2 + 1);
    sun.target.position.copy(at);
    const lens = sun.shadow.camera;
    if (lens.right !== reach) { Object.assign(lens, { left: -reach, right: reach, bottom: -reach, top: reach, near: 0.5, far: reach * 3 + 1 }); lens.updateProjectionMatrix(); }
    this.fills.forEach((fill, i) => {
      const side = Math.atan2(-from.x, -from.z) + (i ? 0.87 : -0.87);
      fill.position.set(at.x + Math.sin(side) * 3, at.y + 1.5, at.z + Math.cos(side) * 3);
      fill.target.position.copy(at);
    });
  }

  /* ------------------------------ un cadru ------------------------------ */
  /** null = nu se stie unde e telefonul sau podeaua: se vede doar camera */
  draw(view: StageView | null): void {
    const { renderer, scene, camera, furniture, veil, ground, ring, outline, shade, print } = this;
    if (!view) { renderer.clear(); return; }
    const { at, floor, lift, placing } = view, up = lift < 0.01 ? 0 : lift;
    ground.position.set(at.x, floor, at.z);
    furniture.position.set(at.x, floor + up * LIFT_M, at.z);
    ground.rotation.y = furniture.rotation.y = at.yaw;
    ring.visible = outline.visible = placing !== null;
    veil.visible = up > 0;
    for (const { material, opacity } of this.materials) material.opacity = opacity * (1 - VEIL * up);
    if (shade) shade.uniforms.strength.value = 1 - up;
    if (print) print.uniforms.strength.value = up;
    /* la prima asezare lampa vine din partea omului; dupa aceea ramane pe loc, iar mobila se intoarce sub ea */
    if (placing === 'first' && Math.abs(at.yaw - this.lampYaw) > 0.001) { this.lampYaw = at.yaw; this.from.copy(this.lamp()); }
    this.shine(new Vector3(at.x, floor + this.reach * 0.6, at.z));
    /* umbrele de pe mobila se refac doar cand ea sau lumina s-a miscat */
    const now = [furniture.visible, at.x, at.z, at.yaw, floor, up, ...this.from].map((n) => Math.round(Number(n) * 200)).join();
    if (now !== this.seen) { this.seen = now; renderer.shadowMap.needsUpdate = true; }
    renderer.render(scene, camera);
  }

  dispose(): void {
    if (this.gone) return;
    this.gone = true;
    const { renderer } = this, canvas = renderer.domElement;
    renderer.xr.setAnimationLoop(null);
    for (const x of this.owned) x.dispose();
    this.scene.clear();
    renderer.dispose();
    canvas.removeEventListener('webglcontextlost', this.lost);
    /* telefonul tine putine desene 3D deodata: il da inapoi acum, nu cand isi aminteste browserul */
    renderer.forceContextLoss();
    canvas.width = canvas.height = 0;
  }
}
