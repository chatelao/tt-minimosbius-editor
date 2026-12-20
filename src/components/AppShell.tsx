import { useEffect, useState } from 'preact/hooks';
import { evaluateOrder, getActiveStageBlocks, solveMinimalTensionOrder } from '../core/auto-order';
import { studioStore, type PresetName } from '../core/store';
import { InventorySidebar } from './InventorySidebar';
import { RightInspector } from './RightInspector';
import { BusPopover, type PopoverTarget } from './views/BusPopover';
import { CanvasView } from './views/CanvasView';
import { CrossbarView } from './views/CrossbarView';
import { SwimlanesView } from './views/SwimlanesView';

export function AppShell() {
  const [state, setState] = useState(() => studioStore.getState());
  const [popover, setPopover] = useState<PopoverTarget | null>(null);
  const [importOpen, setImportOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [importText, setImportText] = useState('');
  const [importErrors, setImportErrors] = useState<string[]>([]);

  useEffect(() => {
    return studioStore.subscribe(() => {
      setState(studioStore.getState());
    });
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) studioStore.redo();
        else studioStore.undo();
      } else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        studioStore.redo();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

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
      setImportErrors([]);
      setImportOpen(false);
      setImportText('');
      return;
    }

    const res = studioStore.importYaml(importText);
    if (!res.ok) {
      setImportErrors(res.errors);
      return;
    }
    setImportErrors([]);
    setImportOpen(false);
    setImportText('');
  };

  return (
    <div class="studio-shell">
      <header class="studio-header">
        <div class="brand-group">
          <div>
            <div class="brand-title">Mini-MOSbius Studio</div>
            <div class="brand-subtitle">
              Target: {config.hardware_interface.top_module} · 192-bit · YAML 1.2.2
            </div>
          </div>
          <select
            aria-label="PDK Target"
            value={config.hardware_interface.pdk_target}
            onChange={(e) =>
              studioStore.setPdkTarget((e.currentTarget as HTMLSelectElement).value as 'sky130' | 'gf180mcu')
            }
            class="btn"
          >
            <option value="sky130">SKY130 (3.3V VAPWR)</option>
            <option value="gf180mcu">GF180mcu (5.0V VAPWR)</option>
          </select>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          <span class={`status-pill ${statusClass}`} data-testid="global-status-pill">
            ● Auto-Sync 192-bit · {drc.statusText}
          </span>
        </div>
      </header>

      <div class="toolbar-row">
        <div class="tab-group" role="tablist" aria-label="Workspace Views">
          <button
            type="button"
            role="tab"
            aria-selected={activeView === 'canvas'}
            class={`tab-btn ${activeView === 'canvas' ? 'active' : ''}`}
            onClick={() => studioStore.setView('canvas')}
          >
            Canvas
          </button>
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
              }}
            >
              ⚡ Auto-Order: Minimal Tension
            </button>
            <button
              type="button"
              class={`btn ${config.studio_ui.order_locked ? 'btn-amber' : ''}`}
              onClick={() => studioStore.toggleOrderLock()}
            >
              {config.studio_ui.order_locked ? '🔒 Order Locked' : 'Lock Order'}
            </button>
            <span style={{ fontSize: '11px', fontFamily: 'var(--font-mono)', color: 'var(--text-secondary)' }}>
              Tension: {currentMetrics.tension.toFixed(1)} · {currentMetrics.crossings} Crossings
            </span>
          </>
        )}

        <div style={{ marginLeft: 'auto', display: 'flex', gap: '6px', alignItems: 'center', flexWrap: 'wrap' }}>
          <button type="button" class="btn" disabled={!canUndo} onClick={() => studioStore.undo()}>
            Undo
          </button>
          <button type="button" class="btn" disabled={!canRedo} onClick={() => studioStore.redo()}>
            Redo
          </button>

          <select
            aria-label="Load Template"
            class="btn"
            value=""
            onChange={(e) => {
              const v = (e.currentTarget as HTMLSelectElement).value as PresetName;
              if (v) studioStore.loadPreset(v);
              (e.currentTarget as HTMLSelectElement).value = '';
            }}
          >
            <option value="">Templates ▾</option>
            <option value="mini555">Mini-555 Relaxation Oscillator (DRC OK)</option>
            <option value="mini555_warning">Mini-555 (Floating Load DRC Demo)</option>
            <option value="cmos_inverter">CMOS Inverter 1×/1× (Fig. 1)</option>
            <option value="blank">Blank Matrix</option>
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
              }
            }}
          >
            Clear Matrix
          </button>
          <button type="button" class="btn" onClick={() => setSettingsOpen(true)}>
            Settings
          </button>
        </div>
      </div>

      <div class="workspace-body">
        <InventorySidebar state={state} />

        <main class="workspace-main">
          {activeView === 'canvas' && <CanvasView state={state} onOpenPopover={setPopover} />}
          {activeView === 'swimlanes' && <SwimlanesView state={state} onOpenPopover={setPopover} />}
          {activeView === 'crossbar' && <CrossbarView state={state} />}
        </main>

        <RightInspector state={state} />
      </div>

      {popover && <BusPopover target={popover} state={state} onClose={() => setPopover(null)} />}

      {importOpen && (
        <div class="modal-backdrop" onClick={() => setImportOpen(false)}>
          <div class="modal-card" onClick={(e) => e.stopPropagation()} role="dialog" aria-label="Import YAML or Hex">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '10px' }}>
              <strong style={{ fontSize: '14px' }}>Import YAML 1.2.2 or 48-Char Hex Bitstream</strong>
              <button type="button" class="btn" onClick={() => setImportOpen(false)}>
                ✕
              </button>
            </div>
            <textarea
              rows={10}
              value={importText}
              onInput={(e) => setImportText((e.currentTarget as HTMLTextAreaElement).value)}
              placeholder="Paste a 48-char hex string (from mosbius.html) or a YAML 1.2.2 configuration..."
              style={{ width: '100%', fontFamily: 'var(--font-mono)', fontSize: '11px', padding: '8px' }}
            />
            {importErrors.length > 0 && (
              <div style={{ color: '#991b1b', background: '#fef2f2', padding: '8px', borderRadius: '6px', marginTop: '8px', fontSize: '11px' }}>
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
          <div class="modal-card" onClick={(e) => e.stopPropagation()} role="dialog" aria-label="Studio Settings">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '10px' }}>
              <strong style={{ fontSize: '14px' }}>Studio Settings</strong>
              <button type="button" class="btn" onClick={() => setSettingsOpen(false)}>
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
    </div>
  );
}
