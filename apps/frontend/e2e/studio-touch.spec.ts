import { expect, test, type Page } from '@playwright/test';
import fixture from '../../../docs/implementation/house-demo-fixture.json';
import en from '../src/messages/en.json';

// Degetul pe telefon: ce tragi din panou cade unde il lasi (panoul se intoarce abia dupa), iar doua degete fac doar zoom.

type Point = { x: number; y: number };
interface Saved { scenes: { placements: { id: string; x: number; z: number; rotation: number }[]; openings: unknown[] }[] }
const saved = (page: Page) => page.evaluate(() => (JSON.parse(localStorage.getItem('mm_studio_v3')!).state as unknown) as Saved);
const placements = async (page: Page) => (await saved(page)).scenes[0].placements;

async function fingers(page: Page) {
  const cdp = await page.context().newCDPSession(page);
  const send = (type: string, points: Point[]) => cdp.send('Input.dispatchTouchEvent', { type: type as 'touchStart', touchPoints: points.map((p, id) => ({ ...p, id })) });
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
