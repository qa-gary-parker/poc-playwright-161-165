import { expect, type Page } from '@playwright/test';

export const APP_PORT = 4704;
export const appServer = (root: string) => ({
  command: `node ${root}/lib/static-server.mjs ${APP_PORT} ${root}/experiments/app`,
  url: `http://127.0.0.1:${APP_PORT}/`,
  reuseExistingServer: false,
});

const NEW_TASKS = [
  ['Book venue', 'Ada'], ['Send invites', 'Grace'], ['Order catering', 'Linus'], ['Print badges', 'Margaret'], ['Test projector', 'Ada'],
];

// One pass over the board: add 5 tasks, complete 5, use each filter, delete 2. 26 actions and 14 assertions.
export async function boardFlow(page: Page) {
  await page.goto(`http://127.0.0.1:${APP_PORT}/`);
  const tasks = page.getByRole('list', { name: 'Tasks' }).getByRole('listitem');
  await expect(tasks).toHaveCount(8);

  for (const [title, owner] of NEW_TASKS) {
    await page.getByLabel('Title').fill(title);
    await page.getByLabel('Owner').selectOption(owner);
    await page.getByRole('button', { name: 'Add task' }).click();
    await expect(tasks.filter({ hasText: title })).toBeVisible();
  }
  await expect(page.getByRole('status')).toHaveText('13 open, 0 done');

  for (const title of ['Write release notes', 'Fix login redirect', 'Plan sprint', 'Book venue', 'Order catering']) {
    await page.getByRole('checkbox', { name: `Done: ${title}` }).check();
  }
  await expect(page.getByRole('status')).toHaveText('8 open, 5 done');

  await page.getByRole('button', { name: 'Done', exact: true }).click();
  await expect(tasks.filter({ visible: true })).toHaveCount(5);
  await page.getByRole('button', { name: 'Open', exact: true }).click();
  await expect(tasks.filter({ visible: true })).toHaveCount(8);
  await page.getByRole('button', { name: 'All', exact: true }).click();
  await expect(tasks.filter({ visible: true })).toHaveCount(13);

  for (const title of ['Archive old projects', 'Send invites']) {
    await page.getByRole('button', { name: `Delete ${title}` }).click();
    await expect(tasks.filter({ hasText: title })).toHaveCount(0);
  }
  await expect(page.getByRole('status')).toHaveText('6 open, 5 done');
}
