import { getActiveStageBlocks } from '../../core/auto-order';
import type { BusId } from '../../core/types';
import { studioStore, type StudioDerivedState } from '../../core/store';
import { getLegalBusesForTerminal } from '../../hardware/hardware-map';
import { MosfetSvg, WidthStepper } from '../symbols/MosfetSvg';
import { OtaSvg } from '../symbols/OtaSvg';
import { CapacitorSvg, ResistorSvg } from '../symbols/PassiveSvg';
import { getBusColor } from '../symbols/busColors';
import type { PopoverTarget } from './BusPopover';

interface SwimlanesViewProps {
  state: StudioDerivedState;
  onOpenPopover: (target: PopoverTarget) => void;
}

export function SwimlanesView({ state, onOpenPopover }: SwimlanesViewProps) {
  const { config, netlist } = state;
  const fets = config.devices.standalone_mosfets;
  const ota = config.devices.ota_5t;

  const activeBlocks = getActiveStageBlocks(config, netlist);
  const blockMap = new Map(activeBlocks.map((b) => [b.id, b]));
  const orderedIds = [
    ...config.studio_ui.stage_order.filter((id) => blockMap.has(id)),
    ...activeBlocks.map((b) => b.id).filter((id) => !config.studio_ui.stage_order.includes(id)),
  ];

  const renderBusDropdown = (deviceId: string, terminal: string, currentBus: BusId | undefined, ariaLabel: string) => {
    const legal = getLegalBusesForTerminal(deviceId, terminal);
    const labelColor = currentBus ? getBusColor(currentBus, netlist.busLabels[currentBus]?.includes('AB')) : '#64748b';

    return (
      <select
        aria-label={ariaLabel}
        value={currentBus ?? ''}
        onChange={(e) => {
          const val = (e.currentTarget as HTMLSelectElement).value as BusId | '';
          studioStore.setPinBusSingle(deviceId, terminal, val === '' ? null : val);
        }}
        style={{
          background: currentBus ? labelColor : '#f1f5f9',
          color: currentBus ? '#fff' : '#0f172a',
          fontWeight: 700,
          fontSize: '11px',
          fontFamily: 'var(--font-mono)',
          border: '1px solid var(--border-strong)',
          borderRadius: '5px',
          padding: '2px 5px',
          cursor: 'pointer',
        }}
      >
        <option value="" style={{ background: '#fff', color: '#0f172a' }}>
          NC
        </option>
        {legal.map((b) => (
          <option key={b} value={b} style={{ background: '#fff', color: '#0f172a' }}>
            {netlist.busLabels[b]}
          </option>
        ))}
      </select>
    );
  };

  const renderInspectorPill = (deviceId: string, terminal: string, node: string, bus: BusId | undefined) => (
    <button
      type="button"
      class="net-pill"
      style={{ background: bus ? getBusColor(bus, netlist.busLabels[bus]?.includes('AB')) : '#94a3b8' }}
      onClick={(e) => {
        const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
        onOpenPopover({ deviceId, terminal, terminalNode: node, currentBus: bus ?? null, anchorRect: rect });
      }}
      title="Open Bus Assignment & Bridge Inspector"
    >
      {bus ? netlist.busLabels[bus] : 'NC'}
    </button>
  );

  const renderStageColumn = (id: string, idx: number) => {
    if (id === 'offchip_rc') {
      return (
        <div key={id} class="swimlane-col" data-stage-id={id} style={{ borderStyle: 'dashed', background: '#f8fafc' }}>
          <div>
            <div style={{ fontWeight: 700, fontSize: '12px', marginBottom: '8px' }}>
              {idx + 1}. Off-Chip RC & Pads
            </div>
            {config.offchip_breadboard.components.map((c) => (
              <div key={c.id} class="panel-card" style={{ padding: '7px' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <span style={{ fontWeight: 700, fontSize: '11px' }}>{c.id}</span>
                  <span style={{ fontSize: '10px', fontFamily: 'var(--font-mono)' }}>{c.value}</span>
                </div>
                {c.kind === 'resistor' && <ResistorSvg />}
                {c.kind === 'capacitor' && <CapacitorSvg />}
                <div style={{ fontSize: '10px', color: 'var(--text-muted)', fontFamily: 'var(--font-mono)' }}>
                  {c.nodes.join(' → ')}
                </div>
              </div>
            ))}
          </div>
          <div style={{ fontSize: '10px', color: 'var(--text-muted)', fontFamily: 'var(--font-mono)' }}>
            ua[1]→1A · ua[2]→3A · ua[5]→4B
          </div>
        </div>
      );
    }

    if (id === 'ota_5t') {
      return (
        <div key={id} class="swimlane-col" data-stage-id={id}>
          <div>
            <div style={{ fontWeight: 700, fontSize: '12px', marginBottom: '8px' }}>
              {idx + 1}. Comparator (5T-OTA)
            </div>
            <div style={{ display: 'flex', justifyContent: 'center', marginBottom: '8px' }}>
              <OtaSvg
                leftDiodeTie={ota.pmos_active_load.left_diode_tie.closed}
                rightDiodeTie={ota.pmos_active_load.right_diode_tie.closed}
                tailMult={ota.tail_current_source.mult}
              />
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', fontSize: '11px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span>G+ (1–3A):</span>
                <div style={{ display: 'flex', gap: '4px' }}>
                  {renderBusDropdown('ota_5t', 'left.gate', ota.left.gate[0], 'OTA Left Gate Bus')}
                  {renderInspectorPill('ota_5t', 'left.gate', 'ota_5t.left.gate', ota.left.gate[0])}
                </div>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span>G− (1–3B):</span>
                <div style={{ display: 'flex', gap: '4px' }}>
                  {renderBusDropdown('ota_5t', 'right.gate', ota.right.gate[0], 'OTA Right Gate Bus')}
                  {renderInspectorPill('ota_5t', 'right.gate', 'ota_5t.right.gate', ota.right.gate[0])}
                </div>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span>D− Out (B):</span>
                <div style={{ display: 'flex', gap: '4px' }}>
                  {renderBusDropdown('ota_5t', 'right.drain', ota.right.drain[0], 'OTA Right Drain Bus')}
                  {renderInspectorPill('ota_5t', 'right.drain', 'ota_5t.right.drain', ota.right.drain[0])}
                </div>
              </div>
              {/* Hardwired ua[0] tail — NEVER exposes a bus dropdown */}
              <div
                data-testid="ota-tail-hardwired"
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  padding: '4px 6px',
                  background: '#f8fafc',
                  borderRadius: '5px',
                  border: '1px solid var(--border-subtle)',
                }}
              >
                <span>Tail Gate:</span>
                <span style={{ fontFamily: 'var(--font-mono)', fontSize: '10px', fontWeight: 700 }}>
                  ua[0] (Hardwired Bias)
                </span>
              </div>
            </div>
          </div>
          <div style={{ marginTop: '8px' }}>
            <WidthStepper
              label="Tail"
              mult={ota.tail_current_source.mult}
              legalMults={[2, 4, 6, 8]}
              onChange={(m) => studioStore.setDeviceMult('ota_5t', m)}
            />
          </div>
        </div>
      );
    }

    if (id === 'cmos_inverter') {
      const pl = fets.pmos_left;
      const nl = fets.nmos_left;
      return (
        <div key={id} class="swimlane-col" data-stage-id={id}>
          <div>
            <div style={{ fontWeight: 700, fontSize: '12px', marginBottom: '8px' }}>
              {idx + 1}. Inverter Stage (Side A)
            </div>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '8px' }}>
              <MosfetSvg polarity="pmos" notation="dot_nodot" />
              <div style={{ display: 'flex', flexDirection: 'column', gap: '5px', alignItems: 'flex-end' }}>
                {renderBusDropdown('pmos_left', 'gate', pl.gate[0], 'PMOS Left Gate Bus')}
                <WidthStepper mult={pl.mult} legalMults={[1, 2, 3, 4]} onChange={(m) => studioStore.setDeviceMult('pmos_left', m)} />
                {renderInspectorPill('pmos_left', 'drain', 'pmos_left.drain', pl.drain[0])}
              </div>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <MosfetSvg polarity="nmos" notation="dot_nodot" />
              <div style={{ display: 'flex', flexDirection: 'column', gap: '5px', alignItems: 'flex-end' }}>
                {renderBusDropdown('nmos_left', 'gate', nl.gate[0], 'NMOS Left Gate Bus')}
                <WidthStepper mult={nl.mult} legalMults={[1, 2, 3, 4]} onChange={(m) => studioStore.setDeviceMult('nmos_left', m)} />
                {renderBusDropdown('nmos_left', 'drain', nl.drain[0], 'NMOS Left Drain Bus')}
              </div>
            </div>
          </div>
          <div style={{ fontSize: '10px', color: 'var(--text-muted)', fontFamily: 'var(--font-mono)' }}>
            Dot = PMOS (○—|) · No-Dot = NMOS (—|)
          </div>
        </div>
      );
    }

    if (id === 'discharge_nmos' || id === 'nmos_right' || id === 'pmos_right' || id === 'pmos_left' || id === 'nmos_left') {
      const fetId = id === 'discharge_nmos' ? 'nmos_right' : id;
      const fet = fets[fetId as keyof typeof fets];
      const isPmos = fet.type === 'pmos_programmable';
      return (
        <div key={id} class="swimlane-col" data-stage-id={id}>
          <div>
            <div style={{ fontWeight: 700, fontSize: '12px', marginBottom: '8px' }}>
              {idx + 1}. {id === 'discharge_nmos' ? 'Discharge & Output' : fetId}
            </div>
            {id === 'discharge_nmos' && !config.studio_ui.placed_devices.pmos_right && (
              <div
                style={{
                  border: '1.5px dashed #cbd5e1',
                  borderRadius: '7px',
                  padding: '8px',
                  textAlign: 'center',
                  fontSize: '10px',
                  color: 'var(--text-muted)',
                  marginBottom: '10px',
                }}
              >
                Drop PMOS here (optional pull-up)
              </div>
            )}
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <MosfetSvg polarity={isPmos ? 'pmos' : 'nmos'} notation="dot_nodot" />
              <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', alignItems: 'flex-end' }}>
                <div style={{ fontSize: '11px' }}>
                  G: {renderBusDropdown(fetId, 'gate', fet.gate[0], `${fetId} Gate Bus`)}
                </div>
                <div style={{ fontSize: '11px' }}>
                  D: {renderBusDropdown(fetId, 'drain', fet.drain[0], `${fetId} Drain Bus`)}
                </div>
                <WidthStepper
                  mult={fet.mult}
                  legalMults={[1, 2, 3, 4]}
                  onChange={(m) => studioStore.setDeviceMult(fetId, m)}
                />
              </div>
            </div>
          </div>
          <div style={{ fontSize: '10px', color: 'var(--text-muted)', fontFamily: 'var(--font-mono)' }}>
            {id === 'discharge_nmos' ? 'Open-Drain → ua[5] (4B)' : `Side ${fetId.endsWith('left') ? 'A' : 'B'}`}
          </div>
        </div>
      );
    }

    return null;
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', minHeight: '100%' }}>
      <div class="rail-banner rail-vapwr">
        <span>
          {config.hardware_interface.pdk_target === 'sky130' ? 'VAPWR (+3.3V)' : 'VAPWR (+5.0V)'}
        </span>
        <span>Dot-PMOS (○—|) / No-Dot-NMOS (—|) · Inline Hardware-Filtered Pin Dropdowns</span>
      </div>

      {orderedIds.length === 0 ? (
        <div class="panel-card" style={{ textAlign: 'center', padding: '40px' }}>
          No active devices placed. Pick a template from <strong>Templates</strong> or add silicon from the left inventory.
        </div>
      ) : (
        <div class="swimlane-grid">{orderedIds.map((id, idx) => renderStageColumn(id, idx))}</div>
      )}

      <div class="rail-banner rail-vgnd">
        <span>VGND (0.0V)</span>
        <span>Minimal-Tension Solver active for N ≤ 9 stages</span>
      </div>
    </div>
  );
}
