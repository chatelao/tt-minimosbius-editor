import { test, expect } from '@playwright/test';
import path from 'node:path';

test.describe('Mini-MOSbius Studio E2E', () => {
  test('renders Mini-555 preset with DRC OK and exact 48-char hex across views', async ({ page }) => {
    await page.goto('/');
    await expect(page.getByTestId('global-status-pill')).toContainText('DRC OK');

    // Hardwired 5T-OTA tail gate must never expose a bus dropdown
    const tailBox = page.getByTestId('ota-tail-hardwired');
    await expect(tailBox).toContainText('ua[0]');
    await expect(tailBox.locator('select')).toHaveCount(0);

    // Side-A pmos_left dropdown must contain only A-side options
    const pmosGateSelect = page.getByLabel('PMOS Left Gate Bus');
    const options = await pmosGateSelect.locator('option').allTextContents();
    expect(options.some((o) => o.includes('B') && !o.includes('AB'))).toBe(false);

    // Switch to YAML / Hex tab and verify golden 48-char hex
    await page.getByRole('button', { name: 'YAML / Hex', exact: true }).click();
    await expect(page.getByTestId('hex-48-readout')).toHaveText(
      '4f0000007020000004000000000000000120080800844034',
    );
  });

  test('Crossbar renders exactly 150 + 20 = 170 physical switch nodes', async ({ page }) => {
    await page.goto('/');
    await page.getByRole('tab', { name: 'Crossbar' }).click();
    const switchNodes = page.locator('[data-switch-node="true"]');
    await expect(switchNodes).toHaveCount(170);
  });

  test('Click-to-Fix repairs Floating 5T-OTA Active Load and supports Undo', async ({ page }) => {
    await page.goto('/');
    await page.getByLabel('Load Template').selectOption('mini555_warning');
    await expect(page.getByTestId('global-status-pill')).toContainText('DRC Warning');

    await page.getByRole('button', { name: 'Preview & Close Left Diode Tie' }).click();
    await expect(page.getByText('Zero new DRC errors')).toBeVisible();
    await page.getByRole('button', { name: 'Apply Fix' }).click();
    await expect(page.getByTestId('global-status-pill')).toContainText('DRC OK');

    await page.getByRole('button', { name: 'Undo' }).click();
    await expect(page.getByTestId('global-status-pill')).toContainText('DRC Warning');
  });

  test('Bus Popover toggles Bridge A-B and updates unified xAB label', async ({ page }) => {
    await page.goto('/');
    await page.getByRole('tab', { name: 'Canvas' }).click();
    // Click 1A net pill on 5T-OTA left gate
    await page.getByRole('button', { name: '1A' }).first().click();
    await expect(page.getByRole('dialog', { name: 'Assign Bus Node' })).toBeVisible();
    await page.getByRole('button', { name: 'Split' }).click();
    await expect(page.getByRole('button', { name: '🔒 1AB' })).toBeVisible();
  });

  test('Offline single-file dist/index.html loads with zero network requests', async ({ browser }) => {
    const context = await browser.newContext({ offline: true });
    const page = await context.newPage();
    const errors: string[] = [];
    page.on('pageerror', (err) => errors.push(err.message));

    const fileUrl = 'file://' + path.resolve('dist/index.html');
    await page.goto(fileUrl);
    await expect(page.getByTestId('global-status-pill')).toContainText('DRC OK');
    expect(errors).toHaveLength(0);
    await context.close();
  });
});
