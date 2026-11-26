import { describe, expect, it } from 'vitest';
import { Part, Pin, RAIL_RESISTANCE, Simulation, ms } from '@sim/core';
import {
  A4988,
  Ads1115,
  Battery,
  Bme280,
  Ds18b20,
  E32,
  HcSr04,
  Ili9341,
  L298n,
  Led,
  LedBarGraph,
  Mfrc522,
  MotorShield,
  Neo6m,
  Resistor,
  NeoPixel,
  RelayModule,
  RgbLed,
  SevenSegment,
  Servo,
  Stepper28byj,
  Sx1276,
} from '@sim/parts';

class Board extends Part {
  constructor(id: string) {
    super(id, 'supply');
    this.addPin('5V').drive(5, RAIL_RESISTANCE);
    this.addPin('HI').drive(5, RAIL_RESISTANCE);
    this.addPin('GND').drive(0, RAIL_RESISTANCE);
  }
}

/** A 5 V MCU whose GPIO 'D11' is never driven (sketch does not use it). */
class Mcu5V extends Part {
  readonly d11 = this.addPin('D11');
  constructor(id: string) {
    super(id, 'mcu');
  }
  logicLevel(pin: Pin): number | undefined {
    return pin === this.d11 ? 5 : undefined;
  }
}

function rig(): Simulation {
  const sim = new Simulation();
  sim.addPart(new Board('uno'));
  return sim;
}

function find(sim: Simulation, key: string) {
  sim.circuit.build();
  return sim.circuit.getDiagnostics().find((d) => d.key === key);
}

/** Wires `part` ground to the board and its supply pin to a battery of `volts` (- end on the board GND). */
function powerFromBattery(sim: Simulation, part: string, supplyPin: string, gndPin: string, volts: number): void {
  sim.addPart(new Battery('bat', volts));
  sim.connect('bat.+', `${part}.${supplyPin}`);
  sim.connect('bat.-', 'uno.GND');
  sim.connect(`${part}.${gndPin}`, 'uno.GND');
}

describe('reversed polarity', () => {
  it('HC-SR04 with VCC on GND and GND on 5V is an error', () => {
    const sim = rig();
    sim.addPart(new HcSr04('hc'));
    sim.connect('hc.VCC', 'uno.GND');
    sim.connect('hc.GND', 'uno.5V');
    expect(find(sim, 'hc:VCC:reverse-polarity')?.level).toBe('error');
  });

  it('a 3.3 V I2C module (BME280) reversed is an error', () => {
    const sim = rig();
    sim.addPart(new Bme280('bme'));
    sim.connect('bme.VCC', 'uno.GND');
    sim.connect('bme.GND', 'uno.5V');
    expect(find(sim, 'bme:VCC:reverse-polarity')?.level).toBe('error');
  });

  it('correct wiring raises nothing', () => {
    const sim = rig();
    sim.addPart(new HcSr04('hc'));
    sim.connect('hc.VCC', 'uno.5V');
    sim.connect('hc.GND', 'uno.GND');
    sim.circuit.build();
    expect(sim.circuit.getDiagnostics().filter((d) => d.level === 'error')).toEqual([]);
  });
});

describe('absolute maximum supply', () => {
  it('ADS1115 / DS18B20 / NeoPixel above their limit are errors', () => {
    const sim = rig();
    sim.addPart(new Ads1115('ads'));
    sim.addPart(new Ds18b20('ds'));
    sim.addPart(new NeoPixel('np', 'neopixel-ring', 4));
    sim.addPart(new Battery('bat', 9));
    for (const [part, pin] of [['ads', 'VDD'], ['ds', 'VCC'], ['np', 'VCC']]) {
      sim.connect('bat.+', `${part}.${pin}`);
      sim.connect(`${part}.GND`, 'uno.GND');
    }
    sim.connect('bat.-', 'uno.GND');
    expect(find(sim, 'ads:VDD:supply-max')?.level).toBe('error');
    expect(find(sim, 'ds:VCC:supply-max')?.level).toBe('error');
    expect(find(sim, 'np:VCC:supply-max')?.level).toBe('error');
  });

  it('5 V on a 3.3 V module (BME280) is an error', () => {
    const sim = rig();
    sim.addPart(new Bme280('bme'));
    sim.connect('bme.VCC', 'uno.5V');
    sim.connect('bme.GND', 'uno.GND');
    expect(find(sim, 'bme:VCC:supply-max')?.level).toBe('error');
  });

  it('servo V+ at 12 V is an error, at 5 V it is fine', () => {
    const sim = rig();
    sim.addPart(new Servo('sv'));
    powerFromBattery(sim, 'sv', 'V+', 'GND', 12);
    expect(find(sim, 'sv:V+:supply-max')?.level).toBe('error');

    const ok = rig();
    ok.addPart(new Servo('sv'));
    ok.connect('sv.V+', 'uno.5V');
    ok.connect('sv.GND', 'uno.GND');
    expect(find(ok, 'sv:V+:supply-max')).toBeUndefined();
  });

  it('relay module VCC at 12 V is an error', () => {
    const sim = rig();
    sim.addPart(new RelayModule('rl'));
    powerFromBattery(sim, 'rl', 'VCC', 'GND', 12);
    expect(find(sim, 'rl:VCC:supply-max')?.level).toBe('error');
  });

  it('relay IN driven while the module has no supply warns about the missing supply', () => {
    const sim = rig();
    sim.addPart(new RelayModule('rl'));
    sim.connect('rl.IN', 'uno.HI');
    sim.connect('rl.GND', 'uno.GND');
    expect(find(sim, 'rl:unpowered')?.level).toBe('warning');
  });
});

