import AxeBuilder from '@axe-core/playwright';
import { chromium, expect, test, type BrowserContext, type Page } from '@playwright/test';

const TOOLS = [
  'Plan',
  'Check statement',
  'Switch lender',
  'Clear debts',
  'Can’t pay an EMI',
  'Break an FD',
  'Compare loans',
  'No-cost EMI',
  'Education loan',
  'Gold loan',
  'Loan insurance',
  'Fixed or floating',
  'Afford a home',
  'Rent or buy',
  'PMAY subsidy',
  'Home being built',
  'Overdraft loan',
];
const result = (page: Page) => page.getByRole('region', { name: 'Result' });
const tools = (page: Page) => page.getByRole('navigation', { name: 'Tools' });

/** Follows the link to a tool. On a phone, it is in a menu. */
async function goTo(page: Page, name: string): Promise<void> {
  const menu = page.getByRole('button', { name: 'All tools' });
  if (await menu.isVisible()) await menu.click();
  await tools(page)
    .getByRole('link', { name: new RegExp(`^${name}`) })
    .click();
}

/** Lets a test read what the page has copied. Firefox is told to allow it in the settings. */
async function allowPasting(context: BrowserContext): Promise<void> {
  const engine = context.browser()?.browserType().name();
  if (engine === 'chromium') await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  if (engine === 'webkit') await context.grantPermissions(['clipboard-read']);
}

let problems: string[];
test.beforeEach(async ({ page }) => {
  problems = [];
  page.on('pageerror', (e) => problems.push(e.message));
  page.on('console', (m) => {
    // Firefox reports it as an error if a test reloads the page while an icon is still loading.
    if (m.type() !== 'error' || m.text().includes('A ServiceWorker intercepted')) return;
    problems.push(`${m.text()} ${m.location().url}`);
  });
  await page.goto('/');
  // On a slow computer, the page appears after it has loaded. A key pressed before that is lost.
  await page.getByRole('main').waitFor();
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
  await expect(result(page)).toContainText('Paying extra saves you');
  await page.getByRole('button', { name: 'Add a rate change' }).click();
  await page.getByLabel('New rate').fill('14');
  await expect(result(page)).toContainText('EMI has to rise');
});

test('a tenure no lender would allow is not offered as a way out', async ({ page }) => {
  const card = page.locator('section', { hasText: 'If your rate changed today' });
  const tenure = page.getByRole('group', { name: 'Time left to repay' }).getByLabel('Years');
  await expect(card).toContainText('Never repaid');
  await expect(card).toContainText('the EMI has to rise as well');
  await tenure.fill('28');
  await expect(card).toContainText('Over 30 years');
  await tenure.fill('10');
  await expect(card).not.toContainText('has to rise');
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
  await goTo(page, 'Switch lender');
  await page.getByRole('button', { name: 'Copy my loan from Plan' }).click();
  await expect(page.getByLabel('Amount you still owe')).toHaveValue('33,00,000');
  await expect(page.getByRole('button', { name: 'Copy my loan from Plan' })).toBeHidden();
  await goTo(page, 'Clear debts');
  await page.getByRole('button', { name: 'Add my loan from Plan' }).click();
  await expect(page.getByLabel('Payment a month').last()).toHaveValue('28,639');
});

test('a no-cost EMI shows what it really costs', async ({ page }) => {
  await goTo(page, 'No-cost EMI');
  await expect(result(page)).toContainText('This EMI costs you₹3,692');
  await page.getByLabel('Price if you pay at once').fill('62,000');
  await expect(result(page)).toContainText('This EMI saves you₹1,308');
});

test('every tool has its own address, and the back button returns to the last one', async ({
  page,
}) => {
  await goTo(page, 'No-cost EMI');
  await expect(page).toHaveURL('/?tool=no-cost');
  await expect(page).toHaveTitle('No-cost EMI · EMI Planner');
  await goTo(page, 'Rent or buy');
  await page.reload();
  await expect(result(page)).toContainText('ahead by');
  await page.goBack();
  await expect(result(page)).toContainText('This EMI costs you');
  await page.goBack();
  await expect(page).toHaveURL('/');
  await expect(result(page)).toContainText('Paying extra saves you');
  // An address from an older version, or one with a mistake in it, still opens the planner.
  await page.goto('/?tool=unknown');
  await expect(result(page)).toContainText('Paying extra saves you');
});

test('a tool can be opened in a tab of its own', async ({ page, context }, { project }) => {
  test.skip(!!project.use.isMobile, 'There are no keys to hold down on a phone');
  const opened = context.waitForEvent('page');
  await tools(page)
    .getByRole('link', { name: 'Rent or buy' })
    .click({ modifiers: ['ControlOrMeta'] });
  await expect(result(await opened)).toContainText('ahead by');
  await expect(result(page)).toContainText('Paying extra saves you');
});

