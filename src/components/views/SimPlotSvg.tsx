import { useMemo, useState } from 'preact/hooks';
import type { SimResult, SimTrace } from '../../core/sim/types';

interface SimPlotSvgProps {
  result: SimResult;
}

const VB_W = 820;
const VB_H = 420;
const PAD_L = 64;
const PAD_R = 64;
const PAD_T = 26;
const PAD_B = 46;
const PLOT_W = VB_W - PAD_L - PAD_R;
const PLOT_H = VB_H - PAD_T - PAD_B;

function niceBounds(vals: number[], fallbackMin: number, fallbackMax: number): [number, number] {
  let mn = Infinity;
  let mx = -Infinity;
  for (const v of vals) {
    if (!Number.isFinite(v)) continue;
    if (v < mn) mn = v;
    if (v > mx) mx = v;
  }
  if (!Number.isFinite(mn) || !Number.isFinite(mx)) return [fallbackMin, fallbackMax];
  if (Math.abs(mx - mn) < 1e-6) {
    const pad = Math.max(0.5, Math.abs(mn) * 0.15);
    return [mn - pad, mx + pad];
  }
  const span = mx - mn;
  return [mn - span * 0.06, mx + span * 0.08];
}

function fmtTick(val: number, unit: string): string {
  const abs = Math.abs(val);
  if (abs === 0) return '0';
  if (abs >= 100) return val.toFixed(0);
  if (abs >= 10) return val.toFixed(1);
  if (abs >= 1) return val.toFixed(2);
  if (unit === 'V' || unit === 'ms') return val.toFixed(2);
  return val.toFixed(2);
}

function sampleAtX(trace: SimTrace, targetX: number): number | null {
  const { x, y } = trace;
  if (x.length === 0) return null;
  // Handle forward/reverse sweeps by finding nearest X point
  let bestIdx = 0;
  let bestDist = Infinity;
  for (let i = 0; i < x.length; i++) {
    const d = Math.abs(x[i]! - targetX);
    if (d < bestDist) {
      bestDist = d;
      bestIdx = i;
    }
  }
  return y[bestIdx] ?? null;
}