describe('motor drivers', () => {
  it('A4988 VDD above 5.5 V and VMOT above 35 V are errors', () => {
    const sim = rig();
    sim.addPart(new A4988('drv'));
    sim.addPart(new Battery('hv', 40));
    sim.connect('drv.VDD', 'uno.5V');
    sim.connect('drv.GND.2', 'uno.GND');
    sim.connect('drv.GND.1', 'uno.GND');
    sim.connect('hv.+', 'drv.VMOT');
    sim.connect('hv.-', 'uno.GND');
    expect(find(sim, 'drv:VMOT:supply-max')?.level).toBe('error');
    expect(find(sim, 'drv:VDD:supply-max')).toBeUndefined();

    const bad = rig();
    bad.addPart(new A4988('drv'));
    powerFromBattery(bad, 'drv', 'VDD', 'GND.2', 12);
    expect(find(bad, 'drv:VDD:supply-max')?.level).toBe('error');
  });

  it('L298N 5V pin above 7 V and 12V pin above 35 V are errors', () => {
    const sim = rig();
    sim.addPart(new L298n('l'));
    sim.addPart(new Battery('hv', 40));
    sim.connect('hv.+', 'l.12V');
    sim.connect('hv.-', 'uno.GND');
    sim.connect('l.GND', 'uno.GND');
    expect(find(sim, 'l:12V:supply-max')?.level).toBe('error');

    const bad = rig();
    bad.addPart(new L298n('l'));
    powerFromBattery(bad, 'l', '5V', 'GND', 12);
    expect(find(bad, 'l:5V:supply-max')?.level).toBe('error');
  });

  it('motor shield VIN above 25 V is an error', () => {
    const sim = rig();
    sim.addPart(new MotorShield('ms'));
    powerFromBattery(sim, 'ms', 'VIN', 'GND', 30);
    expect(find(sim, 'ms:VIN:supply-max')?.level).toBe('error');
  });

  it('28BYJ-48 board: 9 V warns, 14 V is an error', () => {
    const warn = rig();
    warn.addPart(new Stepper28byj('st'));
    powerFromBattery(warn, 'st', '+', '-', 9);
    expect(find(warn, 'st:+:supply-high')?.level).toBe('warning');
    expect(find(warn, 'st:+:supply-max')).toBeUndefined();

    const bad = rig();
    bad.addPart(new Stepper28byj('st'));
    powerFromBattery(bad, 'st', '+', '-', 14);
    expect(find(bad, 'st:+:supply-max')?.level).toBe('error');
  });
});

describe('3.3 V logic inputs and overvoltage levels', () => {
  it('5 V on an ILI9341 / GPS input is a warning', () => {
    const sim = rig();
    sim.addPart(new Ili9341('tft'));
    sim.addPart(new Neo6m('gps'));
    sim.connect('tft.CS', 'uno.HI');
    sim.connect('gps.RX', 'uno.HI');
    sim.connect('tft.GND', 'uno.GND');
    sim.connect('gps.GND', 'uno.GND');
    expect(find(sim, 'tft:CS:logic-voltage')?.level).toBe('warning');
    expect(find(sim, 'gps:RX:logic-voltage')?.level).toBe('warning');
  });

  it('no warning while the module GND is open (no return path, no current)', () => {
    const sim = rig();
    sim.addPart(new Neo6m('gps'));
    sim.connect('gps.RX', 'uno.HI');
    expect(find(sim, 'gps:RX:logic-voltage')).toBeUndefined();
  });

  it('5 V on the MFRC522 and SX1276 supply is an error', () => {
    const sim = rig();
    sim.addPart(new Mfrc522('rfid'));
    sim.addPart(new Sx1276('lora'));
    sim.connect('rfid.3.3V', 'uno.5V');
    sim.connect('rfid.GND', 'uno.GND');
    sim.connect('lora.3.3V', 'uno.5V');
    sim.connect('lora.GND', 'uno.GND');
    expect(find(sim, 'rfid:overvoltage')?.level).toBe('error');
    expect(find(sim, 'lora:overvoltage')?.level).toBe('error');
  });
});