test('the menu can be closed again, and is always within reach', async ({ page }, { project }) => {
  test.skip(!project.use.isMobile, 'All tools fit on a wide screen');
  const menu = page.getByRole('dialog', { name: 'What do you want to do?' });
  const bar = page.getByRole('button', { name: 'All tools' });
  await bar.click();
  await expect(menu.getByRole('link', { name: /^Clear debts/ })).toContainText('fastest way out');
  await page.keyboard.press('Escape');
  await expect(menu).toBeHidden();
  await bar.click();
  // Next to the menu, not on it.
  await page.mouse.click(200, 20);
  await expect(menu).toBeHidden();
  // The bar stays in view at the end of a long page.
  await page.evaluate(() => window.scrollTo(0, 3000));
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(1000);
  await expect(bar).toBeInViewport();
  await goTo(page, 'Compare loans');
  await expect(bar).toHaveText('Compare loans All tools');
  expect(await page.evaluate(() => window.scrollY)).toBe(0);
});

test('the keyboard goes straight to a tool', async ({ page, browserName }) => {
  await page.keyboard.press('Tab');
  const skip = page.getByRole('link', { name: 'Skip the menu' });
  await expect(skip).toBeFocused();
  // Until then, all of it is cut away.
  await expect(skip).toHaveCSS('clip-path', 'none');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Tab');
  // Firefox stops at a column that scrolls, so that the arrow keys can move it.
  if (browserName === 'firefox') await page.keyboard.press('Tab');
  await expect(page.getByLabel('Loan amount, or what you still owe')).toBeFocused();
  await goTo(page, 'No-cost EMI');
  await expect(page.getByRole('main', { name: 'No-cost EMI' })).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(page.getByLabel('Price with the EMI offer')).toBeFocused();
});

