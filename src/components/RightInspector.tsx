import { useState } from 'preact/hooks';
import type { DrcIssue } from '../core/types';
import { studioStore, type StudioDerivedState } from '../core/store';
import { webSerialTransport, type FlashProgress } from '../core/flash-transport';
import { BRIDGE_IDS } from '../hardware/hardware-map';
import { getBusLineHex } from './symbols/busColors';

interface RightInspectorProps {
  state: StudioDerivedState;
}

export function RightInspector({ state }: RightInspectorProps) {
  const [tab, setTab] = useState<'crossbar' | 'drc' | 'yaml'>('drc');
  const [previewIssueId, setPreviewIssueId] = useState<string | null>(null);
  const [copyMsg, setCopyMsg] = useState<string | null>(null);
  const [flashMsg, setFlashMsg] = useState<string | null>(null);
  const [flashProgress, setFlashProgress] = useState<FlashProgress | null>(null);
  const [boardConnected, setBoardConnected] = useState(() => webSerialTransport.isConnected());
  const [isFlashing, setIsFlashing] = useState(false);

  const { budget, drc, bitstream, yamlText, config } = state;

  const copyText = async (text: string, label: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopyMsg(`${label} copied`);
      setTimeout(() => setCopyMsg(null), 1800);
    } catch {
      setCopyMsg(`Copy ready (${label})`);
    }
  };

  const downloadYaml = () => {
    const blob = new Blob([yamlText], { type: 'text/yaml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'minimosbius-config.yaml';
    a.click();
    URL.revokeObjectURL(url);
  };

  const renderFixCard = (issue: DrcIssue) => {
    const isPreviewing = previewIssueId === issue.id;
    const preview = isPreviewing ? studioStore.previewDrcFix(issue) : null;
    const borderCol =
      issue.severity === 'ERROR' ? '#fca5a5' : issue.severity === 'WARNING' ? '#fcd34d' : '#cbd5e1';
    const bgCol =
      issue.severity === 'ERROR' ? '#fef2f2' : issue.severity === 'WARNING' ? '#fffbeb' : '#f8fafc';

    return (
      <div
        key={issue.id}
        style={{
          border: `1px solid ${borderCol}`,
          background: bgCol,
          borderRadius: '8px',
          padding: '8px 10px',
          marginBottom: '8px',
        }}
      >
        <div style={{ fontWeight: 700, fontSize: '12px', marginBottom: '3px' }}>
          {issue.severity === 'ERROR' ? '⛔' : issue.severity === 'WARNING' ? '⚠️' : 'ℹ️'} {issue.title}
        </div>
        <div style={{ fontSize: '11px', color: 'var(--text-secondary)', marginBottom: '6px' }}>{issue.detail}</div>
        {issue.fix && (
          <div>
            {!isPreviewing ? (
              <button
                type="button"
                class="btn btn-amber"
                style={{ fontSize: '11px' }}
                onClick={() => setPreviewIssueId(issue.id)}
              >
                {issue.fix.label}
              </button>
            ) : (
              <div style={{ background: '#fff', border: '1px solid #e2e8f0', borderRadius: '6px', padding: '7px' }}>
                <div style={{ fontSize: '11px', marginBottom: '6px' }}>
                  <strong>Dry-Run Preview:</strong> {preview?.description}{' '}
                  {preview?.ok ? (
                    <span style={{ color: '#16a34a', fontWeight: 700 }}>✓ Zero new DRC errors</span>
                  ) : (
                    <span style={{ color: '#dc2626', fontWeight: 700 }}>
                      Remaining errors: {preview?.newErrors.join(', ')}
                    </span>
                  )}
                </div>
                <div style={{ display: 'flex', gap: '6px' }}>
                  <button
                    type="button"
                    class="btn btn-success"
                    style={{ fontSize: '11px' }}
                    onClick={() => {
                      studioStore.applyDrcFix(issue);
                      setPreviewIssueId(null);
                    }}
                  >
                    Apply Fix
                  </button>
                  <button
                    type="button"
                    class="btn"
                    style={{ fontSize: '11px' }}
                    onClick={() => setPreviewIssueId(null)}
                  >
                    Cancel
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    );
  };

  return (
    <aside class="sidebar-right" aria-label="Inspector Dashboard">
      <div style={{ padding: '8px 10px', borderBottom: '1px solid var(--border-subtle)' }}>
        <div class="tab-group" role="tablist" aria-label="Inspector Tabs" style={{ width: '100%' }}>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'crossbar'}
            class={`tab-btn ${tab === 'crossbar' ? 'active' : ''}`}
            style={{ flex: 1 }}
            onClick={() => setTab('crossbar')}
          >
            Crossbar
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'drc'}
            class={`tab-btn ${tab === 'drc' ? 'active' : ''}`}
            style={{ flex: 1 }}
            onClick={() => setTab('drc')}
          >
            DRC ({drc.issues.length})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'yaml'}
            class={`tab-btn ${tab === 'yaml' ? 'active' : ''}`}
            style={{ flex: 1 }}
            onClick={() => setTab('yaml')}
          >
            YAML / Hex
          </button>
        </div>
      </div>

      <div style={{ flex: 1, overflowY: 'auto', padding: '10px' }}>
        {tab === 'crossbar' && (
          <div>
            <div class="panel-card">
              <div class="panel-title">Mini-MOSbius Switch Matrix Summary</div>
              <svg width="100%" height="150" viewBox="0 0 280 150" aria-label="Mini Crossbar Summary">
                {[1, 2, 3, 4, 5, 6].map((row) => {
                  const brId = BRIDGE_IDS[row - 1]!;
                  const bridged = config.buses.center_bridges[brId].closed;
                  const y = row * 21;
                  return (
                    <g key={row}>
                      <text x="4" y={y + 4} font-size="10" font-family="monospace" fill="#334155">
                        {row}A
                      </text>
                      <line
                        x1="28"
                        y1={y}
                        x2="132"
                        y2={y}
                        stroke={getBusLineHex(row, 'A', bridged)}
                        stroke-width={bridged ? 3 : 2}
                      />
                      <circle
                        cx="140"
                        cy={y}
                        r="6"
                        fill={bridged ? getBusLineHex(row, 'CENTER', true) : '#fff'}
                        stroke="#0f172a"
                        stroke-width="1.6"
                        style={{ cursor: 'pointer' }}
                        tabIndex={0}
                        role="switch"
                        aria-checked={bridged}
                        aria-label={`Bridge Row ${row} (${row}A↔${row}B) ${bridged ? 'Closed' : 'Open'}`}
                        onClick={() => studioStore.toggleBridge(brId)}
                        onKeyDown={(e) => {
                          if (e.key === ' ' || e.key === 'Enter') {
                            e.preventDefault();
                            studioStore.toggleBridge(brId);
                          }
                        }}
                      />
                      <line
                        x1="148"
                        y1={y}
                        x2="250"
                        y2={y}
                        stroke={getBusLineHex(row, 'B', bridged)}
                        stroke-width={bridged ? 3 : 2}
                      />
                      <text x="256" y={y + 4} font-size="10" font-family="monospace" fill="#334155">
                        {row}B
                      </text>
                    </g>
                  );
                })}
              </svg>
              <div style={{ fontSize: '11px', color: 'var(--text-muted)', marginTop: '4px' }}>
                Click center bridge dots above to toggle <code>xAB</code> unification, or switch to the{' '}
                <strong>Crossbar</strong> tab for all 150+20 switches.
              </div>
            </div>
          </div>
        )}

        {tab === 'drc' && (
          <div>
            <div class="panel-card">
              <div class="panel-title">Live DRC & Click-to-Fix</div>
              {drc.issues.length === 0 ? (
                <div style={{ color: '#166534', fontWeight: 600, fontSize: '12px' }}>
                  ✓ No VAPWR–VGND shorts, no floating gates, all side constraints satisfied.
                </div>
              ) : (
                drc.issues.map(renderFixCard)
              )}
            </div>

            <div class="panel-card">
              <div class="panel-title">Silicon Resource Budget</div>
              {[
                { label: '5T-OTA', used: budget.otaUsed, total: budget.otaTotal },
                { label: 'Standalone FETs', used: budget.standaloneUsed, total: budget.standaloneTotal },
                { label: 'Diff Pairs', used: budget.diffPairsUsed, total: budget.diffPairsTotal },
                { label: 'Current Sources', used: budget.currentSourcesUsed, total: budget.currentSourcesTotal },
                { label: 'Active Bus Rows', used: budget.busesUsed, total: budget.busesTotal },
                { label: 'Closed Switches', used: budget.switchesClosed, total: budget.switchesTotal },
              ].map((row) => {
                const pct = Math.round((row.used / row.total) * 100);
                return (
                  <div key={row.label} style={{ marginBottom: '7px' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '11px', marginBottom: '2px' }}>
                      <span>{row.label}</span>
                      <span style={{ fontFamily: 'var(--font-mono)', fontWeight: 600 }}>
                        {row.used}/{row.total} ({pct}%)
                      </span>
                    </div>
                    <div style={{ height: '6px', background: '#e2e8f0', borderRadius: '999px', overflow: 'hidden' }}>
                      <div style={{ width: `${pct}%`, height: '100%', background: 'var(--accent-primary)' }} />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {tab === 'yaml' && (
          <div>
            <div class="panel-card">
              <div class="panel-title">192-Bit Serial Configuration (48 Hex Chars)</div>
              {bitstream.flashable && bitstream.hex_48 ? (
                <>
                  <div class="mono-box" data-testid="hex-48-readout">
                    {bitstream.hex_48}
                  </div>
                  <div style={{ fontSize: '11px', color: 'var(--text-muted)', marginTop: '4px' }}>
                    Hamming weight: <strong>{bitstream.hamming_weight}</strong> / 192 bits ·{' '}
                    <code>ctrl[0]=LSB, ctrl[191]=MSB</code>
                  </div>
                </>
              ) : (
                <div
                  class="mono-box"
                  style={{ background: '#fef2f2', color: '#991b1b', borderColor: '#fca5a5' }}
                  data-testid="hex-blocked-readout"
                >
                  FAIL-CLOSED: {bitstream.blockingReasons.join(' | ')}
                </div>
              )}

              <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap', marginTop: '8px' }}>
                <button
                  type="button"
                  class="btn"
                  disabled={!bitstream.hex_48}
                  onClick={() => bitstream.hex_48 && copyText(bitstream.hex_48, '48-bit hex')}
                >
                  Copy 48-Char Hex
                </button>
                <button
                  type="button"
                  class="btn"
                  disabled={isFlashing}
                  onClick={async () => {
                    if (boardConnected) {
                      await webSerialTransport.disconnect();
                      setBoardConnected(false);
                      setFlashProgress(null);
                      setFlashMsg('Disconnected from USB-Serial bridge.');
                      return;
                    }
                    const res = await webSerialTransport.connect();
                    setBoardConnected(webSerialTransport.isConnected());
                    setFlashMsg(res.message);
                  }}
                >
                  {boardConnected ? 'Disconnect Board' : 'Connect Board'}
                </button>
                <button
                  type="button"
                  class="btn btn-primary"
                  disabled={!bitstream.flashable || isFlashing}
                  title={
                    bitstream.flashable
                      ? 'Shift 192 bits into tt_um_tnt_mosbius'
                      : `Hard-blocked: ${bitstream.blockingReasons.join('; ')}`
                  }
                  onClick={async () => {
                    setIsFlashing(true);
                    try {
                      const res = await webSerialTransport.flash(bitstream, (p) => {
                        setFlashProgress(p);
                        setFlashMsg(p.message);
                      });
                      setBoardConnected(webSerialTransport.isConnected());
                      setFlashMsg(res.message);
                    } finally {
                      setIsFlashing(false);
                    }
                  }}
                >
                  {isFlashing ? 'Flashing…' : 'Flash Chip [ui_in]'}
                </button>
              </div>
              {flashProgress && (
                <div
                  style={{ marginTop: '6px', height: '5px', background: '#e2e8f0', borderRadius: '999px', overflow: 'hidden' }}
                  role="progressbar"
                  aria-valuenow={flashProgress.percent}
                  aria-valuemin={0}
                  aria-valuemax={100}
                >
                  <div
                    style={{
                      width: `${flashProgress.percent}%`,
                      height: '100%',
                      background: flashProgress.stage === 'error' ? '#dc2626' : '#16a34a',
                      transition: 'width 160ms ease',
                    }}
                  />
                </div>
              )}
              {flashMsg && (
                <div
                  data-testid="flash-status-msg"
                  style={{
                    fontSize: '11px',
                    marginTop: '6px',
                    color: flashProgress?.stage === 'error' ? '#991b1b' : 'var(--text-secondary)',
                  }}
                >
                  {flashMsg}
                </div>
              )}
            </div>

            <div class="panel-card">
              <div class="panel-title">Auto-Synced YAML 1.2.2 Export</div>
              <div style={{ display: 'flex', gap: '6px', marginBottom: '8px' }}>
                <button type="button" class="btn" onClick={() => copyText(yamlText, 'YAML 1.2.2')}>
                  Copy YAML
                </button>
                <button type="button" class="btn" onClick={downloadYaml}>
                  Download .yaml
                </button>
                {copyMsg && <span style={{ fontSize: '11px', color: 'var(--accent-green)', alignSelf: 'center' }}>{copyMsg}</span>}
              </div>
              <div class="mono-box" style={{ maxHeight: '300px', overflowY: 'auto' }} data-testid="yaml-readout">
                {yamlText}
              </div>
            </div>
          </div>
        )}
      </div>
    </aside>
  );
}
