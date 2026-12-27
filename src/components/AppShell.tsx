import { useEffect, useRef, useState } from 'preact/hooks';
import { evaluateOrder, getActiveStageBlocks, solveMinimalTensionOrder } from '../core/auto-order';
import { encodeConfigToHex } from '../core/bitstream';
import { studioStore, type PresetName } from '../core/store';
import type { ViewMode } from '../core/types';
import { BITSTREAM_EXAMPLES, BITSTREAM_EXAMPLE_GROUPS } from '../hardware/bitstream-examples';
import {
  createBlankConfig,
  createCmosInverterPreset,
  createMini555Preset,
  createMini555WarningDemoPreset,
  createTwoTransistorPreset,
  TWO_TRANSISTOR_PRESETS,
} from '../hardware/presets';
import { InventorySidebar } from './InventorySidebar';
import { PrintSheet } from './PrintSheet';
import { RightInspector } from './RightInspector';
import { CrossbarView } from './views/CrossbarView';
import { SimulationView } from './views/SimulationView';
import { SwimlanesView } from './views/SwimlanesView';

const HEX_HASH_RE = /^#?(?:0x)?([0-9a-fA-F]{48})(?:[&?]view=([a-zA-Z_-]+))?$/;

function parseViewParam(raw: string | undefined): ViewMode | null {
  if (!raw) return null;
  const v = raw.toLowerCase();
  if (v === 'simulation' || v === 'simulator' || v === 'sim') return 'simulation';
  if (v === 'crossbar') return 'crossbar';
  if (v === 'swimlanes' || v === 'editor') return 'swimlanes';
  return null;
}

let templateHexIndex: Map<string, string> | null = null;

function matchTemplateByHex(hex: string): string {
  if (!templateHexIndex) {
    templateHexIndex = new Map<string, string>();
    const register = (value: string, templateHex: string) => {
      const normalized = templateHex.toLowerCase();
      if (!templateHexIndex!.has(normalized)) {
        templateHexIndex!.set(normalized, value);
      }
    };
    register('mini555', encodeConfigToHex(createMini555Preset()));
    register('mini555_warning', encodeConfigToHex(createMini555WarningDemoPreset()));
    register('cmos_inverter', encodeConfigToHex(createCmosInverterPreset()));
    register('blank', encodeConfigToHex(createBlankConfig()));
    for (const ex of BITSTREAM_EXAMPLES) {
      register(`hex:${ex.id}`, ex.hex);
    }
    for (const p of TWO_TRANSISTOR_PRESETS) {
      register(p.id, encodeConfigToHex(createTwoTransistorPreset(p.id)));
    }
  }
  return templateHexIndex.get(hex.toLowerCase()) ?? '';
}

