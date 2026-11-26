import { I2cTarget, I2cTracer, Part, Pin, Simulation, isI2cTarget, sameGround, t } from '@sim/core';
import { ESP32_VCC } from './boards';
import { I2C_ACK_CHECK, I2C_OP_MASK, I2C_OP_READ, I2C_OP_START, I2C_OP_STOP, I2C_OP_WRITE, type BridgeFrame } from './bridge-protocol';

// The firmware's clock setting is not visible through the bridge; show standard mode.
const BIT_NS = 10_000;

export interface I2cPins {
  sda?: Pin;
  scl?: Pin;
}

export interface I2cBatchResult {
  /** Bytes read, in order. */
  data: number[];
  /** Command index of the step that was not acknowledged while ACK check was on; null if none. */
  nackCommand: number | null;
}

/**
 * One I2C controller of the ESP32 (driven by QEMU through the bridge) talking to I2C targets wired to the nets
 * of the pins the firmware routed to it. QEMU sends a whole command list at once and blocks until the answer,
 * so a batch runs at a single instant of simulation time (no wire timing).
 */
export class Esp32I2cBus {
  private target: (Part & I2cTarget) | null = null;
  private readonly tracer: I2cTracer;

  constructor(
    private readonly sim: Simulation,
    private readonly pins: () => I2cPins,
    private readonly boardName: string,
  ) {
    this.tracer = new I2cTracer(sim, pins, ESP32_VCC);
  }

  /** Runs the steps of one batch; stops at the first unacknowledged step that has ACK check enabled. */
  execute(steps: BridgeFrame[]): I2cBatchResult {
    const data: number[] = [];
    for (const step of steps) {
      let ack = true;
      switch (step.flags & I2C_OP_MASK) {
        case I2C_OP_START:
          ack = this.start(step.arg);
          this.tracer.start(BIT_NS);
          this.tracer.byte(step.arg & 0xff, ack, BIT_NS);
          break;
        case I2C_OP_WRITE:
          ack = this.target ? this.target.i2cWrite(step.arg & 0xff) : false;
          this.tracer.byte(step.arg & 0xff, ack, BIT_NS);
          break;
        case I2C_OP_READ:
          data.push(this.target ? this.target.i2cRead() & 0xff : 0xff);
          this.tracer.byte(data[data.length - 1], true, BIT_NS);
          break;
        case I2C_OP_STOP:
          this.stop();
          this.tracer.stop(BIT_NS);
          break;
      }
      if (!ack && step.flags & I2C_ACK_CHECK) {
        this.stop();
        return { data, nackCommand: step.extra };
      }
    }
    return { data, nackCommand: null };
  }

  /** Releases a target left mid-transaction (QEMU restarted). */
  reset(): void {
    this.stop();
  }

  private stop(): void {
    this.target?.i2cStop();
    this.target = null;
  }

  /** START or repeated START with the address byte (7-bit address + R/W bit). */
  private start(addressByte: number): boolean {
    const address = (addressByte >> 1) & 0x7f;
    this.target = this.findTarget(address);
    if (!this.target) {
      this.sim.circuit.warn(
        `${this.boardName}:i2c-nack:${address}`,
        t(
          `I2C: 0x${address.toString(16)} adresinde cevap veren cihaz yok (adres yanlış, SDA/SCL bağlı değil ya da modülün beslemesi yok).`,
          `I2C: no device responded at address 0x${address.toString(16)} (wrong address, SDA/SCL not wired, or module unpowered).`,
        ),
        'info',
        {
          hint: t(
            "Koddaki adresin modülün özellik panelindeki adresle aynı olduğunu kontrol et. ESP32'de Wire varsayılanı SDA=GPIO21, " +
              "SCL=GPIO22; modülün VCC'si 3V3'e, GND'si GND'ye bağlı olmalı.",
            'Check that the address in code matches the module properties panel. On ESP32, Wire defaults to SDA=GPIO21, ' +
              'SCL=GPIO22; connect module VCC to 3V3 and GND to GND.',
          ),
        },
      );
      return false;
    }
    const ack = this.target.i2cStart((addressByte & 1) === 1);
    if (!ack) this.target = null;
    return ack;
  }

  private findTarget(address: number): (Part & I2cTarget) | null {
    const { sda, scl } = this.pins();
    if (!sda?.net || !scl?.net) return null;
    const matches = [...this.sim.parts.values()]
      .filter(isI2cTarget)
      .filter((t) => t.sda.net === sda.net && t.scl.net === scl.net && sameGround(t.sda, sda) && t.i2cAddress() === address);
    if (matches.length > 1) {
      this.sim.circuit.warn(
        `i2c-conflict:${address}`,
        t(
          `I2C adres çakışması: 0x${address.toString(16)} adresinde birden fazla cihaz var (${matches.map((m) => m.id).join(', ')}).`,
          `I2C address conflict: multiple devices share address 0x${address.toString(16)} (${matches.map((m) => m.id).join(', ')}).`,
        ),
        'warning',
        {
          partId: matches[1].id,
          hint: t(
            'Modüllerden birinin adresini değiştir (özellik panelinden I2C adresi seçilebilir).',
            'Change the address of one module (the I2C address can be set in the properties panel).',
          ),
        },
      );
    }
    return matches[0] ?? null;
  }
}
