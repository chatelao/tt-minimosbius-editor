#!/usr/bin/env python3
"""
Tiny Tapeout DevKit emulator for tt-minimosbius-editor tests.

Speaks the MicroPython serial REPL protocol (normal REPL + raw REPL: Ctrl-A/B/C/D) on
stdin/stdout, exactly like the RP2350 on a TTDBv3 demoboard running
TinyTapeout/tt-micropython-firmware. Executed scripts import the *real* firmware sources
(`ttboard.pins.analog_current_source.AnalogCurrentSource`, ...) wired to a cycle-accurate model
of the tt_um_tnt_mosbius control chain (smunaut/ttsky-mini-mosbius ctrl_block.v):

  * 192 rising-edge flops, shift[0] <= ui_in[0], uo_out[0] = shift[191]
  * async active-low rst_n clears the chain
  * ctrl_out = shift & {192{ui_in[1]}}  (enable low masks every switch off)

Fidelity quirks reproduced on purpose (all observed upstream):
  * the board boots in tt_um_factory_test, auto-clocked
  * after a soft reset the carrier is not detected until DemoboardDetect.probe() runs again,
    in which case the shuttle is `unknown` and contains no projects
  * AnalogCurrentSource.level = N does NOT enable the source (typo `self.enable = True`)

Usage: tt_devkit_emulator.py --firmware <tt-micropython-firmware checkout> [--state-file F] [flags]
"""

from __future__ import annotations

import argparse
import io
import json
import os
import sys
import traceback
import types
from contextlib import redirect_stderr, redirect_stdout

ap = argparse.ArgumentParser()
ap.add_argument("--firmware", required=True, help="path to a tt-micropython-firmware checkout")
ap.add_argument("--state-file", default=None)
ap.add_argument("--start-clk-high", action="store_true", help="clk left HIGH by the previous program")
ap.add_argument("--carrier-ok", action="store_true", help="skip the soft-reset carrier detection quirk")
ap.add_argument("--no-mosbius", action="store_true", help="chip in socket does not contain tt_um_tnt_mosbius")
ap.add_argument("--no-current-source", action="store_true", help="board without analog current source")
ap.add_argument("--stuck-flop", type=int, default=None, help="chain flop index stuck at 0 (silicon fault)")
args = ap.parse_args()

sys.path.insert(0, os.path.join(args.firmware, "src"))
from ttboard.pins.analog_current_source import AnalogCurrentSource  # noqa: E402  (real firmware code)

NUM_BITS = 192


class MosbiusChain:
    def __init__(self, stuck_flop=None):
        self.shift = [0] * NUM_BITS
        self.clk = 0
        self.rst_n = 1
        self.enable = 0
        self.data_in = 0
        self.stuck = stuck_flop
        self.edges = 0
        self.edges_with_enable_high = 0

    @property
    def data_out(self):
        return self.shift[NUM_BITS - 1]

    def ctrl_hex(self):
        val = 0
        if self.enable:
            for i, b in enumerate(self.shift):
                if b:
                    val |= 1 << i
        return f"{val:048x}"

    def _apply_fault(self):
        if self.stuck is not None:
            self.shift[self.stuck] = 0

    def set_rst_n(self, v):
        self.rst_n = 1 if v else 0
        if not self.rst_n:
            self.shift = [0] * NUM_BITS

    def set_clk(self, v):
        v = 1 if v else 0
        if self.clk == 0 and v == 1:
            self.edges += 1
            if self.enable:
                self.edges_with_enable_high += 1
            if self.rst_n:
                self.shift = [self.data_in] + self.shift[:-1]
                self._apply_fault()
        self.clk = v


class Pin:
    def __init__(self, on_change=None):
        self._v = 0
        self._cb = on_change
        self.pwm_obj = None

    def __call__(self, v=None):
        if v is not None:
            self._v = 1 if v else 0
            if self._cb:
                self._cb(self._v)
        return self._v

    def toggle(self):
        self(0 if self._v else 1)

    def pwm(self, freq, duty):
        class PWM:
            def __init__(s):
                s.freq, s.duty, s.active = freq, duty, True

            def duty_u16(s, d):
                s.duty = d

            def deinit(s):
                s.active = False

        self.pwm_obj = PWM()
        return self.pwm_obj


class Port:
    def __init__(self, chain, kind):
        self.chain, self.kind, self.bits = chain, kind, [0] * 8

    def __getitem__(self, i):
        if self.kind == "uo_out" and i == 0:
            return self.chain.data_out
        return self.bits[i]

    def __setitem__(self, i, v):
        v = 1 if v else 0
        self.bits[i] = v
        if self.kind == "ui_in":
            if i == 0:
                self.chain.data_in = v
            elif i == 1:
                self.chain.enable = v


class Design:
    def __init__(self, name, shuttle):
        self.name, self.shuttle = name, shuttle

    def enable(self):
        self.shuttle.enabled = self

    def __str__(self):
        return self.name


class Shuttle:
    def __init__(self, names):
        self.designs = {}
        self.run = "ttsky25a" if names else "unknown"
        for n in names:
            self.designs[n] = Design(n, self)
        self.enabled = self.designs.get("tt_um_factory_test")

    def has(self, n):
        return n in self.designs

    def get(self, n):
        return self.designs[n]


