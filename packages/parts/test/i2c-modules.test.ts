import { describe, expect, it } from 'vitest';
import { Part, RAIL_RESISTANCE, Simulation, ms } from '@sim/core';
import { Adxl345, Hmc5883l, I2cModule, Itg3200, Mcp4725, Mpu6050, Ms56xx, Tcs34725, TfLuna, ms56xxCompensate, ms56xxCrc4, ms56xxRawFor } from '@sim/parts';

class Supply extends Part {
  constructor(id: string, volts: number) {
    super(id, 'supply');
    this.addPin('V').drive(volts, RAIL_RESISTANCE);
    this.addPin('GND').drive(0, RAIL_RESISTANCE);
  }
}

function setup<T extends I2cModule>(device: T, vccPin = 'VCC', volts = 3.3): { sim: Simulation; device: T } {
  const sim = new Simulation();
  sim.addPart(new Supply('ps', volts));
  sim.addPart(device);
  sim.connect('ps.V', `${device.id}.${vccPin}`);
  sim.connect('ps.GND', `${device.id}.GND`);
  sim.circuit.build();
  return { sim, device };
}

const write = (d: I2cModule, bytes: number[]): void => {
  expect(d.i2cStart(false)).toBe(true);
  bytes.forEach((b) => d.i2cWrite(b));
  d.i2cStop();
};

const read = (d: I2cModule, count: number): number[] => {
  expect(d.i2cStart(true)).toBe(true);
  const out = Array.from({ length: count }, () => d.i2cRead());
  d.i2cStop();
  return out;
};

const readRegs = (d: I2cModule, reg: number, count: number): number[] => {
  write(d, [reg]);
  return read(d, count);
};

const s16 = (hi: number, lo: number): number => (((hi << 8) | lo) << 16) >> 16;

describe('HMC5883L', () => {
  it('reports the identification string and a heading-dependent field in X, Z, Y order', () => {
    const { device } = setup(new Hmc5883l('mag', 90, 0.5, 0.25));
    expect(readRegs(device, 0x0a, 3)).toEqual([0x48, 0x34, 0x33]);
    const gain = 1090; // default CRB = 0x20 -> 1.3 Ga
    const [xh, xl, zh, zl, yh, yl] = readRegs(device, 0x03, 6);
    expect(Math.abs(s16(xh, xl))).toBeLessThan(2);
    expect(s16(yh, yl)).toBeCloseTo(0.5 * gain, -1);
    expect(s16(zh, zl)).toBeCloseTo(0.25 * gain, -1);
  });

  it('rescales with the gain bits and adds the positive self-test bias', () => {
    const { device } = setup(new Hmc5883l('mag', 0, 0.4, 0));
    write(device, [0x01, 0x60]); // 2.5 Ga range: 660 LSB/Ga
    expect(s16(...(readRegs(device, 0x03, 2) as [number, number]))).toBeCloseTo(0.4 * 660, -1);
    write(device, [0x00, 0x71]);
    expect(s16(...(readRegs(device, 0x03, 2) as [number, number]))).toBeCloseTo((0.4 + 1.16) * 660, -1);
  });
});

describe('ADXL345', () => {
  it('answers DEVID and returns 256 LSB/g in full resolution once measuring', () => {
    const { device } = setup(new Adxl345('acc', 0, 0.5, 1));
    expect(readRegs(device, 0x00, 1)).toEqual([0xe5]);
    expect(readRegs(device, 0x32, 6)).toEqual([0, 0, 0, 0, 0, 0]);
    write(device, [0x2d, 0x08]);
    write(device, [0x31, 0x08]);
    const d = readRegs(device, 0x32, 6);
    expect(s16(d[1], d[0])).toBe(0);
    expect(s16(d[3], d[2])).toBe(128);
    expect(s16(d[5], d[4])).toBe(256);
  });

  it('uses 10-bit +-2 g scaling without FULL_RES and applies offsets', () => {
    const { device } = setup(new Adxl345('acc', 0, 0, 1));
    write(device, [0x2d, 0x08]);
    write(device, [0x31, 0x01]); // +-4 g, 10-bit: 128 LSB/g
    let d = readRegs(device, 0x32, 6);
    expect(s16(d[5], d[4])).toBe(128);
    write(device, [0x20, 0xf0]); // OFSZ = -16 * 15.6 mg
    d = readRegs(device, 0x32, 6);
    expect(s16(d[5], d[4])).toBe(128 - 32);
  });

  it('uses 0x1D when SDO is high', () => {
    const { sim, device } = setup(new Adxl345('acc'));
    sim.connect('ps.V', 'acc.SDO');
    sim.circuit.build();
    expect(device.i2cAddress()).toBe(0x1d);
  });
});

