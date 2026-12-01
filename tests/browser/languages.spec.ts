import { expect, test } from '@playwright/test';

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(window, 'SpeechRecognition', { configurable: true, value: class {} });
  });
  await page.route('**/api/config', route => route.fulfill({
    json: {
      models: [
        { id: 'hy', label: 'Hy-MT3', adapter: 'hy-mt3' },
        { id: 'gemma', label: 'TranslateGemma', adapter: 'translategemma' },
      ],
      languages: [{ code: 'en', name: 'English' }, { code: 'ru', name: 'Russian' }, { code: 'de', name: 'German' }],
      maxChars: 12000,
    },
  }));
  await page.goto('/');
});

test('async options display the actual default languages', async ({ page }) => {
  await expect(page.getByLabel('Source language')).toHaveValue('en');
  await expect(page.getByLabel('Target language')).toHaveValue('ru');
  await expect(page.getByLabel('Target language')).toBeEnabled();
  await expect(page.getByLabel('Model', { exact: true })).toHaveValue('hy');
});

test('Auto to Russian with English target enables both controls and sends ru/en', async ({ page }) => {
  const source = page.getByLabel('Source language');
  const target = page.getByLabel('Target language');
  await target.selectOption('en');
  await source.selectOption('auto');
  await page.getByLabel('Text to translate').fill('Привет');
  const mic = page.getByRole('button', { name: 'Hold to dictate' });
  const translate = page.getByRole('button', { name: 'Translate', exact: true });
  await expect(mic).toBeDisabled();
  await source.selectOption('ru');
  await expect(source).toHaveValue('ru');
  await expect(target).toHaveValue('en');
  await expect(mic).toBeEnabled();
  await expect(translate).toBeEnabled();
  await page.route('**/api/translate', route => route.fulfill({
    contentType: 'text/event-stream',
    body: 'data: {"choices":[{"delta":{"content":"Hello"}}]}\n\ndata: [DONE]\n\n',
  }));
  const request = page.waitForRequest('**/api/translate');
  await translate.click();
  expect((await request).postDataJSON()).toMatchObject({ source: 'ru', target: 'en', text: 'Привет' });
  await expect(page.getByLabel('Translation', { exact: true })).toHaveText('Hello');
});

test('same languages stay selected until explicitly changed', async ({ page }) => {
  const source = page.getByLabel('Source language');
  const target = page.getByLabel('Target language');
  await source.selectOption('ru');
  await expect(source).toHaveValue('ru');
  await expect(target).toHaveValue('ru');
  await page.getByLabel('Text to translate').fill('Привет');
  await expect(page.getByRole('button', { name: 'Translate', exact: true })).toBeDisabled();
  await target.selectOption('en');
  await expect(source).toHaveValue('ru');
  await expect(page.getByRole('button', { name: 'Translate', exact: true })).toBeEnabled();
  await page.getByRole('button', { name: 'Swap languages' }).click();
  await expect(source).toHaveValue('en');
  await expect(target).toHaveValue('ru');
});

test('switching to explicit-source model does not silently choose a language', async ({ page }) => {
  const source = page.getByLabel('Source language');
  await source.selectOption('auto');
  await page.getByLabel('Model', { exact: true }).selectOption('gemma');
  await expect(source).toHaveValue('auto');
  await page.getByLabel('Text to translate').fill('Hello');
  const translate = page.getByRole('button', { name: 'Translate', exact: true });
  await expect(translate).toBeDisabled();
  await expect(page.getByText('Select a source language for this model.')).toBeVisible();
  await source.selectOption('en');
  await expect(source).toHaveValue('en');
  await expect(page.getByLabel('Target language')).toHaveValue('ru');
  await expect(translate).toBeEnabled();
});

test('GitHub link opens the public source repository', async ({ page }) => {
  const link = page.getByRole('link', { name: 'GitHub', exact: true });
  await expect(link).toBeVisible();
  await expect(link).toHaveAttribute('href', 'https://github.com/sborod/hello-translate');
  await expect(link).toHaveAttribute('target', '_blank');
  await expect(link).toHaveAttribute('rel', 'noopener noreferrer');
});