test.describe('sharing', () => {
  const amount = (page: Page) => page.getByLabel('Loan amount, or what you still owe');
  const banner = (page: Page) => page.getByRole('region', { name: 'Shared plan' });

  /** Leaves the user's own plan at 30 lakh and returns a link to one of 25 lakh. */
  async function makeLink(page: Page): Promise<string> {
    await allowPasting(page.context());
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
  for (const name of TOOLS) await goTo(page, name);
  expect([...hosts]).toEqual(['localhost:4173']);
  const blocked = await page.evaluate(() =>
    fetch('https://example.com').then(
      () => 'allowed',
      () => 'blocked',
    ),
  );
  expect(blocked).toBe('blocked');
  // The browser logs the refusal as an error, which is the point of this test.
  problems = problems.filter((p) => !/Content.Security.Policy|access control/.test(p));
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

test('a printed page has the figures but not the buttons, in black on white', async ({ page }) => {
  const ink = () => page.evaluate(() => getComputedStyle(document.body).color);
  await page.emulateMedia({ colorScheme: 'light' });
  const black = await ink();
  await page.emulateMedia({ colorScheme: 'dark' });
  expect(await ink()).not.toBe(black);
  await page.emulateMedia({ colorScheme: 'dark', media: 'print' });
  expect(await ink()).toBe(black);
  await expect(page.getByLabel('Loan amount, or what you still owe')).toBeVisible();
  const table = page.getByRole('region', { name: 'Repayment schedule' });
  await expect(table.getByRole('row').nth(1)).toHaveText(/^20\d\d-\d\d/);
  await expect(page.getByRole('button', { name: 'Reset' })).toBeHidden();
  await expect(page.getByRole('button', { name: 'Download CSV' })).toBeHidden();
  await expect(tools(page)).toBeHidden();
});

test('charts can be read with the keyboard', async ({ page }) => {
  const chart = page.getByRole('img', { name: /Loan balance/ });
  await chart.focus();
  await chart.press('ArrowRight');
  await expect(page.getByText('Before the first EMI')).toBeVisible();
});

test('your own lender’s offer is weighed against a new lender', async ({ page }) => {
  await goTo(page, 'Switch lender');
  await expect(result(page)).toContainText('The new lender saves you most₹2.85\u00a0lakh');
  await expect(result(page)).toContainText('Ask your own lender for 8.56% or less');
  await expect(result(page)).toContainText('only after 3 years');
  const table = page.getByRole('region', { name: 'The three choices' });
  await expect(table.getByRole('row', { name: /^You save/ })).toContainText('₹2.08\u00a0lakh');
  // With the rate it was told to ask for, there is no reason to move.
  await page.getByLabel('Offered rate').fill('8.56');
  await expect(result(page)).toContainText('Your own lender saves you most');
  await expect(result(page)).toContainText('could ask up to 8.56%');
});

test('a longer switch is flagged when it costs more', async ({ page }) => {
  await goTo(page, 'Switch lender');
  await expect(result(page)).not.toContainText('longer');
  await page.getByLabel('Repay over').selectOption('A different tenure');
  await page.getByRole('group', { name: 'New tenure' }).getByLabel('Years').fill('20');
  await expect(result(page)).toContainText('Your own lender saves you most');
  await expect(result(page)).toContainText('Taking 5 years longer costs you ₹12.41\u00a0lakh');
  await page.getByLabel('Repay over').selectOption('The time you have left');
  await expect(result(page)).toContainText('The new lender saves you most');
});

test('an offer that changes nothing is no reason to switch', async ({ page }) => {
  await goTo(page, 'Switch lender');
  await page.getByLabel('Offered rate').fill('9.25');
  await page.getByLabel('Fee for the lower rate').fill('0');
  await expect(result(page)).toContainText('The new lender saves you most');
  await page.getByLabel('New rate').fill('9.2');
  await expect(result(page)).toContainText('Stay as you are');
  await expect(result(page)).not.toContainText('Ask your own lender');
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
  await goTo(page, 'Rent or buy');
  await expect(result(page)).toContainText('Renting leaves you ahead by₹15.22 lakh');
  const growth = page.getByLabel('Home prices rise a year by');
  await growth.fill('10');
  await expect(result(page)).toContainText('Buying leaves you ahead by');
  // The number pad of a phone may have no minus sign.
  await expect(growth).toHaveAttribute('inputmode', 'text');
  await growth.fill('-2');
  await expect(result(page)).toContainText('Renting leaves you ahead by');
  await page.getByLabel('Your down payment').fill('5 lakh');
  await expect(result(page)).toContainText('you need ₹16 lakh as down payment');
});

test.describe('checking a statement', () => {
  const box = (page: Page) => page.getByLabel('Or paste its text');
  const MINE = [
    '01/04/2026 INTEREST 7,000.00 10,00,000.00',
    '01/05/2026 INTEREST 7,397.00 10,07,397.00',
    '10/05/2026 LEGAL FEE 2,000.00 10,09,397.00',
    '01/06/2026 INTEREST 8,568.00 10,17,965.00',
  ].join('\n');
  test.beforeEach(({ page }) => goTo(page, 'Check statement'));

  test('the example is overcharged, and the lender can be told', async ({ page, context }) => {
    await expect(result(page)).toContainText('the lender charged too much, by₹8,087');
    await expect(result(page)).toContainText('32 months checked against the repo rate plus 2.65%');
    await allowPasting(context);
    await page.getByRole('button', { name: 'Copy message' }).click();
    await expect(page.getByText('Copied')).toBeVisible();
    const message = await page.evaluate(() => navigator.clipboard.readText());
    expect(message).toContain('is ₹8,087 higher than it should be');
    const download = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Download CSV' }).click();
    expect((await download).suggestedFilename()).toBe('interest-check.csv');
  });

  test('a statement is checked, and never saved or shared', async ({ page, context }) => {
    await allowPasting(context);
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
    await goTo(page, 'Rent or buy');
    await goTo(page, 'Check statement');
    await expect(box(page)).toHaveValue(MINE);
    expect(await link()).toBe(before);
    expect(await page.evaluate(() => JSON.stringify({ ...localStorage }))).not.toContain('LEGAL');
    await page.reload();
    await goTo(page, 'Check statement');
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

  const files = (page: Page) => page.locator('input[type=file]');
  const open = (page: Page, name: string, content: string | Buffer) =>
    files(page).setInputFiles({
      name,
      mimeType: 'application/octet-stream',
      buffer: Buffer.from(content),
    });

  test('a PDF can be opened', async ({ page }) => {
    // Prints the example as a bank would, with dates and descriptions broken over several lines.
    const rows = (await box(page).inputValue()).split('\n').slice(1);
    const table = rows.map((row) => {
      const [, day, month, year, details, amount, balance] =
        /^(\d+)\/(\d+)\/(\d+) (.*?) ([\d,.]+) ([\d,.]+)$/.exec(row) ?? [];
      const date = `${day} ${'Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec'.split(' ')[Number(month) - 1]} ${year}`;
      const cells = details?.startsWith('EMI') ? ['', amount] : [amount, ''];
      return `<tr><td>${[date, date, `${details} FOR LOAN ACCOUNT 0123456`, ...cells, `-${balance}`].join('<td>')}`;
    });
    // Only Chrome can print to a file.
    const executablePath = process.env.CHROMIUM_PATH;
    const chrome = await chromium.launch(executablePath ? { executablePath } : {});
    const printer = await chrome.newPage();
    await printer.setContent(`<style>td { border: 1px solid; vertical-align: middle }
      tr { break-inside: avoid } td:nth-child(-n + 3) { width: 40px }</style>
      <h1>Example Bank</h1><table>${table.join('')}</table>`);
    const pdf = await printer.pdf({ format: 'A4' });
    await chrome.close();
    await open(page, 'statement.pdf', pdf);
    await expect(result(page)).toContainText('Your lender charged too much, by₹8,087');
    await expect(box(page)).toHaveValue(/^05 Apr 2024 05 Apr 2024 EMI RECEIVED FOR LOAN/m);
  });

  test('a locked PDF asks for its password', async ({ page }) => {
    await files(page).setInputFiles('tests/fixtures/locked.pdf');
    const password = page.getByLabel('Password of this file');
    await expect(password).toBeFocused();
    await password.fill('31121999');
    await password.press('Enter');
    await expect(page.getByRole('alert')).toContainText('That password does not open it');
    await expect(password).toHaveValue('');
    await password.fill('01011990');
    await page.getByRole('button', { name: 'Open it' }).click();
    await expect(result(page)).toContainText('All 12 months are within the agreed rate');
    await expect(password).toBeHidden();
    await expect(page.getByRole('button', { name: 'Open a PDF' })).toBeFocused();
  });

  test('a file can be dropped anywhere on the page', async ({ page }, { project }) => {
    test.skip(!!project.use.isMobile, 'Files are not dragged on a phone');
    const files = await page.evaluateHandle((text) => {
      const held = new DataTransfer();
      held.items.add(new File([text], 'statement.txt'));
      return held;
    }, MINE);
    const footer = page.locator('footer');
    await footer.dispatchEvent('dragover', { dataTransfer: files });
    await expect(page.getByRole('button', { name: 'Drop the file to open it' })).toBeVisible();
    await footer.dispatchEvent('dragleave');
    await expect(page.getByRole('button', { name: 'Open a PDF' })).toBeVisible();
    await footer.dispatchEvent('drop', { dataTransfer: files });
    await expect(result(page)).toContainText('Your lender charged too much, by₹857');
  });

  test('a file can be opened, and what cannot be read is explained', async ({ page }) => {
    await open(page, 'statement.csv', MINE);
    await expect(result(page)).toContainText('Your lender charged too much, by₹857');
    await open(page, 'statement.pdf', '%PDF-1.7');
    await expect(page.getByRole('alert')).toContainText('That PDF could not be read');
    // The statement read before it is kept.
    await expect(box(page)).toHaveValue(MINE);
    await box(page).fill('Dear customer');
    await expect(page.getByRole('alert')).toBeHidden();
    await expect(result(page)).toContainText('No entries were found');
    await page.getByRole('button', { name: 'Go back to the example' }).click();
    await expect(result(page)).toContainText('In this example');
    await files(page).setInputFiles('tests/fixtures/statement.xlsx');
    await expect(result(page)).toContainText('Your lender charged too much, by₹8,087');
  });

  test('a PDF can be opened without a network once one has been', async ({ page, context }) => {
    await page.evaluate(() => navigator.serviceWorker.ready.then(() => undefined));
    await page.reload();
    const locked = async (): Promise<void> => {
      await goTo(page, 'Check statement');
      await files(page).setInputFiles('tests/fixtures/locked.pdf');
      await expect(page.getByLabel('Password of this file')).toBeVisible();
    };
    await locked();
    // Opening the page again clears out old files, but not these.
    await page.reload();
    await context.setOffline(true);
    await page.reload();
    await locked();
    await context.setOffline(false);
  });

  test('the rest of the loan can be planned', async ({ page }) => {
    await page.getByRole('button', { name: 'Use this loan in Plan' }).click();
    await expect(page.getByRole('main', { name: 'Plan' })).toBeFocused();
    await expect(page.getByLabel('Interest rate a year')).toHaveValue('8.15');
    await expect(page.getByLabel('EMI you pay now')).toHaveValue('36,400');
    await expect(result(page)).toContainText('until');
  });
});

test('debts that can never be cleared are called out', async ({ page }) => {
  await goTo(page, 'Clear debts');
  await expect(result(page)).toContainText('Free of debt in');
  await page.getByLabel('Extra a month, over your usual payments').fill('0');
  for (const name of ['Personal loan', 'Bike loan']) {
    await page.getByRole('button', { name: `Remove ${name}` }).click();
  }
  await page.getByLabel('What you pay').selectOption('A fixed amount');
  await page.getByLabel('Payment a month').fill('2000');
  await expect(result(page)).toContainText('would not clear your debts in 50 years');
  await expect(result(page)).toContainText('You pay too little on Credit card.');
});

test('a debt with nothing owed is not given a closing date', async ({ page }) => {
  await goTo(page, 'Clear debts');
  await page.getByLabel('Amount owed').first().fill('0');
  const dates = page.getByRole('region', { name: 'Closing dates' });
  await expect(dates.getByRole('row', { name: /^Credit card/ })).toHaveText(
    'Credit cardNothing owedNothing owedNothing owed',
  );
});

test('paying only the minimum on a card is shown to take years', async ({ page }) => {
  await goTo(page, 'Clear debts');
  const card = page.getByRole('group', { name: 'Credit card' });
  const closing = page
    .getByRole('region', { name: 'Closing dates' })
    .getByRole('row', { name: /^Credit card/ })
    .getByRole('cell')
    .last();
  await expect(closing).toHaveText('15 yr 7 mo');
  await expect(card).toContainText('It comes to ₹4,904 this month');
  await card.getByLabel('What you pay').selectOption('The minimum: 5% of the bill');
  await expect(card).toContainText('HDFC Bank');
  await card.getByLabel('What you pay').selectOption('A fixed amount');
  await card.getByLabel('Payment a month').fill('4904');
  await expect(closing).toHaveText('2 yr 4 mo');
  // The same debt without the GST that only a card has.
  await expect(card).toContainText('49.56% a year with GST');
  await card.getByLabel('What it is').selectOption('Loan');
  await expect(closing).toHaveText('2 yr 1 mo');
});

test('a time with less money shows what a break costs, and what to ask for', async ({
  page,
  context,
}) => {
  await goTo(page, 'Can’t pay an EMI');
  await page.getByLabel('It starts with the EMI of', { exact: true }).selectOption('Jan');
  const year = await page.getByLabel('It starts with the EMI of: year').inputValue();
  await expect(result(page)).toContainText('You are short of₹90,352in 6 months');
  await expect(result(page)).toContainText(`You fall short on5 Mar ${year}`);
  await expect(result(page)).toContainText('A break costs you₹5,187if you catch up in a year');
  const ways = page.getByRole('region', { name: 'Ways to catch up' });
  await expect(ways.getByRole('row', { name: /^The same EMI/ })).toHaveText(
    'The same EMI, for longer₹43,392 a month21 yr₹4.07 lakh',
  );

  // The message asks for the way that was chosen.
  await page
    .getByLabel('How you will catch up after a break')
    .selectOption('The same EMI, for longer');
  await expect(result(page)).toContainText('₹4.07\u00a0lakhif the loan runs longer for it');
  await allowPasting(context);
  await page.getByRole('button', { name: 'Copy message' }).click();
  await expect(page.getByText('Copied')).toBeVisible();
  const message = await page.evaluate(() => navigator.clipboard.readText());
  expect(message).toContain(`From 5 Jan ${year} I will have less money for 6\u00a0months`);
  expect(message).toContain('until the loan is repaid, 1\u00a0year later than planned');
});

test('paying enough keeps the loan from turning bad', async ({ page }) => {
  await goTo(page, 'Can’t pay an EMI');
  await page.getByLabel('It starts with the EMI of', { exact: true }).selectOption('Jan');
  const year = await page.getByLabel('It starts with the EMI of: year').inputValue();
  await expect(result(page)).toContainText(`The loan turns bad4 Jul ${year}`);
  await expect(result(page)).toContainText('What would avoid that₹20,595a month');
  await expect(page.getByText('The earliest day on which it can sell the home.')).toBeVisible();

  await page.getByLabel('What you can still pay a month').fill('20595');
  await expect(result(page)).toContainText('The loan turns badNever');
  await expect(page.getByText('The earliest day on which it can sell the home.')).toBeHidden();

  // If savings fill the gap, there is nothing to ask for.
  await page.getByLabel('Savings you can use for it').fill('2 lakh');
  await expect(result(page)).toContainText('Nothingbecause your savings fill the gap');
  await expect(page.getByRole('heading', { name: 'Message to your lender' })).toBeHidden();
});

test('a deposit shows the cheapest way to money, by how long it is needed', async ({ page }) => {
  await goTo(page, 'Break an FD');
  await expect(result(page)).toContainText('Take out a partIt costs you ₹10,643');
  await expect(result(page)).toContainText('Borrowing on it is cheaperUp to 6\u00a0months');
  await expect(result(page)).toContainText('The bank pays for all of it now₹8,65,104');
  const ways = page.getByRole('region', { name: 'Ways to get the money' });
  const borrow = ways.getByRole('row', { name: /^Borrow on it/ });
  await expect(borrow).toHaveText('Borrow on it at 7.3%₹26,000₹12,522');

  // The interest that breaking it costs is lost at once, so a loan is better for a short time.
  await page.getByLabel('For how many months?').fill('3');
  await expect(result(page)).toContainText('Borrow on itIt costs you ₹3,883');
  await page.getByLabel('For how many months?').fill('12');
  await page.getByLabel('Does your bank pay out a part').selectOption('No, only all of it');
  await expect(result(page)).toContainText('Borrow on itIt costs you ₹12,522');
  await expect(ways.getByRole('row', { name: /^Take out a part/ })).toHaveCount(0);

  await page.getByLabel('How much?').fill('7.5 lakh');
  await expect(borrow).toContainText('Not possible');
  await page.getByLabel('How much?').fill('9 lakh');
  await expect(result(page)).toContainText('The most that this deposit can give you₹8,65,104');
});

test('a deposit can move to a higher rate, or repay a loan', async ({ page }) => {
  await goTo(page, 'Break an FD');
  const goal = page.getByLabel('What would you break it for?');
  await goal.selectOption('A higher rate');
  await expect(result(page)).toContainText('If you move it now, you lose₹8,295');
  await expect(result(page)).toContainText('A new deposit has to pay7.35%');
  await page.getByLabel('A new deposit pays').fill('7.5');
  await expect(result(page)).toContainText('If you move it now, you gain₹1,442');
  await page.getByLabel('A new deposit pays').fill('6.5');

  await goal.selectOption('A loan that I could repay');
  await expect(result(page)).toContainText('If you repay the loan with it, you gain₹48,464');
  await expect(result(page)).toContainText('The loan ends6\u00a0years 8\u00a0months sooner');
  await page.getByLabel('Interest rate a year').fill('5');
  await expect(result(page)).toContainText('you lose₹1,503');
  await expect(result(page)).toContainText('It pays for a loan at5.11%');

  // The bank's rate for that long can be the higher one, and banks differ on what they do then.
  const takes = page.getByLabel('What does your bank pay?');
  await expect(takes).toBeHidden();
  await page.getByLabel('The bank’s rate for 1 year 6 months').fill('6.6');
  await expect(takes).toBeVisible();
});

test('an education loan shows what it grows to, and how to owe less', async ({ page }) => {
  await goTo(page, 'Education loan');
  await expect(result(page)).toContainText('You owe when the EMIs start₹15.99\u00a0lakh');
  await expect(result(page)).toContainText('₹3.99\u00a0lakh of unpaid interest');
  const ways = page.getByRole('region', { name: 'Ways to pay less' });
  await expect(ways.getByRole('row', { name: /all at the end/ })).toContainText('₹2.68\u00a0lakh');
  await expect(page.getByText('Save first, pay later.')).toBeVisible();

  // What you pay early is your own plan, and goes to the top.
  await page.getByLabel('You pay a month').fill('9,500');
  await expect(result(page)).toContainText('out of the ₹12\u00a0lakh you were lent');
  await expect(ways.getByRole('row', { name: /^₹9,500 a month/ })).toBeVisible();
  await page.getByLabel('You pay a month').fill('0');

  // A lower rate can be worth more than what savings earn.
  await page.getByLabel('Rate cut for paying all the interest').fill('1');
  await expect(page.getByText('Save first, pay later.')).toBeVisible();
  await page.getByLabel('The cut lasts').selectOption('For the whole loan');
  await expect(page.getByText('Paying every month is worth it here.')).toBeVisible();

  await page.getByLabel('Interest you don’t pay joins the loan').selectOption('monthly');
  await expect(page.getByText('charges interest on unpaid interest')).toBeVisible();
  await expect(ways.getByRole('row', { name: /all at the end/ })).toHaveCount(0);
});

test('the government can pay the interest while you study', async ({ page }) => {
  await goTo(page, 'Education loan');
  await page.getByLabel('Loan amount').fill('8 lakh');
  await page.getByLabel('The government pays').selectOption('part');
  await expect(page.getByText('up to ₹8 lakh a year')).toBeVisible();
  await expect(result(page)).toContainText('Government pays₹84,000');
  await page.getByLabel('The government pays').selectOption('all');
  await expect(result(page)).toContainText('the loan itself, without any interest added');
  await expect(page.getByText('paying earlier saves you nothing')).toBeVisible();
});

test('interest paid while studying uses up the tax years', async ({ page }) => {
  await goTo(page, 'Education loan');
  await page.getByLabel('Rate cut for paying all the interest').fill('1');
  await page.getByLabel('The cut lasts').selectOption('For the whole loan');
  const card = page.locator('section', { hasText: 'Tax regime of whoever pays' }).last();
  await expect(card).toContainText('The new regime gives no deduction');
  await card.getByLabel('Tax regime of whoever pays').selectOption('Old regime');
  await expect(card).toContainText('only for 8 tax years');
  await expect(card).toContainText('paying the interest all at the end saves you the most');
});

test('a gold loan shows what the gold can carry, and what a fall in its price asks for', async ({
  page,
}) => {
  await goTo(page, 'Gold loan');
  await expect(result(page)).toContainText('The most a lender can give you₹2,20,249');
  await expect(result(page)).toContainText('The price can fall by9.1%');
  await expect(page.getByText('you can get ₹21,052 more on the same gold.')).toBeVisible();
  const falls = page.getByRole('region', { name: 'If the price of gold falls' });
  await expect(falls.getByRole('row', { name: /^30%/ })).toContainText('₹45,8267.44 g more');
  await expect(page.getByText('Borrow ₹1,54,174 or less')).toBeVisible();

  await page.getByLabel('How you repay').selectOption('interest');
  await expect(result(page)).toContainText('You pay a month₹1,667and ₹2\u00a0lakh after 1 year');
  await expect(falls.getByRole('row', { name: /^10%/ })).toContainText('Nothing');
  await page.getByLabel('Loan amount, or what you still owe').fill('3 lakh');
  await expect(result(page)).toContainText('is over the limit for this gold');
  await expect(result(page)).toContainText('pay back ₹58,699, or to pledge 8.03 g more');
});

test('a gold loan with nothing to pay until the end runs for a year at most', async ({ page }) => {
  await goTo(page, 'Gold loan');
  const months = page.getByLabel('Months until it is repaid');
  const ways = page.getByRole('region', { name: 'Ways to repay' });
  await months.fill('18');
  await expect(page.getByText('Enter 1 to 12')).toBeVisible();
  await page.getByLabel('How you repay').selectOption('EMIs');
  await months.fill('36');
  await expect(result(page)).toContainText('for 3 years');
  await expect(ways.getByRole('row', { name: /^All at the end/ })).toHaveCount(0);
  await page.getByLabel('How you repay').selectOption('All at the end');
  await expect(months).toHaveValue('12');
  await expect(ways.getByRole('row', { name: /^All at the end/ })).toBeVisible();
});

test('the bank’s insurance is weighed against a term plan of your own', async ({ page }) => {
  await goTo(page, 'Loan insurance');
  await expect(result(page)).toContainText(
    'If the loan ends after 10\u00a0years, your own plan costs you₹1.36\u00a0lakh less',
  );
  await expect(result(page)).toContainText('the bank could ask₹61,200instead of ₹1,50,000');
  await expect(result(page)).toContainText('Whenever the loan ends, your own plan costs no more');
  await expect(result(page)).toContainText('That makes it 8.91% instead of 8.5%');

  await page.getByLabel('Premium a year').fill('30,000');
  await expect(result(page)).toContainText('your own plan costs you₹69,942 more');
  await expect(result(page)).toContainText(
    'If the loan runs for 5\u00a0years 1\u00a0month or longer, the bank’s insurance costs no more',
  );

  const costs = page.getByRole('region', { name: 'What each costs' });
  const back = costs.getByRole('row', { name: /^You get back/ });
  await expect(back).toHaveText('You get back₹31,141₹0');
  await page
    .getByLabel('If the loan ends early, you get back')
    .selectOption('50%, after the first year');
  await expect(back).toHaveText('You get back₹31,780₹0');
  await page.getByRole('group', { name: 'After' }).getByLabel('Years').fill('20');
  await expect(back).toHaveText('You get back₹0₹0');
});

test('insurance that is over before the loan leaves the family with a debt', async ({ page }) => {
  await goTo(page, 'Loan insurance');
  await expect(page.getByRole('group', { name: 'The cover lasts' })).toBeHidden();
  await page.getByLabel('It covers you for').selectOption('A shorter time');
  await expect(result(page)).toContainText(
    'The bank’s insurance ends 10\u00a0years before the loan does. You still owe ₹36.05\u00a0lakh then',
  );
  await page.getByRole('group', { name: 'The cover lasts' }).getByLabel('Years').fill('5');
  await expect(
    page.getByText(
      'The bank’s insurance would be over by then, and they would owe ₹36.05\u00a0lakh',
    ),
  ).toBeVisible();
  await page.getByRole('group', { name: 'Time to repay' }).getByLabel('Years').fill('5');
  await expect(result(page)).not.toContainText('before the loan does');
  await page.getByRole('button', { name: 'Copy my loan from Plan' }).click();
  await expect(result(page)).toContainText('ends 15\u00a0years before the loan does');
});

test('a fixed rate is weighed against a floating one', async ({ page }) => {
  await goTo(page, 'Fixed or floating');
  await expect(result(page)).toContainText('wins if the floating rate rises by0.8 pointsor more');
  await expect(result(page)).toContainText(
    '₹1.87\u00a0lakh moreif the loan ends after 5\u00a0years',
  );
  await expect(result(page)).toContainText('the fixed rate would have won59 of 214 times');
  const moves = page.getByRole('region', { name: 'If the floating rate moves' });
  await expect(moves.getByRole('row', { name: /^rises by 1 point/ })).toHaveText(
    'rises by 1 point₹46,580₹48,887',
  );
  await expect(moves.getByRole('row', { name: /^repeats 2008 to 2009/ })).toContainText(
    'down 4.25 points₹31,114',
  );
  const starts = page.getByRole('region', { name: 'By the repo rate at the start' });
  await expect(starts.getByRole('row', { name: /^Over 6.5%/ })).toContainText('2 of 91');

  await page.getByLabel('Floating rate today').fill('9.25');
  await page.getByLabel('Fixed rate', { exact: true }).fill('9.15');
  await expect(result(page)).toContainText('The floating rate wins only if it falls by0.11 points');
  await expect(moves.getByRole('row', { name: /^stays as it is/ })).toContainText('₹45,794₹25,019');
});

test('a loan that ends while its rate is fixed has a charge to pay', async ({ page }) => {
  await goTo(page, 'Fixed or floating');
  await expect(result(page)).not.toContainText('for ending the loan early');
  await page.getByLabel('It is fixed for').selectOption('As long as the loan runs');
  await expect(page.getByRole('group', { name: 'The rate is fixed for' })).toBeHidden();
  await expect(result(page)).toContainText('This counts ₹1,05,007 for ending the loan early.');
  await expect(result(page)).toContainText('rises by1.24 points');
  await page.getByLabel('Charge for ending it while the rate is fixed').fill('0');
  await expect(result(page)).not.toContainText('for ending the loan early');

  // Too long to look back at, and too short for the floating rate to move.
  const [ends, tenure] = ['After', 'Time to repay'].map((name) =>
    page.getByRole('group', { name }),
  );
  await tenure?.getByLabel('Years').fill('30');
  await ends?.getByLabel('Years').fill('30');
  await expect(page.getByText('look back at a loan that runs for 30\u00a0years')).toBeVisible();
  await expect(result(page)).not.toContainText('Since 2004');
  await ends?.getByLabel('Months').fill('3');
  await ends?.getByLabel('Years').fill('0');
  await expect(result(page)).toContainText('the loan ends before a floating rate can move');
  await expect(page.getByRole('heading', { name: 'What the floating rate could do' })).toBeHidden();
});

test('an overdraft loan is weighed against the bank and against prepaying', async ({ page }) => {
  await goTo(page, 'Overdraft loan');
  await expect(result(page)).toContainText('₹4.78\u00a0lakh better\u00a0off');
  await expect(result(page)).toContainText('It pulls aheadAfter 1\u00a0year 5\u00a0months');
  await expect(result(page)).toContainText(
    'leaves you ₹97,965 better off than that, even with ₹2\u00a0lakh kept in the bank.',
  );
  const ways = page.getByRole('region', { name: 'The three ways' });
  await expect(ways.getByRole('row', { name: /^You can take out/ })).toHaveText(
    /₹25\.17.lakh₹30\.48.lakh₹3\.11.lakh$/,
  );

  await page.getByLabel('Keep in the bank if you prepay').fill('4 lakh');
  await expect(result(page)).toContainText('It is also better than prepaying an ordinary loan');
  await expect(result(page)).toContainText('Keep less than ₹3.47\u00a0lakh there');

  await page.getByLabel('Savings you could park now').fill('2 lakh');
  await page.getByLabel('What you can add a month').fill('0');
  await expect(result(page)).toContainText('₹1.33\u00a0lakh worse\u00a0off');
  await expect(result(page)).toContainText('Not in 20\u00a0years');
  await page.getByLabel('Your savings earn a year, after tax').fill('9');
  await expect(result(page)).toContainText('Leave them there, and take the cheaper loan.');
});

test('copying a loan keeps the overdraft loan the dearer of the two', async ({ page }) => {
  await goTo(page, 'Overdraft loan');
  const usual = page.getByLabel('Rate of an ordinary home loan');
  const overdraft = page.getByLabel('Rate of the overdraft loan');
  const copy = page.getByRole('button', { name: 'Copy my loan from Plan' });
  await copy.click();
  await expect(usual).toHaveValue('8.5');
  await expect(overdraft).toHaveValue('9');
  await expect(copy).toBeHidden();
  await overdraft.fill('8.75');
  await usual.fill('8');
  await copy.click();
  await expect(usual).toHaveValue('8.5');
  await expect(overdraft).toHaveValue('8.75');
});

test('the PMAY subsidy shows what it saves, and what would lose it', async ({ page }) => {
  await goTo(page, 'PMAY subsidy');
  await expect(result(page)).toContainText('The government pays₹1,80,000of your loan, in 5 yearly');
  await expect(result(page)).toContainText('You pay less in all₹3.47\u00a0lakh');
  await expect(result(page)).toContainText('You can prepay a year₹1.39\u00a0lakh');
  const ways = page.getByRole('region', { name: 'With and without the subsidy' });
  await expect(ways.getByRole('row', { name: /^Debt-free in/ })).toHaveText(
    'Debt-free in20 yr20 yr16 yr 9 mo',
  );

  await page.getByLabel('What you prepay a year').fill('2 lakh');
  await expect(result(page)).toContainText('The government pays₹1,44,000of your loan, in 4 yearly');
  await expect(result(page)).toContainText(
    'better off if your savings earn more than 3.37% a year',
  );
  const payments = page.getByRole('region', { name: 'The five payments' });
  await expect(payments.getByRole('row').last()).toHaveText('4 yr 6 mo₹7.14 lakh35.68%Nothing');

  // This closes the loan within five years, and then all of it goes back.
  await page
    .getByLabel('When a payment comes')
    .selectOption('My EMI stays, and the loan ends sooner');
  await page.getByLabel('What you prepay a year').fill('5 lakh');
  await expect(result(page)).toContainText('Nothingbecause the loan ends within five years');
  await expect(page.getByText('All of it has to be paid back,')).toBeVisible();
});

test('a loan that gets no PMAY subsidy is told why, and what would help', async ({ page }) => {
  await goTo(page, 'PMAY subsidy');
  await page.getByLabel('Price of the home').fill('36 lakh');
  await expect(result(page)).toContainText('Nothingbecause the home costs more than ₹35\u00a0lakh');
  const rules = page.getByRole('region', { name: 'The rules, and what you have' });
  await expect(rules.getByRole('row', { name: /^The home costs/ })).toHaveText(/₹36.lakhNo$/);
  await expect(page.getByRole('heading', { name: 'When the payments come' })).toBeHidden();

  await page.getByLabel('Price of the home').fill('32 lakh');
  await page.getByRole('button', { name: 'Copy my loan from Plan' }).click();
  await expect(page.getByLabel('Loan amount')).toHaveValue('50,00,000');
  await expect(result(page)).toContainText('If you borrow ₹25\u00a0lakh, it pays ₹1,80,000.');
  await page.getByLabel('Loan amount').fill('24 lakh');
  await page.getByRole('group', { name: 'Time to repay' }).getByLabel('Years').fill('5');
  await expect(result(page)).toContainText('If you take 12\u00a0years to repay');
});

test('stages with decimals can add up to exactly 100%', async ({ page }) => {
  await goTo(page, 'Home being built');
  await page.getByRole('button', { name: 'Remove stage 4' }).click();
  // In binary, these add up to a hair over 100.
  const share = page.getByLabel('Share of the loan');
  for (const [i, value] of ['40.1', '33.7', '26.2'].entries()) await share.nth(i).fill(value);
  await expect(page.getByText('The stages add up to 100%.')).toBeVisible();
  await share.nth(2).fill('26');
  await expect(page.getByText('The other 0.2% is paid when you get the home.')).toBeVisible();
});

test('a co-owner doubles the deduction on a home under construction', async ({ page }) => {
  await goTo(page, 'Home being built');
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
  await expect(result(page)).toContainText('Paying extra saves you');
  await context.setOffline(false);
  // Chrome looks for a favicon when it shows a bare image. The app's own page never does.
  problems = problems.filter((p) => !p.endsWith('/favicon.ico'));
});

for (const colorScheme of ['light', 'dark'] as const) {
  for (const name of TOOLS) {
    test(`${name} is accessible and fits the screen in ${colorScheme} mode`, async ({
      page,
    }, info) => {
      await page.emulateMedia({ colorScheme });
      await goTo(page, name);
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