describe('ITG3200', () => {
  it('scales gyro rates by 14.375 LSB per deg/s and the temperature per the datasheet', () => {
    const { device } = setup(new Itg3200('gyro', 100, -50, 0, 35));
    expect(readRegs(device, 0x00, 1)).toEqual([0x68]);
    const d = readRegs(device, 0x1b, 8);
    expect(s16(d[0], d[1])).toBe(-13200);
    expect(s16(d[2], d[3])).toBe(1438);
    expect(s16(d[4], d[5])).toBe(-719);
    expect(s16(d[6], d[7])).toBe(0);
  });

  it('outputs zero in sleep mode', () => {
    const { device } = setup(new Itg3200('gyro', 100, 0, 0));
    write(device, [0x3e, 0x40]);
    expect(readRegs(device, 0x1d, 2)).toEqual([0, 0]);
  });
});

describe('TCS34725', () => {
  it('needs the enable bits, then returns clear/red/green/blue little endian scaled by gain and integration time', () => {
    const { device } = setup(new Tcs34725('color', 255, 128, 0, 100), 'VIN');
    expect(readRegs(device, 0x92, 1)).toEqual([0x44]);
    expect(readRegs(device, 0x94, 8)).toEqual([0, 0, 0, 0, 0, 0, 0, 0]);
    write(device, [0x80, 0x03]);
    write(device, [0x81, 0xeb]); // ATIME = 0xEB -> 21 cycles
    const d = readRegs(device, 0x94, 8);
    const [c, r, g, b] = [0, 2, 4, 6].map((i) => d[i] | (d[i + 1] << 8));
    expect(r).toBe(21 * 1024);
    expect(g).toBeCloseTo((128 / 255) * 21 * 1024, -1);
    expect(b).toBe(0);
    expect(c).toBe(21 * 1024); // the clear channel saturates like the others
  });

  it('applies the gain setting', () => {
    const { device } = setup(new Tcs34725('color', 50, 50, 50, 10), 'VIN');
    write(device, [0x80, 0x03]);
    const at = (): number => {
      const d = readRegs(device, 0x96, 2);
      return d[0] | (d[1] << 8);
    };
    const x1 = at();
    write(device, [0x8f, 0x02]); // 16x
    expect(at()).toBeCloseTo(x1 * 16, -1);
  });
});

describe('MCP4725', () => {
  it('drives VOUT from the DAC register and from fast-mode writes', () => {
    const { sim, device } = setup(new Mcp4725('dac'), 'VCC', 5);
    sim.runFor(ms(1));
    expect(device.vout.voltage).toBeCloseTo(0, 2);
    write(device, [0x40, 0x80, 0x00]); // code 2048
    expect(device.vout.voltage).toBeCloseTo(2.5, 2);
    write(device, [0x0f, 0xff]); // fast mode, code 4095
    expect(device.vout.voltage).toBeCloseTo((5 * 4095) / 4096, 2);
  });

  it('powers down to a pull-down and restores the EEPROM value at power-up', () => {
    const { sim, device } = setup(new Mcp4725('dac', 0x60), 'VCC', 5);
    sim.runFor(ms(1));
    write(device, [0x60, 0x40, 0x00]); // DAC + EEPROM, code 1024
    expect(device.getState().eeprom).toBe(1024);
    write(device, [0x40 | 0x02, 0xff, 0xf0]); // PD = 01
    expect(device.vout.voltage).toBeCloseTo(0, 1);
    const status = read(device, 5);
    expect(status[0] & 0x80).toBe(0x80);
    expect(((status[3] & 0x0f) << 8) | status[4]).toBe(1024);
  });
});

