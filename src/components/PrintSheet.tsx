import type { StudioDerivedState } from '../core/store';
import { BRIDGE_IDS } from '../hardware/hardware-map';
import { CrossbarView } from './views/CrossbarView';
import { SwimlanesView } from './views/SwimlanesView';

interface PrintSheetProps {
  state: StudioDerivedState;
}

export function PrintSheet({ state }: PrintSheetProps) {
  const { config, bitstream, drc, budget } = state;
  const pdkLabel =
    config.hardware_interface.pdk_target === 'sky130'
      ? 'SKY130 (3.3V VAPWR)'
      : 'GF180mcu (5.0V VAPWR)';

  const now = new Date();
  const dateStr = now.toISOString().slice(0, 16).replace('T', ' ') + ' UTC';

  const ota = config.devices.ota_5t;
  const fets = config.devices.standalone_mosfets;
  const dps = config.devices.diff_pairs;
  const css = config.devices.current_sources;

  const fmtList = (arr: readonly string[]) => (arr.length > 0 ? arr.join(', ') : 'nc');

  const closedBridges = BRIDGE_IDS.filter((id) => config.buses.center_bridges[id].closed).map(
    (id) => `${id.charAt(0)}AB`,
  );

  const hexValue = bitstream.hex_48 ?? null;
  const hamming = bitstream.hamming_weight;

  const deviceRows: Array<{ name: string; mult: string; pins: string }> = [
    {
      name: '5T-OTA',
      mult: `${ota.tail_current_source.mult}× tail`,
      pins: `GL:${fmtList(ota.left.gate)} GR:${fmtList(ota.right.gate)} DL:${fmtList(ota.left.drain)} DR:${fmtList(ota.right.drain)} tie:${ota.pmos_active_load.left_diode_tie.closed ? 'L' : '-'}${ota.pmos_active_load.right_diode_tie.closed ? 'R' : '-'}`,
    },
    ...(
      [
        ['pmos_left', 'PMOS L', fets.pmos_left],
        ['pmos_right', 'PMOS R', fets.pmos_right],
        ['nmos_left', 'NMOS L', fets.nmos_left],
        ['nmos_right', 'NMOS R', fets.nmos_right],
      ] as const
    ).map(([, label, f]) => ({
      name: label,
      mult: `${f.mult}×`,
      pins: `G:${fmtList(f.gate)} D:${fmtList(f.drain)} S:${fmtList(f.source)}${f.vdd_tie?.closed ? ' +VAPWR' : ''}${f.gnd_tie?.closed ? ' +VGND' : ''}`,
    })),
    {
      name: 'PMOS Diff',
      mult: `4×/${dps.pmos_dp.tail_mult}×`,
      pins: `G1:${fmtList(dps.pmos_dp.left.gate)} G2:${fmtList(dps.pmos_dp.right.gate)} D1:${fmtList(dps.pmos_dp.left.drain)} D2:${fmtList(dps.pmos_dp.right.drain)}${dps.pmos_dp.rail_bypass.closed ? ' +VAPWR' : ''}`,
    },
    {
      name: 'NMOS Diff',
      mult: `4×/${dps.nmos_dp.tail_mult}×`,
      pins: `G1:${fmtList(dps.nmos_dp.left.gate)} G2:${fmtList(dps.nmos_dp.right.gate)} D1:${fmtList(dps.nmos_dp.left.drain)} D2:${fmtList(dps.nmos_dp.right.drain)}${dps.nmos_dp.rail_bypass.closed ? ' +VGND' : ''}`,
    },
    ...(
      [
        ['mirp_a', 'I_SRC PL', css.mirp_a],
        ['mirp_b', 'I_SRC PR', css.mirp_b],
        ['mirn_a', 'I_SRC NL', css.mirn_a],
        ['mirn_b', 'I_SRC NR', css.mirn_b],
      ] as const
    )
      .filter(([, , cs]) => cs.output.length > 0)
      .map(([, label, cs]) => ({
        name: label,
        mult: `${cs.mult}×`,
        pins: `Out:${fmtList(cs.output)}`,
      })),
  ];

  const statusBg = drc.hasHardBlock ? '#fee2e2' : drc.warningCount > 0 ? '#fef3c7' : '#dcfce7';
  const statusFg = drc.hasHardBlock ? '#7f1d1d' : drc.warningCount > 0 ? '#78350f' : '#14532d';
  const statusBd = drc.hasHardBlock ? '#fca5a5' : drc.warningCount > 0 ? '#fcd34d' : '#86efac';

  return (
    <div class="print-sheet" data-testid="print-sheet" aria-label="One-Page Configuration Sheet">
      {/* Header Row */}
      <div class="ps-header">
        <div>
          <div class="ps-title">Mini-MOSbius Studio — Configuration Sheet</div>
          <div class="ps-meta">
            <span>Target: <strong>{config.hardware_interface.top_module}</strong></span>
            <span>PDK: <strong>{pdkLabel}</strong></span>
            <span>Switches: <strong>{budget.switchesClosed}/{budget.switchesTotal}</strong></span>
            <span>Buses: <strong>{budget.busesUsed}/{budget.busesTotal}</strong></span>
            <span>Bridged: <strong>{closedBridges.length > 0 ? closedBridges.join(', ') : 'None'}</strong></span>
            <span>{dateStr}</span>
          </div>
        </div>
        <span
          class="ps-status"
          style={{ background: statusBg, color: statusFg, border: `1px solid ${statusBd}` }}
        >
          {drc.statusText}
        </span>
      </div>

      {/* 192-bit Bitstream Strip */}
      <div class="ps-hex-bar">
        <span class="ps-hex-label">192-bit Hex Bitstream</span>
        <code class="ps-hex-value" data-testid="print-sheet-hex">
          {hexValue ?? 'BLOCKED BY HARD DRC ERROR — RESOLVE ERRORS BEFORE FLASHING'}
        </code>
        <span class="ps-hex-meta">
          {hexValue ? `HW: ${hamming}/192` : `${drc.errorCount} err`}
        </span>
      </div>

      {/* Swimlanes Schematic */}
      <div class="ps-section ps-schematic">
        <div class="ps-section-title">Schematic (Current-Flow Swimlanes)</div>
        <div class="ps-swimlanes-scale">
          <SwimlanesView state={state} onOpenPopover={() => {}} />
        </div>
      </div>

      {/* Bottom 2-column grid: Crossbar + Active Devices */}
      <div class="ps-bottom-grid">
        <div class="ps-section ps-crossbar">
          <div class="ps-section-title">Physical Switch Matrix (150 Main + 20 5T-OTA)</div>
          <div class="ps-crossbar-scale">
            <CrossbarView state={state} />
          </div>
        </div>

        <div class="ps-section ps-summary">
          <div class="ps-section-title">Active Silicon &amp; Connections</div>
          <table class="ps-table">
            <thead>
              <tr>
                <th>Device</th>
                <th>Size</th>
                <th>Bus / Tie Connections</th>
              </tr>
            </thead>
            <tbody>
              {deviceRows.map((r) => (
                <tr key={r.name}>
                  <td class="ps-td-name">{r.name}</td>
                  <td class="ps-td-mult">{r.mult}</td>
                  <td class="ps-td-pins">{r.pins}</td>
                </tr>
              ))}
            </tbody>
          </table>

          {drc.issues.length > 0 && (
            <div class="ps-drc-list">
              <div class="ps-section-title" style={{ marginTop: '6px' }}>
                DRC Notes ({drc.issues.length})
              </div>
              {drc.issues.slice(0, 4).map((iss) => (
                <div key={iss.id} class="ps-drc-item">
                  <strong>[{iss.severity}]</strong> {iss.title}
                </div>
              ))}
              {drc.issues.length > 4 && (
                <div class="ps-drc-item">… and {drc.issues.length - 4} more</div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