export function AppShell() {
  const [state, setState] = useState(() => studioStore.getState());
  const [selectedTemplate, setSelectedTemplate] = useState<string>('mini555');
  const [importOpen, setImportOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [printOpen, setPrintOpen] = useState(false);
  const [isPrinting, setIsPrinting] = useState(false);
  const [showLeft, setShowLeft] = useState(true);
  const [showRight, setShowRight] = useState(true);
  const [importText, setImportText] = useState('');
  const [importErrors, setImportErrors] = useState<string[]>([]);
  const [toast, setToast] = useState<string | null>(null);
  const hashReadyRef = useRef(false);

  const announce = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast((cur) => (cur === msg ? null : cur)), 2200);
  };

  useEffect(() => {
    return studioStore.subscribe(() => {
      setState(studioStore.getState());
    });
  }, []);

  // Load shared design and active pane from URL hash on initial load and on manual hash changes
  useEffect(() => {
    const loadFromHash = (showToast: boolean) => {
      const m = HEX_HASH_RE.exec(window.location.hash);
      if (!m) return false;
      const hashHex = m[1]!.toLowerCase();
      const hashView = parseViewParam(m[2]) ?? 'swimlanes';
      const currentState = studioStore.getState();
      const currentHex = (currentState.bitstream.hex_48 ?? encodeConfigToHex(currentState.config)).toLowerCase();

      let changed = false;
      if (hashHex === currentHex) {
        setSelectedTemplate(matchTemplateByHex(hashHex));
      } else {
        const res = studioStore.importHex(hashHex);
        if (res.ok) {
          setSelectedTemplate(matchTemplateByHex(hashHex));
          changed = true;
        }
      }

      if (studioStore.getState().config.studio_ui.active_view !== hashView) {
        studioStore.setView(hashView);
        changed = true;
      }

      if (changed && showToast) {
        announce('Loaded shared design from URL');
      }
      return changed;
    };
    loadFromHash(true);
    hashReadyRef.current = true;
    const onHashChange = () => loadFromHash(true);
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, []);

  // Keep URL hash synchronized with the current 48-char bitstream and active pane without polluting history
  // Swimlanes is the default view and omits the &view= parameter.
  useEffect(() => {
    if (!hashReadyRef.current) return;
    const currentState = studioStore.getState();
    const hex = (currentState.bitstream.hex_48 ?? encodeConfigToHex(currentState.config)).toLowerCase();
    const view = currentState.config.studio_ui.active_view;
    const targetHash = view === 'swimlanes' ? `#${hex}` : `#${hex}&view=${view}`;
    if (window.location.hash.toLowerCase() !== targetHash) {
      window.history.replaceState(null, '', targetHash);
    }
  }, [state.bitstream.hex_48, state.config.studio_ui.active_view, state.config]);

  useEffect(() => {
    const onBeforePrint = () => setIsPrinting(true);
    const onAfterPrint = () => setIsPrinting(false);
    window.addEventListener('beforeprint', onBeforePrint);
    window.addEventListener('afterprint', onAfterPrint);
    return () => {
      window.removeEventListener('beforeprint', onBeforePrint);
      window.removeEventListener('afterprint', onAfterPrint);
    };
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (importOpen) setImportOpen(false);
        if (settingsOpen) setSettingsOpen(false);
        if (printOpen) setPrintOpen(false);
        return;
      }
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) {
          studioStore.redo();
          announce('Redid last change');
        } else {
          studioStore.undo();
          announce('Undid last change');
        }
      } else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        studioStore.redo();
        announce('Redid last change');
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [importOpen, settingsOpen, printOpen]);

  const { config, drc, netlist, canUndo, canRedo } = state;
  const activeView = config.studio_ui.active_view;

  // Live tension & crossings metric for Swimlanes toolbar
  const blocks = getActiveStageBlocks(config, netlist);
  const orderedIds = [
    ...config.studio_ui.stage_order.filter((id) => blocks.some((b) => b.id === id)),
    ...blocks.map((b) => b.id).filter((id) => !config.studio_ui.stage_order.includes(id)),
  ];
  const currentMetrics = evaluateOrder(blocks, orderedIds);

  const statusClass = drc.hasHardBlock ? 'status-err' : drc.warningCount > 0 ? 'status-warn' : 'status-ok';

  const handleImportSubmit = () => {
    const trimmed = importText.trim();
    if (/^(0x)?[0-9a-fA-F]{48}$/.test(trimmed)) {
      const res = studioStore.importHex(trimmed);
      if (!res.ok) {
        setImportErrors([res.error ?? 'Invalid hex bitstream']);
        return;
      }
      const hex = studioStore.getState().bitstream.hex_48 ?? encodeConfigToHex(studioStore.getState().config);
      setSelectedTemplate(matchTemplateByHex(hex));
      setImportErrors([]);
      setImportOpen(false);
      setImportText('');
      announce('Imported 192-bit hex bitstream');
      return;
    }

    const res = studioStore.importYaml(importText);
    if (!res.ok) {
      setImportErrors(res.errors);
      return;
    }
    const hex = studioStore.getState().bitstream.hex_48 ?? encodeConfigToHex(studioStore.getState().config);
    setSelectedTemplate(matchTemplateByHex(hex));
    setImportErrors([]);
    setImportOpen(false);
    setImportText('');
    announce('Imported YAML 1.2.2 configuration');
  };

  return (
    <>
    <div class="studio-shell">
      <a href="#main-content" class="skip-link">
        Skip to schematic workspace
      </a>

      <header class="studio-header">
        <div class="brand-group">
          <div>
            <h1 class="brand-title">Mini-MOSbius Studio</h1>
            <div class="brand-subtitle">
              Target: {config.hardware_interface.top_module} · 192-bit · YAML 1.2.2
            </div>
          </div>
          <select
            aria-label="PDK Target"
            value={config.hardware_interface.pdk_target}
            onChange={(e) => {
              const pdk = (e.currentTarget as HTMLSelectElement).value as 'sky130' | 'gf180mcu';
              studioStore.setPdkTarget(pdk);
              announce(`Switched PDK target to ${pdk.toUpperCase()}`);
            }}
            class="btn"
          >
            <option value="sky130">SKY130 (3.3V VAPWR)</option>
            <option value="gf180mcu">GF180mcu (5.0V VAPWR)</option>
          </select>
        </div>

        <div class="toolbar-section">
          <button
            type="button"
            class="btn"
            aria-pressed={showLeft}
            aria-label="Toggle Silicon Inventory sidebar"
            onClick={() => setShowLeft((v) => !v)}
          >
            {showLeft ? '◧ Inventory' : '◻ Inventory'}
          </button>
          <button
            type="button"
            class="btn"
            aria-pressed={showRight}
            aria-label="Toggle Inspector sidebar"
            onClick={() => setShowRight((v) => !v)}
          >
            {showRight ? '◨ Inspector' : '◻ Inspector'}
          </button>
          <span
            class={`status-pill ${statusClass}`}
            data-testid="global-status-pill"
            role="status"
            aria-live="polite"
          >
            ● Auto-Sync 192-bit · {drc.statusText}
          </span>
        </div>
      </header>

      <nav class="toolbar-row" aria-label="Workspace toolbar">
        <div class="toolbar-section">
          <div class="tab-group" role="tablist" aria-label="Workspace Views">
            <button
              type="button"
              role="tab"
              aria-selected={activeView === 'swimlanes'}
              class={`tab-btn ${activeView === 'swimlanes' ? 'active' : ''}`}
              onClick={() => studioStore.setView('swimlanes')}
            >
              Swimlanes
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeView === 'crossbar'}
              class={`tab-btn ${activeView === 'crossbar' ? 'active' : ''}`}
              onClick={() => studioStore.setView('crossbar')}
            >
              Crossbar
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeView === 'simulation'}
              class={`tab-btn ${activeView === 'simulation' ? 'active' : ''}`}
              onClick={() => studioStore.setView('simulation')}
            >
              Simulation
            </button>
          </div>

          {activeView === 'swimlanes' && (
            <>
              <button
                type="button"
                class="btn btn-primary"
                disabled={config.studio_ui.order_locked || blocks.length <= 1}
                onClick={() => {
                  const res = solveMinimalTensionOrder(blocks);
                  studioStore.applyStageOrder(res.order);
                  announce(`Auto-ordered ${blocks.length} stages (tension ${res.tension.toFixed(1)})`);
                }}
              >
                ⚡ Auto-Order: Minimal Tension
              </button>
              <button
                type="button"
                aria-pressed={config.studio_ui.order_locked}
                class={`btn ${config.studio_ui.order_locked ? 'btn-amber' : ''}`}
                onClick={() => studioStore.toggleOrderLock()}
              >
                {config.studio_ui.order_locked ? '🔒 Order Locked' : 'Lock Order'}
              </button>
              <span class="metrics-badge" aria-label="Current wire tension and crossings">
                Tension: {currentMetrics.tension.toFixed(1)} · {currentMetrics.crossings} Crossings
              </span>
            </>
          )}
        </div>

        <div class="toolbar-section">
          <button
            type="button"
            class="btn"
            disabled={!canUndo}
            title="Undo (Ctrl+Z)"
            onClick={() => {
              studioStore.undo();
              announce('Undid last change');
            }}
          >
            Undo
          </button>
          <button
            type="button"
            class="btn"
            disabled={!canRedo}
            title="Redo (Ctrl+Shift+Z)"
            onClick={() => {
              studioStore.redo();
              announce('Redid last change');
            }}
          >
            Redo
          </button>

          <select
            aria-label="Load Template"
            class="btn"
            value={selectedTemplate}
            onChange={(e) => {
              const v = (e.currentTarget as HTMLSelectElement).value;
              if (v.startsWith('hex:')) {
                const exId = v.slice('hex:'.length);
                const ex = BITSTREAM_EXAMPLES.find((b) => b.id === exId);
                if (ex) {
                  const res = studioStore.loadHexPreset(ex.hex);
                  if (res.ok) {
                    setSelectedTemplate(v);
                    announce(`Loaded lab: ${ex.label}`);
                  } else {
                    announce(`Failed to load lab: ${res.error ?? 'invalid bitstream'}`);
                  }
                }
              } else if (v) {
                studioStore.loadPreset(v as PresetName);
                setSelectedTemplate(v);
                announce(`Loaded template: ${v}`);
              }
            }}
          >
            <option value="" disabled>Templates ▾</option>
            <option value="blank">Blank Matrix</option>
            <optgroup label="Core & Utility">
              <option value="mini555">Mini-555 Oscillator (DRC OK)</option>
              <option value="mini555_warning">Mini-555 (DRC Warning Demo)</option>
              <option value="cmos_inverter">CMOS Inverter 1×/1× (Fig. 1)</option>
            </optgroup>
            {BITSTREAM_EXAMPLE_GROUPS.map((group) => (
              <optgroup key={group} label={group}>
                {BITSTREAM_EXAMPLES.filter((ex) => ex.group === group).map((ex) => (
                  <option key={ex.id} value={`hex:${ex.id}`} title={ex.summary}>
                    {ex.label}
                  </option>
                ))}
              </optgroup>
            ))}
            <optgroup label="Two-Transistor Circuits (Top 15)">
              {TWO_TRANSISTOR_PRESETS.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.label}
                </option>
              ))}
            </optgroup>
          </select>

          <button type="button" class="btn" onClick={() => setImportOpen(true)}>
            Import YAML / Hex
          </button>
          <button
            type="button"
            class="btn"
            onClick={() => {
              if (window.confirm('Clear all 170 matrix switches and reset sizing to defaults?')) {
                studioStore.clearMatrix();
                setSelectedTemplate('blank');
                announce('Cleared matrix');
              }
            }}
          >
            Clear Matrix
          </button>
          <button type="button" class="btn" onClick={() => setPrintOpen(true)}>
            Print / PDF
          </button>
          <button type="button" class="btn" onClick={() => setSettingsOpen(true)}>
            Settings
          </button>
        </div>
      </nav>

      <div class="workspace-body">
        {showLeft && <InventorySidebar state={state} />}

        <main id="main-content" class="workspace-main" tabIndex={-1} aria-label={`${activeView} workspace`}>
          {activeView === 'swimlanes' && <SwimlanesView state={state} />}
          {activeView === 'crossbar' && <CrossbarView state={state} />}
          {activeView === 'simulation' && <SimulationView state={state} />}
        </main>

        {showRight && <RightInspector state={state} />}
      </div>

      {importOpen && (
        <div class="modal-backdrop" onClick={() => setImportOpen(false)}>
          <div
            class="modal-card"
            onClick={(e) => e.stopPropagation()}
            role="dialog"
            aria-modal="true"
            aria-label="Import YAML or Hex"
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '10px' }}>
              <strong style={{ fontSize: '14px' }}>Import YAML 1.2.2 or 48-Char Hex Bitstream</strong>
              <button type="button" class="btn" aria-label="Close import dialog" onClick={() => setImportOpen(false)}>
                ✕
              </button>
            </div>
            <label htmlFor="import-textarea" style={{ display: 'block', fontSize: '12px', marginBottom: '6px', color: 'var(--text-secondary)' }}>
              Paste a 48-char hex string (from mosbius.html) or a YAML 1.2.2 configuration:
            </label>
            <textarea
              id="import-textarea"
              rows={10}
              value={importText}
              onInput={(e) => setImportText((e.currentTarget as HTMLTextAreaElement).value)}
              placeholder="Paste a 48-char hex string (from mosbius.html) or a YAML 1.2.2 configuration..."
              style={{ width: '100%', fontFamily: 'var(--font-mono)', fontSize: '11px', padding: '8px' }}
            />
            {importErrors.length > 0 && (
              <div
                role="alert"
                style={{ color: '#7f1d1d', background: '#fef2f2', border: '1px solid #fca5a5', padding: '8px', borderRadius: '6px', marginTop: '8px', fontSize: '11px' }}
              >
                {importErrors.map((err, i) => (
                  <div key={i}>• {err}</div>
                ))}
              </div>
            )}
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px', marginTop: '10px' }}>
              <button type="button" class="btn" onClick={() => setImportOpen(false)}>
                Cancel
              </button>
              <button type="button" class="btn btn-primary" onClick={handleImportSubmit}>
                Validate & Import
              </button>
            </div>
          </div>
        </div>
      )}

      {settingsOpen && (
        <div class="modal-backdrop" onClick={() => setSettingsOpen(false)}>
          <div
            class="modal-card"
            onClick={(e) => e.stopPropagation()}
            role="dialog"
            aria-modal="true"
            aria-label="Studio Settings"
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '10px' }}>
              <strong style={{ fontSize: '14px' }}>Studio Settings</strong>
              <button type="button" class="btn" aria-label="Close settings dialog" onClick={() => setSettingsOpen(false)}>
                ✕
              </button>
            </div>
            <label style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '10px', cursor: 'pointer' }}>
              <input
                type="checkbox"
                checked={config.studio_ui.strict_drc}
                onChange={(e) => studioStore.setStrictDrc((e.currentTarget as HTMLInputElement).checked)}
              />
              <span>
                <strong>Strict DRC Mode:</strong> Treat floating gates (including 5T-OTA active load) as hard-blocking errors.
              </span>
            </label>
            <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
              <button type="button" class="btn btn-primary" onClick={() => setSettingsOpen(false)}>
                Done
              </button>
            </div>
          </div>
        </div>
      )}

      {printOpen && (
        <div class="modal-backdrop" onClick={() => setPrintOpen(false)}>
          <div
            class="print-preview-modal"
            onClick={(e) => e.stopPropagation()}
            role="dialog"
            aria-modal="true"
            aria-label="One-Page Print Preview"
          >
            <div class="print-preview-toolbar">
              <div>
                <strong style={{ fontSize: '14px' }}>One-Page Print Mode (Landscape PDF)</strong>
                <div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>
                  Tip: Choose “Save as PDF” and Landscape orientation with background graphics enabled.
                </div>
              </div>
              <div style={{ display: 'flex', gap: '8px' }}>
                <button
                  type="button"
                  class="btn btn-primary"
                  onClick={() => window.print()}
                >
                  Save as PDF / Print
                </button>
                <button
                  type="button"
                  class="btn"
                  aria-label="Close print preview"
                  onClick={() => setPrintOpen(false)}
                >
                  Close
                </button>
              </div>
            </div>
            <div class="print-preview-body">
              <PrintSheet state={state} />
            </div>
          </div>
        </div>
      )}

      {toast && (
        <div class="toast-banner" role="status" aria-live="polite">
          {toast}
        </div>
      )}
    </div>
    {(printOpen || isPrinting) && (
      <div class="print-only-root" aria-hidden="true">
        <PrintSheet state={state} />
      </div>
    )}
    </>
  );
}
