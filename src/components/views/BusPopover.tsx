import { useEffect, useRef } from 'preact/hooks';
import type { BridgeId, BusId } from '../../core/types';
import { studioStore, type StudioDerivedState } from '../../core/store';
import { getLegalBusesForTerminal } from '../../hardware/hardware-map';
import { getBusColor, getRowFromBus } from '../symbols/busColors';

export interface PopoverTarget {
  deviceId: string;
  terminal: string;
  terminalNode: string;
  currentBus: BusId | null;
  anchorRect: { top: number; left: number; bottom: number; right: number };
}

interface BusPopoverProps {
  target: PopoverTarget;
  state: StudioDerivedState;
  onClose: () => void;
}

export function BusPopover({ target, state, onClose }: BusPopoverProps) {
  const popRef = useRef<HTMLDivElement>(null);
  const { config, netlist } = state;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const legalBuses = new Set(getLegalBusesForTerminal(target.deviceId, target.terminal));
  const activeBus = target.currentBus;
  const activeRow = activeBus ? getRowFromBus(activeBus) : 2;
  const bridgeId = `${activeRow}A_${activeRow}B` as BridgeId;
  const isBridged = config.buses.center_bridges[bridgeId].closed;

  const lockKey = `${target.deviceId}.${target.terminal}`;
  const isLocked = Boolean(config.studio_ui.pin_locks[lockKey]);

  const netId = netlist.nodeToNet[target.terminalNode];
  const netInfo = netId ? netlist.nets[netId] : undefined;

  // Compute R_on hop readout to pads or bridges in same net
  let ronText = 'Unconnected (0 switches)';
  if (activeBus) {
    const padTarget = netInfo?.pads[0];
    if (padTarget) {
      const busForPad =
        padTarget === 'ua[1]'
          ? 'bus:1A'
          : padTarget === 'ua[2]'
            ? 'bus:3A'
            : padTarget === 'ua[3]'
              ? 'bus:5A'
              : padTarget === 'ua[4]'
                ? 'bus:2B'
                : 'bus:4B';
      const hopInfo = netlist.shortestRonHops(target.terminalNode, busForPad);
      ronText = hopInfo
        ? `${hopInfo.hops}× R_on to ${padTarget} (${hopInfo.hops} switches)`
        : '1× R_on (terminal switch)';
    } else if (isBridged) {
      ronText = `2× R_on across Bridge ${activeRow}A↔${activeRow}B (2 switches)`;
    } else {
      ronText = '1× R_on (single-side matrix switch)';
    }
  }

  // Viewport collision avoidance
  const vw = typeof window !== 'undefined' ? window.innerWidth : 1200;
  const vh = typeof window !== 'undefined' ? window.innerHeight : 800;
  const popW = 310;
  const popH = 320;
  let left = target.anchorRect.right + 10;
  if (left + popW > vw - 12) {
    left = Math.max(12, target.anchorRect.left - popW - 10);
  }
  let top = target.anchorRect.top;
  if (top + popH > vh - 12) {
    top = Math.max(12, vh - popH - 12);
  }

  return (
    <>
      <div class="popover-backdrop" onClick={onClose} />
      <div
        ref={popRef}
        class="bus-popover"
        style={{ top: `${top}px`, left: `${left}px` }}
        role="dialog"
        aria-label="Assign Bus Node"
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' }}>
          <div>
            <div style={{ fontWeight: 700, fontSize: '13px' }}>
              Assign Bus Node ({activeBus ? netlist.busLabels[activeBus] : 'NC'})
            </div>
            <div style={{ fontSize: '11px', color: 'var(--text-muted)', fontFamily: 'var(--font-mono)' }}>
              Terminal: {lockKey}
            </div>
          </div>
          <button type="button" class="btn" style={{ padding: '2px 7px' }} onClick={onClose} aria-label="Close popover">
            ✕
          </button>
        </div>

        {/* Bridge A-B toggle */}
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            padding: '7px 9px',
            background: 'var(--bg-subtle)',
            border: '1px solid var(--border-subtle)',
            borderRadius: '7px',
            marginBottom: '8px',
          }}
        >
          <div>
            <div style={{ fontWeight: 600, fontSize: '12px' }}>
              Bridge A-B (Row {activeRow})
            </div>
            <div style={{ fontSize: '10px', color: 'var(--text-muted)' }}>
              {isBridged
                ? `Unified Net: ${activeRow}A ↔ ${activeRow}B → ${activeRow}AB`
                : `Split: ${activeRow}A | ${activeRow}B (independent)`}
            </div>
          </div>
          <button
            type="button"
            class={`btn ${isBridged ? 'btn-primary' : ''}`}
            onClick={() => studioStore.toggleBridge(bridgeId)}
          >
            {isBridged ? `🔒 ${activeRow}AB` : 'Split'}
          </button>
        </div>

        <div
          style={{
            fontSize: '11px',
            padding: '5px 8px',
            background: '#eff6ff',
            border: '1px solid #bfdbfe',
            borderRadius: '6px',
            marginBottom: '8px',
            color: '#1e40af',
            fontFamily: 'var(--font-mono)',
          }}
        >
          Series Path: {ronText}
        </div>

        {/* 6x2 Bus Selector Grid */}
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '5px', marginBottom: '10px' }}>
          {[1, 2, 3, 4, 5, 6].map((row) => {
            const bA = `${row}A` as BusId;
            const bB = `${row}B` as BusId;
            return [bA, bB].map((b) => {
              const legal = legalBuses.has(b);
              const selected = activeBus === b;
              return (
                <button
                  key={b}
                  type="button"
                  disabled={!legal}
                  title={
                    legal
                      ? `Assign ${lockKey} to ${b}`
                      : `Hardware-locked: ${lockKey} is not physically wired to ${b}`
                  }
                  onClick={() => {
                    studioStore.setPinBusSingle(target.deviceId, target.terminal, b);
                    onClose();
                  }}
                  style={{
                    padding: '5px 8px',
                    borderRadius: '6px',
                    border: selected ? '2px solid #0f172a' : '1px solid var(--border-strong)',
                    background: selected ? getBusColor(b, isBridged) : legal ? '#fff' : '#f1f5f9',
                    color: selected ? '#fff' : legal ? '#0f172a' : '#94a3b8',
                    fontWeight: 700,
                    fontSize: '11px',
                    fontFamily: 'var(--font-mono)',
                    cursor: legal ? 'pointer' : 'not-allowed',
                    opacity: legal ? 1 : 0.5,
                  }}
                >
                  {b} {selected ? '★' : ''}
                </button>
              );
            });
          })}
        </div>

        <div style={{ display: 'flex', gap: '6px', justifyContent: 'space-between', flexWrap: 'wrap' }}>
          <button
            type="button"
            class="btn btn-success"
            disabled={isLocked}
            title={isLocked ? 'Unlock Pin Net to allow Auto-Route' : 'Find DRC-clean lowest-congestion legal bus'}
            onClick={() => {
              const res = studioStore.autoRoutePin(target.deviceId, target.terminal);
              if (res.ok) onClose();
            }}
          >
            Auto-Route
          </button>
          <button
            type="button"
            class={`btn ${isLocked ? 'btn-primary' : ''}`}
            onClick={() => studioStore.togglePinLock(lockKey)}
          >
            {isLocked ? '🔒 Pin Net (Locked)' : 'Pin Net'}
          </button>
          <button
            type="button"
            class="btn"
            onClick={() => {
              studioStore.setPinBusSingle(target.deviceId, target.terminal, null);
              onClose();
            }}
          >
            Release
          </button>
        </div>
      </div>
    </>
  );
}
