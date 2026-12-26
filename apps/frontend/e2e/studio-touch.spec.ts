import { expect, test, type Page } from '@playwright/test';
import fixture from '../../../docs/implementation/house-demo-fixture.json';
import en from '../src/messages/en.json';

// Degetul pe telefon: ce tragi din panou cade unde il lasi (panoul se intoarce abia dupa), iar doua degete fac doar zoom.

type Point = { x: number; y: number; id?: number };
interface Saved { scenes: { placements: { id: string; x: number; z: number; rotation: number }[]; openings: unknown[] }[] }
const saved = (page: Page) => page.evaluate(() => (JSON.parse(localStorage.getItem('mm_studio_v3')!).state as unknown) as Saved);
const placements = async (page: Page) => (await saved(page)).scenes[0].placements;

async function fingers(page: Page) {
  const cdp = await page.context().newCDPSession(page);
  const send = (type: string, points: Point[]) => cdp.send('Input.dispatchTouchEvent', { type: type as 'touchStart', touchPoints: points.map((p, id) => ({ id, ...p })) });
  // toate degetele merg odata, in pasi mici, ca pe un ecran adevarat
  const move = async (from: Point[], to: Point[], steps = 12) => {
    for (let i = 1; i <= steps; i++) {
      await send('touchMove', from.map((p, k) => ({ x: p.x + ((to[k].x - p.x) * i) / steps, y: p.y + ((to[k].y - p.y) * i) / steps })));
      await page.waitForTimeout(16);
    }
  };
  return { send, move };
}

test.beforeEach(async ({ page, isMobile }) => {
  test.skip(!isMobile, 'gesturile cu degetul');
  test.setTimeout(120_000);
  await page.route('**/api/v1/**', (route) => route.fulfill({ status: 401, json: { error: { code: 'UNAUTHORIZED', message: 'Guest' } } }));
  await page.addInitScript((data) => {
    // patul in mijlocul camerei, singur
    const scenes = [{ ...data.scenes[0], openings: [], placements: [{ id: 'bed-here', pieceId: 'bed', x: 0, z: 0, rotation: 0 }] }];
    localStorage.setItem('mm_studio_v3', JSON.stringify({ version: 3, state: { pieces: data.pieces, scenes, activeSceneId: scenes[0].id, tutorialSeen: true, accountDraft: null, panelPos: null } }));
  }, fixture);
  await page.goto('/en/studio', { waitUntil: 'domcontentloaded' });
  await expect(page.locator('canvas').first()).toBeVisible({ timeout: 60_000 });
  await page.getByRole('button', { name: en.Studio.view.top, exact: true }).click();
  await page.waitForTimeout(900);
});

const middle = async (page: Page): Promise<Point> => {
  const box = (await page.locator('canvas').first().boundingBox())!;
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
};

test('a piece and a window dragged with the finger land where the panel stood', async ({ page }) => {
  const centre = await middle(page);
  const { send, move } = await fingers(page);

  await page.getByRole('button', { name: en.Studio.workspace.furniture, exact: true }).click();
  const panel = page.locator('#studio-tool-panel');
  const grip = panel.locator('li', { hasText: 'Nightstand' }).locator('[data-grab]');
  await grip.scrollIntoViewIfNeeded();
  const g = (await grip.boundingBox())!, box = (await panel.boundingBox())!;
  const from = { x: g.x + g.width / 2, y: g.y + g.height / 2 };
  const out = { x: Math.min(box.x + box.width + 30, page.viewportSize()!.width - 4), y: from.y };
  // coltul liber din spatele patului, acoperit de panou
  const corner = { x: centre.x - 110, y: centre.y - 120 };
  expect(corner.x > box.x && corner.x < box.x + box.width && corner.y > box.y && corner.y < box.y + box.height).toBe(true);
  await send('touchStart', [from]);
  await move([from], [out]);
  await move([out], [corner]);
  await page.waitForTimeout(150);
  await send('touchEnd', []);
  await expect.poll(async () => (await placements(page)).length).toBe(2);
  const [, stand] = await placements(page);
  expect(stand.x).toBeLessThan(0);
  expect(stand.z).toBeLessThan(0);

  await page.getByRole('button', { name: en.Studio.workspace.room, exact: true }).click();
  const opening = page.getByRole('button', { name: en.Studio.openings.WINDOW, exact: true });
  await opening.scrollIntoViewIfNeeded();
  const w = (await opening.boundingBox())!;
  const start = { x: w.x + w.width / 2, y: w.y + w.height / 2 };
  const edge = { x: page.viewportSize()!.width - 4, y: start.y };
  await send('touchStart', [start]);
  await move([start], [edge]);
  await move([edge], [centre]);
  await page.waitForTimeout(150);
  await send('touchEnd', []);
  await expect.poll(async () => (await saved(page)).scenes[0].openings.length).toBe(1);
});

test('two fingers on a piece zoom the view; one finger moves the piece', async ({ page }) => {
  const centre = await middle(page);
  const { send, move } = await fingers(page);
  const before = await placements(page);
  const a = { x: centre.x - 15, y: centre.y - 15 }, b = { x: centre.x + 35, y: centre.y + 35 };
  await send('touchStart', [a]);
  await page.waitForTimeout(30);
  await send('touchStart', [a, b]);
  await move([a, b], [{ x: a.x - 60, y: a.y - 60 }, { x: b.x + 60, y: b.y + 60 }]);
  await send('touchEnd', []);
  await page.waitForTimeout(400);
  expect(await placements(page)).toEqual(before);
  // zoom-ul nu alege piesa de sub deget
  await expect(page.getByRole('button', { name: en.Studio.workspace.minimizeSelection, exact: true })).toHaveCount(0);

  await page.getByRole('button', { name: en.Studio.view.top, exact: true }).click();
  await page.waitForTimeout(900);
  await send('touchStart', [centre]);
  await move([centre], [{ x: centre.x + 45, y: centre.y }]);
  await send('touchEnd', []);
  await expect.poll(async () => (await placements(page))[0].x).toBeGreaterThan(0.1);
});

