import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

const TABS = [
  'Plan',
  'Check statement',
  'Compare loans',
  'No-cost EMI',
  'Switch lender',
  'Clear debts',
  'Under construction',
  'Afford a home',
  'Rent or buy',
];
const result = (page: Page) => page.getByRole('region', { name: 'Result' });

let problems: string[];
test.beforeEach(async ({ page }) => {
  problems = [];
  page.on('pageerror', (e) => problems.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error') problems.push(`${m.text()} ${m.location().url}`);
  });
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

test('a tenure is typed in whole years and months', async ({ page }) => {
  const tenure = page.getByRole('group', { name: 'Time left to repay' });
  await tenure.getByLabel('Years').fill('2.5');
  await expect(page.getByText('Enter a whole number')).toBeVisible();
  await tenure.getByLabel('Years').fill('0');
  await tenure.getByLabel('Months').fill('9');
  await expect(tenure.getByLabel('Years')).toHaveValue('0');
  await page.getByRole('button', { name: 'Remove prepayment 1' }).click();
  await expect(result(page)).toContainText('until Sep');
});

test('a prepayment and a rate change can be added', async ({ page }) => {
  await expect(result(page)).toContainText('You save');
  await page.getByRole('button', { name: 'Add a rate change' }).click();
  await page.getByLabel('New rate').fill('14');
  await expect(result(page)).toContainText('EMI has to rise');
});

test('the time left can be worked out from the EMI', async ({ page }) => {
  await page.getByRole('button', { name: 'Remove prepayment 1' }).click();
  const before = await result(page).innerText();
  await page.getByLabel('What I know about it').selectOption('The EMI I pay');
  // Changing how the loan is described does not change the loan.
  await expect(page.getByLabel('EMI you pay now')).toHaveValue('43,392');
  expect(await result(page).innerText()).toBe(before);
  await page.getByLabel('EMI you pay now').fill('50,000');
  await expect(page.getByText('Closes the loan in 14 years 7 months')).toBeVisible();
  // A larger loan can make the EMI too small.
  await page.getByLabel('Loan amount, or what you still owe').fill('90 lakh');
  await expect(page.getByText('This EMI is too small for the loan')).toBeVisible();
  await page.getByLabel('Loan amount, or what you still owe').fill('50 lakh');
  await page.getByLabel('What I know about it').selectOption('How long is left');
  const tenure = page.getByRole('group', { name: 'Time left to repay' });
  await expect(tenure.getByLabel('Years')).toHaveValue('14');
  await expect(tenure.getByLabel('Months')).toHaveValue('7');
});

test('plans can be kept, compared and opened again', async ({ page }) => {
  const card = page.locator('section', {
    has: page.getByRole('heading', { name: 'Compare plans' }),
  });
  const stepUp = page.getByLabel('Raise the EMI every year by');
  await card.getByRole('button', { name: 'Keep this plan' }).click();
  await expect(card.getByRole('button', { name: 'This plan is kept' })).toBeDisabled();
  await stepUp.fill('5');
  await expect(card.getByRole('listitem').first()).toContainText('EMI up 5% a year');
  await expect(card.getByRole('listitem').nth(1)).toContainText('more');
  await card.getByRole('button', { name: 'Open plan 1' }).click();
  await expect(stepUp).toHaveValue('0');
  // The plan it replaced took its place, and both are still there after a reload.
  await page.reload();
  await expect(card.getByRole('listitem').nth(1)).toContainText('EMI up 5% a year');
  await card.getByRole('button', { name: 'Remove plan 1' }).click();
  await expect(card.getByRole('listitem')).toHaveCount(0);
});

test('the loan can be carried to other tools', async ({ page }) => {
  await page.getByLabel('Loan amount, or what you still owe').fill('33 lakh');
  await page.getByRole('tab', { name: 'Switch lender' }).click();
  await page.getByRole('button', { name: 'Copy my loan from Plan' }).click();
  await expect(page.getByLabel('Amount you still owe')).toHaveValue('33,00,000');
  await expect(page.getByRole('button', { name: 'Copy my loan from Plan' })).toBeHidden();
  await page.getByRole('tab', { name: 'Clear debts' }).click();
  await page.getByRole('button', { name: 'Add my loan from Plan' }).click();
  await expect(page.getByLabel('Payment a month').last()).toHaveValue('28,639');
});

test('a no-cost EMI shows what it really costs', async ({ page }) => {
  await page.getByRole('tab', { name: 'No-cost EMI' }).click();
  await expect(result(page)).toContainText('This EMI costs you₹3,692');
  await page.getByLabel('Price if you pay at once').fill('62,000');
  await expect(result(page)).toContainText('This EMI saves you₹1,308');
});

test.describe('sharing', () => {
  const amount = (page: Page) => page.getByLabel('Loan amount, or what you still owe');
  const banner = (page: Page) => page.getByRole('region', { name: 'Shared plan' });

  /** Leaves the user's own plan at 30 lakh and returns a link to one of 25 lakh. */
  async function makeLink(page: Page): Promise<string> {
    await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
    await amount(page).fill('25 lakh');
    await page.getByRole('button', { name: 'Copy link' }).click();
    await expect(page.getByText('Link copied')).toBeVisible();
    await amount(page).fill('30 lakh');
    return page.evaluate(() => navigator.clipboard.readText());
  }

  test('a linked plan can be edited without touching the saved one', async ({ page, context }) => {
    const link = await makeLink(page);
    const other = await context.newPage();
    await other.goto(link);
    await expect(amount(other)).toHaveValue('25,00,000');
    await amount(other).fill('26 lakh');
    await page.reload();
    await expect(amount(page)).toHaveValue('30,00,000');
    await other.getByRole('button', { name: 'Go to my own plan' }).click();
    await expect(amount(other)).toHaveValue('30,00,000');
    await expect(banner(other)).toBeHidden();
  });

  test('a linked plan can be kept', async ({ page }) => {
    // Going to the same page with a new # does not reload it, as when pasting into an open tab.
    await page.goto(await makeLink(page));
    await expect(amount(page)).toHaveValue('25,00,000');
    await page.getByRole('button', { name: 'Save as my plan' }).click();
    await expect(banner(page)).toBeHidden();
    await page.goto('/');
    await page.reload();
    await expect(amount(page)).toHaveValue('25,00,000');
  });
});

test('a reset can be undone', async ({ page }) => {
  const amount = page.getByLabel('Loan amount, or what you still owe');
  await amount.fill('25 lakh');
  await page.getByRole('button', { name: 'Reset' }).click();
  await expect(amount).toHaveValue('50,00,000');
  await page.getByRole('button', { name: 'Undo reset' }).click();
  await expect(amount).toHaveValue('25,00,000');
});

test('nothing is sent to any other site', async ({ page }) => {
  const hosts = new Set<string>();
  page.on('request', (r) => hosts.add(new URL(r.url()).host));
  await page.reload();
  for (const name of TABS) await page.getByRole('tab', { name }).click();
  expect([...hosts]).toEqual(['localhost:4173']);
  const blocked = await page.evaluate(() =>
    fetch('https://example.com').then(
      () => 'allowed',
      () => 'blocked',
    ),
  );
  expect(blocked).toBe('blocked');
  // The browser logs the refusal as an error, which is the point of this test.
  problems = problems.filter((p) => !p.includes('Content Security Policy'));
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

test('a target date can be turned into a prepayment', async ({ page }) => {
  await page.getByRole('button', { name: 'Remove prepayment 1' }).click();
  await page.getByRole('button', { name: 'Add this to my plan' }).click();
  await expect(page.getByText('Your plan already does this')).toBeVisible();
  await expect(result(page)).toContainText('finish 10 years sooner');
});

test('past RBI rate changes can be replayed on a floating loan', async ({ page }) => {
  const card = page.locator('section', { hasText: 'Replay past RBI rate changes' });
  await expect(card).toContainText('Highest EMI₹55,220');
  await card.getByLabel('What changes').selectOption('Tenure');
  await expect(card).toContainText('A longer tenure is not enough here');
  await card.getByLabel('What to replay').selectOption('2025: 4 cuts, down 1.25 points');
  await expect(card).toContainText('sooner');
  await expect(card).not.toContainText('Highest EMI');
  await page.getByLabel('Rate type').selectOption('Fixed');
  await expect(card).toBeHidden();
});

test('buying wins only if prices rise fast enough', async ({ page }) => {
  await page.getByRole('tab', { name: 'Rent or buy' }).click();
  await expect(result(page)).toContainText('Renting leaves you ahead by₹15.22 lakh');
  const growth = page.getByLabel('Home prices rise a year by');
  await growth.fill('10');
  await expect(result(page)).toContainText('Buying leaves you ahead by');
  await growth.fill('-2');
  await expect(result(page)).toContainText('Renting leaves you ahead by');
  await page.getByLabel('Your down payment').fill('5 lakh');
  await expect(result(page)).toContainText('you need ₹16 lakh as down payment');
});

test.describe('checking a statement', () => {
  const box = (page: Page) => page.getByLabel('Text of the loan statement');
  const MINE = [
    '01/04/2026 INTEREST 7,000.00 10,00,000.00',
    '01/05/2026 INTEREST 7,397.00 10,07,397.00',
    '10/05/2026 LEGAL FEE 2,000.00 10,09,397.00',
    '01/06/2026 INTEREST 8,568.00 10,17,965.00',
  ].join('\n');
  test.beforeEach(({ page }) => page.getByRole('tab', { name: 'Check statement' }).click());

  test('the example is overcharged, and the lender can be told', async ({ page, context }) => {
    await expect(result(page)).toContainText('the lender charged too much, by₹8,087');
    await expect(result(page)).toContainText('32 months checked against the repo rate plus 2.65%');
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    await page.getByRole('button', { name: 'Copy message' }).click();
    await expect(page.getByText('Copied')).toBeVisible();
    const message = await page.evaluate(() => navigator.clipboard.readText());
    expect(message).toContain('is ₹8,087 higher than it should be');
    const download = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Download CSV' }).click();
    expect((await download).suggestedFilename()).toBe('interest-check.csv');
  });

  test('a statement is checked, and never saved or shared', async ({ page, context }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    const link = async (): Promise<string> => {
      await page.getByRole('button', { name: 'Copy link' }).click();
      return page.evaluate(() => navigator.clipboard.readText());
    };
    const before = await link();
    await box(page).fill(MINE);
    await expect(result(page)).toContainText('Your lender charged too much, by₹857');
    await expect(page.getByRole('region', { name: 'Other amounts added' })).toContainText(
      'LEGAL FEE10 May 2026₹2,000',
    );
    // It is still there after a look at another tool.
    await page.getByRole('tab', { name: 'Rent or buy' }).click();
    await page.getByRole('tab', { name: 'Check statement' }).click();
    await expect(box(page)).toHaveValue(MINE);
    expect(await link()).toBe(before);
    expect(await page.evaluate(() => JSON.stringify({ ...localStorage }))).not.toContain('LEGAL');
    await page.reload();
    await page.getByRole('tab', { name: 'Check statement' }).click();
    await expect(result(page)).toContainText('In this example');
  });

  test('the rates the lender announced can be typed in', async ({ page }) => {
    await box(page).fill(MINE);
    await page.getByLabel('It follows').selectOption('What the lender tells me');
    await expect(page.getByLabel('Rate at the start of the statement')).toHaveValue('9');
    await page.getByRole('button', { name: 'Add a rate change' }).click();
    await page.getByLabel('From', { exact: true }).selectOption('May');
    await page.getByLabel('New rate').fill('10');
    await expect(result(page)).toContainText('All 2 months are within the agreed rate');
    await expect(page.getByRole('heading', { name: 'Message to your lender' })).toBeHidden();
  });

  test('a file can be opened, and what cannot be read is explained', async ({ page }) => {
    const open = (name: string, text: string) =>
      page
        .locator('input[type=file]')
        .setInputFiles({ name, mimeType: 'text/plain', buffer: Buffer.from(text) });
    await open('statement.csv', MINE);
    await expect(result(page)).toContainText('Your lender charged too much, by₹857');
    await open('statement.pdf', '%PDF-1.7');
    await expect(page.getByRole('alert')).toContainText('That is a PDF');
    // The statement read before it is kept.
    await expect(box(page)).toHaveValue(MINE);
    await box(page).fill('Dear customer');
    await expect(page.getByRole('alert')).toBeHidden();
    await expect(result(page)).toContainText('No entries were found');
    await page.getByRole('button', { name: 'Go back to the example' }).click();
    await expect(result(page)).toContainText('In this example');
  });

  test('the rest of the loan can be planned', async ({ page }) => {
    await page.getByRole('button', { name: 'Use this loan in Plan' }).click();
    await expect(page.getByRole('tab', { name: 'Plan' })).toBeFocused();
    await expect(page.getByLabel('Interest rate a year')).toHaveValue('8.15');
    await expect(page.getByLabel('EMI you pay now')).toHaveValue('36,400');
    await expect(result(page)).toContainText('until');
  });
});

test('debts that can never be cleared are called out', async ({ page }) => {
  await page.getByRole('tab', { name: 'Clear debts' }).click();
  await expect(result(page)).toContainText('Free of debt in');
  await page.getByLabel('Extra a month, over your usual payments').fill('0');
  for (const name of ['Personal loan', 'Bike loan']) {
    await page.getByRole('button', { name: `Remove ${name}` }).click();
  }
  await page.getByLabel('Payment a month').fill('2000');
  await expect(result(page)).toContainText('never clear your debts');
});

test('a co-owner doubles the deduction on a home under construction', async ({ page }) => {
  await page.getByRole('tab', { name: 'Under construction' }).click();
  await expect(result(page)).toContainText('Paying full EMIs from the start saves');
  await page.getByLabel('Tax regime').selectOption('Old regime');
  const saved = page.locator('.stat', { hasText: 'Tax saved over the loan' }).locator('.value');
  const lakh = async () => Number(/[\d.]+/.exec(await saved.innerText())?.[0]);
  const alone = await lakh();
  await page.getByLabel('Who owns it and pays the loan').selectOption('Two co-owners');
  await expect.poll(lakh).toBeGreaterThan(alone * 1.3);
});

test('opens without a network after the first visit', async ({ page, context }) => {
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
  // Opening another file of the app must not replace the saved page.
  await page.goto('/icon.svg');
  await context.setOffline(true);
  await page.goto('/');
  await expect(result(page)).toContainText('You save');
  await context.setOffline(false);
  // Chrome looks for a favicon when it shows a bare image. The app's own page never does.
  problems = problems.filter((p) => !p.endsWith('/favicon.ico'));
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
