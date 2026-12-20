import type { StudioDerivedState } from '../core/store';
import { studioStore } from '../core/store';
import { MosfetSvg } from './symbols/MosfetSvg';
import { OtaSvg } from './symbols/OtaSvg';
import { CapacitorSvg, ResistorSvg } from './symbols/PassiveSvg';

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
      return d.left.gate.length > 0 || d.right.gate.length > 0 || d.left.drain.length > 0 || d.right.drain.length > 0;
    }
    return false;
  };

  const pmosRem = [isPlaced('pmos_left'), isPlaced('pmos_right')].filter((x) => !x).length;
  const nmosRem = [isPlaced('nmos_left'), isPlaced('nmos_right')].filter((x) => !x).length;
  const dpRem = [isPlaced('pmos_dp'), isPlaced('nmos_dp')].filter((x) => !x).length;
  const csRem = [
    config.devices.current_sources.mirp_a.output.length > 0 || placed.mirp_a,
    config.devices.current_sources.mirp_b.output.length > 0 || placed.mirp_b,
    config.devices.current_sources.mirn_a.output.length > 0 || placed.mirn_a,
    config.devices.current_sources.mirn_b.output.length > 0 || placed.mirn_b,
  ].filter((x) => !x).length;

  const nextAvailablePmos = !isPlaced('pmos_left') ? 'pmos_left' : !isPlaced('pmos_right') ? 'pmos_right' : null;
  const nextAvailableNmos = !isPlaced('nmos_left') ? 'nmos_left' : !isPlaced('nmos_right') ? 'nmos_right' : null;
  const nextAvailableDp = !isPlaced('pmos_dp') ? 'pmos_dp' : !isPlaced('nmos_dp') ? 'nmos_dp' : null;
  const nextAvailableCs = !placed.mirp_a ? 'mirp_a' : !placed.mirn_a ? 'mirn_a' : !placed.mirp_b ? 'mirp_b' : !placed.mirn_b ? 'mirn_b' : null;

  const otaAvail = 1 - budget.otaUsed;

  return (
    <aside class="sidebar-left" aria-label="Singleton Silicon Inventory">
      <div class="panel-title">Singleton Silicon Inventory</div>

      <button
        type="button"
        class={`inv-item ${otaAvail === 0 ? 'depleted' : ''}`}
        style={{ width: '100%', textAlign: 'left' }}
        disabled={otaAvail === 0}
        onClick={() => studioStore.placeDevice('ota_5t')}
      >
        <div>
          <div style={{ fontWeight: 700, fontSize: '12px' }}>5T-OTA ({otaAvail} / 1)</div>
          <div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>
            {otaAvail === 0 ? 'In Use — On Die' : 'Click to place'}
          </div>
        </div>
        <div style={{ transform: 'scale(0.32)', width: '48px', height: '38px', transformOrigin: 'top left' }}>
          <OtaSvg leftDiodeTie={true} rightDiodeTie={false} tailMult={2} />
        </div>
      </button>

      <button
        type="button"
        class={`inv-item ${dpRem === 0 ? 'depleted' : ''}`}
        style={{ width: '100%', textAlign: 'left' }}
        disabled={!nextAvailableDp}
        onClick={() => nextAvailableDp && studioStore.placeDevice(nextAvailableDp)}
      >
        <div>
          <div style={{ fontWeight: 700, fontSize: '12px' }}>Diff Pairs ({dpRem} / 2)</div>
          <div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>
            {dpRem > 0 ? `${dpRem} available (4× fixed)` : 'All in use'}
          </div>
        </div>
        <span style={{ fontFamily: 'var(--font-mono)', fontSize: '11px', color: '#7c3aed', fontWeight: 700 }}>
          DP 4×
        </span>
      </button>

      <button
        type="button"
        class={`inv-item ${pmosRem === 0 ? 'depleted' : ''}`}
        style={{ width: '100%', textAlign: 'left' }}
        disabled={!nextAvailablePmos}
        onClick={() => nextAvailablePmos && studioStore.placeDevice(nextAvailablePmos)}
      >
        <div>
          <div style={{ fontWeight: 700, fontSize: '12px' }}>Standalone PMOS ({pmosRem} / 2)</div>
          <div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>
            {pmosRem > 0 ? `${pmosRem} remaining (1–4×)` : 'All in use'}
          </div>
        </div>
        <div style={{ transform: 'scale(0.5)', width: '36px', height: '34px', transformOrigin: 'top left' }}>
          <MosfetSvg polarity="pmos" notation={config.studio_ui.mosfet_notation} />
        </div>
      </button>

      <button
        type="button"
        class={`inv-item ${nmosRem === 0 ? 'depleted' : ''}`}
        style={{ width: '100%', textAlign: 'left' }}
        disabled={!nextAvailableNmos}
        onClick={() => nextAvailableNmos && studioStore.placeDevice(nextAvailableNmos)}
      >
        <div>
          <div style={{ fontWeight: 700, fontSize: '12px' }}>Standalone NMOS ({nmosRem} / 2)</div>
          <div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>
            {nmosRem > 0 ? `${nmosRem} remaining (1–4×)` : 'All in use'}
          </div>
        </div>
        <div style={{ transform: 'scale(0.5)', width: '36px', height: '34px', transformOrigin: 'top left' }}>
          <MosfetSvg polarity="nmos" notation={config.studio_ui.mosfet_notation} />
        </div>
      </button>

      <button
        type="button"
        class={`inv-item ${csRem === 0 ? 'depleted' : ''}`}
        style={{ width: '100%', textAlign: 'left' }}
        disabled={!nextAvailableCs}
        onClick={() => nextAvailableCs && studioStore.placeDevice(nextAvailableCs)}
      >
        <div>
          <div style={{ fontWeight: 700, fontSize: '12px' }}>Current Sources ({csRem} / 4)</div>
          <div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>
            {csRem > 0 ? `${csRem} available (1–4×)` : 'All in use'}
          </div>
        </div>
        <span style={{ fontFamily: 'var(--font-mono)', fontSize: '11px', color: '#d97706', fontWeight: 700 }}>
          I_SRC
        </span>
      </button>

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
        <div style={{ fontSize: '10px', color: 'var(--text-muted)', fontFamily: 'var(--font-mono)' }}>
          Pads: ua[0]=ibias, ua[1]=1A, ua[2]=3A, ua[3]=5A, ua[4]=2B, ua[5]=4B
        </div>
      </div>
    </aside>
  );
}
