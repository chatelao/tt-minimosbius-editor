import type { BusId } from '../../core/types';
import { studioStore, type StudioDerivedState } from '../../core/store';
import { MosfetSvg, WidthStepper } from '../symbols/MosfetSvg';
import { OtaSvg } from '../symbols/OtaSvg';
import { CapacitorSvg, ResistorSvg } from '../symbols/PassiveSvg';
import { getBusColor } from '../symbols/busColors';
import type { PopoverTarget } from './BusPopover';

interface CanvasViewProps {
  state: StudioDerivedState;
  onOpenPopover: (target: PopoverTarget) => void;
}

export function CanvasView({ state, onOpenPopover }: CanvasViewProps) {
  const { config, netlist } = state;
  const fets = config.devices.standalone_mosfets;
  const ota = config.devices.ota_5t;
  const placed = config.studio_ui.placed_devices;

  const supplyLabel =
    config.hardware_interface.pdk_target === 'sky130' ? 'VAPWR (+3.3V · SKY130)' : 'VAPWR (+5.0V · GF180mcu)';

  const renderNetPill = (
    deviceId: string,
    terminal: string,
    terminalNode: string,
    bus: BusId | undefined,
  ) => {
    const label = bus ? netlist.busLabels[bus] : 'NC';
    const bridged = Boolean(label.includes('AB'));
    const lockKey = `${deviceId}.${terminal}`;
    const locked = Boolean(config.studio_ui.pin_locks[lockKey]);

    return (
      <button
        type="button"
        class="net-pill"
        style={{ background: bus ? getBusColor(bus, bridged) : '#94a3b8' }}
        onClick={(e) => {
          const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
          onOpenPopover({
            deviceId,
            terminal,
            terminalNode,
            currentBus: bus ?? null,
            anchorRect: rect,
          });
        }}
        title={`Click to assign bus or toggle A-B bridge (${lockKey})`}
      >
        {locked ? '🔒 ' : ''}
        {label}
      </button>
    );
  };

  const renderFetCard = (
    id: 'pmos_left' | 'pmos_right' | 'nmos_left' | 'nmos_right',
    title: string,
    polarity: 'pmos' | 'nmos',
  ) => {
    const fet = fets[id];
    const isUsed =
      placed[id] ||
      fet.gate.length > 0 ||
      fet.drain.length > 0 ||
      fet.source.length > 0 ||
      Boolean(fet.vdd_tie?.closed || fet.gnd_tie?.closed);
    if (!isUsed) return null;

    const railClosed = polarity === 'pmos' ? Boolean(fet.vdd_tie?.closed) : Boolean(fet.gnd_tie?.closed);

    return (
      <div
        key={id}
        class="panel-card"
        style={{ minWidth: '215px', borderColor: polarity === 'pmos' ? '#fecdd3' : '#bae6fd' }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '6px' }}>
          <strong style={{ fontSize: '12px' }}>{title}</strong>
          <button
            type="button"
            class="btn"
            style={{ padding: '1px 6px', fontSize: '10px' }}
            onClick={() => studioStore.removeDevice(id)}
            title="Return to Silicon Inventory"
          >
            Remove
          </button>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
            <div style={{ fontSize: '11px' }}>
              G: {renderNetPill(id, 'gate', `${id}.gate`, fet.gate[0])}
            </div>
            <div style={{ fontSize: '11px' }}>
              D: {renderNetPill(id, 'drain', `${id}.drain`, fet.drain[0])}
            </div>
            <div style={{ fontSize: '11px' }}>
              S:{' '}
              {railClosed ? (
                <button
                  type="button"
                  class="btn"
                  style={{ padding: '2px 6px', fontSize: '10px', fontFamily: 'var(--font-mono)' }}
                  onClick={() =>
                    studioStore.toggleSwitch(
                      id === 'pmos_left'
                        ? 'pfeta_s.VAPWR'
                        : id === 'pmos_right'
                          ? 'pfetb_s.VAPWR'
                          : id === 'nmos_left'
                            ? 'nfeta_s.VGND'
                            : 'nfetb_s.VGND',
                    )
                  }
                >
                  {polarity === 'pmos' ? 'VAPWR' : 'VGND'}
                </button>
              ) : (
                renderNetPill(id, 'source', `${id}.source`, fet.source[0])
              )}
            </div>
          </div>

          <MosfetSvg polarity={polarity} notation="standard_schematic" />
        </div>

        <div style={{ marginTop: '8px', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <WidthStepper
            mult={fet.mult}
            legalMults={[1, 2, 3, 4]}
            onChange={(m) => studioStore.setDeviceMult(id, m)}
          />
          <button
            type="button"
            class="btn"
            style={{ fontSize: '10px', padding: '2px 6px' }}
            onClick={() =>
              studioStore.toggleSwitch(
                id === 'pmos_left'
                  ? 'pfeta_s.VAPWR'
                  : id === 'pmos_right'
                    ? 'pfetb_s.VAPWR'
                    : id === 'nmos_left'
                      ? 'nfeta_s.VGND'
                      : 'nfetb_s.VGND',
              )
            }
          >
            {railClosed ? 'Untie Rail' : polarity === 'pmos' ? 'Tie VAPWR' : 'Tie VGND'}
          </button>
        </div>
      </div>
    );
  };

  const otaUsed =
    placed.ota_5t ||
    ota.left.gate.length > 0 ||
    ota.right.gate.length > 0 ||
    ota.left.drain.length > 0 ||
    ota.right.drain.length > 0;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', minHeight: '100%' }}>
      <div class="rail-banner rail-vapwr">
        <span>{supplyLabel}</span>
        <span>Top-Down Electrostatic Potential (PMOS S↑ / D↓ · NMOS D↑ / S↓)</span>
      </div>

      <div style={{ display: 'flex', gap: '14px', flexWrap: 'wrap', alignItems: 'flex-start', flex: 1 }}>
        {/* Off-Chip Breadboard Margin */}
        <div
          style={{
            border: '2px dashed #94a3b8',
            borderRadius: '10px',
            padding: '10px',
            background: '#f8fafc',
            minWidth: '205px',
          }}
        >
          <div class="panel-title">Off-Chip Breadboard (Outside ua[1..5])</div>
          {config.offchip_breadboard.components.length === 0 ? (
            <div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>
              External passives isolated outside analog pads <code>ua[1..5]</code>.
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
              {config.offchip_breadboard.components.map((comp) => (
                <div
                  key={comp.id}
                  style={{
                    background: '#fff',
                    border: '1px solid var(--border-subtle)',
                    borderRadius: '6px',
                    padding: '6px 8px',
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                    <strong style={{ fontSize: '11px' }}>
                      {comp.id} ({comp.value})
                    </strong>
                    {comp.kind === 'resistor' && <ResistorSvg />}
                    {comp.kind === 'capacitor' && <CapacitorSvg />}
                  </div>
                  <div style={{ fontSize: '10px', color: 'var(--text-muted)', fontFamily: 'var(--font-mono)' }}>
                    {comp.nodes.join(' ↔ ')}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* 5T-OTA Card */}
        {otaUsed && (
          <div class="panel-card" style={{ minWidth: '260px', borderColor: '#c4b5fd' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '6px' }}>
              <strong style={{ fontSize: '12px' }}>Stage: 5T-OTA Comparator (N-Input)</strong>
              <button
                type="button"
                class="btn"
                style={{ padding: '1px 6px', fontSize: '10px' }}
                onClick={() => studioStore.removeDevice('ota_5t')}
              >
                Remove
              </button>
            </div>

            <div style={{ display: 'flex', justifyContent: 'center', marginBottom: '6px' }}>
              <OtaSvg
                leftDiodeTie={ota.pmos_active_load.left_diode_tie.closed}
                rightDiodeTie={ota.pmos_active_load.right_diode_tie.closed}
                tailMult={ota.tail_current_source.mult}
                pcbPin={config.hardware_interface.analog_pins['ua[0]'].pcb_pin}
              />
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '6px', fontSize: '11px' }}>
              <div>G+ (1–3A): {renderNetPill('ota_5t', 'left.gate', 'ota_5t.left.gate', ota.left.gate[0])}</div>
              <div>G− (1–3B): {renderNetPill('ota_5t', 'right.gate', 'ota_5t.right.gate', ota.right.gate[0])}</div>
              <div>D+ (A): {renderNetPill('ota_5t', 'left.drain', 'ota_5t.left.drain', ota.left.drain[0])}</div>
              <div>D− (B): {renderNetPill('ota_5t', 'right.drain', 'ota_5t.right.drain', ota.right.drain[0])}</div>
            </div>

            <div style={{ marginTop: '8px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
              <WidthStepper
                label="Tail"
                mult={ota.tail_current_source.mult}
                legalMults={[2, 4, 6, 8]}
                onChange={(m) => studioStore.setDeviceMult('ota_5t', m)}
              />
              <span style={{ fontSize: '10px', fontFamily: 'var(--font-mono)', color: 'var(--text-muted)' }}>
                Bias: ua[0] (Pin {config.hardware_interface.analog_pins['ua[0]'].pcb_pin}, hardwired)
              </span>
            </div>
          </div>
        )}

        {/* Standalone MOSFETs */}
        {renderFetCard('pmos_left', 'PMOS Left (Side A)', 'pmos')}
        {renderFetCard('nmos_left', 'NMOS Left (Side A)', 'nmos')}
        {renderFetCard('pmos_right', 'PMOS Right (Side B)', 'pmos')}
        {renderFetCard('nmos_right', 'NMOS Right (Side B)', 'nmos')}

        {/* Differential Pairs */}
        {(['pmos_dp', 'nmos_dp'] as const).map((dpId) => {
          const dp = config.devices.diff_pairs[dpId];
          const isPmos = dpId === 'pmos_dp';
          const isUsed =
            placed[dpId] ||
            dp.left.gate.length > 0 ||
            dp.right.gate.length > 0 ||
            dp.left.drain.length > 0 ||
            dp.right.drain.length > 0 ||
            dp.rail_bypass.closed;
          if (!isUsed) return null;
          const bypassId = isPmos ? 'dpp.rail_bypass' : 'dpn.rail_bypass';
          return (
            <div key={dpId} class="panel-card" data-diffpair-card={dpId} style={{ minWidth: '250px', borderColor: '#c4b5fd' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '6px' }}>
                <strong style={{ fontSize: '12px' }}>
                  {isPmos ? 'PMOS Diff Pair (4× Fixed)' : 'NMOS Diff Pair (4× Fixed)'}
                </strong>
                <button
                  type="button"
                  class="btn"
                  style={{ padding: '1px 6px', fontSize: '10px' }}
                  onClick={() => studioStore.removeDevice(dpId)}
                >
                  Remove
                </button>
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '6px', fontSize: '11px', marginBottom: '8px' }}>
                <div>G+ (1–3A): {renderNetPill(dpId, 'left.gate', `${dpId}.left.gate`, dp.left.gate[0])}</div>
                <div>G− (1–3B): {renderNetPill(dpId, 'right.gate', `${dpId}.right.gate`, dp.right.gate[0])}</div>
                <div>D+ (A): {renderNetPill(dpId, 'left.drain', `${dpId}.left.drain`, dp.left.drain[0])}</div>
                <div>D− (B): {renderNetPill(dpId, 'right.drain', `${dpId}.right.drain`, dp.right.drain[0])}</div>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                <WidthStepper
                  label="Tail"
                  mult={dp.tail_mult}
                  legalMults={[2, 4, 6, 8]}
                  onChange={(m) => studioStore.setDeviceMult(dpId, m)}
                />
                <button
                  type="button"
                  class="btn"
                  style={{ fontSize: '10px', padding: '2px 6px' }}
                  onClick={() => studioStore.toggleSwitch(bypassId)}
                >
                  {dp.rail_bypass.closed ? `Bypass: ${isPmos ? 'VAPWR' : 'VGND'}` : `Bypass ${isPmos ? 'VAPWR' : 'VGND'}`}
                </button>
              </div>
              <div style={{ marginTop: '6px', fontSize: '10px', fontFamily: 'var(--font-mono)', color: 'var(--text-muted)' }}>
                Bias: ua[0] (Pin {config.hardware_interface.analog_pins['ua[0]'].pcb_pin}, hardwired)
              </div>
            </div>
          );
        })}
      </div>

      <div class="rail-banner rail-vgnd">
        <span>VGND (0.0V)</span>
        <span>All substrate/well ties hardwired to supply rails</span>
      </div>
    </div>
  );
}
