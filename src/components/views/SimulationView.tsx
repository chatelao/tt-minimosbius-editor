import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { getPcbPinLabel, type AnalogUaPin } from '../../hardware/hardware-map';
import type { StudioDerivedState } from '../../core/store';
import { PAD_BUS_MAP } from '../../core/sim/circuit-builder';
import { runSimulation } from '../../core/sim/mna-solver';
import { SIM_DECK_ORDER, SIM_PROCESS_DECKS } from '../../core/sim/models';
import {
  autoConfigureSimBench,
  buildBenchForPreset,
  SIM_BENCH_PRESETS,
} from '../../core/sim/presets-bench';
import { exportResultToCsv, exportToSpiceDeck } from '../../core/sim/spice-exporter';
import type {
  OffchipLink,
  OffchipNode,
  PadLoadKind,
  PadStimulus,
  PadStimulusKind,
  SimBenchConfig,
  SimMode,
  SimProcessDeckId,
  SimResult,
} from '../../core/sim/types';
import { getBusLineHex, getRowFromBus } from '../symbols/busColors';
import { SimPlotSvg } from './SimPlotSvg';

interface SimulationViewProps {
  state: StudioDerivedState;
}

const IO_PINS: ReadonlyArray<Exclude<AnalogUaPin, 'ua[0]'>> = [
  'ua[1]',
  'ua[2]',
  'ua[3]',
  'ua[4]',
  'ua[5]',
];
const ALL_OFFCHIP_NODES: ReadonlyArray<OffchipNode> = [
  'VAPWR',
  'VGND',
  'ua[1]',
  'ua[2]',
  'ua[3]',
  'ua[4]',
  'ua[5]',
];

function downloadText(filename: string, content: string, mime = 'text/plain') {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 500);
}

