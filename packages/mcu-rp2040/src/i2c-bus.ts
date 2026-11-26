import { I2CMode, I2CSpeed, type RP2040, type RPI2C } from 'rp2040js';
import { I2cTarget, I2cTracer, Part, Pin, Simulation, isI2cTarget, sameGround, t } from '@sim/core';
import { PICO_VCC } from './boards';

export interface I2cPins {
  sda?: Pin;
  scl?: Pin;
}

/**
 * Connects an RP2040 I2C controller to I2C targets wired to the nets of the pins the firmware routed to it.
 * Each step completes after the time it takes on the wire: 1 bit for START/STOP, 9 bits (8 data + ACK) per byte.
 */
export function attachI2c(sim: Simulation, rp2040: RP2040, i2c: RPI2C, pins: () => I2cPins, boardName: string): void {
  let target: (Part & I2cTarget) | null = null;
  const bitNs = () => 1e9 / (i2c.speed === I2CSpeed.FastMode ? 400_000 : 100_000);
  const tracer = new I2cTracer(sim, pins, PICO_VCC);
  const after = (bits: number, done: () => void) => void rp2040.clock.createAlarm(done).schedule(bits * bitNs());

  const findTarget = (address: number): (Part & I2cTarget) | null => {
    const { sda, scl } = pins();
    if (!sda || !scl) return null;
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
            'Modüllerden birinin adresini değiştir (özellik panelinden I2C adresi seçilebilir).',
            'Change the address of one module (the I2C address can be set in the properties panel).',
          ),
        },
      );
    }
    return matches[0] ?? null;
  };

  i2c.onStart = () => {
    tracer.start(bitNs());
    after(1, () => i2c.completeStart());
  };
  i2c.onStop = () => {
    target?.i2cStop();
    target = null;
    tracer.stop(bitNs());
    after(1, () => i2c.completeStop());
  };
  i2c.onConnect = (address, mode) => {
    target = findTarget(address);
    const ack = target ? target.i2cStart(mode === I2CMode.Read) : false;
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
            "Koddaki adresin modülün özellik panelindeki adresle aynı olduğunu kontrol et. Pico'da Wire (I2C0) SDA=GP4, SCL=GP5; " +
              "modülün VCC'si 3V3'e, GND'si GND'ye bağlı olmalı.",
            'Check that the address in code matches the module properties panel. On Pico, Wire (I2C0) defaults to SDA=GP4, SCL=GP5; ' +
              'connect module VCC to 3V3 and GND to GND.',
          ),
        },
      );
    }
    tracer.byte((address << 1) | (mode === I2CMode.Read ? 1 : 0), ack, bitNs());
    after(9, () => i2c.completeConnect(ack));
  };
  i2c.onWriteByte = (value) => {
    const ack = target ? target.i2cWrite(value) : false;
    tracer.byte(value, ack, bitNs());
    after(9, () => i2c.completeWrite(ack));
  };
  i2c.onReadByte = () => {
    const value = target ? target.i2cRead() : 0xff;
    tracer.byte(value, true, bitNs());
    after(9, () => i2c.completeRead(value));
  };
}