describe('LED reverse breakdown', () => {
  it('LED, RGB LED, bar graph and 7-segment above 5.5 V reverse are errors', () => {
    const sim = rig();
    sim.addPart(new Led('led'));
    sim.addPart(new RgbLed('rgb'));
    sim.addPart(new LedBarGraph('bar'));
    sim.addPart(new SevenSegment('seg'));
    sim.addPart(new Battery('bat', 12));
    sim.connect('bat.-', 'uno.GND');
    sim.connect('led.A', 'uno.GND');
    sim.connect('led.C', 'bat.+');
    sim.connect('rgb.R', 'uno.GND');
    sim.connect('rgb.COM', 'bat.+');
    sim.connect('bar.A1', 'uno.GND');
    sim.connect('bar.C1', 'bat.+');
    sim.connect('seg.A', 'uno.GND');
    sim.connect('seg.COM.1', 'bat.+');
    expect(find(sim, 'led:reverse-breakdown')?.level).toBe('error');
    expect(find(sim, 'rgb:red:reverse-breakdown')?.level).toBe('error');
    expect(find(sim, 'bar:1:reverse-breakdown')?.level).toBe('error');
    expect(find(sim, 'seg:A:reverse-breakdown')?.level).toBe('error');
  });

  it('a 5 V reversed LED stays below the breakdown threshold', () => {
    const sim = rig();
    sim.addPart(new Led('led'));
    sim.connect('led.A', 'uno.GND');
    sim.connect('led.C', 'uno.5V');
    expect(find(sim, 'led:reverse-breakdown')).toBeUndefined();
  });
});

describe('battery short', () => {
  it('a reversed pack across the board supply also reports the short', () => {
    const sim = rig();
    sim.addPart(new Battery('bat', 9));
    sim.connect('bat.+', 'uno.GND');
    sim.connect('bat.-', 'uno.5V');
    expect(find(sim, 'bat:short')?.level).toBe('error');
  });
});

describe('floating GND', () => {
  it('a module whose GND is unconnected counts as unpowered', () => {
    const sim = rig();
    const gps = sim.addPart(new Neo6m('gps'));
    sim.connect('gps.VCC', 'uno.5V');
    sim.circuit.build();
    expect(gps.powered).toBe(false);

    sim.connect('gps.GND', 'uno.GND');
    sim.circuit.build();
    expect(gps.powered).toBe(true);
  });

  it('motor shield without GND reports no motor supply', () => {
    const sim = rig();
    const shield = sim.addPart(new MotorShield('ms'));
    sim.connect('ms.VIN', 'uno.5V');
    sim.circuit.build();
    expect(shield.getState().supply).toBe(0);
  });
});

describe('3.3 V inputs wired straight to a 5 V GPIO', () => {
  it('warns about the missing divider even while the pin stays low', () => {
    const sim = rig();
    sim.addPart(new Mcu5V('mcu'));
    sim.addPart(new E32('lora'));
    sim.connect('lora.VCC', 'uno.5V');
    sim.connect('lora.GND', 'uno.GND');
    sim.connect('mcu.D11', 'lora.RXD');
    sim.circuit.build();
    sim.runFor(ms(1));
    const d = sim.circuit.getDiagnostics().find((x) => x.key === 'lora:RXD:logic-voltage');
    expect(d?.message).toContain('gerilim bölücü yok');
  });

  it('stays quiet behind a 1 k / 2 k divider', () => {
    const sim = rig();
    sim.addPart(new Mcu5V('mcu'));
    sim.addPart(new E32('lora'));
    sim.addPart(new Resistor('r1', 1000));
    sim.addPart(new Resistor('r2', 2000));
    sim.connect('lora.VCC', 'uno.5V');
    sim.connect('lora.GND', 'uno.GND');
    sim.connect('mcu.D11', 'r1.1');
    sim.connect('r1.2', 'lora.RXD');
    sim.connect('lora.RXD', 'r2.1');
    sim.connect('r2.2', 'uno.GND');
    sim.circuit.build();
    sim.runFor(ms(1));
    expect(sim.circuit.getDiagnostics().find((x) => x.key === 'lora:RXD:logic-voltage')).toBeUndefined();
  });
});