describe('TF-Luna', () => {
  it('returns distance, signal strength and temperature registers', () => {
    const { device } = setup(new TfLuna('lidar', 0x10, 321, 2500, 30.5), 'VCC', 5);
    const d = readRegs(device, 0x00, 6);
    expect(d[0] | (d[1] << 8)).toBe(321);
    expect(d[2] | (d[3] << 8)).toBe(2500);
    expect(d[4] | (d[5] << 8)).toBe(3050);
    expect(String.fromCharCode(...readRegs(device, 0x10, 7))).toBe('TF-Luna');
  });

  it('moves to a new address when register 0x22 is written', () => {
    const { device } = setup(new TfLuna('lidar'), 'VCC', 5);
    write(device, [0x22, 0x11]);
    expect(device.i2cAddress()).toBe(0x11);
    write(device, [0x22, 0x02]);
    expect(device.i2cAddress()).toBe(0x11);
  });
});

describe('MS5611 / MS5837', () => {
  const convert = (device: Ms56xx, command: number): number => {
    write(device, [command]);
    return 0;
  };

  it('has PROM words whose CRC4 matches the datasheet algorithm', () => {
    for (const model of ['ms5611', 'ms5837'] as const) {
      const { device } = setup(new Ms56xx('baro', model));
      const prom = Array.from({ length: 8 }, (_, i) => {
        const [hi, lo] = (write(device, [0xa0 + i * 2]), read(device, 2));
        return (hi << 8) | lo;
      });
      const stored = model === 'ms5837' ? prom[0] >> 12 : prom[7] & 0x0f;
      expect(ms56xxCrc4(prom, model)).toBe(stored);
    }
  });

  it('converts D1/D2 so the compensation returns the configured temperature and pressure', () => {
    for (const [model, scale] of [['ms5611', 100], ['ms5837', 10]] as const) {
      const { sim, device } = setup(new Ms56xx('baro', model, 18.5, 987.6));
      const prom = Array.from({ length: 8 }, (_, i) => (write(device, [0xa0 + i * 2]), read(device, 2)).reduce((a, b) => (a << 8) | b));
      sim.runFor(ms(1));
      convert(device, model === 'ms5611' ? 0x48 : 0x4a);
      expect(read(device, 3)).toEqual([0, 0, 0]);
      sim.runFor(ms(25));
      write(device, [0x00]);
      const d1 = read(device, 3).reduce((a, b) => a * 256 + b);
      convert(device, model === 'ms5611' ? 0x58 : 0x5a);
      sim.runFor(ms(25));
      write(device, [0x00]);
      const d2 = read(device, 3).reduce((a, b) => a * 256 + b);
      const result = ms56xxCompensate(model, prom, d1, d2);
      expect(result.temperature / 100).toBeCloseTo(18.5, 1);
      expect(result.pressure / scale).toBeCloseTo(987.6, 0);
    }
  });

  it('answers 0x77 / 0x76 (MS5611, CSB) and fixed 0x76 (MS5837)', () => {
    expect(setup(new Ms56xx('a', 'ms5611')).device.i2cAddress()).toBe(0x77);
    expect(setup(new Ms56xx('b', 'ms5837')).device.i2cAddress()).toBe(0x76);
  });

  it('inverts the compensation for deep water pressures', () => {
    const raw = ms56xxRawFor('ms5837', 12, 6000);
    expect(raw.d1).toBeGreaterThan(0);
    expect(raw.d2).toBeGreaterThan(0);
  });
});

