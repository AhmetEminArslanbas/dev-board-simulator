import type { Diagnostic, PartInputAction, PartState } from '@sim/core';
import type { Esp32Command, Esp32Event } from '../../../shared/api';
import type { Firmware, ProjectDef } from '@sim/project';

export type SpeedSetting = number | 'max';

export type ToWorker =
  | { type: 'load'; project: ProjectDef }
  | { type: 'firmware'; boardId: string; firmware: Firmware }
  | { type: 'start' }
  | { type: 'pause' }
  | { type: 'reset' }
  | { type: 'speed'; speed: SpeedSetting }
  | { type: 'input'; partId: string; action: PartInputAction; value?: number; key?: string; text?: string }
  | { type: 'serial-in'; boardId: string; text: string }
  | { type: 'probe'; pins: string[] }
  /** Pin shown in the multimeter popup (null = closed). */
  | { type: 'meter'; pin: string | null }
  /** Events of the QEMU process behind an ESP32 board (relayed by the main thread from the Electron main process). */
  | { type: 'esp32-event'; event: Esp32Event };


/** Voltage changes of a probed pin since the previous frame: [time ns, volts]; NaN = floating (hi-Z). */
export type ProbeSamples = [number, number][];

export interface StateFrame {
  type: 'state';
  /** Simulated time in ns. */
  time: number;
  /** Simulated time / wall time over the last frame (1 = real time). */
  ratio: number;
  parts: Record<string, PartState>;
  serial: Record<string, string>;
  /** Baud the sketch set with Serial.begin per board (0/absent: unknown or not begun). */
  serialBaud?: Record<string, number>;
  probes: Record<string, ProbeSamples>;
  /** Multimeter reading of the selected pin: volts (NaN = floating) and amps leaving the part through the pin (negative = into the part). */
  meter?: { ref: string; volts: number; amps: number; driven: boolean; /** Breadboard holes: total current the sources feed into the strip. */ line?: number } | null;
  /** Per project wire (same index): net voltage (NaN = floating) and 1 when a data line carried traffic since the last frame. */
  wires?: { volts: number[]; active: number[] };
}

export type FromWorker =
  | StateFrame
  | { type: 'diagnostic'; diagnostic: Diagnostic }
  /** Full list after a rebuild; replaces whatever the UI shows. */
  | { type: 'diagnostics'; diagnostics: Diagnostic[] }
  | { type: 'error'; message: string }
  | { type: 'esp32'; boardId: string; command: Esp32Command };
