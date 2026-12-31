import { expect as strict, test, type Locator, type Page } from '@playwright/test';
import en from '../src/messages/en.json';
import { mockGuestDraft } from './helpers/guided-request';

// Prima vizita in Studio: camera model, cartonasul ei, „Vezi in camera ta” pe telefoanele care pot si intrebarea de la trimitere.
const S = en.Studio;
// fara placa video (in CI) camera se deseneaza mult mai incet: aceleasi verificari, asteptate mai mult
const expect = strict.configure({ timeout: 30_000 });
const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/149.0.0.0 Mobile/15E148 Safari/604.1';

interface Saved { scenes: { room: { wallColor: string; depthM: number }; placements: unknown[] }[] }
const saved = (page: Page) => page.evaluate(() => JSON.parse(localStorage.getItem('mm_studio_v3')!).state as Saved);
const pieces = async (page: Page) => (await saved(page)).scenes.map((s) => s.placements.length);
const box = async (l: Locator) => (await l.boundingBox())!;

async function open(page: Page) {
  test.setTimeout(120_000);
  await page.goto('/en/studio', { waitUntil: 'domcontentloaded' });
  await expect(page.locator('canvas').first()).toBeVisible({ timeout: 60_000 });
}

test.describe('pe telefon', () => {
  test.beforeEach(async ({ page, isMobile }) => {
    test.skip(!isMobile, 'cartonasul si butonul de camera stau unul peste altul doar pe telefon');
    await page.route('**/api/v1/**', (route) => route.fulfill({ status: 401, json: { error: { code: 'UNAUTHORIZED', message: 'Guest' } } }));
  });
  const card = (page: Page) => page.getByTestId('studio-first-card');
  const camera = (page: Page) => page.getByTestId('ar-open');
  const orbit = (page: Page) => card(page).getByText(S.first.orbit, { exact: true });

  test.describe('iPhone', () => {
    test.use({ userAgent: IPHONE });
    // inaltimea ecranului si daca incape si al doilea rand al cartonasului
    for (const [width, height, roomy] of [[393, 659, false], [375, 667, false], [320, 568, false], [393, 852, true]] as const) {
      test(`the camera button is on screen from the first visit, above the card (${width} x ${height})`, async ({ page }) => {
        await page.setViewportSize({ width, height });
        await open(page);
        await expect(camera(page)).toBeVisible();
        await expect(card(page)).toBeVisible();
        const button = await box(camera(page)), first = await box(card(page));
        expect(button.y + button.height).toBeLessThanOrEqual(first.y);
        expect(first.y + first.height).toBeLessThanOrEqual(height);
        // pe un ecran scund cartonasul e mai scurt cu un rand, care ramane pentru cititoarele de ecran
        expect((await box(orbit(page))).height > 10).toBe(roomy);
        // deasupra lor ramane locul camerei desenate
        const top = await box(page.getByRole('button', { name: S.sendToRequest, exact: true }));
        expect(button.y - (top.y + top.height)).toBeGreaterThan(200);

        // acelasi buton, cu fisierul lui gata facut, ramane cand cartonasul se inchide
        const same = await camera(page).elementHandle();
        await card(page).getByRole('button', { name: S.tutorial.skipAll, exact: true }).click();
        await expect(card(page)).toBeHidden();
        const views = page.getByTestId('studio-view-bar');
        await expect(views).toBeVisible();
        expect(await same!.evaluate((el) => el.isConnected)).toBe(true);
        const after = await box(camera(page));
        expect(after.y + after.height).toBeLessThanOrEqual((await box(views)).y);
        expect(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)).toBe(false);
      });
    }
  });

  test('a phone without the camera view keeps the whole card', async ({ page }) => {
    await page.setViewportSize({ width: 393, height: 659 });
    await open(page);
    await expect(card(page)).toBeVisible();
    expect((await box(orbit(page))).height).toBeGreaterThan(10);
    await expect(camera(page)).toHaveCount(0);
  });
});