export function SimPlotSvg({ result }: SimPlotSvgProps) {
  const [hiddenIds, setHiddenIds] = useState<Set<string>>(new Set());
  const [cursor1X, setCursor1X] = useState<number | null>(null);
  const [cursor2X, setCursor2X] = useState<number | null>(null);
  const [activeCursor, setActiveCursor] = useState<1 | 2>(1);

  const visibleTraces = useMemo(
    () => result.traces.filter((t) => !hiddenIds.has(t.id)),
    [result.traces, hiddenIds],
  );

  const leftTraces = visibleTraces.filter((t) => t.axis === 'left');
  const rightTraces = visibleTraces.filter((t) => t.axis === 'right');

  const [xMin, xMax] = useMemo(() => {
    const allX = visibleTraces.flatMap((t) => t.x);
    return niceBounds(allX, 0, result.vdd);
  }, [visibleTraces, result.vdd]);

  const [yLMin, yLMax] = useMemo(() => {
    const allY = leftTraces.flatMap((t) => t.y);
    if (result.yLeftUnit === 'V' && allY.length > 0) {
      const [lo, hi] = niceBounds(allY, 0, result.vdd);
      return [Math.min(0, lo), Math.max(result.vdd, hi)];
    }
    return niceBounds(allY, 0, 1);
  }, [leftTraces, result.yLeftUnit, result.vdd]);

  const [yRMin, yRMax] = useMemo(() => {
    if (rightTraces.length === 0) return [0, 1];
    return niceBounds(rightTraces.flatMap((t) => t.y), -1, 1);
  }, [rightTraces]);

  const xToPx = (x: number) => PAD_L + ((x - xMin) / Math.max(1e-12, xMax - xMin)) * PLOT_W;
  const yLToPx = (y: number) => PAD_T + PLOT_H - ((y - yLMin) / Math.max(1e-12, yLMax - yLMin)) * PLOT_H;
  const yRToPx = (y: number) => PAD_T + PLOT_H - ((y - yRMin) / Math.max(1e-12, yRMax - yRMin)) * PLOT_H;

  const pxToX = (px: number) => {
    const clamped = Math.max(PAD_L, Math.min(PAD_L + PLOT_W, px));
    return xMin + ((clamped - PAD_L) / PLOT_W) * (xMax - xMin);
  };

  const toggleTrace = (id: string) => {
    setHiddenIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handlePlotClick = (e: MouseEvent) => {
    const svg = e.currentTarget as SVGSVGElement;
    const rect = svg.getBoundingClientRect();
    const vbX = ((e.clientX - rect.left) / rect.width) * VB_W;
    if (vbX < PAD_L || vbX > PAD_L + PLOT_W) return;
    const xVal = pxToX(vbX);
    if (activeCursor === 1) {
      setCursor1X(xVal);
      setActiveCursor(2);
    } else {
      setCursor2X(xVal);
      setActiveCursor(1);
    }
  };

  const xTicks = Array.from({ length: 6 }, (_, i) => xMin + ((xMax - xMin) * i) / 5);
  const yTicks = Array.from({ length: 6 }, (_, i) => i / 5);

  const primaryTrace = leftTraces[0] ?? visibleTraces[0];
  const c1Y = cursor1X !== null && primaryTrace ? sampleAtX(primaryTrace, cursor1X) : null;
  const c2Y = cursor2X !== null && primaryTrace ? sampleAtX(primaryTrace, cursor2X) : null;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
      <svg
        data-testid="sim-plot-svg"
        width="100%"
        viewBox={`0 0 ${VB_W} ${VB_H}`}
        style={{
          display: 'block',
          background: '#ffffff',
          border: '1px solid var(--border-subtle)',
          borderRadius: '8px',
          cursor: 'crosshair',
        }}
        aria-label="Simulation Waveform Plot"
        onClick={handlePlotClick}
      >
        {/* Plot area background */}
        <rect x={PAD_L} y={PAD_T} width={PLOT_W} height={PLOT_H} fill="#f8fafc" stroke="#cbd5e1" stroke-width="1" />

        {/* Horizontal gridlines & Y ticks */}
        {yTicks.map((frac) => {
          const py = PAD_T + PLOT_H - frac * PLOT_H;
          const yL = yLMin + (yLMax - yLMin) * frac;
          const yR = yRMin + (yRMax - yRMin) * frac;
          return (
            <g key={`y-${frac}`}>
              <line x1={PAD_L} y1={py} x2={PAD_L + PLOT_W} y2={py} stroke="#e2e8f0" stroke-width="1" />
              <text x={PAD_L - 8} y={py + 3.5} text-anchor="end" font-size="10" font-family="monospace" fill="#475569">
                {fmtTick(yL, result.yLeftUnit)}
              </text>
              {rightTraces.length > 0 && (
                <text x={PAD_L + PLOT_W + 8} y={py + 3.5} text-anchor="start" font-size="10" font-family="monospace" fill="#ea580c">
                  {fmtTick(yR, result.yRightUnit ?? '')}
                </text>
              )}
            </g>
          );
        })}

        {/* Vertical gridlines & X ticks */}
        {xTicks.map((xv, i) => {
          const px = xToPx(xv);
          return (
            <g key={`x-${i}`}>
              <line x1={px} y1={PAD_T} x2={px} y2={PAD_T + PLOT_H} stroke="#e2e8f0" stroke-width="1" />
              <text x={px} y={PAD_T + PLOT_H + 16} text-anchor="middle" font-size="10" font-family="monospace" fill="#475569">
                {fmtTick(xv, result.xUnit)}
              </text>
            </g>
          );
        })}

        {/* Axis labels */}
        <text x={PAD_L + PLOT_W / 2} y={VB_H - 8} text-anchor="middle" font-size="11" font-weight="700" fill="#1e293b">
          {result.xLabel} ({result.xUnit})
        </text>
        <text
          x={16}
          y={PAD_T + PLOT_H / 2}
          text-anchor="middle"
          font-size="11"
          font-weight="700"
          fill="#1e293b"
          transform={`rotate(-90, 16, ${PAD_T + PLOT_H / 2})`}
        >
          {result.yLeftLabel} ({result.yLeftUnit})
        </text>
        {rightTraces.length > 0 && result.yRightLabel && (
          <text
            x={VB_W - 14}
            y={PAD_T + PLOT_H / 2}
            text-anchor="middle"
            font-size="11"
            font-weight="700"
            fill="#ea580c"
            transform={`rotate(90, ${VB_W - 14}, ${PAD_T + PLOT_H / 2})`}
          >
            {result.yRightLabel}
          </text>
        )}

        {/* Traces */}
        <clipPath id="sim-plot-clip">
          <rect x={PAD_L} y={PAD_T} width={PLOT_W} height={PLOT_H} />
        </clipPath>
        <g clip-path="url(#sim-plot-clip)">
          {visibleTraces.map((tr) => {
            const yFn = tr.axis === 'right' ? yRToPx : yLToPx;
            if (tr.x.length < 2) return null;
            const dParts: string[] = [];
            for (let i = 0; i < tr.x.length; i++) {
              const xv = tr.x[i]!;
              const yv = tr.y[i]!;
              if (!Number.isFinite(xv) || !Number.isFinite(yv)) continue;
              const px = xToPx(xv).toFixed(1);
              const py = yFn(yv).toFixed(1);
              dParts.push(dParts.length === 0 ? `M ${px} ${py}` : `L ${px} ${py}`);
            }
            return (
              <path
                key={tr.id}
                d={dParts.join(' ')}
                fill="none"
                stroke={tr.color}
                stroke-width={tr.axis === 'right' ? 1.6 : 2.1}
                stroke-dasharray={tr.dashed ? '5 3' : undefined}
                stroke-linejoin="round"
                data-sim-trace={tr.id}
              />
            );
          })}

          {/* Interactive C1 / C2 delta cursors */}
          {cursor1X !== null && (
            <line
              x1={xToPx(cursor1X)}
              y1={PAD_T}
              x2={xToPx(cursor1X)}
              y2={PAD_T + PLOT_H}
              stroke="#0f172a"
              stroke-width="1.2"
              stroke-dasharray="4 3"
            />
          )}
          {cursor2X !== null && (
            <line
              x1={xToPx(cursor2X)}
              y1={PAD_T}
              x2={xToPx(cursor2X)}
              y2={PAD_T + PLOT_H}
              stroke="#2563eb"
              stroke-width="1.2"
              stroke-dasharray="4 3"
            />
          )}
        </g>

        {/* Empty state hint */}
        {visibleTraces.length === 0 && (
          <text
            x={PAD_L + PLOT_W / 2}
            y={PAD_T + PLOT_H / 2}
            text-anchor="middle"
            font-size="12"
            fill="#64748b"
          >
            No active traces — press Run or toggle a legend pill below.
          </text>
        )}
      </svg>

      {/* Legend pills + C1/C2 cursor readout */}
      <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: '8px' }}>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '5px' }}>
          {result.traces.map((tr) => {
            const hidden = hiddenIds.has(tr.id);
            return (
              <button
                key={tr.id}
                type="button"
                class="btn"
                aria-pressed={!hidden}
                onClick={() => toggleTrace(tr.id)}
                style={{
                  fontSize: '10.5px',
                  padding: '2px 8px',
                  minHeight: '22px',
                  opacity: hidden ? 0.4 : 1,
                  borderColor: tr.color,
                  fontFamily: 'var(--font-mono)',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '5px',
                }}
              >
                <span
                  style={{
                    width: '10px',
                    height: '2px',
                    background: tr.color,
                    display: 'inline-block',
                  }}
                />
                {tr.label}
              </button>
            );
          })}
        </div>

        {(cursor1X !== null || cursor2X !== null) && (
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '10.5px', fontFamily: 'var(--font-mono)', color: 'var(--text-secondary)' }}>
            {cursor1X !== null && (
              <span>
                <strong>C1:</strong> {cursor1X.toFixed(3)}{result.xUnit}
                {c1Y !== null ? ` / ${c1Y.toFixed(3)}${primaryTrace?.unit ?? ''}` : ''}
              </span>
            )}
            {cursor2X !== null && (
              <span>
                <strong>C2:</strong> {cursor2X.toFixed(3)}{result.xUnit}
                {c2Y !== null ? ` / ${c2Y.toFixed(3)}${primaryTrace?.unit ?? ''}` : ''}
              </span>
            )}
            {cursor1X !== null && cursor2X !== null && (
              <span>
                <strong>Δ:</strong> {(cursor2X - cursor1X).toFixed(3)}{result.xUnit}
                {c1Y !== null && c2Y !== null ? ` / ${(c2Y - c1Y).toFixed(3)}` : ''}
                {result.xUnit === 'ms' && Math.abs(cursor2X - cursor1X) > 1e-6
                  ? ` (${(1000 / Math.abs(cursor2X - cursor1X)).toFixed(1)} Hz)`
                  : ''}
              </span>
            )}
            <button
              type="button"
              class="btn"
              style={{ fontSize: '9.5px', padding: '1px 6px', minHeight: '20px' }}
              onClick={() => {
                setCursor1X(null);
                setCursor2X(null);
                setActiveCursor(1);
              }}
            >
              Clear
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
