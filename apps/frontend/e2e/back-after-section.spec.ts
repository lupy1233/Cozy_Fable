import { expect, test, type Page } from '@playwright/test';
import { mockGuestDraft, textFor } from './helpers/guided-request';

// O legatura din cuprins (#sectiune), apoi alta pagina, apoi „Inapoi”: prima apasare trebuie sa aduca pagina de dinainte.
// Inainte se schimba doar adresa, iar pe ecran ramanea pagina de pe care se pleca.
const terms = textFor('ro', 'Legal.terms.title');
const privacy = textFor('ro', 'Legal.privacy.title');
const title = (page: Page) => page.getByRole('heading', { level: 1 });
const contents = (page: Page) => page.getByRole('navigation', { name: textFor('ro', 'Legal.toc') }).getByRole('link');
const toPrivacy = (page: Page) => page.locator('footer').getByRole('link', { name: textFor('ro', 'Nav.privacy'), exact: true }).click();

test.beforeEach(async ({ page }) => {
  test.setTimeout(120_000);
  await mockGuestDraft(page);
  await page.goto('/ro/terms');
  await expect(title(page)).toHaveText(terms);
  // cu aplicatia pornita: pana atunci legatura din subsol incarca pagina de la inceput si testul n-ar mai proba nimic
  await page.waitForFunction(() => Boolean(window.history.state?.__NA));
});

test('ro: „Inapoi” dupa o sectiune din cuprins aduce pagina de dinainte din prima', async ({ page }) => {
  // de doua ori pe aceeasi sectiune: a doua apasare sterge si ea starea intrarii
  await contents(page).nth(2).click();
  await expect(page).toHaveURL(/\/ro\/terms#/);
  await contents(page).nth(2).click();
  const place = page.url();

  await toPrivacy(page);
  await expect(title(page)).toHaveText(privacy, { timeout: 60_000 });
  await page.goBack();
  await expect(title(page)).toHaveText(terms);
  expect(page.url()).toBe(place);
  // si mai departe, in ambele sensuri
  await page.goForward();
  await expect(title(page)).toHaveText(privacy);
  await page.goBack();
  await expect(title(page)).toHaveText(terms);
  await page.goBack();
  await expect(page).toHaveURL(/\/ro\/terms$/);
  await expect(title(page)).toHaveText(terms);
});

test('ro: o sectiune apasata cat se incarca alta pagina nu o opreste si nu ii ia adresa', async ({ page }) => {
  let release = () => {};
  const held = new Promise<void>((done) => { release = done; });
  await page.route(/\/ro\/privacy\?.*_rsc=/, async (route) => { await held; await route.continue(); });

  await toPrivacy(page);
  await contents(page).nth(2).click();
  await expect(page).toHaveURL(/\/ro\/terms#/);
  const place = page.url();
  release();

  await expect(title(page)).toHaveText(privacy, { timeout: 60_000 });
  await expect(page).toHaveURL(/\/ro\/privacy$/);
  await page.goBack();
  await expect(title(page)).toHaveText(terms);
  expect(page.url()).toBe(place);
});
