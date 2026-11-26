import { describe, expect, it } from 'vitest';
import { Part, Pin, Simulation, SpiTarget, ms, us } from '@sim/core';
import { ARDUINO_UNO, AvrBoard } from '@sim/mcu-avr';
import { compileOrThrow } from './helpers';

/** Test SPI device: byte 0 after CS falls is the command (bit 7 = read, bits 3..0 = register), then data bytes. */
class RegisterDevice extends Part implements SpiTarget {
  readonly mosi: Pin = this.addPin('MOSI');
  readonly miso: Pin = this.addPin('MISO');
  readonly sck: Pin = this.addPin('SCK');
  readonly cs: Pin = this.addPin('CS');
  readonly regs = new Uint8Array(16);
  readonly transferTimes: number[] = [];
  selects = 0;
  deselects = 0;
  private position = 0;
  private reading = false;
  private register = 0;

  constructor(id: string) {
    super(id, 'spi-register-device');
  }

  spiSelect(): void {
    this.selects++;
    this.position = 0;
  }

  spiTransfer(byte: number): number {
    this.transferTimes.push(this.sim.now);
    if (this.position++ === 0) {
      this.reading = (byte & 0x80) !== 0;
      this.register = byte & 0x0f;
      return 0;
    }
    const out = this.reading ? this.regs[this.register] : 0;
    if (!this.reading) this.regs[this.register] = byte;
    this.register = (this.register + 1) & 0x0f;
    return out;
  }

  spiDeselect(): void {
    this.deselects++;
  }
}

function setup(hex: string, devices: RegisterDevice[], misoWired = true) {
  const sim = new Simulation();
  const uno = sim.addPart(new AvrBoard('uno', ARDUINO_UNO));
  for (const d of devices) {
    sim.addPart(d);
    sim.connect('uno.11', `${d.id}.MOSI`);
    if (misoWired) sim.connect('uno.12', `${d.id}.MISO`);
    sim.connect('uno.13', `${d.id}.SCK`);
  }
  let serial = '';
  uno.onSerial((b) => (serial += String.fromCharCode(b)));
  uno.loadProgram(hex);
  return { sim, serial: () => serial };
}

const REGISTER_SKETCH = `
#include <SPI.h>
void setup() {
  Serial.begin(9600);
  pinMode(10, OUTPUT);
  digitalWrite(10, HIGH);
  SPI.begin();
  SPI.beginTransaction(SPISettings(1000000, MSBFIRST, SPI_MODE0));
  digitalWrite(10, LOW);
  SPI.transfer(0x03);
  SPI.transfer(0xA5);
  SPI.transfer(0x5A);
  digitalWrite(10, HIGH);
  digitalWrite(10, LOW);
  SPI.transfer(0x83);
  byte a = SPI.transfer(0);
  byte b = SPI.transfer(0);
  digitalWrite(10, HIGH);
  SPI.endTransaction();
  Serial.print(a, HEX);
  Serial.print(' ');
  Serial.println(b, HEX);
}
void loop() {}
`;

describe('SPI bus (AVRSPI bridge)', () => {
  it('writes and reads back device registers with real SPI.h transfers', async () => {
    const dev = new RegisterDevice('dev');
    const { sim, serial } = setup(await compileOrThrow(REGISTER_SKETCH), [dev]);
    sim.connect('uno.10', 'dev.CS');
    sim.circuit.build();
    sim.runFor(ms(100));
    expect(dev.regs[3]).toBe(0xa5);
    expect(dev.regs[4]).toBe(0x5a);
    expect(serial()).toBe('A5 5A\r\n');
    // pinMode(10, OUTPUT) before digitalWrite(HIGH) glitches CS low once, exactly like real hardware.
    expect(dev.selects).toBe(3);
    expect(dev.deselects).toBe(3);
  });

  it('takes a byte time from the SPI clock (1 MHz = 8 us per byte)', async () => {
    const dev = new RegisterDevice('dev');
    const { sim } = setup(await compileOrThrow(REGISTER_SKETCH), [dev]);
    sim.connect('uno.10', 'dev.CS');
    sim.circuit.build();
    sim.runFor(ms(100));
    const [t0, t1, t2] = dev.transferTimes;
    expect(t1 - t0).toBeGreaterThanOrEqual(us(7.5));
    expect(t1 - t0).toBeLessThan(us(12));
    expect(t2 - t1).toBeGreaterThanOrEqual(us(7.5));
  });

  it('returns 0xFF when no device answers, and ignores devices whose CS stays HIGH', async () => {
    const hex = await compileOrThrow(`
#include <SPI.h>
void setup() {
  Serial.begin(9600);
  pinMode(10, OUTPUT);
  digitalWrite(10, HIGH);
  SPI.begin();
  Serial.println(SPI.transfer(0x12), HEX);
}
void loop() {}`);
    const dev = new RegisterDevice('dev');
    const { sim, serial } = setup(hex, [dev]);
    sim.connect('uno.10', 'dev.CS');
    sim.circuit.build();
    sim.runFor(ms(100));
    expect(serial()).toBe('FF\r\n');
    expect(dev.transferTimes).toEqual([]);
  });

  it('reports an error when two devices are selected at once', async () => {
    const a = new RegisterDevice('a');
    const b = new RegisterDevice('b');
    const { sim } = setup(await compileOrThrow(REGISTER_SKETCH), [a, b]);
    sim.connect('uno.10', 'a.CS');
    sim.connect('uno.10', 'b.CS');
    sim.circuit.build();
    sim.runFor(ms(100));
    const conflict = sim.circuit.getDiagnostics().find((d) => d.key === 'uno:spi-conflict');
    expect(conflict?.level).toBe('warning');
  });
});
