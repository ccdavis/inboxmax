/**
 * Getting around with the arrow keys, in a real browser: the email list,
 * a message and back, and the sidebar.
 */
import { test, expect } from '@playwright/test';
import { signUpWithMailbox } from './helpers.js';

const focused = (page) => page.locator(':focus');
/** The open message's subject (the page has its own level-one heading too). */
const subject = (page) => page.getByRole('article').getByRole('heading', { level: 1 });
const rows = (page) => page.getByRole('main').locator('li[data-uid]');
/** The row painted as the highlight: the solid band. */
const highlighted = (page) => page.getByRole('main').locator('li[data-uid][class*="bg-cursor"]');

test('the arrow keys move a visible highlight through the inbox, and open and leave a message', async ({ page }) => {
  await signUpWithMailbox(page);
  // The list has focus from the start, on its first row.
  await expect(focused(page)).toContainText('PR #47 merged: fix dashboard layout');
  await expect(highlighted(page)).toHaveCount(1);
  await expect(highlighted(page)).toContainText('PR #47 merged: fix dashboard layout');

  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowDown');
  await expect(focused(page)).toContainText('Quick question about the API spec');
  await expect(highlighted(page)).toHaveCount(1);
  await expect(highlighted(page)).toContainText('Quick question about the API spec');
  // The highlight is a solid band of its own color, not the page background.
  const band = await highlighted(page).evaluate((row) => getComputedStyle(row).backgroundColor);
  const plain = await rows(page).first().evaluate((row) => getComputedStyle(row).backgroundColor);
  expect(band).not.toBe(plain);

  await page.keyboard.press('ArrowUp');
  await expect(focused(page)).toContainText('Your AWS billing summary');
  await page.keyboard.press('ArrowDown');

  // Enter opens it; Left arrow comes back to the same row.
  await page.keyboard.press('Enter');
  await expect(subject(page)).toHaveText('Quick question about the API spec');
  await page.keyboard.press('ArrowLeft');
  await expect(subject(page)).toHaveCount(0);
  await expect(focused(page)).toContainText('Quick question about the API spec');
  await expect(highlighted(page)).toContainText('Quick question about the API spec');

  // Right arrow opens it too; Escape and Alt+Left come back.
  await page.keyboard.press('ArrowRight');
  await expect(subject(page)).toHaveText('Quick question about the API spec');
  await page.keyboard.press('Escape');
  await expect(focused(page)).toContainText('Quick question about the API spec');
  await page.keyboard.press('Enter');
  await expect(subject(page)).toHaveText('Quick question about the API spec');
  await page.keyboard.press('Alt+ArrowLeft');
  await expect(focused(page)).toContainText('Quick question about the API spec');

  // Home and End reach the ends of the list.
  await page.keyboard.press('End');
  await expect(rows(page).last().locator(':focus')).toHaveCount(1);
  await page.keyboard.press('Home');
  await expect(focused(page)).toContainText('PR #47 merged: fix dashboard layout');
});

test('Tab passes through the list in one step, by way of the highlighted row', async ({ page }) => {
  await signUpWithMailbox(page);
  await page.keyboard.press('ArrowDown');
  await expect(focused(page)).toContainText('Your AWS billing summary');
  // On through that row's own buttons, then out of the list.
  for (const name of [/^Archive/, /^Delete/, /^Remember/, /^Mark .* as the last one seen$/]) {
    await page.keyboard.press('Tab');
    await expect(focused(page)).toHaveAccessibleName(name);
    await expect(focused(page)).toHaveAccessibleName(/Your AWS billing summary/);
  }
  await page.keyboard.press('Tab');
  await expect(page.getByRole('main').locator('li[data-uid] :focus')).toHaveCount(0);
});

test('the arrow keys cross between the sidebar and the list, and walk the sidebar', async ({ page }) => {
  const address = await signUpWithMailbox(page);
  await page.keyboard.press('ArrowDown');

  // Left: out to the sidebar, onto the open mailbox.
  await page.keyboard.press('ArrowLeft');
  await expect(focused(page)).toHaveText(address);
  await page.keyboard.press('ArrowDown');
  await expect(focused(page)).toHaveText('+ Add mailbox');
  await page.keyboard.press('ArrowUp');
  await page.keyboard.press('ArrowUp');
  await expect(focused(page)).toHaveAttribute('aria-expanded', 'true');
  await page.keyboard.press('ArrowUp');
  await expect(page.getByRole('textbox', { name: /Search emails/ })).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowDown');

  // Right: back into the list, on the row it was left at.
  await page.keyboard.press('ArrowRight');
  await expect(focused(page)).toContainText('Your AWS billing summary');

  // A folded section opens with Right and folds with Left.
  await page.keyboard.press('ArrowLeft');
  const folders = page.getByRole('button', { name: /Server folders/ });
  await folders.focus();
  await page.keyboard.press('ArrowRight');
  await expect(folders).toHaveAttribute('aria-expanded', 'true');
  await page.keyboard.press('ArrowDown');
  await expect(focused(page)).toHaveText(/Sent/);
  await page.keyboard.press('ArrowUp');
  await page.keyboard.press('ArrowLeft');
  await expect(folders).toHaveAttribute('aria-expanded', 'false');
});

test('a server folder and search results work the same way, and Escape leaves them', async ({ page }) => {
  await signUpWithMailbox(page);
  await page.getByRole('button', { name: /Server folders/ }).click();
  await page.getByRole('button', { name: /^Junk/ }).click();
  await expect(page.getByRole('main').getByText('You have won a prize!')).toBeVisible();
  // Focus starts on the folder's heading; Down goes onto the first message.
  await page.keyboard.press('ArrowDown');
  await expect(focused(page)).toContainText('You have won a prize!');
  await expect(highlighted(page)).toHaveCount(1);
  await page.keyboard.press('ArrowRight');
  await expect(subject(page)).toHaveText('You have won a prize!');
  await page.keyboard.press('ArrowLeft');
  await expect(focused(page)).toContainText('You have won a prize!');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('main').getByText('PR #47 merged: fix dashboard layout')).toBeVisible();

  const search = page.getByRole('textbox', { name: /Search emails/ });
  await search.fill('review');
  await search.press('Enter');
  await expect(page.getByRole('heading', { level: 2 })).toContainText('result');
  // Typing in the search box is left alone; Down from it walks the sidebar.
  await expect(search).toBeFocused();
  await rows(page).first().locator('button').first().focus();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('heading', { level: 2 })).not.toContainText('result');
  await expect(search).toHaveValue('');
  await expect(page.getByRole('main').locator('li[data-uid] :focus')).toHaveCount(1);
});
