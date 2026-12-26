import type { StudioDerivedState } from '../core/store';
import { studioStore } from '../core/store';
import { MosfetSvg } from './symbols/MosfetSvg';
import { OtaSvg } from './symbols/OtaSvg';
import { ANALOG_PIN_MAPS } from '../hardware/hardware-map';
import { CapacitorSvg, ResistorSvg } from './symbols/PassiveSvg';
import { CurrentSourceSvg } from './symbols/CurrentSourceSvg';

export const DEVICE_DND_MIME = 'application/x-minimosbius-device';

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

  const makeTileProps = (key: string, placeId: string | null, label: string) => ({
    'data-inventory-item': key,
    'aria-label': label,
    draggable: Boolean(placeId),
    title: placeId ? `Double-click or drag ${label} onto schematic` : `${label} — all in use`,
    style: {
      flexDirection: 'column' as const,
      alignItems: 'stretch' as const,
      cursor: placeId ? 'grab' : 'default',
      userSelect: 'none' as const,
    },
    onDragStart: (e: DragEvent) => {
      if (!placeId) {
        e.preventDefault();
        return;
      }
      if (e.dataTransfer) {
        e.dataTransfer.setData(DEVICE_DND_MIME, placeId);
        e.dataTransfer.setData('text/plain', placeId);
        e.dataTransfer.effectAllowed = 'copy';
      }
    },
    onDblClick: (e: MouseEvent) => {
      if (!placeId) return;
      // Ignore double-clicks on remove chips inside the card
      if ((e.target as HTMLElement | null)?.closest('button')) return;
      studioStore.placeDevice(placeId);
    },
  });

  return (
    <aside class="sidebar-left" aria-label="Singleton Silicon Inventory">
      <div class="panel-title" style={{ marginBottom: '2px' }}>Singleton Silicon Inventory</div>
      <div style={{ fontSize: '10px', color: 'var(--text-muted)', marginBottom: '8px' }}>
        Double-click or drag onto schematic
      </div>

      {/* 5T-OTA */}
      <div
        class={`inv-item ${otaAvail === 0 ? 'depleted' : ''}`}
        {...makeTileProps('ota_5t', otaAvail > 0 ? 'ota_5t' : null, '5T-OTA')}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '6px' }}>
          <div>
            <div style={{ fontWeight: 700, fontSize: '12px' }}>5T-OTA ({otaAvail} / 1)</div>
            <div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>
              {otaAvail === 0 ? 'In Use — On Die' : 'Available'}
            </div>
          </div>
          <div style={{ transform: 'scale(0.3)', width: '48px', height: '36px', transformOrigin: 'top left', pointerEvents: 'none' }}>
            <OtaSvg leftDiodeTie={true} rightDiodeTie={false} tailMult={2} />
          </div>
        </div>
        {otaAvail === 0 && (
          <div style={{ display: 'flex', gap: '4px', marginTop: '4px' }}>
            <button type="button" class="btn" style={removeChipStyle} aria-label="Remove 5T-OTA" onClick={() => studioStore.removeDevice('ota_5t')}>
              × Remove
            </button>
          </div>
        )}
      </div>

      {/* Separate PMOS Diff Pair */}
      <div
        class={`inv-item ${pmosDpUsed ? 'depleted' : ''}`}
        {...makeTileProps('pmos_dp', !pmosDpUsed ? 'pmos_dp' : null, 'PMOS Diff Pair')}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '6px' }}>
          <div>
            <div style={{ fontWeight: 700, fontSize: '12px' }}>PMOS Diff Pair ({pmosDpUsed ? 0 : 1} / 1)</div>
            <div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>
              {pmosDpUsed ? 'In Use — On Die' : '4× fixed, 2–8× tail'}
            </div>
          </div>
          <span style={{ fontFamily: 'var(--font-mono)', fontSize: '10px', color: '#be123c', fontWeight: 700, whiteSpace: 'nowrap' }}>
            P-DP
          </span>
        </div>
        {pmosDpUsed && (
          <div style={{ display: 'flex', gap: '4px', marginTop: '4px' }}>
            <button
              type="button"
              class="btn"
              style={removeChipStyle}
              aria-label="Remove PMOS Diff Pair"
              onClick={() => studioStore.removeDevice('pmos_dp')}
            >
              × Remove
            </button>
          </div>
        )}
      </div>

      {/* Separate NMOS Diff Pair */}
      <div
        class={`inv-item ${nmosDpUsed ? 'depleted' : ''}`}
        {...makeTileProps('nmos_dp', !nmosDpUsed ? 'nmos_dp' : null, 'NMOS Diff Pair')}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '6px' }}>
          <div>
            <div style={{ fontWeight: 700, fontSize: '12px' }}>NMOS Diff Pair ({nmosDpUsed ? 0 : 1} / 1)</div>
            <div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>
              {nmosDpUsed ? 'In Use — On Die' : '4× fixed, 2–8× tail'}
            </div>
          </div>
          <span style={{ fontFamily: 'var(--font-mono)', fontSize: '10px', color: '#0369a1', fontWeight: 700, whiteSpace: 'nowrap' }}>
            N-DP
          </span>
        </div>
        {nmosDpUsed && (
          <div style={{ display: 'flex', gap: '4px', marginTop: '4px' }}>
            <button
              type="button"
              class="btn"
              style={removeChipStyle}
              aria-label="Remove NMOS Diff Pair"
              onClick={() => studioStore.removeDevice('nmos_dp')}
            >
              × Remove
            </button>
          </div>
        )}
      </div>

      {/* Standalone PMOS */}
      <div
        class={`inv-item ${pmosRem === 0 ? 'depleted' : ''}`}
        {...makeTileProps('pmos', nextAvailablePmos, 'Standalone PMOS')}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '6px' }}>
          <div>
            <div style={{ fontWeight: 700, fontSize: '12px' }}>Standalone PMOS ({pmosRem} / 2)</div>
            <div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>
              {pmosRem > 0 ? `${pmosRem} remaining (1–4×)` : 'All in use'}
            </div>
          </div>
          <div style={{ transform: 'scale(0.45)', width: '34px', height: '30px', transformOrigin: 'top left', pointerEvents: 'none' }}>
            <MosfetSvg polarity="pmos" notation={config.studio_ui.mosfet_notation} />
          </div>
        </div>
        {(pmosLeftUsed || pmosRightUsed) && (
          <div style={{ display: 'flex', gap: '4px', flexWrap: 'wrap', marginTop: '4px' }}>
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
        )}
      </div>

      {/* Standalone NMOS */}
      <div
        class={`inv-item ${nmosRem === 0 ? 'depleted' : ''}`}
        {...makeTileProps('nmos', nextAvailableNmos, 'Standalone NMOS')}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '6px' }}>
          <div>
            <div style={{ fontWeight: 700, fontSize: '12px' }}>Standalone NMOS ({nmosRem} / 2)</div>
            <div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>
              {nmosRem > 0 ? `${nmosRem} remaining (1–4×)` : 'All in use'}
            </div>
          </div>
          <div style={{ transform: 'scale(0.45)', width: '34px', height: '30px', transformOrigin: 'top left', pointerEvents: 'none' }}>
            <MosfetSvg polarity="nmos" notation={config.studio_ui.mosfet_notation} />
          </div>
        </div>
        {(nmosLeftUsed || nmosRightUsed) && (
          <div style={{ display: 'flex', gap: '4px', flexWrap: 'wrap', marginTop: '4px' }}>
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
        )}
      </div>

      {/* PMOS Current Sources */}
      <div
        class={`inv-item ${pmosCsRem === 0 ? 'depleted' : ''}`}
        {...makeTileProps('pmos_cs', nextAvailablePmosCs, 'PMOS Current Sources')}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '6px' }}>
          <div style={{ minWidth: 0 }}>
            <div style={{ fontWeight: 700, fontSize: '12px' }}>
              PMOS Current Sources <span style={{ whiteSpace: 'nowrap' }}>({pmosCsRem} / 2)</span>
            </div>
            <div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>
              {pmosCsRem > 0 ? `${pmosCsRem} remaining (1–4×)` : 'All in use'}
            </div>
          </div>
          <div style={{ width: '34px', height: '34px', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0, pointerEvents: 'none' }}>
            <CurrentSourceSvg polarity="pmos" width={32} height={34} label="PMOS constant current source" />
          </div>
        </div>
        {(mirpAUsed || mirpBUsed) && (
          <div style={{ display: 'flex', gap: '4px', flexWrap: 'wrap', marginTop: '4px' }}>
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
        )}
      </div>

      {/* NMOS Current Sources */}
      <div
        class={`inv-item ${nmosCsRem === 0 ? 'depleted' : ''}`}
        {...makeTileProps('nmos_cs', nextAvailableNmosCs, 'NMOS Current Sources')}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '6px' }}>
          <div style={{ minWidth: 0 }}>
            <div style={{ fontWeight: 700, fontSize: '12px' }}>
              NMOS Current Sources <span style={{ whiteSpace: 'nowrap' }}>({nmosCsRem} / 2)</span>
            </div>
            <div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>
              {nmosCsRem > 0 ? `${nmosCsRem} remaining (1–4×)` : 'All in use'}
            </div>
          </div>
          <div style={{ width: '34px', height: '34px', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0, pointerEvents: 'none' }}>
            <CurrentSourceSvg polarity="nmos" width={32} height={34} label="NMOS constant current source" />
          </div>
        </div>
        {(mirnAUsed || mirnBUsed) && (
          <div style={{ display: 'flex', gap: '4px', flexWrap: 'wrap', marginTop: '4px' }}>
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
        )}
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
