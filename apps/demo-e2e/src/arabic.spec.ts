import { test, expect, type Page } from '@playwright/test';

const FSI = '⁨';
const PDI = '⁩';

async function startX(page: Page, id: string) {
  const box = await page.getByTestId(id).boundingBox();
  if (!box) throw new Error(`${id} not visible`);
  return box.x;
}

test.use({ locale: 'en-US', timezoneId: 'America/New_York' });

test('switching to Arabic flips lang and dir, mirrors layout and formats payroll values', async ({
  page,
}) => {
  await page.goto('/');
  await expect(page.locator('h1')).toHaveText(`Hello, ${FSI}Ashwin${PDI}!`);
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  await expect(page.locator('html')).toHaveAttribute('dir', 'ltr');
  expect(await startX(page, 'mirror-start')).toBeLessThan(
    await startX(page, 'mirror-end'),
  );

  await page.getByRole('button', { name: /Arabic/ }).click();

  await expect(page.locator('html')).toHaveAttribute('lang', 'ar');
  await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
  await expect(page.locator('h1')).toHaveText(`مرحبًا، ${FSI}Ashwin${PDI}!`);
  // In RTL the inline-start item sits on the right.
  expect(await startX(page, 'mirror-start')).toBeGreaterThan(
    await startX(page, 'mirror-end'),
  );

  await expect(page.getByTestId('employee')).toContainText(
    `${FSI}EA-0001${PDI}`,
  );
  // 04:30 UTC is 08:30 in Dubai, though the browser is in New York.
  await expect(page.getByTestId('punch')).toContainText('8:30');
  await expect(page.getByTestId('hijri')).toContainText('رمضان');
  await expect(page.getByTestId('deduction')).toContainText('(');
  await expect(page.getByTestId('deduction')).toContainText('625.00');
  await expect(page.getByTestId('leave').locator('li')).toHaveText([
    'لا أيام إجازة',
    'يوم إجازة واحد',
    'يوما إجازة',
    '3 أيام إجازة',
    '11 يومًا من الإجازة',
    '100 يوم إجازة',
  ]);

  await page.getByRole('button', { name: 'English' }).click();
  await expect(page.locator('html')).toHaveAttribute('dir', 'ltr');
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');
});
