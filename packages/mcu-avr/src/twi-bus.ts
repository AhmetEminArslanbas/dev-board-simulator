import type { AVRTWI, CPU, TWIEventHandler } from 'avr8js';
import { I2cTarget, I2cTracer, Part, Pin, Simulation, isI2cTarget, sameGround, t } from '@sim/core';

/**
 * Connects the AVR hardware TWI to I2C targets wired to the board's SDA/SCL nets.
 * Each step completes after the time it takes on the wire: 1 bit for START/STOP, 9 bits (8 data + ACK) per byte.
 */
export function createTwiBus(
  sim: Simulation,
  cpu: CPU,
  twi: AVRTWI,
  sda: Pin,
  scl: Pin,
  cpuHz: number,
  vcc: number,
  boardName: string,
): TWIEventHandler {
  let target: (Part & I2cTarget) | null = null;
  const bitCycles = () => Math.max(1, Math.round(cpuHz / Math.max(1, twi.sclFrequency)));
  const bitNs = () => (bitCycles() / cpuHz) * 1e9;
  const tracer = new I2cTracer(sim, () => ({ sda, scl }), vcc);
  const after = (bits: number, done: () => void) => cpu.addClockEvent(done, bits * bitCycles());

  const findTarget = (address: number): (Part & I2cTarget) | null => {
    const matches = [...sim.parts.values()]
      .filter(isI2cTarget)
      .filter((t) => t.sda.net === sda.net && t.scl.net === scl.net && sameGround(t.sda, sda) && t.i2cAddress() === address);
    if (matches.length > 1) {
      sim.circuit.warn(
        `i2c-conflict:${address}`,
        t(
          `I2C adres çakışması: 0x${address.toString(16)} adresinde birden fazla cihaz var (${matches.map((m) => m.id).join(', ')}).`,
          `I2C address conflict: multiple devices share address 0x${address.toString(16)} (${matches.map((m) => m.id).join(', ')}).`,
        ),
        'warning',
        {
          partId: matches[1].id,
          hint: t(
            'Modüllerden birinin adresini değiştir: LCD sırt kartında A0–A2 lehim köprüleri (0x20–0x27 / 0x38–0x3F), ' +
              "OLED'de 0x3C/0x3D seçimi. Simülasyonda adresi özellik panelinden ayarlayabilirsin.",
            'Change the address of one module: A0–A2 solder jumpers on an LCD backpack (0x20–0x27 / 0x38–0x3F), ' +
              'or 0x3C/0x3D on an OLED. In the simulator you can change the address in the properties panel.',
          ),
        },
      );
    }
    return matches[0] ?? null;
  };

  return {
    start() {
      tracer.start(bitNs());
      after(1, () => twi.completeStart());
    },
    stop() {
      target?.i2cStop();
      target = null;
      tracer.stop(bitNs());
      after(1, () => twi.completeStop());
    },
    connectToSlave(address, write) {
      target = findTarget(address);
      const ack = target ? target.i2cStart(!write) : false;
      if (!target) {
        sim.circuit.warn(
          `${boardName}:i2c-nack:${address}`,
          t(
            `I2C: 0x${address.toString(16)} adresinde cevap veren cihaz yok (adres yanlış, SDA/SCL bağlı değil ya da modülün beslemesi yok).`,
            `I2C: no device responded at address 0x${address.toString(16)} (wrong address, SDA/SCL not wired, or module unpowered).`,
          ),
          'info',
          {
            hint: t(
              "Koddaki adresin modülün özellik panelindeki adresle aynı olduğunu kontrol et. Uno/Nano'da SDA=A4, SCL=A5; " +
                "modülün VCC'si 5V'a, GND'si GND'ye bağlı olmalı. Adresi bulmak için i2c_scanner sketch'i kullanılabilir.",
              'Check that the address in code matches the module properties panel. On Uno/Nano, SDA=A4 and SCL=A5; ' +
                'connect module VCC to 5V and GND to GND. You can run an i2c_scanner sketch to find the address.',
            ),
          },
        );
      }
      tracer.byte((address << 1) | (write ? 0 : 1), ack, bitNs());
      after(9, () => twi.completeConnect(ack));
    },
    writeByte(value) {
      const ack = target ? target.i2cWrite(value) : false;
      tracer.byte(value, ack, bitNs());
      after(9, () => twi.completeWrite(ack));
    },
    readByte(ackBit) {
      const value = target ? target.i2cRead() : 0xff;
      tracer.byte(value, ackBit, bitNs());
      after(9, () => twi.completeRead(value));
    },
  };
}
