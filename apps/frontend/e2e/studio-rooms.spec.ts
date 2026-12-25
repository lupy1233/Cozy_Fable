import { expect, test, type Page } from '@playwright/test';
import fixture from '../../../docs/implementation/house-demo-fixture.json';
import en from '../src/messages/en.json';

// Prima vizita: id-ul primei camere nu e acelasi pe server si in browser, iar lista de camere trebuie sa mearga totusi.
test('on a first visit the room list goes to the new room and back to the first one', async ({ page }) => {
  test.setTimeout(120_000);
  await page.route('**/api/v1/**', (route) => route.fulfill({ status: 401, contentType: 'application/json', body: JSON.stringify({ error: { code: 'UNAUTHORIZED', message: 'Guest' } }) }));
  await page.goto('/en/studio', { waitUntil: 'domcontentloaded' });
  await expect(page.locator('canvas').first()).toBeVisible({ timeout: 60_000 });
  await page.getByRole('button', { name: en.Studio.tutorial.skipAll, exact: true }).click();
  await page.getByRole('button', { name: en.Studio.workspace.room, exact: true }).click();
  await page.getByRole('button', { name: en.Studio.newScene }).click();
  const list = page.locator('#studio-active-room');
  await expect(list.locator('option')).toHaveCount(2);
  const [first, second] = await list.locator('option').allTextContents();
  await expect(list.locator('option:checked')).toHaveText(second);
  await list.selectOption({ index: 0 });
  await expect(list.locator('option:checked')).toHaveText(first);
  const active = await page.evaluate(() => { const { scenes, activeSceneId } = JSON.parse(localStorage.getItem('mm_studio_v3')!).state; return scenes.findIndex((s: { id: string }) => s.id === activeSceneId); });
  expect(active).toBe(0);
});

test('choosing another room in a second tab leaves the first tab in its room, and the two do not answer each other', async ({ page, context }) => {
  test.setTimeout(180_000);
  await context.route('**/api/v1/**', (route) => route.fulfill({ status: 401, contentType: 'application/json', body: JSON.stringify({ error: { code: 'UNAUTHORIZED', message: 'Guest' } }) }));
  await context.addInitScript(() => { Object.assign(window, { heard: 0 }); window.addEventListener('storage', () => { (window as unknown as { heard: number }).heard++; }); });
  await page.addInitScript((data) => {
    if (!localStorage.getItem('mm_studio_v3')) localStorage.setItem('mm_studio_v3', JSON.stringify({ version: 3, state: { ...data, tutorialSeen: true, accountDraft: null, panelPos: null } }));
  }, fixture);
  const open = async (tab: Page) => {
    await tab.goto('/en/studio', { waitUntil: 'domcontentloaded' });
    await expect(tab.locator('canvas').first()).toBeVisible({ timeout: 60_000 });
  };
  const heard = (tab: Page) => tab.evaluate(() => (window as unknown as { heard: number }).heard);
  const room = (tab: Page) => tab.locator('#studio-active-room option:checked').textContent();
  const second = await context.newPage();
  await open(page);
  await open(second);
  const before = await room(page);
  await second.locator('#studio-active-room').selectOption({ index: 1 });
  await expect.poll(() => heard(page)).toBeGreaterThan(0);
  await page.waitForTimeout(600);
  expect(await room(page)).toBe(before);
  expect(await room(second)).not.toBe(before);
  expect([await heard(page), await heard(second)]).toEqual([1, 0]);
});
