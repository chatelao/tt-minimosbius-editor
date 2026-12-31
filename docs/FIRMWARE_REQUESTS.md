# Upstream change requests: TinyTapeout/tt-micropython-firmware (checked against v3.1.3)

Found while emulating WebSerial programming of the Mini-MOSbius (`tests/emulator/`). The editor works around all of them; fixing upstream would simplify the host script.

1. **`src/ttboard/pins/analog_current_source.py` (`level` setter)** sets `self.enable = True` instead of `self.enabled = True`, so setting a level on a disabled source leaves IBIAS (`ua[0]`) at 0 µA. No clamping to 0..0xffff, no calibrated µA helper. *Workaround:* set `level`, then `enabled = True`.
2. **`demoboard_detect.py`**: after a soft reset (Ctrl-D, used by mpremote/WebSerial) RP2350 GPIOs stay driven and carrier detection misreads, so the shuttle is `unknown` and `tt.shuttle.has(...)` is False. `rp_all_inputs()` resets only GPIO 0..40 while `GPIOMapTTDBv3` reaches 45. *Workaround:* call `DemoboardDetect.probe()` first.
3. **`demoboard.py` `clock_project_once()` / `clock_project_stop()`**: `clk` is toggled without forcing it LOW first and `stop()` can leave it high, so edge polarity is undefined. Request: drive `clk(0)` in `clock_project_stop()`.
4. **`demoboard.py` ~L584-587**: both branches set `uio_in[i] = 1`; the else branch should be 0.
5. **Enhancement**: an atomic shift-register loader (e.g. `tt.shift_load(bits, data_pin, enable_pin, reset, verify)`) that guarantees `enable=0` during all clock edges and returns structured readback.

*Caveat:* these are emulation findings; confirm on real hardware.
