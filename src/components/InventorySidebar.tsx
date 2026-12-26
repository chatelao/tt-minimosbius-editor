import type { StudioDerivedState } from '../core/store';
import { studioStore } from '../core/store';
import { MosfetSvg } from './symbols/MosfetSvg';
import { OtaSvg } from './symbols/OtaSvg';
import { ANALOG_PIN_MAPS } from '../hardware/hardware-map';
import { CapacitorSvg, ResistorSvg } from './symbols/PassiveSvg';
import { CurrentSourceSvg } from './symbols/CurrentSourceSvg';

interface InventorySidebarProps {
  state: StudioDerivedState;
}

export function InventorySidebar({ state }: InventorySidebarProps) {
  const { budget, config } = state;
  const placed = config.studio_ui.placed_devices;

  const isPlaced = (id: string) => {
    if (placed[id]) return true;
    const fets = config.devices.standalone_mosfets;
    if (id === 'pmos_left' || id === 'pmos_right' || id === 'nmos_left' || id === 'nmos_right') {
      const f = fets[id];
      return f.gate.length > 0 || f.drain.length > 0 || f.source.length > 0 || Boolean(f.vdd_tie?.closed || f.gnd_tie?.closed);
    }
    if (id === 'ota_5t') {
      const o = config.devices.ota_5t;
      return o.left.gate.length > 0 || o.right.gate.length > 0 || o.left.drain.length > 0 || o.right.drain.length > 0;
    }
    if (id === 'pmos_dp' || id === 'nmos_dp') {
      const d = config.devices.diff_pairs[id];
      return (
        d.left.gate.length > 0 ||
        d.right.gate.length > 0 ||
        d.left.drain.length > 0 ||
        d.right.drain.length > 0 ||
        d.rail_bypass.closed
      );
    }
    if (id === 'mirp_a' || id === 'mirp_b' || id === 'mirn_a' || id === 'mirn_b') {
      return config.devices.current_sources[id].output.length > 0;
    }
    return false;
  };

  const pmosLeftUsed = isPlaced('pmos_left');
  const pmosRightUsed = isPlaced('pmos_right');
  const nmosLeftUsed = isPlaced('nmos_left');
  const nmosRightUsed = isPlaced('nmos_right');
  const pmosDpUsed = isPlaced('pmos_dp');
  const nmosDpUsed = isPlaced('nmos_dp');

  const pmosRem = [pmosLeftUsed, pmosRightUsed].filter((x) => !x).length;
  const nmosRem = [nmosLeftUsed, nmosRightUsed].filter((x) => !x).length;
  const mirpAUsed = isPlaced('mirp_a');
  const mirpBUsed = isPlaced('mirp_b');
  const mirnAUsed = isPlaced('mirn_a');
  const mirnBUsed = isPlaced('mirn_b');
  const pmosCsRem = [mirpAUsed, mirpBUsed].filter((x) => !x).length;
  const nmosCsRem = [mirnAUsed, mirnBUsed].filter((x) => !x).length;

  const nextAvailablePmos = !pmosLeftUsed ? 'pmos_left' : !pmosRightUsed ? 'pmos_right' : null;
  const nextAvailableNmos = !nmosLeftUsed ? 'nmos_left' : !nmosRightUsed ? 'nmos_right' : null;
  const nextAvailablePmosCs = !mirpAUsed ? 'mirp_a' : !mirpBUsed ? 'mirp_b' : null;
  const nextAvailableNmosCs = !mirnAUsed ? 'mirn_a' : !mirnBUsed ? 'mirn_b' : null;

  const otaAvail = 1 - budget.otaUsed;

  const removeChipStyle = {
    fontSize: '10px',
    padding: '2px 6px',
    minHeight: '22px',
    borderColor: '#fca5a5',
    color: '#991b1b',
    background: '#fef2f2',
  } as const;

  return (
    <aside class="sidebar-left" aria-label="Singleton Silicon Inventory">
      <div class="panel-title">Singleton Silicon Inventory</div>

      {/* 5T-OTA */}
      <div class={`inv-item ${otaAvail === 0 ? 'depleted' : ''}`} style={{ flexDirection: 'column', alignItems: 'stretch', cursor: 'default' }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '6px' }}>
          <div>
            <div style={{ fontWeight: 700, fontSize: '12px' }}>5T-OTA ({otaAvail} / 1)</div>
            <div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>
              {otaAvail === 0 ? 'In Use — On Die' : 'Available'}
            </div>
          </div>
          <div style={{ transform: 'scale(0.3)', width: '48px', height: '36px', transformOrigin: 'top left' }}>
            <OtaSvg leftDiodeTie={true} rightDiodeTie={false} tailMult={2} />
          </div>
        </div>
        <div style={{ display: 'flex', gap: '4px', marginTop: '4px' }}>
          {otaAvail > 0 ? (
            <button type="button" class="btn" style={{ fontSize: '10px', padding: '2px 8px', minHeight: '22px' }} onClick={() => studioStore.placeDevice('ota_5t')}>
              + Place
            </button>
          ) : (
            <button type="button" class="btn" style={removeChipStyle} aria-label="Remove 5T-OTA" onClick={() => studioStore.removeDevice('ota_5t')}>
              × Remove
            </button>
          )}
        </div>
      </div>

      {/* Separate PMOS Diff Pair */}
      <div class={`inv-item ${pmosDpUsed ? 'depleted' : ''}`} style={{ flexDirection: 'column', alignItems: 'stretch', cursor: 'default' }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '6px' }}>
          <div>
            <div style={{ fontWeight: 700, fontSize: '12px' }}>PMOS Diff Pair ({pmosDpUsed ? 0 : 1} / 1)</div>
            <div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>
              {pmosDpUsed ? 'In Use — On Die' : '4× fixed, 2–8× tail'}
            </div>
          </div>
          <span style={{ fontFamily: 'var(--font-mono)', fontSize: '10px', color: '#be123c', fontWeight: 700 }}>
            P-DP
          </span>
        </div>
        <div style={{ display: 'flex', gap: '4px', marginTop: '4px' }}>
          {!pmosDpUsed ? (
            <button
              type="button"
              class="btn"
              style={{ fontSize: '10px', padding: '2px 8px', minHeight: '22px' }}
              aria-label="Place PMOS Diff Pair"
              onClick={() => studioStore.placeDevice('pmos_dp')}
            >
              + Place
            </button>
          ) : (
            <button
              type="button"
              class="btn"
              style={removeChipStyle}
              aria-label="Remove PMOS Diff Pair"
              onClick={() => studioStore.removeDevice('pmos_dp')}
            >
              × Remove
            </button>
          )}
        </div>
      </div>

      {/* Separate NMOS Diff Pair */}
      <div class={`inv-item ${nmosDpUsed ? 'depleted' : ''}`} style={{ flexDirection: 'column', alignItems: 'stretch', cursor: 'default' }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '6px' }}>
          <div>
            <div style={{ fontWeight: 700, fontSize: '12px' }}>NMOS Diff Pair ({nmosDpUsed ? 0 : 1} / 1)</div>
            <div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>
              {nmosDpUsed ? 'In Use — On Die' : '4× fixed, 2–8× tail'}
            </div>
          </div>
          <span style={{ fontFamily: 'var(--font-mono)', fontSize: '10px', color: '#0369a1', fontWeight: 700 }}>
            N-DP
          </span>
        </div>
        <div style={{ display: 'flex', gap: '4px', marginTop: '4px' }}>
          {!nmosDpUsed ? (
            <button
              type="button"
              class="btn"
              style={{ fontSize: '10px', padding: '2px 8px', minHeight: '22px' }}
              aria-label="Place NMOS Diff Pair"
              onClick={() => studioStore.placeDevice('nmos_dp')}
            >
              + Place
            </button>
          ) : (
            <button
              type="button"
              class="btn"
              style={removeChipStyle}
              aria-label="Remove NMOS Diff Pair"
              onClick={() => studioStore.removeDevice('nmos_dp')}
            >
              × Remove
            </button>
          )}
        </div>
      </div>

      {/* Standalone PMOS */}
      <div class={`inv-item ${pmosRem === 0 ? 'depleted' : ''}`} style={{ flexDirection: 'column', alignItems: 'stretch', cursor: 'default' }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '6px' }}>
          <div>
            <div style={{ fontWeight: 700, fontSize: '12px' }}>Standalone PMOS ({pmosRem} / 2)</div>
            <div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>
              {pmosRem > 0 ? `${pmosRem} remaining (1–4×)` : 'All in use'}
            </div>
          </div>
          <div style={{ transform: 'scale(0.45)', width: '34px', height: '30px', transformOrigin: 'top left' }}>
            <MosfetSvg polarity="pmos" notation={config.studio_ui.mosfet_notation} />
          </div>
        </div>
        <div style={{ display: 'flex', gap: '4px', flexWrap: 'wrap', marginTop: '4px' }}>
          {nextAvailablePmos && (
            <button type="button" class="btn" style={{ fontSize: '10px', padding: '2px 8px', minHeight: '22px' }} onClick={() => studioStore.placeDevice(nextAvailablePmos)}>
              + Place
            </button>
          )}
          {pmosLeftUsed && (
            <button type="button" class="btn" style={removeChipStyle} aria-label="Remove pmos_left" onClick={() => studioStore.removeDevice('pmos_left')}>
              × L
            </button>
          )}
          {pmosRightUsed && (
            <button type="button" class="btn" style={removeChipStyle} aria-label="Remove pmos_right" onClick={() => studioStore.removeDevice('pmos_right')}>
              × R
            </button>
          )}
        </div>
      </div>

      {/* Standalone NMOS */}
      <div class={`inv-item ${nmosRem === 0 ? 'depleted' : ''}`} style={{ flexDirection: 'column', alignItems: 'stretch', cursor: 'default' }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '6px' }}>
          <div>
            <div style={{ fontWeight: 700, fontSize: '12px' }}>Standalone NMOS ({nmosRem} / 2)</div>
            <div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>
              {nmosRem > 0 ? `${nmosRem} remaining (1–4×)` : 'All in use'}
            </div>
          </div>
          <div style={{ transform: 'scale(0.45)', width: '34px', height: '30px', transformOrigin: 'top left' }}>
            <MosfetSvg polarity="nmos" notation={config.studio_ui.mosfet_notation} />
          </div>
        </div>
        <div style={{ display: 'flex', gap: '4px', flexWrap: 'wrap', marginTop: '4px' }}>
          {nextAvailableNmos && (
            <button type="button" class="btn" style={{ fontSize: '10px', padding: '2px 8px', minHeight: '22px' }} onClick={() => studioStore.placeDevice(nextAvailableNmos)}>
              + Place
            </button>
          )}
          {nmosLeftUsed && (
            <button type="button" class="btn" style={removeChipStyle} aria-label="Remove nmos_left" onClick={() => studioStore.removeDevice('nmos_left')}>
              × L
            </button>
          )}
          {nmosRightUsed && (
            <button type="button" class="btn" style={removeChipStyle} aria-label="Remove nmos_right" onClick={() => studioStore.removeDevice('nmos_right')}>
              × R
            </button>
          )}
        </div>
      </div>

      {/* PMOS Current Sources */}
      <div class={`inv-item ${pmosCsRem === 0 ? 'depleted' : ''}`} style={{ flexDirection: 'column', alignItems: 'stretch', cursor: 'default' }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '6px' }}>
          <div>
            <div style={{ fontWeight: 700, fontSize: '12px' }}>PMOS Current Sources ({pmosCsRem} / 2)</div>
            <div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>
              {pmosCsRem > 0 ? `${pmosCsRem} remaining (1–4×)` : 'All in use'}
            </div>
          </div>
          <div style={{ width: '34px', height: '34px', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
            <CurrentSourceSvg polarity="pmos" width={32} height={34} label="PMOS constant current source" />
          </div>
        </div>
        <div style={{ display: 'flex', gap: '4px', flexWrap: 'wrap', marginTop: '4px' }}>
          {nextAvailablePmosCs && (
            <button
              type="button"
              class="btn"
              style={{ fontSize: '10px', padding: '2px 8px', minHeight: '22px' }}
              aria-label="Place PMOS Current Source"
              onClick={() => studioStore.placeDevice(nextAvailablePmosCs)}
            >
              + Place
            </button>
          )}
          {mirpAUsed && (
            <button type="button" class="btn" style={removeChipStyle} aria-label="Remove mirp_a" onClick={() => studioStore.removeDevice('mirp_a')}>
              × mirp_a
            </button>
          )}
          {mirpBUsed && (
            <button type="button" class="btn" style={removeChipStyle} aria-label="Remove mirp_b" onClick={() => studioStore.removeDevice('mirp_b')}>
              × mirp_b
            </button>
          )}
        </div>
      </div>

      {/* NMOS Current Sources */}
      <div class={`inv-item ${nmosCsRem === 0 ? 'depleted' : ''}`} style={{ flexDirection: 'column', alignItems: 'stretch', cursor: 'default' }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '6px' }}>
          <div>
            <div style={{ fontWeight: 700, fontSize: '12px' }}>NMOS Current Sources ({nmosCsRem} / 2)</div>
            <div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>
              {nmosCsRem > 0 ? `${nmosCsRem} remaining (1–4×)` : 'All in use'}
            </div>
          </div>
          <div style={{ width: '34px', height: '34px', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
            <CurrentSourceSvg polarity="nmos" width={32} height={34} label="NMOS constant current source" />
          </div>
        </div>
        <div style={{ display: 'flex', gap: '4px', flexWrap: 'wrap', marginTop: '4px' }}>
          {nextAvailableNmosCs && (
            <button
              type="button"
              class="btn"
              style={{ fontSize: '10px', padding: '2px 8px', minHeight: '22px' }}
              aria-label="Place NMOS Current Source"
              onClick={() => studioStore.placeDevice(nextAvailableNmosCs)}
            >
              + Place
            </button>
          )}
          {mirnAUsed && (
            <button type="button" class="btn" style={removeChipStyle} aria-label="Remove mirn_a" onClick={() => studioStore.removeDevice('mirn_a')}>
              × mirn_a
            </button>
          )}
          {mirnBUsed && (
            <button type="button" class="btn" style={removeChipStyle} aria-label="Remove mirn_b" onClick={() => studioStore.removeDevice('mirn_b')}>
              × mirn_b
            </button>
          )}
        </div>
      </div>

      <div class="panel-title" style={{ marginTop: '14px' }}>
        External Breadboard (Off-Chip)
      </div>
      <div
        style={{
          border: '1.5px dashed var(--border-strong)',
          borderRadius: '8px',
          padding: '8px',
          background: 'var(--bg-subtle)',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '6px' }}>
          <ResistorSvg />
          <div style={{ textAlign: 'right' }}>
            <div style={{ fontWeight: 600, fontSize: '11px' }}>R_ext</div>
            <div style={{ fontSize: '10px', color: 'var(--text-muted)' }}>10 kΩ – 1 MΩ</div>
          </div>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '6px' }}>
          <CapacitorSvg />
          <div style={{ textAlign: 'right' }}>
            <div style={{ fontWeight: 600, fontSize: '11px' }}>C_ext</div>
            <div style={{ fontSize: '10px', color: 'var(--text-muted)' }}>1 nF – 10 µF</div>
          </div>
        </div>
        {(() => {
          const map = ANALOG_PIN_MAPS[config.hardware_interface.pdk_target];
          const entries: Array<[keyof typeof map.pins, string]> = [
            ['ua[0]', 'ibias'],
            ['ua[1]', '1A'],
            ['ua[2]', '3A'],
            ['ua[3]', '5A'],
            ['ua[4]', '2B'],
            ['ua[5]', '4B'],
          ];
          return (
            <div style={{ fontSize: '10px', color: 'var(--text-muted)', fontFamily: 'var(--font-mono)' }}>
              <div style={{ fontWeight: 700, marginBottom: '2px', color: 'var(--text-primary)' }}>
                DevBoard Pins ({map.boardRef})
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '1px 6px' }}>
                {entries.map(([ua, bus]) => (
                  <div key={ua}>
                    {ua}→<strong>{map.pins[ua]}</strong> ({bus})
                  </div>
                ))}
              </div>
            </div>
          );
        })()}
      </div>
    </aside>
  );
}
