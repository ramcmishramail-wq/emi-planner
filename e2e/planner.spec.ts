import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

const TABS = ['Plan', 'Compare loans', 'Switch lender', 'Afford a home'];
const result = (page: Page) => page.getByRole('region', { name: 'Result' });

let problems: string[];
test.beforeEach(async ({ page }) => {
  problems = [];
  page.on('pageerror', (e) => problems.push(e.message));
  page.on('console', (m) => m.type() === 'error' && problems.push(m.text()));
  await page.goto('/');
});
test.afterEach(() => expect(problems).toEqual([]));

test('changing the loan updates the plan and is remembered', async ({ page }) => {
  await page.getByLabel('Loan amount, or what you still owe').fill('25 lakh');
  await page.getByRole('button', { name: 'Remove prepayment 1' }).click();
  await expect(result(page)).toContainText('₹21,696');
  await page.reload();
  await expect(result(page)).toContainText('₹21,696');
});

test('an invalid number is explained and never used', async ({ page }) => {
  const rate = page.getByLabel('Interest rate a year');
  await rate.fill('400');
  await expect(page.getByText('Enter 0 to 60')).toBeVisible();
  await rate.blur();
  await expect(rate).toHaveValue('8.5');
});

test('a prepayment and a rate change can be added', async ({ page }) => {
  await expect(result(page)).toContainText('You save');
  await page.getByRole('button', { name: 'Add a rate change' }).click();
  await page.getByLabel('New rate').fill('14');
  await expect(result(page)).toContainText('EMI has to rise');
});

test('a shared link opens the same plan without replacing the saved one', async ({
  page,
  context,
  browserName,
}) => {
  test.skip(browserName !== 'chromium');
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.getByLabel('Loan amount, or what you still owe').fill('25 lakh');
  await page.getByRole('button', { name: 'Copy link' }).click();
  await expect(page.getByText('Link copied')).toBeVisible();
  const link = await page.evaluate(() => navigator.clipboard.readText());

  await page.getByLabel('Loan amount, or what you still owe').fill('30 lakh');
  const other = await context.newPage();
  await other.goto(link);
  await expect(other.getByLabel('Loan amount, or what you still owe')).toHaveValue('25,00,000');
  await page.reload();
  await expect(page.getByLabel('Loan amount, or what you still owe')).toHaveValue('30,00,000');
});

test('the schedule opens by year and downloads', async ({ page }) => {
  const table = page.getByRole('region', { name: 'Repayment schedule' });
  const before = await table.getByRole('row').count();
  await table.getByRole('button').nth(1).click();
  await expect(table.getByRole('row')).toHaveCount(before + 12);
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download CSV' }).click();
  expect((await download).suggestedFilename()).toBe('loan-schedule.csv');
});

test('charts can be read with the keyboard', async ({ page }) => {
  const chart = page.getByRole('img', { name: /Loan balance/ });
  await chart.focus();
  await chart.press('ArrowRight');
  await expect(page.getByText('Before the first EMI')).toBeVisible();
});

test('a longer switch is flagged when it costs more', async ({ page }) => {
  await page.getByRole('tab', { name: 'Switch lender' }).click();
  await expect(result(page)).toContainText('Switching saves');
  await page.getByRole('group', { name: 'New tenure' }).getByLabel('Years').fill('28');
  await expect(result(page)).toContainText('A smaller EMI is not a saving here');
});

for (const colorScheme of ['light', 'dark'] as const) {
  for (const name of TABS) {
    test(`${name} is accessible and fits the screen in ${colorScheme} mode`, async ({
      page,
    }, info) => {
      await page.emulateMedia({ colorScheme });
      await page.getByRole('tab', { name }).click();
      const { violations } = await new AxeBuilder({ page }).analyze();
      expect(violations.map((v) => `${v.id}: ${v.nodes[0]?.html}`)).toEqual([]);
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      );
      expect(overflow).toBe(0);
      if (process.env.SHOTS) {
        const file = `${info.project.name}-${name.split(' ')[0]?.toLowerCase()}-${colorScheme}.png`;
        await page.screenshot({ path: `${process.env.SHOTS}/${file}`, fullPage: true });
      }
    });
  }
}