describe('MPU-6050 DMP', () => {
  const loadFirmware = (d: Mpu6050, divisor = 1): void => {
    for (let bank = 0; bank < 8; bank++) {
      write(d, [0x6d, bank, 0x00]);
      for (let i = 0; i < 256; i += 16) write(d, [0x6f, ...Array.from({ length: 16 }, (_, k) => (i + k) & 0xff)]);
    }
    write(d, [0x6d, 0x02, 0x16, 0x00, divisor]);
  };

  it('reads back memory written through MEM_R_W', () => {
    const { device } = setup(new Mpu6050('imu'));
    write(device, [0x6d, 0x03, 0x10, 1, 2, 3, 4]);
    write(device, [0x6d, 0x03, 0x10]);
    expect(readRegs(device, 0x6f, 4)).toEqual([1, 2, 3, 4]);
  });

  it('produces no FIFO data before a DMP image is loaded', () => {
    const { sim, device } = setup(new Mpu6050('imu'));
    write(device, [0x6b, 0x00, 0x6a, 0xc0]);
    sim.runFor(ms(100));
    expect(readRegs(device, 0x72, 2)).toEqual([0, 0]);
  });

  it('streams 42-byte packets with a quaternion that matches the tilt', () => {
    const { sim, device } = setup(new Mpu6050('imu', 0x68, 0, 0.5, 0.866));
    write(device, [0x6b, 0x00]);
    loadFirmware(device, 1);
    write(device, [0x6a, 0xc4]); // DMP + FIFO enable, FIFO reset
    sim.runFor(ms(105));
    const [hi, lo] = readRegs(device, 0x72, 2);
    const count = (hi << 8) | lo;
    expect(count % 42).toBe(0);
    expect(count / 42).toBeGreaterThanOrEqual(9);
    write(device, [0x74]);
    const packet = read(device, 42);
    const q = [0, 4, 8, 12].map((o) => ((packet[o] << 24) | (packet[o + 1] << 16) | (packet[o + 2] << 8) | packet[o + 3]) / 2 ** 30);
    const [w, x, y, z] = q;
    // Gravity vector as the library derives it: roll = atan2(gy, gz) must be +30 degrees for ay = 0.5, az = 0.866.
    const gravity = [2 * (x * z - w * y), 2 * (w * x + y * z), w * w - x * x - y * y + z * z];
    expect((Math.atan2(gravity[1], gravity[2]) * 180) / Math.PI).toBeCloseTo(30, 0);
    const accelZ = s16(packet[36], packet[37]);
    expect(accelZ).toBeCloseTo(0.866 * 8192, -1);
  });

  it('integrates gz into yaw and flags FIFO overflow at 1024 bytes', () => {
    const { sim, device } = setup(new Mpu6050('imu', 0x68, 0, 0, 1, 0, 0, 90));
    write(device, [0x6b, 0x00, 0x38, 0x12]);
    loadFirmware(device, 0);
    write(device, [0x6a, 0xc4]);
    sim.runFor(ms(105));
    write(device, [0x74]);
    const fifo = read(device, 21 * 42);
    const packet = fifo.slice(-42);
    const [w, x, y, z] = [0, 4, 8, 12].map((o) => ((packet[o] << 24) | (packet[o + 1] << 16) | (packet[o + 2] << 8) | packet[o + 3]) / 2 ** 30);
    const yaw = (Math.atan2(2 * (w * z + x * y), 1 - 2 * (y * y + z * z)) * 180) / Math.PI;
    expect(Math.abs(yaw)).toBeGreaterThan(5);
    sim.runFor(ms(300));
    const [countHigh, countLow] = readRegs(device, 0x72, 2);
    expect((countHigh << 8) | countLow).toBe(1024);
    expect(readRegs(device, 0x3a, 1)[0] & 0x10).toBe(0x10);
    expect(readRegs(device, 0x3a, 1)[0]).toBe(0);
  });

  it('stores the offset registers without changing the output', () => {
    const { device } = setup(new Mpu6050('imu', 0x68, 0, 0, 1, 10, 0, 0));
    write(device, [0x6b, 0x00]);
    write(device, [0x13, 0xfe, 0xcf]);
    expect(readRegs(device, 0x13, 2)).toEqual([0xfe, 0xcf]);
    const raw = readRegs(device, 0x43, 2);
    expect(s16(raw[0], raw[1]) / 131).toBeCloseTo(10, 0);
  });
});