export function SimulationView({ state }: SimulationViewProps) {
  const { config, netlist, drc, bitstream } = state;
  const pdk = config.hardware_interface.pdk_target;
  const pcb = (ua: AnalogUaPin) =>
    config.hardware_interface.analog_pins[ua]?.pcb_pin || getPcbPinLabel(pdk, ua);

  const [bench, setBench] = useState<SimBenchConfig>(() => autoConfigureSimBench(config));
  const [autoRun, setAutoRun] = useState(true);
  const [showUnusedPads, setShowUnusedPads] = useState(false);
  const [result, setResult] = useState<SimResult>(() =>
    runSimulation(config, autoConfigureSimBench(config), drc),
  );
  const lastHexRef = useRef<string | null>(bitstream.hex_48);

  // Re-auto-configure bench when the loaded circuit changes (hex changes)
  useEffect(() => {
    if (bitstream.hex_48 && bitstream.hex_48 !== lastHexRef.current) {
      lastHexRef.current = bitstream.hex_48;
      const nextBench = autoConfigureSimBench(config, bench.deckId);
      setBench(nextBench);
      setResult(runSimulation(config, nextBench, drc));
    }
  }, [bitstream.hex_48, config, drc, bench.deckId]);

  // Debounced auto-recompute when bench params change
  useEffect(() => {
    if (!autoRun) return;
    const timer = setTimeout(() => {
      setResult(runSimulation(config, bench, drc));
    }, 100);
    return () => clearTimeout(timer);
  }, [autoRun, bench, config, drc]);

  const deck = SIM_PROCESS_DECKS[bench.deckId];

  const connectedPins = useMemo(() => {
    const s = new Set<Exclude<AnalogUaPin, 'ua[0]'>>();
    for (const pin of IO_PINS) {
      const bus = PAD_BUS_MAP[pin];
      const netId = netlist.nodeToNet[`bus:${bus}`];
      if (netId && (netlist.nets[netId]?.terminals.length ?? 0) > 0) {
        s.add(pin);
      }
      if (bench.pads[pin].kind !== 'hiz' || bench.pads[pin].loadKind !== 'open') {
        s.add(pin);
      }
    }
    return s;
  }, [netlist, bench.pads]);

  const updatePad = (pin: Exclude<AnalogUaPin, 'ua[0]'>, patch: Partial<PadStimulus>) => {
    setBench((prev) => ({
      ...prev,
      pads: {
        ...prev.pads,
        [pin]: { ...prev.pads[pin], ...patch },
      },
    }));
  };

  const addLink = (kind: OffchipLink['kind']) => {
    const id = `${kind === 'resistor' ? 'R' : kind === 'capacitor' ? 'C' : 'W'}${bench.links.length + 1}`;
    const nextLink: OffchipLink =
      kind === 'resistor'
        ? { id, kind, nodeA: 'VAPWR', nodeB: 'ua[1]', value: 100_000 }
        : kind === 'capacitor'
          ? { id, kind, nodeA: 'ua[1]', nodeB: 'VGND', value: 10e-9, initialV: 0 }
          : { id, kind, nodeA: 'ua[5]', nodeB: 'ua[1]', value: 0 };
    setBench((prev) => ({ ...prev, links: [...prev.links, nextLink] }));
  };

  const updateLink = (idx: number, patch: Partial<OffchipLink>) => {
    setBench((prev) => ({
      ...prev,
      links: prev.links.map((l, i) => (i === idx ? { ...l, ...patch } : l)),
    }));
  };

  const removeLink = (idx: number) => {
    setBench((prev) => ({
      ...prev,
      links: prev.links.filter((_, i) => i !== idx),
    }));
  };

  const handleModeChange = (mode: SimMode) => {
    setBench((prev) => ({ ...prev, mode }));
  };

  const handleDeckChange = (deckId: SimProcessDeckId) => {
    const nextVdd = SIM_PROCESS_DECKS[deckId].vdd;
    setBench((prev) => ({
      ...prev,
      deckId,
      dc: {
        ...prev.dc,
        stop: prev.dc.kind === 'pad_v' ? nextVdd : prev.dc.stop,
        vCm: nextVdd * 0.5,
      },
    }));
  };

  const handlePresetChange = (presetId: string) => {
    const nextBench =
      presetId === 'auto'
        ? autoConfigureSimBench(config, bench.deckId)
        : buildBenchForPreset(presetId, bench.deckId);
    setBench(nextBench);
    setResult(runSimulation(config, nextBench, drc));
  };

  const numInputStyle = {
    width: '68px',
    fontSize: '11px',
    padding: '2px 4px',
    borderRadius: '4px',
    border: '1px solid var(--border-strong)',
    fontFamily: 'var(--font-mono)',
  } as const;

  const renderPadCard = (pin: Exclude<AnalogUaPin, 'ua[0]'>) => {
    const stim = bench.pads[pin];
    const bus = PAD_BUS_MAP[pin];
    const color = getBusLineHex(getRowFromBus(bus), bus.endsWith('A') ? 'A' : 'B', false);
    return (
      <div
        key={pin}
        style={{
          border: `1px solid var(--border-subtle)`,
          borderLeft: `3px solid ${color}`,
          borderRadius: '6px',
          padding: '6px 8px',
          background: '#fff',
          display: 'flex',
          flexDirection: 'column',
          gap: '4px',
        }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '4px' }}>
          <strong style={{ fontSize: '11px', fontFamily: 'var(--font-mono)' }}>
            {pin} · {pcb(pin)} ({netlist.busLabels[bus]})
          </strong>
          <select
            aria-label={`${pin} Generator Mode`}
            value={stim.kind}
            onChange={(e) =>
              updatePad(pin, { kind: (e.currentTarget as HTMLSelectElement).value as PadStimulusKind })
            }
            style={{ fontSize: '10.5px', padding: '1px 4px', borderRadius: '4px', border: '1px solid var(--border-strong)' }}
          >
            <option value="hiz">Hi-Z / Probe</option>
            <option value="dc_v">DC Voltage (V)</option>
            <option value="dc_i">DC Current (µA)</option>
            <option value="sine">Sine Wave</option>
            <option value="square">Square / Clock</option>
            <option value="triangle">Triangle / Ramp</option>
            <option value="pulse">Pulse / Step</option>
          </select>
        </div>

        {stim.kind === 'hiz' && (
          <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '10.5px', flexWrap: 'wrap' }}>
            <span style={{ color: 'var(--text-muted)' }}>Load:</span>
            <select
              aria-label={`${pin} Load`}
              value={stim.loadKind}
              onChange={(e) =>
                updatePad(pin, { loadKind: (e.currentTarget as HTMLSelectElement).value as PadLoadKind })
              }
              style={{ fontSize: '10px', padding: '1px 4px', borderRadius: '4px', border: '1px solid var(--border-strong)' }}
            >
              <option value="open">Open</option>
              <option value="r_gnd">R → VGND</option>
              <option value="r_vdd">R → VAPWR</option>
              <option value="c_gnd">C → VGND</option>
              <option value="rc_gnd">R || C → VGND</option>
            </select>
            {(stim.loadKind === 'r_gnd' || stim.loadKind === 'r_vdd' || stim.loadKind === 'rc_gnd') && (
              <label style={{ display: 'inline-flex', alignItems: 'center', gap: '2px' }}>
                R(kΩ)
                <input
                  type="number"
                  step="1"
                  style={{ ...numInputStyle, width: '50px' }}
                  value={Math.round(stim.loadR / 1000)}
                  onChange={(e) =>
                    updatePad(pin, { loadR: Math.max(0.1, Number((e.currentTarget as HTMLInputElement).value)) * 1000 })
                  }
                />
              </label>
            )}
            {(stim.loadKind === 'c_gnd' || stim.loadKind === 'rc_gnd') && (
              <label style={{ display: 'inline-flex', alignItems: 'center', gap: '2px' }}>
                C(pF)
                <input
                  type="number"
                  step="1"
                  style={{ ...numInputStyle, width: '48px' }}
                  value={Math.round(stim.loadC * 1e12)}
                  onChange={(e) =>
                    updatePad(pin, { loadC: Math.max(1, Number((e.currentTarget as HTMLInputElement).value)) * 1e-12 })
                  }
                />
              </label>
            )}
          </div>
        )}

        {stim.kind === 'dc_v' && (
          <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '10.5px' }}>
            <label style={{ display: 'inline-flex', alignItems: 'center', gap: '3px' }}>
              V_DC
              <input
                type="number"
                step="0.1"
                min="0"
                max={deck.vdd}
                style={numInputStyle}
                value={stim.dcV}
                onChange={(e) => updatePad(pin, { dcV: Number((e.currentTarget as HTMLInputElement).value) })}
              />
              V
            </label>
            <label style={{ display: 'inline-flex', alignItems: 'center', gap: '3px' }}>
              R_s
              <input
                type="number"
                step="10"
                min="0"
                style={{ ...numInputStyle, width: '52px' }}
                value={stim.rSeries}
                onChange={(e) => updatePad(pin, { rSeries: Math.max(0, Number((e.currentTarget as HTMLInputElement).value)) })}
              />
              Ω
            </label>
          </div>
        )}

        {stim.kind === 'dc_i' && (
          <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '10.5px' }}>
            <label style={{ display: 'inline-flex', alignItems: 'center', gap: '3px' }}>
              I_DC
              <input
                type="number"
                step="1"
                style={numInputStyle}
                value={stim.dcIUa}
                onChange={(e) => updatePad(pin, { dcIUa: Number((e.currentTarget as HTMLInputElement).value) })}
              />
              µA (+ into chip)
            </label>
          </div>
        )}

        {stim.kind === 'sine' && (
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '5px', fontSize: '10.5px' }}>
            <label>
              Off <input type="number" step="0.1" style={{ ...numInputStyle, width: '48px' }} value={stim.vOffset} onChange={(e) => updatePad(pin, { vOffset: Number((e.currentTarget as HTMLInputElement).value) })} />V
            </label>
            <label>
              Amp <input type="number" step="0.05" style={{ ...numInputStyle, width: '48px' }} value={stim.vAmp} onChange={(e) => updatePad(pin, { vAmp: Number((e.currentTarget as HTMLInputElement).value) })} />V
            </label>
            <label>
              f <input type="number" step="100" style={{ ...numInputStyle, width: '62px' }} value={stim.freqHz} onChange={(e) => updatePad(pin, { freqHz: Number((e.currentTarget as HTMLInputElement).value) })} />Hz
            </label>
          </div>
        )}

        {(stim.kind === 'square' || stim.kind === 'triangle') && (
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '5px', fontSize: '10.5px' }}>
            <label>
              Lo <input type="number" step="0.1" style={{ ...numInputStyle, width: '44px' }} value={stim.vLow} onChange={(e) => updatePad(pin, { vLow: Number((e.currentTarget as HTMLInputElement).value) })} />V
            </label>
            <label>
              Hi <input type="number" step="0.1" style={{ ...numInputStyle, width: '44px' }} value={stim.vHigh} onChange={(e) => updatePad(pin, { vHigh: Number((e.currentTarget as HTMLInputElement).value) })} />V
            </label>
            <label>
              f <input type="number" step="100" style={{ ...numInputStyle, width: '58px' }} value={stim.freqHz} onChange={(e) => updatePad(pin, { freqHz: Number((e.currentTarget as HTMLInputElement).value) })} />Hz
            </label>
            {stim.kind === 'square' ? (
              <label>
                Duty <input type="number" step="5" min="5" max="95" style={{ ...numInputStyle, width: '40px' }} value={stim.dutyPct} onChange={(e) => updatePad(pin, { dutyPct: Number((e.currentTarget as HTMLInputElement).value) })} />%
              </label>
            ) : (
              <label>
                Sym <input type="number" step="10" min="5" max="95" style={{ ...numInputStyle, width: '40px' }} value={stim.symmetryPct} onChange={(e) => updatePad(pin, { symmetryPct: Number((e.currentTarget as HTMLInputElement).value) })} />%
              </label>
            )}
          </div>
        )}

        {stim.kind === 'pulse' && (
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '5px', fontSize: '10.5px' }}>
            <label>
              V1 <input type="number" step="0.1" style={{ ...numInputStyle, width: '42px' }} value={stim.vLow} onChange={(e) => updatePad(pin, { vLow: Number((e.currentTarget as HTMLInputElement).value) })} />
            </label>
            <label>
              V2 <input type="number" step="0.1" style={{ ...numInputStyle, width: '42px' }} value={stim.vHigh} onChange={(e) => updatePad(pin, { vHigh: Number((e.currentTarget as HTMLInputElement).value) })} />
            </label>
            <label>
              td <input type="number" step="0.1" style={{ ...numInputStyle, width: '44px' }} value={stim.delayMs} onChange={(e) => updatePad(pin, { delayMs: Number((e.currentTarget as HTMLInputElement).value) })} />ms
            </label>
            <label>
              pw <input type="number" step="0.1" style={{ ...numInputStyle, width: '44px' }} value={stim.pulseWidthMs} onChange={(e) => updatePad(pin, { pulseWidthMs: Number((e.currentTarget as HTMLInputElement).value) })} />ms
            </label>
          </div>
        )}
      </div>
    );
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
      {/* Contextual simulation toolbar */}
      <div
        class="panel-card"
        style={{
          marginBottom: 0,
          padding: '8px 10px',
          display: 'flex',
          flexWrap: 'wrap',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '8px',
        }}
      >
        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '6px' }}>
          <div class="tab-group" role="tablist" aria-label="Simulation Mode">
            <button
              type="button"
              role="tab"
              aria-selected={bench.mode === 'dc'}
              class={`tab-btn ${bench.mode === 'dc' ? 'active' : ''}`}
              onClick={() => handleModeChange('dc')}
            >
              Kennkurven (DC)
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={bench.mode === 'tran'}
              class={`tab-btn ${bench.mode === 'tran' ? 'active' : ''}`}
              onClick={() => handleModeChange('tran')}
            >
              Oscilloscope (Tran)
            </button>
          </div>

          <select
            aria-label="Simulation Process Deck"
            class="btn"
            value={bench.deckId}
            onChange={(e) =>
              handleDeckChange((e.currentTarget as HTMLSelectElement).value as SimProcessDeckId)
            }
          >
            {SIM_DECK_ORDER.map((id) => (
              <option key={id} value={id}>
                {SIM_PROCESS_DECKS[id].label}
              </option>
            ))}
          </select>

          <select
            aria-label="Simulation Bench Preset"
            class="btn"
            value={bench.benchPresetId}
            onChange={(e) => handlePresetChange((e.currentTarget as HTMLSelectElement).value)}
          >
            {SIM_BENCH_PRESETS.map((p) => (
              <option key={p.id} value={p.id}>
                {p.label}
              </option>
            ))}
          </select>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
          <button
            type="button"
            class="btn btn-primary"
            onClick={() => setResult(runSimulation(config, bench, drc))}
          >
            ▶ Run
          </button>
          <label style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', fontSize: '11px', cursor: 'pointer' }}>
            <input
              type="checkbox"
              checked={autoRun}
              onChange={(e) => setAutoRun((e.currentTarget as HTMLInputElement).checked)}
            />
            Auto
          </label>
          <button
            type="button"
            class="btn"
            onClick={() => downloadText('minimosbius.spice', exportToSpiceDeck(config, bench))}
          >
            Export .spice
          </button>
          <button
            type="button"
            class="btn"
            disabled={result.traces.length === 0}
            onClick={() => downloadText('minimosbius-sim.csv', exportResultToCsv(result), 'text/csv')}
          >
            Export .csv
          </button>
        </div>
      </div>

      {/* DRC Hard-Block or Soft Warning Banner */}
      {result.blockedByDrc && (
        <div
          style={{
            background: '#fef2f2',
            border: '1px solid #fca5a5',
            color: '#991b1b',
            borderRadius: '8px',
            padding: '12px',
            fontSize: '12px',
          }}
        >
          <strong>Simulation Hard-Blocked by DRC Error:</strong> {result.blockingReasons.join(' · ')}. Resolve the short/routing violation in the Inspector before running simulation.
        </div>
      )}
      {!result.blockedByDrc && result.warnings.length > 0 && (
        <div
          style={{
            background: '#fffbeb',
            border: '1px solid #fcd34d',
            color: '#92400e',
            borderRadius: '8px',
            padding: '8px 12px',
            fontSize: '11.5px',
          }}
        >
          <strong>Warning:</strong> {result.warnings.join(' · ')} (simulation still ran with Gmin stabilization).
        </div>
      )}

      {/* Main 2-column simulation layout */}
      <div style={{ display: 'grid', gridTemplateColumns: 'minmax(275px, 315px) 1fr', gap: '10px', alignItems: 'start' }}>
        {/* Left column: Signalgeneratoren & Breadboard */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
          {/* ua[0] IBIAS */}
          <div class="panel-card" style={{ marginBottom: 0, padding: '8px' }}>
            <div class="panel-title" style={{ marginBottom: '6px' }}>
              ua[0] · Pin {pcb('ua[0]')} (IBIAS Master)
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap', fontSize: '11px' }}>
              <select
                aria-label="ua[0] Bias Mode"
                value={bench.ua0.mode}
                onChange={(e) =>
                  setBench((prev) => ({
                    ...prev,
                    ua0: { ...prev.ua0, mode: (e.currentTarget as HTMLSelectElement).value as SimBenchConfig['ua0']['mode'] },
                  }))
                }
                style={{ fontSize: '10.5px', padding: '2px 4px', borderRadius: '4px', border: '1px solid var(--border-strong)' }}
              >
                <option value="ibias_current">I_BIAS Inject (µA)</option>
                <option value="rbias_to_vdd">R_bias → VAPWR</option>
                <option value="vbias_voltage">Direct V_BIAS (V)</option>
              </select>
              {bench.ua0.mode === 'ibias_current' && (
                <label style={{ display: 'inline-flex', alignItems: 'center', gap: '3px' }}>
                  <input
                    type="number"
                    step="1"
                    min="0.1"
                    max="250"
                    style={numInputStyle}
                    value={bench.ua0.iBiasUa}
                    onChange={(e) =>
                      setBench((prev) => ({
                        ...prev,
                        ua0: { ...prev.ua0, iBiasUa: Number((e.currentTarget as HTMLInputElement).value) },
                      }))
                    }
                  />
                  µA
                </label>
              )}
              {bench.ua0.mode === 'rbias_to_vdd' && (
                <label style={{ display: 'inline-flex', alignItems: 'center', gap: '3px' }}>
                  <input
                    type="number"
                    step="10"
                    min="10"
                    style={numInputStyle}
                    value={Math.round(bench.ua0.rBiasOhms / 1000)}
                    onChange={(e) =>
                      setBench((prev) => ({
                        ...prev,
                        ua0: { ...prev.ua0, rBiasOhms: Math.max(1, Number((e.currentTarget as HTMLInputElement).value)) * 1000 },
                      }))
                    }
                  />
                  kΩ
                </label>
              )}
              {bench.ua0.mode === 'vbias_voltage' && (
                <label style={{ display: 'inline-flex', alignItems: 'center', gap: '3px' }}>
                  <input
                    type="number"
                    step="0.05"
                    min="0"
                    max={deck.vdd}
                    style={numInputStyle}
                    value={bench.ua0.vBiasV}
                    onChange={(e) =>
                      setBench((prev) => ({
                        ...prev,
                        ua0: { ...prev.ua0, vBiasV: Number((e.currentTarget as HTMLInputElement).value) },
                      }))
                    }
                  />
                  V
                </label>
              )}
            </div>
          </div>

          {/* Signalgeneratoren ua[1..5] */}
          <div class="panel-card" style={{ marginBottom: 0, padding: '8px', display: 'flex', flexDirection: 'column', gap: '6px' }}>
            <div class="panel-title" style={{ marginBottom: '2px' }}>Signalgeneratoren (ua[1..5])</div>
            {IO_PINS.filter((p) => connectedPins.has(p)).map((p) => renderPadCard(p))}
            {IO_PINS.some((p) => !connectedPins.has(p)) && (
              <div>
                <button
                  type="button"
                  class="btn"
                  style={{ fontSize: '10px', padding: '2px 6px', minHeight: '20px' }}
                  onClick={() => setShowUnusedPads((v) => !v)}
                >
                  {showUnusedPads ? '▾ Hide Unconnected Pads' : '▸ Show Unconnected Pads'}
                </button>
                {showUnusedPads && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '5px', marginTop: '5px' }}>
                    {IO_PINS.filter((p) => !connectedPins.has(p)).map((p) => renderPadCard(p))}
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Off-Chip Breadboard Passives */}
          <div class="panel-card" style={{ marginBottom: 0, padding: '8px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '6px' }}>
              <span class="panel-title" style={{ marginBottom: 0 }}>Off-Chip Breadboard</span>
              <div style={{ display: 'flex', gap: '3px' }}>
                <button type="button" class="btn" style={{ fontSize: '9.5px', padding: '1px 5px', minHeight: '20px' }} onClick={() => addLink('resistor')}>+R</button>
                <button type="button" class="btn" style={{ fontSize: '9.5px', padding: '1px 5px', minHeight: '20px' }} onClick={() => addLink('capacitor')}>+C</button>
                <button type="button" class="btn" style={{ fontSize: '9.5px', padding: '1px 5px', minHeight: '20px' }} onClick={() => addLink('wire')}>+W</button>
              </div>
            </div>
            {bench.links.length === 0 ? (
              <div style={{ fontSize: '10.5px', color: 'var(--text-muted)' }}>No external passives.</div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                {bench.links.map((l, idx) => (
                  <div key={l.id + idx} style={{ display: 'flex', alignItems: 'center', gap: '3px', fontSize: '10px', flexWrap: 'wrap' }}>
                    <strong style={{ minWidth: '28px', fontFamily: 'var(--font-mono)' }}>{l.id}</strong>
                    <select
                      value={l.nodeA}
                      onChange={(e) => updateLink(idx, { nodeA: (e.currentTarget as HTMLSelectElement).value as OffchipNode })}
                      style={{ fontSize: '9.5px', padding: '1px 2px' }}
                    >
                      {ALL_OFFCHIP_NODES.map((n) => <option key={n} value={n}>{n}</option>)}
                    </select>
                    <span>–</span>
                    <select
                      value={l.nodeB}
                      onChange={(e) => updateLink(idx, { nodeB: (e.currentTarget as HTMLSelectElement).value as OffchipNode })}
                      style={{ fontSize: '9.5px', padding: '1px 2px' }}
                    >
                      {ALL_OFFCHIP_NODES.map((n) => <option key={n} value={n}>{n}</option>)}
                    </select>
                    {l.kind === 'resistor' && (
                      <>
                        <input
                          type="number"
                          style={{ ...numInputStyle, width: '44px', fontSize: '9.5px' }}
                          value={Math.round(l.value / 1000)}
                          onChange={(e) => updateLink(idx, { value: Math.max(0.1, Number((e.currentTarget as HTMLInputElement).value)) * 1000 })}
                        />
                        <span>kΩ</span>
                      </>
                    )}
                    {l.kind === 'capacitor' && (
                      <>
                        <input
                          type="number"
                          style={{ ...numInputStyle, width: '42px', fontSize: '9.5px' }}
                          value={Math.round(l.value * 1e9 * 10) / 10}
                          onChange={(e) => updateLink(idx, { value: Math.max(0.001, Number((e.currentTarget as HTMLInputElement).value)) * 1e-9 })}
                        />
                        <span>nF</span>
                      </>
                    )}
                    <button
                      type="button"
                      class="btn"
                      aria-label={`Remove ${l.id}`}
                      style={{ fontSize: '9px', padding: '0 4px', minHeight: '18px', color: '#991b1b' }}
                      onClick={() => removeLink(idx)}
                    >
                      ×
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Sweep / Timebase settings */}
          <div class="panel-card" style={{ marginBottom: 0, padding: '8px' }}>
            <div class="panel-title" style={{ marginBottom: '6px' }}>
              {bench.mode === 'dc' ? 'Kennkurven Sweep' : 'Oscilloscope Timebase'}
            </div>
            {bench.mode === 'dc' ? (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '5px', fontSize: '10.5px' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '5px', flexWrap: 'wrap' }}>
                  <span>X:</span>
                  <select
                    value={bench.dc.kind}
                    onChange={(e) => setBench((p) => ({ ...p, dc: { ...p.dc, kind: (e.currentTarget as HTMLSelectElement).value as SimBenchConfig['dc']['kind'] } }))}
                    style={{ fontSize: '10px', padding: '1px 3px' }}
                  >
                    <option value="pad_v">V(pad)</option>
                    <option value="pad_i">I(pad)</option>
                    <option value="ibias">I_BIAS</option>
                    <option value="diff_v">V_id (diff)</option>
                  </select>
                  {bench.dc.kind !== 'ibias' && (
                    <select
                      value={bench.dc.pin}
                      onChange={(e) => setBench((p) => ({ ...p, dc: { ...p.dc, pin: (e.currentTarget as HTMLSelectElement).value as Exclude<AnalogUaPin, 'ua[0]'> } }))}
                      style={{ fontSize: '10px', padding: '1px 3px' }}
                    >
                      {IO_PINS.map((p) => <option key={p} value={p}>{p}</option>)}
                    </select>
                  )}
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '4px', flexWrap: 'wrap' }}>
                  <input type="number" step="0.1" style={{ ...numInputStyle, width: '48px' }} value={bench.dc.start} onChange={(e) => setBench((p) => ({ ...p, dc: { ...p.dc, start: Number((e.currentTarget as HTMLInputElement).value) } }))} />
                  <span>→</span>
                  <input type="number" step="0.1" style={{ ...numInputStyle, width: '48px' }} value={bench.dc.stop} onChange={(e) => setBench((p) => ({ ...p, dc: { ...p.dc, stop: Number((e.currentTarget as HTMLInputElement).value) } }))} />
                  <span>Pts</span>
                  <input type="number" step="10" min="21" max="251" style={{ ...numInputStyle, width: '44px' }} value={bench.dc.points} onChange={(e) => setBench((p) => ({ ...p, dc: { ...p.dc, points: Number((e.currentTarget as HTMLInputElement).value) } }))} />
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '5px', flexWrap: 'wrap' }}>
                  <span>Y:</span>
                  <select
                    value={bench.dc.yUnit}
                    onChange={(e) => setBench((p) => ({ ...p, dc: { ...p.dc, yUnit: (e.currentTarget as HTMLSelectElement).value as 'V' | 'uA' } }))}
                    style={{ fontSize: '10px', padding: '1px 3px' }}
                  >
                    <option value="V">V(pad)</option>
                    <option value="uA">I(pad) µA</option>
                  </select>
                  <select
                    value={bench.dc.yPin}
                    onChange={(e) => setBench((p) => ({ ...p, dc: { ...p.dc, yPin: (e.currentTarget as HTMLSelectElement).value as Exclude<AnalogUaPin, 'ua[0]'> } }))}
                    style={{ fontSize: '10px', padding: '1px 3px' }}
                  >
                    {IO_PINS.map((p) => <option key={p} value={p}>{p}</option>)}
                  </select>
                </div>
                <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                  <label style={{ display: 'inline-flex', alignItems: 'center', gap: '3px' }}>
                    <input type="checkbox" checked={bench.dc.stepEnabled} onChange={(e) => setBench((p) => ({ ...p, dc: { ...p.dc, stepEnabled: (e.currentTarget as HTMLInputElement).checked } }))} />
                    Family
                  </label>
                  <label style={{ display: 'inline-flex', alignItems: 'center', gap: '3px' }}>
                    <input type="checkbox" checked={bench.dc.showGain} onChange={(e) => setBench((p) => ({ ...p, dc: { ...p.dc, showGain: (e.currentTarget as HTMLInputElement).checked } }))} />
                    Gain
                  </label>
                  <label style={{ display: 'inline-flex', alignItems: 'center', gap: '3px' }}>
                    <input type="checkbox" checked={bench.dc.showIdd} onChange={(e) => setBench((p) => ({ ...p, dc: { ...p.dc, showIdd: (e.currentTarget as HTMLInputElement).checked } }))} />
                    I_DD
                  </label>
                  <label style={{ display: 'inline-flex', alignItems: 'center', gap: '3px' }}>
                    <input type="checkbox" checked={bench.dc.bidirectional} onChange={(e) => setBench((p) => ({ ...p, dc: { ...p.dc, bidirectional: (e.currentTarget as HTMLInputElement).checked } }))} />
                    Hyst ⇄
                  </label>
                </div>
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '5px', fontSize: '10.5px' }}>
                <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                  <label>
                    T_stop <input type="number" step="0.5" min="0.01" style={{ ...numInputStyle, width: '54px' }} value={bench.tran.tStopMs} onChange={(e) => setBench((p) => ({ ...p, tran: { ...p.tran, tStopMs: Number((e.currentTarget as HTMLInputElement).value) } }))} /> ms
                  </label>
                  <label>
                    dt_max <input type="number" step="1" min="0.01" style={{ ...numInputStyle, width: '50px' }} value={bench.tran.maxStepUs} onChange={(e) => setBench((p) => ({ ...p, tran: { ...p.tran, maxStepUs: Number((e.currentTarget as HTMLInputElement).value) } }))} /> µs
                  </label>
                </div>
                <label style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                  <input type="checkbox" checked={bench.tran.showIdd} onChange={(e) => setBench((p) => ({ ...p, tran: { ...p.tran, showIdd: (e.currentTarget as HTMLInputElement).checked } }))} />
                  Overlay I_DD (VAPWR)
                </label>
              </div>
            )}
          </div>
        </div>

        {/* Main plot & KPI bar */}
        <div class="panel-card" style={{ marginBottom: 0, padding: '10px', display: 'flex', flexDirection: 'column', gap: '10px' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '6px' }}>
            <strong style={{ fontSize: '12px' }}>
              {bench.mode === 'dc' ? 'Kennkurven Analyzer (EKV v2.6 DC)' : 'Transient Oscilloscope (EKV v2.6)'} — {deck.label}
            </strong>
            <span style={{ fontSize: '10.5px', color: 'var(--text-muted)', fontFamily: 'var(--font-mono)' }}>
              Click plot to place C1/C2 delta cursors
            </span>
          </div>

          <SimPlotSvg result={result} />

          {/* Automated KPI Strip */}
          <div
            data-testid="sim-kpi-bar"
            style={{
              display: 'flex',
              flexWrap: 'wrap',
              gap: '12px',
              padding: '7px 10px',
              borderRadius: '6px',
              background: 'var(--bg-subtle)',
              border: '1px solid var(--border-subtle)',
              fontFamily: 'var(--font-mono)',
              fontSize: '11px',
            }}
          >
            {result.mode === 'dc' ? (
              <>
                {result.kpis.vmV !== undefined && <span>V_M: <strong>{result.kpis.vmV.toFixed(2)} V</strong></span>}
                {result.kpis.peakGain !== undefined && <span>Peak |Gain|: <strong>{Math.abs(result.kpis.peakGain).toFixed(1)}</strong></span>}
                {result.kpis.iddMaxUa !== undefined && <span>I_DD(max): <strong>{result.kpis.iddMaxUa.toFixed(1)} µA</strong></span>}
              </>
            ) : (
              <>
                {result.kpis.freqHz !== undefined && (
                  <span>
                    Freq:{' '}
                    <strong>
                      {result.kpis.freqHz >= 1000
                        ? `${(result.kpis.freqHz / 1000).toFixed(2)} kHz`
                        : `${result.kpis.freqHz.toFixed(1)} Hz`}
                    </strong>
                  </span>
                )}
                {result.kpis.vppV !== undefined && <span>V_pp: <strong>{result.kpis.vppV.toFixed(2)} V</strong></span>}
                {result.kpis.dutyPct !== undefined && <span>Duty: <strong>{result.kpis.dutyPct.toFixed(1)}%</strong></span>}
                {result.kpis.dcMeanV !== undefined && <span>Mean: <strong>{result.kpis.dcMeanV.toFixed(2)} V</strong></span>}
              </>
            )}
            <span>Points: <strong>{result.kpis.points}</strong></span>
            <span>Solve: <strong>{result.kpis.solveMs.toFixed(1)} ms</strong></span>
            <span style={{ color: result.kpis.converged ? '#166534' : '#b45309' }}>
              {result.kpis.converged ? '● Converged' : '▲ Partial'}
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}