test('the untouched sample room goes into a request only after the visitor says so', async ({ page }) => {
  await mockGuestDraft(page);
  await open(page);
  const send = page.getByRole('button', { name: S.sendToRequest, exact: true });
  const ask = page.getByRole('dialog', { name: S.sample.ask.title, exact: true });
  await expect.poll(() => pieces(page)).toEqual([9]);

  // alti pereti sau camera facuta pe masura lui nu inseamna ca omul vrea mobila, chiar daca peretele mai apropiat a impins-o; cat e
  // intrebarea pe ecran, tastele nu ajung in camera din spate
  await page.getByRole('button', { name: S.workspace.room, exact: true }).click();
  await page.getByRole('button', { name: `${S.walls}: ${S.wallColours.CREM}`, exact: true }).click();
  await page.getByRole('spinbutton', { name: `${S.depth} (cm)`, exact: true }).fill('350');
  await page.keyboard.press('Enter');
  const room = async () => { const { wallColor, depthM } = (await saved(page)).scenes[0].room; return [wallColor, depthM]; };
  await expect.poll(room).toEqual(['CREM', 3.5]);
  await send.click();
  await expect(ask).toBeVisible();
  await page.keyboard.press('Control+z');
  await page.keyboard.press('Escape');
  await expect(ask).toBeHidden();
  expect(await room()).toEqual(['CREM', 3.5]);
  await expect(page).toHaveURL(/\/en\/studio$/);

  // „Incep cu camera mea”: mobila model pleaca, peretii si marimea alese raman, iar un pas inapoi o aduce la loc
  await send.click();
  await ask.getByRole('button', { name: S.sample.ask.own, exact: true }).click();
  await expect(page.getByText(S.first.emptied, { exact: true })).toBeVisible();
  await expect.poll(() => pieces(page)).toEqual([0]);
  expect(await room()).toEqual(['CREM', 3.5]);
  await page.getByRole('button', { name: S.undo, exact: true }).first().click();
  await expect.poll(() => pieces(page)).toEqual([9]);

  // „Trimite-o asa”: toate piesele intra in formular
  await send.click();
  await ask.getByRole('button', { name: S.sample.ask.send, exact: true }).click();
  await expect(page).toHaveURL(/\/en\/requests\/new/, { timeout: 60_000 });
  await expect.poll(() => page.evaluate(() => { const s = JSON.parse(localStorage.getItem('mm_configurator_v1')!).state; return [s.phase, s.startMode, s.roomInstances.length]; })).toEqual(['cart', 'STANDARD', 9]);
});

test('in the house plan, giving up the sample furniture leaves the open room as it was and the message says so', async ({ page }) => {
  await mockGuestDraft(page);
  await open(page);
  await expect.poll(() => pieces(page)).toEqual([9]);
  // a doua camera, a omului, cu o piesa in ea; apoi camerele se aseaza impreuna
  await page.getByRole('button', { name: S.workspace.room, exact: true }).click();
  await page.getByRole('button', { name: S.newScene, exact: true }).click();
  await page.getByRole('button', { name: S.workspace.furniture, exact: true }).click();
  await page.getByRole('button', { name: S.place, exact: true }).first().click();
  await expect.poll(() => pieces(page)).toEqual([9, 1]);
  await page.getByRole('button', { name: S.workspace.house, exact: true }).click();
  await page.getByRole('button', { name: S.house.enable, exact: true }).click();

  await page.getByRole('button', { name: S.sendToRequest, exact: true }).click();
  await page.getByRole('dialog', { name: S.sample.ask.title, exact: true }).getByRole('button', { name: S.sample.ask.own, exact: true }).click();
  const message = page.getByRole('listitem').filter({ hasText: S.first.emptiedHouse });
  await expect(message).toBeVisible();
  await expect(page.getByText(S.first.emptied, { exact: true })).toHaveCount(0);
  await expect.poll(() => pieces(page)).toEqual([0, 1]);
  await message.getByRole('button', { name: S.undo, exact: true }).click();
  await expect.poll(() => pieces(page)).toEqual([9, 1]);
});