const panel = (page: Page) => page.locator('#studio-tool-panel');
const library = (page: Page) => page.getByRole('button', { name: en.Studio.workspace.furniture, exact: true });
const libraryGrip = async (page: Page): Promise<Point> => {
  // imediat dupa incarcare butonul se vede, dar pagina inca nu asculta (in CI, secunde intregi): apasarea se repeta pana se deschide panoul
  await expect(async () => {
    if (!(await panel(page).isVisible())) await library(page).click();
    await expect(panel(page)).toBeVisible({ timeout: 500 });
  }).toPass({ timeout: 60_000 });
  const grip = panel(page).locator('li', { hasText: 'Nightstand' }).locator('[data-grab]');
  await grip.scrollIntoViewIfNeeded();
  const g = (await grip.boundingBox())!;
  return { x: g.x + g.width / 2, y: g.y + g.height / 2 };
};
// camera asculta: patul se trage cu un singur deget
async function bedMoves(page: Page, at: Point): Promise<void> {
  if (await panel(page).isVisible()) await library(page).click();
  await page.getByRole('button', { name: en.Studio.view.top, exact: true }).click();
  await page.waitForTimeout(900);
  const { send, move } = await fingers(page), before = (await placements(page))[0].x;
  await send('touchStart', [at]);
  await move([at], [{ x: at.x + 45, y: at.y }]);
  await send('touchEnd', []);
  await expect.poll(async () => (await placements(page))[0].x).toBeGreaterThan(before + 0.1);
}

test('a piece let go while another finger holds one in the room does not freeze the room', async ({ page }) => {
  // patul langa peretele din dreapta, unde panoul nu il acopera; fara magnet, ca sa mearga exact dupa deget
  await page.addInitScript(() => {
    const s = JSON.parse(localStorage.getItem('mm_studio_v3')!), [scene] = s.state.scenes;
    scene.placements[0].x = (scene.room.widthM - s.state.pieces.bed.config.widthM) / 2 - 0.05;
    s.state.magnet = false;
    localStorage.setItem('mm_studio_v3', JSON.stringify(s));
  });
  await page.reload({ waitUntil: 'domcontentloaded' });
  await expect(page.locator('canvas').first()).toBeVisible({ timeout: 60_000 });
  await page.getByRole('button', { name: en.Studio.view.top, exact: true }).click();
  await page.waitForTimeout(900);
  const centre = await middle(page);
  await libraryGrip(page);
  const box = (await panel(page).boundingBox())!, { send, move } = await fingers(page);
  const hold = { x: box.x + box.width + 10, y: centre.y }, wall = (await placements(page))[0].x;
  await send('touchStart', [hold]);
  await page.waitForTimeout(400);
  // patul ales isi arata fisa, iar panoul s-a micsorat: manerul unei piese care se vede acum
  const from = (await panel(page).evaluate((el) => {
    for (const grip of el.querySelectorAll('[data-grab]')) {
      const r = grip.getBoundingClientRect(), at = { x: r.x + r.width / 2, y: r.y + r.height / 2 };
      if (grip.contains(document.elementFromPoint(at.x, at.y))) return at;
    }
    return null;
  }))!;
  const edge = { x: page.viewportSize()!.width - 4, y: from.y };
  await send('touchStart', [hold, from]);
  await move([hold, from], [hold, edge]);
  await expect(page.locator('body')).toHaveCSS('cursor', 'grabbing');
  // al doilea deget se ridica (doar el); primul inca tine patul si il muta mai departe
  await send('touchEnd', [{ ...edge, id: 1 }]);
  await page.waitForTimeout(100);
  const left = { x: hold.x - 80, y: hold.y };
  await move([hold], [left]);
  await send('touchEnd', []);
  await expect.poll(async () => (await placements(page))[0].x).toBeLessThan(wall - 0.3);
  expect(await placements(page)).toHaveLength(1);
  await bedMoves(page, left);
});

test('a piece let go before the 3D view is ready does not stay in the hand', async ({ page }) => {
  let ready: () => void = () => undefined;
  const gate = new Promise<void>((resolve) => { ready = resolve; }), html = await (await page.request.get('/en/studio')).text();
  // bucatile de cod cerute dupa pornirea paginii (vederea 3D) stau la poarta
  await page.route('**/_next/static/chunks/**', async (route) => {
    if (!html.includes(new URL(route.request().url()).pathname)) await gate;
    await route.continue();
  });
  await page.reload({ waitUntil: 'domcontentloaded' });
  const from = await libraryGrip(page), { send, move } = await fingers(page), size = page.viewportSize()!, edge = { x: size.width - 4, y: from.y };
  expect(await page.locator('canvas').count()).toBe(0);
  await send('touchStart', [from]);
  await move([from], [edge]);
  await move([edge], [{ x: size.width / 2, y: size.height / 2 }]);
  await send('touchEnd', []);
  ready();
  await expect(page.locator('canvas').first()).toBeVisible({ timeout: 60_000 });
  await page.waitForTimeout(900);
  expect(await placements(page)).toHaveLength(1);
  await bedMoves(page, await middle(page));
});
