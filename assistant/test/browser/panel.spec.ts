import { expect, test } from '@playwright/test';

const bruno = { id: 'project:bruno', title: 'Bruno API Automation', path: '/projects/Bruno.html' };
const endpoint = '/api/assistant';
const question = 'Ask about this portfolio';
const launcher = 'Ask my portfolio';

test.beforeEach(async ({ page }) => {
  await page.route('https://**/*', route => route.abort());
  await page.route('**/assets/assistant/catalog.json', async route => {
    const response = await route.fetch();
    const catalog = await response.json();
    await route.fulfill({ json: { ...catalog, api: endpoint } });
  });
});

test('answers profile, education and career questions from published data without an API request', async ({ page }) => {
  let requests = 0;
  await page.route('**' + endpoint, route => {
    requests++;
    return route.abort();
  });
  await page.goto('/projects/');
  await page.getByRole('button', { name: launcher }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel(question).fill('Who is Shuvam?');
  await dialog.getByRole('button', { name: 'Send' }).click();
  await expect(dialog.getByText('Shuvam Aich is an ISTQB', { exact: false })).toBeVisible();
  await expect(dialog.getByRole('link', { name: 'About Shuvam Aich' })).toHaveAttribute('href', '/#about');
  await dialog.getByLabel(question).fill('Where is Shuvam located?');
  await dialog.getByRole('button', { name: 'Send' }).click();
  await expect(dialog.getByText('Shuvam Aich is based in Germany.')).toBeVisible();
  await expect(dialog.getByRole('link', { name: 'Résumé contact information' })).toHaveAttribute('href', '/resume.html#contact');
  await dialog.getByLabel(question).fill('How can I contact Shuvam?');
  await dialog.getByRole('button', { name: 'Send' }).click();
  await expect(dialog.getByRole('heading', { name: 'Email' })).toBeVisible();
  await expect(dialog.getByRole('heading', { name: 'Phone' })).toBeVisible();
  await dialog.getByLabel(question).fill('How many years of experience does Shuvam have?');
  await dialog.getByRole('button', { name: 'Send' }).click();
  await expect(dialog.getByText('According to his portfolio, Shuvam Aich has five years of experience.')).toBeVisible();
  await expect(dialog.getByRole('link', { name: 'About Shuvam Aich' }).last()).toHaveAttribute('href', '/#about');
  await dialog.getByLabel(question).fill("What is Shuvam's qualification?");
  await dialog.getByRole('button', { name: 'Send' }).click();
  await expect(dialog.getByText('University of Stuttgart, Germany (M.S.', { exact: false })).toBeVisible();
  await expect(dialog.getByText('Computer Science (Artificial Intelligence)', { exact: false })).toBeVisible();
  await expect(dialog.getByText("St. Xavier's College (Autonomous), Kolkata, India (B.S.", { exact: false })).toBeVisible();
  await expect(dialog.getByRole('link', { name: 'University of Stuttgart, Germany' })).toHaveAttribute('href', '/resume.html#education');
  await dialog.getByLabel(question).fill('Summarize Shuvam’s career');
  await dialog.getByRole('button', { name: 'Send' }).click();
  await expect(dialog.getByRole('heading', { name: 'SAP SE' })).toBeVisible();
  await expect(dialog.getByRole('heading', { name: 'Deloitte Consulting (United States-India)' })).toBeVisible();
  await expect(dialog.getByRole('listitem').filter({ hasText: '162+ regression and smoke test scenarios' })).toBeVisible();
  await expect(dialog.getByRole('link', { name: /CV PDF/ }).first()).toHaveAttribute('href', '/resume.html#download-cv');
  expect(requests).toBe(0);
});

test('opens the project on click and carries validated project context across pages', async ({ page }) => {
  let followUp: unknown;
  await page.route('**' + endpoint, async route => {
    const body = route.request().postDataJSON();
    if (body.message.includes('Open')) {
      await route.fulfill({ json: { status: 'answer', action: bruno, projects: [bruno] } });
    } else {
      followUp = body;
      await route.fulfill({ json: {
        status: 'answer',
        blocks: [{ text: 'The write-up describes response validation.', sources: [bruno] }],
        projects: [bruno],
      } });
    }
  });
  await page.goto('/');
  await page.getByRole('button', { name: launcher }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByLabel(question)).toBeFocused();
  await dialog.getByRole('button', { name: 'Open the Bruno project' }).click();
  const action = dialog.getByRole('link', { name: 'Open Bruno API Automation' });
  await expect(action).toBeVisible();
  await expect(page).toHaveURL('/');
  await action.click();
  await expect(page).toHaveURL(bruno.path);
  await page.getByRole('button', { name: launcher }).click();
  await dialog.getByLabel(question).fill('What did he validate?');
  await dialog.getByRole('button', { name: 'Send' }).click();
  await expect(dialog.getByText('The write-up describes response validation.')).toBeVisible();
  expect(followUp).toMatchObject({ recent: [bruno.id], page: bruno.path });
  await dialog.getByRole('button', { name: 'Clear conversation' }).click();
  await expect(dialog.getByRole('log')).toBeEmpty();
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(page.getByRole('button', { name: launcher })).toBeFocused();
});

test('uses static search at quota exhaustion and leaves direct portfolio links available', async ({ page }) => {
  await page.route('**' + endpoint, route => route.fulfill({
    status: 429, json: { status: 'limited', message: 'Daily limit reached.' },
  }));
  await page.goto('/projects/');
  await page.getByRole('button', { name: launcher }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel(question).fill('Bruno');
  await dialog.getByRole('button', { name: 'Send' }).click();
  await expect(dialog.getByText('Daily limit reached.')).toBeVisible();
  await expect(dialog.getByRole('link', { name: bruno.title })).toHaveAttribute('href', bruno.path);
  await expect(dialog.getByRole('link', { name: 'Résumé' })).toHaveAttribute('href', '/resume.html');
});

test('renders text safely and ignores navigation destinations outside the catalog', async ({ page }) => {
  await page.route('**' + endpoint, route => route.fulfill({ json: {
    status: 'answer',
    action: { ...bruno, path: 'https://example.invalid/' },
    blocks: [{ text: '<em>Plain text</em>', sources: [{ ...bruno, path: '/unlisted.html' }] }],
  } }));
  await page.goto('/');
  await page.getByRole('button', { name: launcher }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('button', { name: 'Open the Bruno project' }).click();
  await expect(dialog.getByText('<em>Plain text</em>')).toBeVisible();
  await expect(dialog.locator('em')).toHaveCount(0);
  await expect(dialog.getByRole('log').getByRole('link')).toHaveCount(0);
});
