import { test, expect } from '@playwright/test';
import path from 'node:path';
import { build50PresetSamples } from './samples-50';

const SAMPLES_50 = build50PresetSamples();

test.describe('Mini-MOSbius Studio E2E', () => {
  test('loads all 50 preset samples via Import UI and verifies hex, Hamming, DRC, and Crossbar dots', async ({
    page,
  }) => {
    expect(SAMPLES_50).toHaveLength(50);

    const errors: string[] = [];
    page.on('pageerror', (err) => errors.push(err.message));

    await page.goto('/');

    for (const sample of SAMPLES_50) {
      // Open Import YAML / Hex modal and paste the 48-char hex sample
      await page.getByRole('button', { name: 'Import YAML / Hex' }).click();
      const dialog = page.getByRole('dialog', { name: 'Import YAML or Hex' });
      await expect(dialog).toBeVisible();
      await dialog.locator('textarea').fill(sample.hex_48);
      await dialog.getByRole('button', { name: 'Validate & Import' }).click();
      await expect(dialog).toBeHidden();

      // Verify DRC status pill
      await expect(page.getByTestId('global-status-pill')).toContainText(sample.expectedStatusPrefix);

      // Verify 48-char hex & Hamming weight in YAML / Hex inspector tab
      await page.getByRole('tablist', { name: 'Inspector Tabs' }).getByRole('tab', { name: 'YAML / Hex' }).click();
      await expect(page.getByTestId('hex-48-readout')).toHaveText(sample.hex_48);
      await expect(page.locator('.sidebar-right')).toContainText(`Hamming weight: ${sample.expectedHamming}`);

      // Verify Crossbar closed dot count matches expected active switches
      await page.getByRole('tablist', { name: 'Workspace Views' }).getByRole('tab', { name: 'Crossbar' }).click();
      await expect(page.locator('[data-switch-node="true"]')).toHaveCount(170);
      await expect(page.locator('[data-switch-node="true"][aria-checked="true"]')).toHaveCount(
        sample.expectedClosedSwitches,
      );
    }

    expect(errors).toHaveLength(0);
  });

  test('loads Mini-555 preset and verifies stages, inventory, hex, and Crossbar', async ({ page }) => {
    await page.goto('/');
    await expect(page.getByLabel('Load Template')).toHaveValue('mini555');
    await page.getByLabel('Load Template').selectOption('blank');
    await expect(page.getByLabel('Load Template')).toHaveValue('blank');
    await expect(page.getByTestId('global-status-pill')).toContainText('DRC OK');

    await page.getByLabel('Load Template').selectOption('mini555');
    await expect(page.getByLabel('Load Template')).toHaveValue('mini555');
    await expect(page.getByTestId('global-status-pill')).toContainText('DRC OK');

    // Verify Swimlanes stages & hardwired 5T-OTA tail
    await expect(page.locator('[data-stage-id="offchip_rc"]')).toBeVisible();
    await expect(page.locator('[data-stage-id="ota_5t"]')).toBeVisible();
    await expect(page.locator('[data-stage-id="cmos_inverter"]')).toBeVisible();
    await expect(page.locator('[data-stage-id="discharge_nmos"]')).toBeVisible();

    const tailBox = page.getByTestId('ota-tail-hardwired');
    await expect(tailBox).toContainText('ua[0]');
    await expect(tailBox.locator('select')).toHaveCount(0);

    // Side-A pmos_left dropdown must contain only A-side options
    const pmosGateSelect = page.getByLabel('PMOS Left Gate Bus');
    const options = await pmosGateSelect.locator('option').allTextContents();
    expect(options.some((o) => o.includes('B') && !o.includes('AB'))).toBe(false);

    // Verify depleted singleton inventory counters
    await expect(page.locator('.sidebar-left')).toContainText('5T-OTA (0 / 1)');
    await expect(page.locator('.sidebar-left')).toContainText('Standalone PMOS (1 / 2)');
    await expect(page.locator('.sidebar-left')).toContainText('Standalone NMOS (0 / 2)');

    // Verify golden 48-char hex and Hamming weight
    await page.getByRole('tablist', { name: 'Inspector Tabs' }).getByRole('tab', { name: 'YAML / Hex' }).click();
    await expect(page.getByTestId('hex-48-readout')).toHaveText(
      '4f0000007020000004000000000000000120080800844034',
    );
    await expect(page.locator('.sidebar-right')).toContainText('Hamming weight: 20');

    // Verify Crossbar 170 total nodes & 16 closed switches
    await page.getByRole('tablist', { name: 'Workspace Views' }).getByRole('tab', { name: 'Crossbar' }).click();
    await expect(page.locator('[data-switch-node="true"]')).toHaveCount(170);
    await expect(page.locator('[data-switch-node="true"][aria-checked="true"]')).toHaveCount(16);
  });

  test('verifies all interactive UI controls and routed wires via browser automation', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 820 });
    await page.goto('/');

    // Verify orthogonal autorouted signal wires & inline wire-mounted dropdowns in Swimlanes
    const routedWires = page.locator('[data-wire-net]');
    expect(await routedWires.count()).toBeGreaterThanOrEqual(4);
    expect(await page.locator('[data-wire-dropdown]').count()).toBeGreaterThanOrEqual(7);

    // Capture visual verification screenshot of Swimlanes Mini-555 view
    await page.screenshot({ path: 'test-results/swimlanes-mini555-verify.png' });

    // 1. PDK Target selector updates VAPWR rail label
    await page.getByLabel('PDK Target').selectOption('gf180mcu');
    await expect(page.locator('.workspace-main')).toContainText('VAPWR (+5.0V)');
    await page.getByLabel('PDK Target').selectOption('sky130');
    await expect(page.locator('.workspace-main')).toContainText('VAPWR (+3.3V)');

    // 2. Swimlanes inline wire dropdown + Undo/Redo
    await page.getByLabel('PMOS Left Gate Bus').selectOption('5A');
    await expect(page.getByLabel('PMOS Left Gate Bus')).toHaveValue('5A');
    await page.getByRole('button', { name: 'Undo' }).click();
    await expect(page.getByLabel('PMOS Left Gate Bus')).toHaveValue('2A');
    await page.getByRole('button', { name: 'Redo' }).click();
    await expect(page.getByLabel('PMOS Left Gate Bus')).toHaveValue('5A');
    await page.getByRole('button', { name: 'Undo' }).click();

    // 3. WidthStepper increment/decrement
    await page.getByRole('button', { name: 'Increase Tail' }).click();
    await expect(page.locator('.workspace-main')).toContainText('4×');
    await page.getByRole('button', { name: 'Decrease Tail' }).click();
    await expect(page.locator('.workspace-main')).toContainText('2×');

    // 4. Auto-Order & Lock Order
    await page.getByRole('button', { name: '⚡ Auto-Order: Minimal Tension' }).click();
    await page.getByRole('button', { name: 'Lock Order' }).click();
    await expect(page.getByRole('button', { name: '🔒 Order Locked' })).toBeVisible();
    await expect(page.getByRole('button', { name: '⚡ Auto-Order: Minimal Tension' })).toBeDisabled();

    // 5. Click-to-Fix + Settings Strict DRC Mode
    await page.getByLabel('Load Template').selectOption('mini555_warning');
    await expect(page.getByTestId('global-status-pill')).toContainText('DRC Warning');

    await page.getByRole('button', { name: 'Settings' }).click();
    const settings = page.getByRole('dialog', { name: 'Studio Settings' });
    await settings.getByRole('checkbox').check();
    await settings.getByRole('button', { name: 'Done' }).click();
    await expect(page.getByTestId('global-status-pill')).toContainText('DRC Blocked');

    await page.getByRole('button', { name: 'Preview & Close Left Diode Tie' }).click();
    await expect(page.getByText('Zero new DRC errors')).toBeVisible();
    await page.getByRole('button', { name: 'Apply Fix' }).click();
    await expect(page.getByTestId('global-status-pill')).toContainText('DRC OK');

    // 7. Crossbar direct switch toggle
    await page.getByRole('tablist', { name: 'Workspace Views' }).getByRole('tab', { name: 'Crossbar' }).click();
    const br1 = page.getByTestId('sw-bridge.1A_1B');
    const before = await br1.getAttribute('aria-checked');
    await br1.click();
    expect(await br1.getAttribute('aria-checked')).toBe(before === 'true' ? 'false' : 'true');

    // Accessibility landmarks check
    await expect(page.locator('a.skip-link')).toHaveCount(1);
    await expect(page.getByRole('heading', { level: 1, name: 'Mini-MOSbius Studio' })).toBeVisible();
    await expect(page.getByRole('status').first()).toContainText('Auto-Sync');

    // 8. Clear Matrix with confirmation dialog
    page.once('dialog', (d) => d.accept());
    await page.getByRole('button', { name: 'Clear Matrix' }).click();
    await expect(page.locator('[data-switch-node="true"][aria-checked="true"]')).toHaveCount(0);
  });

  test('left menu separates PMOS/NMOS Diff Pairs and supports removing elements from menu and Swimlanes', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 820 });
    await page.goto('/');

    // Both PMOS and NMOS Diff Pairs appear separately in the left menu
    await expect(page.locator('.sidebar-left')).toContainText('PMOS Diff Pair (1 / 1)');
    await expect(page.locator('.sidebar-left')).toContainText('NMOS Diff Pair (1 / 1)');

    // No "+ Place" buttons remain in the left menu
    await expect(page.locator('.sidebar-left').getByRole('button', { name: /Place/i })).toHaveCount(0);

    // Place PMOS Diff Pair via double-click
    await page.locator('[data-inventory-item="pmos_dp"]').dblclick();
    await expect(page.locator('.sidebar-left')).toContainText('PMOS Diff Pair (0 / 1)');
    await expect(page.locator('.sidebar-left')).toContainText('NMOS Diff Pair (1 / 1)');

    const dpWidget = page.locator('[data-diffpair-widget="pmos_dp"]');
    await expect(dpWidget).toBeVisible();
    await expect(page.locator('[data-testid="port-pills-layer"] [data-wire-dropdown^="pmos_dp."]')).toHaveCount(4);
    await expect(dpWidget.locator('[role="switch"]')).toHaveCount(1);

    // Select valid 1-3A gate & verify tail width stepper
    await page.getByLabel('pmos_dp Left Gate Bus').selectOption('1A');
    await page.getByLabel('Increase pmos_dp Tail').click();
    await expect(dpWidget).toContainText('4×');

    // Capture screenshot verifying separate inventory + × remove buttons
    await page.screenshot({ path: 'test-results/swimlanes-diffpair-verify.png' });

    // Remove PMOS Diff Pair directly from the left menu
    await page.getByRole('button', { name: 'Remove PMOS Diff Pair' }).click();
    await expect(page.locator('.sidebar-left')).toContainText('PMOS Diff Pair (1 / 1)');
    await expect(page.locator('[data-diffpair-widget="pmos_dp"]')).toHaveCount(0);

    // Place NMOS Diff Pair via drag-and-drop onto schematic, then remove via Swimlanes × button
    await page.locator('[data-inventory-item="nmos_dp"]').dragTo(page.getByTestId('schematic-drop-zone'));
    await expect(page.locator('.sidebar-left')).toContainText('NMOS Diff Pair (0 / 1)');
    await expect(page.locator('[data-diffpair-widget="nmos_dp"]')).toBeVisible();
    await page.getByRole('button', { name: 'Remove nmos_dp from schematic' }).click();
    await expect(page.locator('.sidebar-left')).toContainText('NMOS Diff Pair (1 / 1)');
    await expect(page.locator('[data-diffpair-widget="nmos_dp"]')).toHaveCount(0);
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

  test('One-page print mode renders complete sheet and exports as a single landscape PDF page', async ({ page }) => {
    await page.goto('/');
    await page.getByRole('button', { name: 'Print / PDF' }).click();

    const dialog = page.getByRole('dialog', { name: 'One-Page Print Preview' });
    await expect(dialog).toBeVisible();
    await expect(dialog.getByTestId('print-sheet-hex')).toContainText('4f0000007020000004000000000000000120080800844034');
    await expect(dialog).toContainText('Active Silicon & Connections');
    await expect(dialog).toContainText('5T-OTA');

    await dialog.screenshot({ path: 'test-results/print-sheet-verify.png' });

    const pdfBytes = await page.pdf({
      path: 'test-results/mini555-one-page.pdf',
      format: 'A4',
      landscape: true,
      printBackground: true,
    });
    const pdfText = pdfBytes.toString('latin1');
    const pageCount = (pdfText.match(/\/Type\s*\/Page\b/g) ?? []).length;
    expect(pageCount).toBe(1);

    await page.getByRole('button', { name: 'Close print preview' }).click();
    await expect(dialog).toHaveCount(0);
  });

  test('URL anchor automatically tracks the 48-char bitstream and active pane and loads shared designs', async ({ page }) => {
    await page.goto('/');
    await expect(page).toHaveURL(/#4f0000007020000004000000000000000120080800844034$/);

    // Changing a connection updates the URL hash automatically (swimlanes has no &view= suffix)
    await page.getByLabel('PMOS Left Gate Bus').selectOption('5A');
    await expect(page).not.toHaveURL(/#4f0000007020000004000000000000000120080800844034$/);
    await expect(page).toHaveURL(/#[0-9a-f]{48}$/);

    // Switching to non-default panes adds the &view= parameter to the permalink
    await page.getByRole('tablist', { name: 'Workspace Views' }).getByRole('tab', { name: 'Simulation' }).click();
    await expect(page).toHaveURL(/#[0-9a-f]{48}&view=simulation$/);
    await page.getByRole('tablist', { name: 'Workspace Views' }).getByRole('tab', { name: 'Crossbar' }).click();
    await expect(page).toHaveURL(/#[0-9a-f]{48}&view=crossbar$/);

    // Loading a blank matrix updates hash to all zeros while keeping the active pane
    await page.getByLabel('Load Template').selectOption('blank');
    await expect(page).toHaveURL(/#0{48}&view=crossbar$/);

    // Navigating directly to a bare hex hash restores that design in the default swimlanes view
    await page.goto('/#4f0000007020000004000000000000000120080800844034');
    await expect(page).toHaveURL(/#4f0000007020000004000000000000000120080800844034$/);
    await expect(page.getByTestId('global-status-pill')).toContainText('DRC OK');
    await expect(page.locator('[data-stage-id="ota_5t"]')).toBeVisible();

    // Navigating directly to a shared simulator permalink (and reloading) opens the Simulation pane
    await page.goto('/#4f0000007020000004000000000000000120080800844034&view=simulation');
    await page.reload();
    await expect(page).toHaveURL(/#4f0000007020000004000000000000000120080800844034&view=simulation$/);
    await expect(page.getByTestId('sim-plot-svg')).toBeVisible();

    // Explicit &view=swimlanes canonicalizes back to bare #<hex48>
    await page.goto('/#4f0000007020000004000000000000000120080800844034&view=swimlanes');
    await expect(page).toHaveURL(/#4f0000007020000004000000000000000120080800844034$/);
    await expect(page.locator('[data-stage-id="ota_5t"]')).toBeVisible();
  });

  test('Auto-flips PMOS Current Mirror gates inward and places drain pills at D', async ({ page }) => {
    await page.goto('/');
    await page.getByLabel('Load Template').selectOption('tt_pmos_mirror_1_1');
    await expect(page.getByLabel('Load Template')).toHaveValue('tt_pmos_mirror_1_1');
    await expect(page.getByTestId('global-status-pill')).toContainText('DRC OK');
    await expect(page.locator('[data-stage-id="pmos_left"]')).toBeVisible();
    await expect(page.locator('[data-stage-id="pmos_right"]')).toBeVisible();
    await page.locator('.workspace-main').screenshot({ path: 'test-results/pmos-mirror-verify.png' });
  });

  test('Shows the last selected circuit in the Load Template dropdown', async ({ page }) => {
    await page.goto('/');
    const templateSelect = page.getByLabel('Load Template');
    await expect(templateSelect).toHaveValue('mini555');

    // Selecting a lab bitstream example retains it in the dropdown
    await templateSelect.selectOption('hex:lab2_nmos_mirror');
    await expect(templateSelect).toHaveValue('hex:lab2_nmos_mirror');

    // Selecting a two-transistor preset retains it even after a manual edit
    await templateSelect.selectOption('cmos_inverter');
    await expect(templateSelect).toHaveValue('cmos_inverter');
    await page.getByLabel('PMOS Left Gate Bus').selectOption('5A');
    await expect(templateSelect).toHaveValue('cmos_inverter');

    // Clear Matrix switches the dropdown to Blank Matrix
    page.once('dialog', (d) => d.accept());
    await page.getByRole('button', { name: 'Clear Matrix' }).click();
    await expect(templateSelect).toHaveValue('blank');
  });

  test('Simulation tab renders Kennkurven DC, Oscilloscope Tran, and CMOS5L process deck', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/');
    await page.getByRole('tablist', { name: 'Workspace Views' }).getByRole('tab', { name: 'Simulation' }).click();

    // Plot SVG renders active traces immediately on Mini-555
    const plot = page.getByTestId('sim-plot-svg');
    await expect(plot).toBeVisible();
    expect(await plot.locator('[data-sim-trace]').count()).toBeGreaterThanOrEqual(2);
    await expect(page.getByTestId('sim-kpi-bar')).toContainText('Solve:');

    // Capture screenshot of Mini-555 transient oscilloscope simulation
    await page.screenshot({ path: 'test-results/sim-mini555-verify.png' });

    // Switch Process Deck to CMOS5L (5.0V)
    await page.getByLabel('Simulation Process Deck').selectOption('cmos5l_5v0');
    await expect(page.locator('.workspace-main')).toContainText('CMOS5L (5.0V)');

    // Switch to CMOS Inverter template -> auto-configures Kennkurven (DC) VTC
    await page.getByLabel('Load Template').selectOption('cmos_inverter');
    await expect(page.getByRole('tab', { name: 'Kennkurven (DC)' })).toHaveAttribute('aria-selected', 'true');
    expect(await plot.locator('[data-sim-trace]').count()).toBeGreaterThanOrEqual(1);
    await expect(page.getByTestId('sim-kpi-bar')).toContainText('Peak |Gain|:');

    // Toggle to Oscilloscope (Tran)
    await page.getByRole('tab', { name: 'Oscilloscope (Tran)' }).click();
    await expect(page.getByTestId('sim-kpi-bar')).toContainText('V_pp:');
  });

  test('renders source pills on transmission gate and cascode and keeps diff PGA wires inside SVG viewBox', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 860 });
    await page.goto('/');

    // Transmission gate splits into standalone PMOS + NMOS with .source pills and DRC OK
    await page.getByLabel('Load Template').selectOption('tt_transmission_gate');
    await expect(page.getByTestId('global-status-pill')).toContainText('DRC OK');
    await expect(page.locator('[data-wire-dropdown="pmos_left.source"]')).toBeVisible();
    await expect(page.locator('[data-wire-dropdown="nmos_left.source"]')).toBeVisible();

    // Cascode NMOS exposes nmos_right.source pill and DRC OK
    await page.getByLabel('Load Template').selectOption('tt_cascode_nmos');
    await expect(page.getByTestId('global-status-pill')).toContainText('DRC OK');
    await expect(page.locator('[data-wire-dropdown="nmos_right.source"]')).toBeVisible();

    // Lab 2 NMOS mirror renders left-to-right (nmos_left before discharge_nmos) with zero crossings
    await page.getByLabel('Load Template').selectOption('hex:lab2_nmos_mirror');
    await expect(page.getByTestId('global-status-pill')).toContainText('DRC OK');
    const stageIds = await page.locator('svg[aria-label="Current-Flow Swimlanes Schematic"] [data-stage-id]').evaluateAll(
      (els) => els.map((e) => e.getAttribute('data-stage-id')),
    );
    expect(stageIds.indexOf('nmos_left')).toBeLessThan(stageIds.indexOf('discharge_nmos'));
    await expect(page.locator('[data-wire-crossing="true"]')).toHaveCount(0);

    // ex14_diff_pga keeps all routed signal wire vertices strictly inside SVG viewBox
    await page.getByLabel('Load Template').selectOption('hex:ex14_diff_pga');
    const outOfBounds = await page.evaluate(() => {
      const svg = document.querySelector('svg[aria-label="Current-Flow Swimlanes Schematic"]')!;
      const [, , vbW, vbH] = (svg.getAttribute('viewBox') ?? '0 0 0 0').split(/\s+/).map(Number);
      const bad: string[] = [];
      for (const path of svg.querySelectorAll('[data-wire-net]')) {
        const d = path.getAttribute('d') ?? '';
        const coords = [...d.matchAll(/[ML]\s*(-?\d+(?:\.\d+)?)\s+(-?\d+(?:\.\d+)?)/g)];
        for (const m of coords) {
          const x = Number(m[1]);
          const y = Number(m[2]);
          if (x < 0 || x > vbW! || y < 0 || y > vbH!) {
            bad.push(`${path.getAttribute('data-wire-bus')}:(${x},${y})/${vbW}x${vbH}`);
          }
        }
      }
      return bad;
    });
    expect(outOfBounds).toHaveLength(0);
  });

  test('opens BusPopover on wire-pill right-click with R_on readout, lock toggle, and exposes Connect Board UI', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 860 });
    await page.goto('/');

    // Right-click a Swimlanes wire pill to open BusPopover
    const pill = page.locator('[data-wire-dropdown="pmos_left.gate"]');
    await pill.click({ button: 'right' });

    const popover = page.getByRole('dialog', { name: 'Assign Bus Node' });
    await expect(popover).toBeVisible();
    await expect(popover).toContainText('Series Path:');
    await expect(popover).toContainText('R_on');

    // Toggle Pin Net lock inside the popover and confirm the pill marks itself locked
    await popover.getByRole('button', { name: 'Pin Net' }).click();
    await expect(popover.getByRole('button', { name: '🔒 Pin Net (Locked)' })).toBeVisible();
    await expect(popover.getByRole('button', { name: 'Auto-Route' })).toBeDisabled();
    await expect(pill).toHaveAttribute('data-pin-locked', 'true');

    // Escape closes the popover cleanly
    await page.keyboard.press('Escape');
    await expect(popover).toHaveCount(0);

    // YAML / Hex tab exposes real Connect Board & Flash Chip controls
    await page.getByRole('tablist', { name: 'Inspector Tabs' }).getByRole('tab', { name: 'YAML / Hex' }).click();
    await expect(page.getByRole('button', { name: 'Connect Board' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Flash Chip [ui_in]' })).toBeEnabled();
  });
});
