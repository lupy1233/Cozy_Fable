import { expect, test } from '@playwright/test';
import fixture from '../../../docs/implementation/house-demo-fixture.json';
import en from '../src/messages/en.json';

// etapa 12: engleza britanica (Minimise); numele butoanelor se citesc din en.json
const S = en.Studio, W = S.workspace;

test('cancelled palette drags do not add openings and expanded selection stays in the workspace', async ({ page }) => {
  test.setTimeout(120_000);
  await page.route('**/api/v1/**', (route) => route.fulfill({ status: 401, contentType: 'application/json', body: JSON.stringify({ error: { code: 'UNAUTHORIZED', message: 'Guest' } }) }));
  await page.addInitScript((data) => {
    localStorage.setItem('mm_studio_v3', JSON.stringify({ version: 3, state: { ...data, tutorialSeen: true, accountDraft: null, panelPos: null } }));
  }, fixture);
  await page.goto('/en/studio', { waitUntil: 'domcontentloaded' });
  const workspace = page.getByTestId('studio-workspace');
  await expect(page.locator('canvas').first()).toBeVisible({ timeout: 60_000 });
  await page.getByRole('button', { name: 'Room', exact: true }).click();
  const opening = page.getByRole('button', { name: 'Window', exact: true });
  await opening.scrollIntoViewIfNeeded();
  const countOpenings = () => page.evaluate(() => JSON.parse(localStorage.getItem('mm_studio_v3')!).state.scenes[0].openings.length as number);
  const before = await countOpenings();
  const icon = (await opening.boundingBox())!;
  const x = icon.x + icon.width / 2, y = icon.y + icon.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 15, y, { steps: 3 });
  await page.mouse.move(x, y, { steps: 3 });
  await page.mouse.up();
  await expect.poll(countOpenings).toBe(before);
  await expect(page.getByRole('complementary', { name: W.roomTools, exact: true })).toBeVisible();
  await opening.press('Enter');
  await expect.poll(countOpenings).toBe(before + 1);

  const minimize = page.getByRole('button', { name: W.minimizeSelection, exact: true });
  await expect(minimize).toBeVisible();
  await minimize.click();
  await expect(page.getByRole('complementary', { name: W.roomTools, exact: true })).toBeVisible();
  await opening.press('Enter');
  await expect.poll(countOpenings).toBe(before + 2);
  const expand = page.getByRole('button', { name: W.expandSelection, exact: true });
  await expect(expand).toBeVisible();
  if (page.viewportSize()!.width < 1024) {
    const tools = (await page.getByRole('complementary', { name: W.roomTools, exact: true }).boundingBox())!;
    const selection = (await expand.locator('../..').boundingBox())!;
    expect(tools.y + tools.height).toBeLessThan(selection.y);
  }
  // de la tastatura: „ascunde” si „arată” sunt acelasi buton, focusul ramane pe el
  await page.getByRole('button', { name: W.hideTools, exact: true }).press('Enter');
  await expect(page.getByRole('button', { name: W.showTools, exact: true })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('button', { name: W.hideTools, exact: true })).toBeFocused();
  await expect(expand).toBeVisible();
  await expect(page.getByRole('complementary', { name: W.roomTools, exact: true })).toBeVisible();
  await page.getByRole('button', { name: W.minimizePanel, exact: true }).click();
  const grip = page.getByRole('button', { name: /^Drag to move the panel/ });
  const gripBounds = (await grip.boundingBox())!;
  const area = (await workspace.boundingBox())!;
  await page.mouse.move(gripBounds.x + gripBounds.width / 2, gripBounds.y + gripBounds.height / 2);
  await page.mouse.down();
  await page.mouse.move(area.x + area.width - 16, area.y + area.height - 95, { steps: 8 });
  await page.mouse.up();
  await page.getByRole('button', { name: W.expandSelection, exact: true }).click();
  await expect(minimize).toBeVisible();
  await expect.poll(async () => {
    const panel = (await grip.locator('..').boundingBox())!;
    return panel.x + panel.width <= area.x + area.width - 2 && panel.y + panel.height <= area.y + area.height - 76;
  }).toBe(true);

  const canvas = page.locator('canvas').first();
  const originalCanvas = await canvas.elementHandle();
  const originalBounds = (await canvas.boundingBox())!;
  await page.getByRole('button', { name: 'Fullscreen', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Exit fullscreen', exact: true })).toBeVisible();
  expect(await originalCanvas!.evaluate((element) => element.isConnected)).toBe(true);
  await expect.poll(async () => (await canvas.boundingBox())!.height).toBeGreaterThan(originalBounds.height);
  await page.getByRole('button', { name: 'Exit fullscreen', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Fullscreen', exact: true })).toBeVisible();
  expect(await originalCanvas!.evaluate((element) => element.isConnected)).toBe(true);
  await expect.poll(() => canvas.boundingBox()).toEqual(originalBounds);
});

test('while a window is open over the Studio, the keys do not reach the room behind it', async ({ page, isMobile }) => {
  test.skip(isMobile, 'fereastra „Vezi in camera ta” e pentru calculator; pe telefon e butonul adevarat');
  test.setTimeout(120_000);
  await page.route('**/api/v1/**', (route) => route.fulfill({ status: 401, contentType: 'application/json', body: JSON.stringify({ error: { code: 'UNAUTHORIZED', message: 'Guest' } }) }));
  await page.addInitScript((data) => {
    localStorage.setItem('mm_studio_v3', JSON.stringify({ version: 3, state: { ...data, tutorialSeen: true, accountDraft: null, panelPos: null } }));
  }, fixture);
  await page.goto('/en/studio', { waitUntil: 'domcontentloaded' });
  await expect(page.locator('canvas').first()).toBeVisible({ timeout: 60_000 });
  const wall = () => page.evaluate(() => JSON.parse(localStorage.getItem('mm_studio_v3')!).state.scenes[0].room.wallColor as string);
  const before = await wall();
  await page.getByRole('button', { name: W.room, exact: true }).click();
  await page.getByRole('button', { name: `${S.walls}: ${S.wallColours.CREM}`, exact: true }).click();
  // in CI placa video lipseste si un cadru dureaza mult
  const slow = { timeout: 30_000 };
  await expect.poll(wall, slow).toBe('CREM');

  await page.getByRole('button', { name: S.ar.open, exact: true }).click();
  const dialog = page.getByRole('dialog').filter({ hasText: S.ar.which });
  await expect(dialog).toBeVisible(slow);
  await page.keyboard.press('Control+z');
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden(slow);
  expect(await wall()).toBe('CREM');
  // cu fereastra inchisa, aceeasi tasta lucreaza din nou
  await page.keyboard.press('Control+z');
  await expect.poll(wall, slow).toBe(before);
});
