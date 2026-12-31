import { expect, test } from '@playwright/test';

test('all furniture keeps working controls and snapshots after visual refinements', async ({ page }, info) => {
  test.setTimeout(180_000);
  page.setDefaultTimeout(15_000);
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', message => { if (message.type() === 'error' && /WebGL|THREE|shader/i.test(message.text())) errors.push(message.text()); });
  await page.route('**/api/v1/**', route => route.fulfill({ status: 401, json: { error: { code: 'UNAUTHORIZED' } } }));
  await page.goto('/en/dev/piece-3d');
  const config = async () => JSON.parse((await page.locator('pre').textContent())!);
  const canvas = page.locator('canvas').first();
  await expect(page.locator('pre')).toContainText('widthM', { timeout: 30_000 });
  // pe telefon partile piesei stau pe file, pe ecran lat sunt toate deschise, fiecare cu titlul ei
  const openPart = async (name: 'Size' | 'Look') => {
    const tab = page.getByRole('tab', { name, exact: true });
    if (await tab.count()) {
      await tab.press('Enter');
      await expect(tab).toHaveAttribute('aria-selected', 'true');
    } else {
      await expect(page.getByRole('heading', { name, exact: true })).toBeVisible();
    }
  };

  const withFronts: string[] = [];
  for (const kind of ['BOOKCASE', 'WARDROBE', 'TV_UNIT', 'SHOE_CABINET', 'DRESSER', 'NIGHTSTAND', 'DESK']) {
    await page.getByRole('button', { name: kind, exact: true }).press('Enter');
    await expect(canvas).toBeVisible();
    await openPart('Size');
    for (const label of ['Width', 'Height', 'Depth']) {
      const slider = page.getByRole('slider', { name: label, exact: true });
      for (const [key, attribute] of [['End', 'max'], ['Home', 'min']]) {
        const target = Number(await slider.getAttribute(attribute)) / 100;
        await slider.press(key);
        // in CI 3D-ul se deseneaza pe procesor: dulapul de 6 m tine pagina ocupata 5-7 s, peste limita implicita de 5 s
        await expect.poll(async () => (await config())[`${label.toLowerCase()}M`], { timeout: 20_000 }).toBeCloseTo(target, 3);
      }
    }
    // etapa 8: alegerea manerului apare doar cand piesa are fronturi (usi / sertare); o piesa doar cu
    // polite deschise (biblioteca de la pornire, noptiera la dimensiunile minime) nu are frontStyle
    const hasFronts = ((await config()).columns as { zones: { type: string }[] }[]).some((c) => c.zones.some((z) => z.type !== 'OPEN'));
    if (hasFronts) withFronts.push(kind);
    await openPart('Look');
    if (!hasFronts) {
      await expect(page.getByRole('button', { name: 'With handle', exact: true })).toHaveCount(0);
      expect((await config()).frontStyle).toBeUndefined();
    } else {
      await page.getByRole('button', { name: 'With handle', exact: true }).press('Enter');
      await expect.poll(async () => (await config()).frontStyle).toBe('HANDLE');
    }
    await page.getByTitle('Walnut', { exact: true }).press('Space');
    await expect.poll(async () => (await config()).finish).toBe('NUC');
  }

  // dulapul (usi batante) si comoda TV (sertare) pornesc cu fronturi
  expect(withFronts).toEqual(expect.arrayContaining(['WARDROBE', 'TV_UNIT']));
  await page.getByRole('button', { name: 'BED', exact: true }).press('Enter');
  await page.getByRole('combobox', { name: 'What mattress size?', exact: true }).selectOption('S_90');
  await expect.poll(async () => (await config()).widthM).toBe(1.03);
  await page.getByRole('checkbox', { name: 'Upholstered bed?', exact: true }).press('Space');
  await expect.poll(async () => (await config()).widthM).toBe(1.12);
  await page.getByRole('combobox', { name: 'What mattress size?', exact: true }).selectOption('K_180');
  await expect.poll(async () => (await config()).widthM).toBe(2.02);
  await page.getByRole('combobox', { name: 'Storage under the bed?', exact: true }).selectOption('DRAWERS');
  await page.getByRole('group', { name: 'Colour', exact: true }).getByRole('button', { name: 'Sage green', exact: true }).press('Enter');
  await expect.poll(async () => (await config()).finish).toBe('VERDE_SALVIE');
  await page.getByRole('button', { name: 'Open drawers', exact: true }).press('Enter');
  await expect(page.getByRole('button', { name: 'Close drawers', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', { name: 'Close drawers', exact: true }).press('Enter');

  await page.getByRole('button', { name: 'TABLE', exact: true }).press('Enter');
  const tableChoices = page.getByRole('combobox');
  await tableChoices.nth(1).selectOption('ROUND');
  // campurile de dimensiuni sunt type=text + inputMode=decimal (rol textbox)
  const diameter = page.getByRole('textbox', { name: /^Diameter/ });
  await expect(diameter).toHaveAttribute('inputmode', 'decimal');
  // etapa 9: masa rotunda de dining are 80–160 cm
  await diameter.fill('80'); await diameter.press('Tab');
  await expect.poll(async () => [(await config()).widthM, (await config()).depthM]).toEqual([.8, .8]);
  await diameter.fill('160'); await diameter.press('Tab');
  await expect.poll(async () => [(await config()).widthM, (await config()).depthM]).toEqual([1.6, 1.6]);
  // etapa 5 (e5-3d): o valoare in afara intervalului se corecteaza la limita, cu mesaj despre ce s-a pus
  await diameter.fill('120'); await diameter.press('Tab');
  await expect.poll(async () => [(await config()).widthM, (await config()).depthM]).toEqual([1.2, 1.2]);
  await diameter.fill('200'); await diameter.press('Tab');
  await expect(page.getByRole('status').filter({ hasText: 'The maximum is 160 cm, so we set 160.' })).toBeVisible();
  await expect(diameter).toHaveValue('160');
  await expect.poll(async () => [(await config()).widthM, (await config()).depthM]).toEqual([1.6, 1.6]);
  // etapa 9: doua forme; "Extensibilă" e o bifa la masa dreptunghiulara de dining (salvata tot ca EXTENDABLE)
  await expect(tableChoices.nth(1).locator('option[value="EXTENDABLE"]')).toHaveCount(0);
  await expect(page.getByRole('checkbox', { name: 'Extendable', exact: true })).toHaveCount(0);
  await tableChoices.nth(1).selectOption('RECTANGULAR');
  await page.getByRole('checkbox', { name: 'Extendable', exact: true }).check();
  await expect.poll(async () => (await config()).table.shape).toBe('EXTENDABLE');
  // etapa 9: butonul "Reframe" de pe scena
  await expect(page.getByTestId('reframe-3d')).toHaveAccessibleName('Reframe the piece so it is fully in view');
  await page.getByTestId('reframe-3d').click();
  await expect(canvas).toBeVisible();

  await page.getByRole('button', { name: 'BENCH', exact: true }).press('Enter');
  await page.getByRole('combobox').first().selectOption('WITH_SHOE_SPACE');
  const benchWidth = page.getByRole('textbox', { name: /^Width/ });
  await benchWidth.fill('60'); await benchWidth.press('Tab');
  await expect.poll(async () => (await config()).widthM).toBe(.6);
  await benchWidth.fill('200'); await benchWidth.press('Tab');
  await expect.poll(async () => (await config()).widthM).toBe(2);
  // sub minim: corectat la 60 cm, cu mesaj (etapa 5, e5-3d)
  await benchWidth.fill('50'); await benchWidth.press('Tab');
  await expect(page.getByRole('status').filter({ hasText: 'The minimum is 60 cm, so we set 60.' })).toBeVisible();
  await expect(benchWidth).toHaveValue('60');
  await expect.poll(async () => (await config()).widthM).toBe(.6);
  await page.getByRole('checkbox').press('Space');
  await expect.poll(async () => (await config()).bench.upholsteredSeat).toBe(true);
  await expect(page.getByRole('img', { name: 'snapshot', exact: true })).toHaveAttribute('src', /^data:image\/png;base64,/);
  expect(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)).toBe(false);
  await canvas.screenshot({ path: `test-results/furniture-quality-${info.project.name}.png` });
  expect(errors).toEqual([]);
});