class ChipROM:
    shuttle = "ttsky25a"
    repo = "TinyTapeout/tinytapeout-sky-25a"
    commit = "emulated"


class Board:
    def __init__(self):
        self.chain = MosbiusChain(args.stuck_flop)
        self.version = "3.1.3"
        self.mode = None
        self.carrier = args.carrier_ok
        self.probe_calls = 0
        self.ui_in = Port(self.chain, "ui_in")
        self.uo_out = Port(self.chain, "uo_out")
        self.clk = Pin(self.chain.set_clk)
        if args.start_clk_high:
            self.clk(1)
        self.rst = Pin(self.chain.set_rst_n)
        self.rst(1)
        self.chip_ROM = ChipROM()
        self.is_auto_clocking = True  # tt_um_factory_test @ 10 Hz after boot
        self.analog_current_source = None
        self._acs_pin = Pin()
        if not args.no_current_source:
            self.analog_current_source = AnalogCurrentSource(self._acs_pin, self)  # real firmware class
        self._shuttle = None

    @property
    def shuttle(self):
        if self._shuttle is None:
            names = []
            if self.carrier:
                names = ["tt_um_factory_test"] + ([] if args.no_mosbius else ["tt_um_tnt_mosbius"])
            self._shuttle = Shuttle(names)
        return self._shuttle

    def clock_project_stop(self):
        self.is_auto_clocking = False

    def reset_project(self, put_in_reset):
        self.rst(0 if put_in_reset else 1)

    def clock_project_once(self, msDelay=0):  # mirrors demoboard.py clock_project_once()
        if self.is_auto_clocking:
            self.clock_project_stop()
        self.clk.toggle()
        self.clk.toggle()


board = Board()


def _module(name, **attrs):
    m = types.ModuleType(name)
    for k, v in attrs.items():
        setattr(m, k, v)
    sys.modules[name] = m
    return m


class DemoboardDetect:
    @classmethod
    def probe(cls):
        board.carrier = True
        board.probe_calls += 1
        board._shuttle = None
        return True


class DemoBoard:
    @classmethod
    def get(cls, *a, **k):
        return board


class RPMode:
    ASIC_RP_CONTROL = "ASIC_RP_CONTROL"


_module("ttboard.boot.demoboard_detect", DemoboardDetect=DemoboardDetect)
_module("ttboard.demoboard", DemoBoard=DemoBoard)
_module("ttboard.mode", RPMode=RPMode)


def write_state():
    if not args.state_file:
        return
    acs = board.analog_current_source
    state = {
        "ctrl_hex": board.chain.ctrl_hex(),
        "edges": board.chain.edges,
        "edges_with_enable_high": board.chain.edges_with_enable_high,
        "enable": board.chain.enable,
        "probe_calls": board.probe_calls,
        "enabled_design": str(board.shuttle.enabled) if board.shuttle.enabled else None,
        "mode": board.mode,
        "auto_clocking": board.is_auto_clocking,
        "ibias": None
        if acs is None
        else {
            "enabled": acs.enabled,
            "level": acs.level,
            "pwm_active": bool(board._acs_pin.pwm_obj and board._acs_pin.pwm_obj.active),
        },
    }
    with open(args.state_file, "w") as f:
        json.dump(state, f)


class Repl:
    def __init__(self):
        self.mode = "normal"
        self.buf = ""
        self.g = {"__name__": "__main__"}

    def _exec(self, code):
        out, err = io.StringIO(), io.StringIO()
        try:
            with redirect_stdout(out), redirect_stderr(err):
                exec(code, self.g)
        except BaseException:
            traceback.print_exc(file=err)
        write_state()
        return out.getvalue(), err.getvalue()

    def feed(self, data):
        res = []
        for ch in data:
            if ch == "\x03":
                self.buf = ""
                res.append("raw REPL; CTRL-B to exit\r\n>" if self.mode == "raw" else "KeyboardInterrupt\r\n>>> ")
            elif ch == "\x01":
                self.mode, self.buf = "raw", ""
                res.append("raw REPL; CTRL-B to exit\r\n>")
            elif ch == "\x02":
                self.mode, self.buf = "normal", ""
                res.append("\r\nMicroPython v1.25 on TTDBv3; RP2350\r\n>>> ")
            elif self.mode == "raw" and ch == "\x04":
                code, self.buf = self.buf, ""
                out, err = self._exec(code)
                res.append("OK" + out.replace("\n", "\r\n") + "\x04" + err + "\x04>")
            elif self.mode == "raw":
                self.buf += ch
            elif ch in "\r\n":
                line, self.buf = self.buf.strip(), ""
                if line:
                    out, err = self._exec(line)
                    res.append(out + err)
                res.append(">>> ")
            else:
                self.buf += ch
        return "".join(res)


def main():
    write_state()
    repl = Repl()
    decoder = __import__("codecs").getincrementaldecoder("utf-8")(errors="replace")
    while True:
        chunk = os.read(0, 4096)
        if not chunk:
            break
        out = repl.feed(decoder.decode(chunk))
        if out:
            os.write(1, out.encode())


if __name__ == "__main__":
    main()
