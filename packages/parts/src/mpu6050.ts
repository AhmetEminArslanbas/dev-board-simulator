import { PartInputAction, PartState, Pin, ScheduledEvent, t, us } from '@sim/core';
import { I2cRegisterDevice } from './i2c-device';

const REG_SMPLRT_DIV = 0x19;
const REG_CONFIG = 0x1a;
const REG_GYRO_CONFIG = 0x1b;
const REG_ACCEL_CONFIG = 0x1c;
const REG_INT_PIN_CFG = 0x37;
const REG_INT_ENABLE = 0x38;
const REG_INT_STATUS = 0x3a;
const REG_DATA = 0x3b; // ACCEL_XOUT_H .. GYRO_ZOUT_L (14 bytes)
const REG_DATA_END = 0x48;
const REG_USER_CTRL = 0x6a;
const REG_PWR_MGMT_1 = 0x6b;
const REG_PWR_MGMT_2 = 0x6c;
const REG_BANK_SEL = 0x6d;
const REG_MEM_START = 0x6e;
const REG_MEM_RW = 0x6f;
const REG_FIFO_COUNT_H = 0x72;
const REG_FIFO_COUNT_L = 0x73;
const REG_FIFO_RW = 0x74;
const REG_WHO_AM_I = 0x75;
const REGISTER_COUNT = 0x76;

const USER_CTRL_FIFO_RESET = 0x04;
const USER_CTRL_DMP_RESET = 0x08;
const USER_CTRL_FIFO_EN = 0x40;
const USER_CTRL_DMP_EN = 0x80;
const INT_DATA_READY = 0x01;
const INT_DMP = 0x02;
const INT_FIFO_OVERFLOW = 0x10;

const DMP_MEMORY_BANKS = 32;
const DMP_MIN_FIRMWARE_BYTES = 1024; // the MotionApps image is 1929 bytes; anything much smaller is not a DMP image
const DMP_RATE_DIVISOR_ADDRESS = 0x217; // bank 2, offset 0x17: the MotionApps library patches the FIFO rate divisor here
const DMP_BASE_RATE = 200;
const DMP_PACKET_SIZE = 42;
const FIFO_CAPACITY = 1024;
const DMP_ACCEL_LSB_PER_G = 8192;
const DMP_GYRO_LSB_PER_DPS = 16.4;
const TILT_CORRECTION_GAIN = 2; // 1/s: how fast the accelerometer pulls the DMP orientation back to the gravity direction

const ACCEL_LSB_PER_G = [16384, 8192, 4096, 2048];
const GYRO_LSB_PER_DPS = [131, 65.5, 32.8, 16.4];
const INT_PULSE = us(50);
const MIN_SAMPLE_PERIOD = us(125);

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const toInt16 = (v: number) => clamp(Math.round(v), -32768, 32767);

export interface ImuValues {
  ax: number;
  ay: number;
  az: number;
  gx: number;
  gy: number;
  gz: number;
  temperature: number;
}

type Quat = [number, number, number, number];

const quatMultiply = (a: Quat, b: Quat): Quat => [
  a[0] * b[0] - a[1] * b[1] - a[2] * b[2] - a[3] * b[3],
  a[0] * b[1] + a[1] * b[0] + a[2] * b[3] - a[3] * b[2],
  a[0] * b[2] - a[1] * b[3] + a[2] * b[0] + a[3] * b[1],
  a[0] * b[3] + a[1] * b[2] - a[2] * b[1] + a[3] * b[0],
];

const quatNormalize = (q: Quat): Quat => {
  const n = Math.hypot(...q) || 1;
  return [q[0] / n, q[1] / n, q[2] / n, q[3] / n];
};

/** Orientation (body to world, yaw 0) whose gravity direction matches the accelerometer reading. */
function quatFromGravity(ax: number, ay: number, az: number): Quat {
  const norm = Math.hypot(ax, ay, az) || 1;
  const pitch = Math.asin(clamp(-ax / norm, -1, 1));
  const roll = Math.atan2(ay, az);
  const [cr, sr, cp, sp] = [Math.cos(roll / 2), Math.sin(roll / 2), Math.cos(pitch / 2), Math.sin(pitch / 2)];
  return [cr * cp, sr * cp, cr * sp, -sr * sp];
}

/**
 * InvenSense MPU-6050 (GY-521 breakout). I2C 0x68 (AD0 low) / 0x69 (AD0 high). Live inputs are acceleration in g,
 * angular rate in deg/s and die temperature; registers follow the datasheet map. The gyro/accelerometer offset
 * registers (what setXGyroOffset / CalibrateAccel write) are stored but do not alter the output, since the modelled
 * chip has no bias to cancel; calibration constants taken from a real chip therefore do no harm.
 *
 * DMP (MotionApps 2.0, Jeff Rowberg's MPU6050_6Axis_MotionApps20.h): the DMP memory behind BANK_SEL /
 * MEM_START_ADDR / MEM_R_W reads back what was written (so dmpInitialize() verification passes). Once an image of
 * the right size is loaded and USER_CTRL has DMP_EN + FIFO_EN, 42-byte packets (quaternion, gyro, accelerometer; the
 * quaternion integrates the gyro and is pulled to the accelerometer's gravity direction, so yaw drifts only with gz)
 * enter the 1024-byte FIFO at 200 Hz / (1 + divisor), raise the DMP interrupt (INT_STATUS bit 1, INT pin) and set the
 * overflow flag (bit 4) when the FIFO fills. Not modelled: the plain sensor FIFO (FIFO_EN register 0x23), the
 * auxiliary I2C master (XCL/XDA), motion detection, self-test, the DLPF's filtering (only its effect on the sample
 * rate) and the DMP's gesture/tap features.
 */
export class Mpu6050 extends I2cRegisterDevice implements ImuValues {
  readonly int: Pin;
  readonly ad0: Pin;
  private readonly regs = new Uint8Array(REGISTER_COUNT);
  private snapshot: Uint8Array = new Uint8Array(REG_DATA_END - REG_DATA + 1);
  private dataReady = false;
  private sampleTimer: ScheduledEvent | null = null;
  private pulseTimer: ScheduledEvent | null = null;
  private readonly memory = new Uint8Array(DMP_MEMORY_BANKS * 256);
  private memoryWritten = 0;
  private fifo: number[] = [];
  private fifoCountLatch = 0;
  private dmpTimer: ScheduledEvent | null = null;
  private orientation: Quat | null = null;
  private pendingStatus = 0;

  constructor(
    id: string,
    readonly address = 0x68,
    public ax = 0,
    public ay = 0,
    public az = 1,
    public gx = 0,
    public gy = 0,
    public gz = 0,
    public temperature = 25,
  ) {
    super(id, 'mpu6050', { label: t('MPU6050 modülünün', 'MPU6050 module'), minSupply: 2.4 });
    this.int = this.addPin('INT');
    this.ad0 = this.addPin('AD0');
    this.addPin('XCL');
    this.addPin('XDA');
    this.initRegisters();
  }

  i2cAddress(): number {
    return this.address | (this.selectHigh(this.ad0) ? 1 : 0);
  }

  handleInput(action: PartInputAction, value?: number, key?: string): void {
    if (action !== 'set' || value === undefined) return;
    switch (key) {
      case 'ax':
      case 'ay':
      case 'az':
        this[key] = clamp(value, -16, 16);
        break;
      case 'gx':
      case 'gy':
      case 'gz':
        this[key] = clamp(value, -2000, 2000);
        break;
      case 'temperature':
        this.temperature = clamp(value, -40, 85);
        break;
    }
  }

  getState(): PartState {
    return { ax: this.ax, ay: this.ay, az: this.az, gx: this.gx, gy: this.gy, gz: this.gz, temperature: this.temperature, sleeping: this.sleeping, dmpRunning: this.dmpTimer !== null, fifoCount: this.fifo.length };
  }

  get sleeping(): boolean {
    return (this.regs[REG_PWR_MGMT_1] & 0x40) !== 0;
  }

  private initRegisters(): void {
    this.regs.fill(0);
    this.regs[REG_PWR_MGMT_1] = 0x40;
    this.regs[REG_WHO_AM_I] = 0x68;
    this.dataReady = false;
    this.pendingStatus = 0;
    this.fifo = [];
    this.orientation = null;
  }

  protected override onTransaction(read: boolean): void {
    super.onTransaction(read);
    this.snapshot = this.sampleRegisters();
  }

  /** Sensor output registers as one coherent sample, like the device's shadow registers while the bus is active. */
  private sampleRegisters(): Uint8Array {
    const out = new Uint8Array(REG_DATA_END - REG_DATA + 1);
    if (this.sleeping) return out;
    const standby = this.regs[REG_PWR_MGMT_2];
    const accelScale = ACCEL_LSB_PER_G[(this.regs[REG_ACCEL_CONFIG] >> 3) & 3];
    const gyroScale = GYRO_LSB_PER_DPS[(this.regs[REG_GYRO_CONFIG] >> 3) & 3];
    const tempOff = (this.regs[REG_PWR_MGMT_1] & 0x08) !== 0;
    const accel = this.correctedAccel();
    const gyro = this.correctedGyro();
    const words = [
      accel[0] * accelScale,
      accel[1] * accelScale,
      accel[2] * accelScale,
      tempOff ? 0 : (this.temperature - 36.53) * 340,
      gyro[0] * gyroScale,
      gyro[1] * gyroScale,
      gyro[2] * gyroScale,
    ];
    // PWR_MGMT_2 STBY_XA/YA/ZA (bits 5..3) and STBY_XG/YG/ZG (bits 2..0) put an axis in standby: it reads 0.
    const standbyBit = [0x20, 0x10, 0x08, 0, 0x04, 0x02, 0x01];
    words.forEach((w, i) => {
      const v = standby & standbyBit[i] ? 0 : toInt16(w);
      out[i * 2] = (v >> 8) & 0xff;
      out[i * 2 + 1] = v & 0xff;
    });
    return out;
  }

  /** The offset registers are stored but do not change the output: they cancel a real chip's bias, and the model has none. */
  private correctedAccel(): [number, number, number] {
    return [this.ax, this.ay, this.az];
  }

  private correctedGyro(): [number, number, number] {
    return [this.gx, this.gy, this.gz];
  }

  protected readRegister(reg: number): number {
    if (reg >= REG_DATA && reg <= REG_DATA_END) return this.snapshot[reg - REG_DATA];
    switch (reg) {
      case REG_INT_STATUS: {
        const status = (this.dataReady ? INT_DATA_READY : 0) | this.pendingStatus;
        this.dataReady = false;
        this.pendingStatus = 0;
        this.clearLatchedInt();
        return status;
      }
      case REG_FIFO_COUNT_H:
        this.fifoCountLatch = this.fifo.length;
        return this.fifoCountLatch >> 8;
      case REG_FIFO_COUNT_L:
        return this.fifoCountLatch & 0xff;
      case REG_FIFO_RW:
        return this.fifo.shift() ?? 0;
      case REG_MEM_RW:
        return this.accessMemory();
      default:
        return reg < REGISTER_COUNT ? this.regs[reg] : 0;
    }
  }

  /** Byte at the current memory bank/address (written when `write` is given); the address register advances within the bank. */
  private accessMemory(write?: number): number {
    const address = ((this.regs[REG_BANK_SEL] & 0x1f) << 8) | this.regs[REG_MEM_START];
    this.regs[REG_MEM_START] = (this.regs[REG_MEM_START] + 1) & 0xff;
    if (write === undefined) return this.memory[address];
    this.memory[address] = write;
    this.memoryWritten++;
    return write;
  }

  protected override nextPointer(reg: number): number {
    // FIFO_R_W and MEM_R_W are streaming ports: the register pointer stays while their internal pointer advances.
    return reg === REG_FIFO_RW || reg === REG_MEM_RW ? reg : super.nextPointer(reg);
  }

  protected writeRegister(reg: number, value: number): void {
    if (reg === REG_MEM_RW) {
      this.accessMemory(value);
      return;
    }
    if (reg >= REGISTER_COUNT || reg === REG_WHO_AM_I || (reg >= REG_DATA && reg <= REG_DATA_END) || reg === REG_INT_STATUS) return;
    if (reg === REG_FIFO_COUNT_H || reg === REG_FIFO_COUNT_L || reg === REG_FIFO_RW) return;
    if (reg === REG_PWR_MGMT_1 && value & 0x80) {
      this.initRegisters();
      this.updateSampling();
      this.updateDmp();
      return;
    }
    if (reg === REG_USER_CTRL) {
      if (value & USER_CTRL_FIFO_RESET) this.fifo = [];
      if (value & USER_CTRL_DMP_RESET) this.orientation = null;
      this.regs[reg] = value & ~0x0f; // the reset bits clear themselves
      this.updateDmp();
      return;
    }
    this.regs[reg] = value;
    if ([REG_SMPLRT_DIV, REG_CONFIG, REG_INT_ENABLE, REG_INT_PIN_CFG, REG_PWR_MGMT_1].includes(reg)) this.updateSampling();
    if (reg === REG_PWR_MGMT_1) this.updateDmp();
  }

  // --- DMP ---

  private get dmpLoaded(): boolean {
    return this.memoryWritten >= DMP_MIN_FIRMWARE_BYTES;
  }

  private get dmpPeriod(): number {
    return Math.max(MIN_SAMPLE_PERIOD, 1e9 / (DMP_BASE_RATE / (1 + this.memory[DMP_RATE_DIVISOR_ADDRESS])));
  }

  private updateDmp(): void {
    const ctrl = this.regs[REG_USER_CTRL];
    const run = this.dmpLoaded && !this.sleeping && (ctrl & (USER_CTRL_DMP_EN | USER_CTRL_FIFO_EN)) === (USER_CTRL_DMP_EN | USER_CTRL_FIFO_EN);
    if (run && !this.dmpTimer) {
      this.dmpTimer = this.sim.schedule(this.dmpPeriod, () => this.dmpTick());
    } else if (!run && this.dmpTimer) {
      this.sim.cancel(this.dmpTimer);
      this.dmpTimer = null;
    }
  }

  private dmpTick(): void {
    const period = this.dmpPeriod;
    this.dmpTimer = this.sim.schedule(period, () => this.dmpTick());
    this.fifo.push(...this.buildDmpPacket(period / 1e9));
    let status = INT_DMP;
    if (this.fifo.length > FIFO_CAPACITY) {
      this.fifo = this.fifo.slice(-FIFO_CAPACITY);
      status |= INT_FIFO_OVERFLOW;
    }
    this.pendingStatus |= status;
    this.raiseInt(status);
  }

  /** Quaternion, gyro and accelerometer words of one MotionApps 2.0 FIFO packet (42 bytes). */
  private buildDmpPacket(dt: number): number[] {
    const accel = this.correctedAccel();
    const gyro = this.correctedGyro();
    this.integrateOrientation(accel, gyro, dt);
    const out = new Array<number>(DMP_PACKET_SIZE).fill(0);
    const put32 = (offset: number, v: number) => {
      const w = Math.round(v) | 0;
      out[offset] = (w >>> 24) & 0xff;
      out[offset + 1] = (w >>> 16) & 0xff;
      out[offset + 2] = (w >>> 8) & 0xff;
      out[offset + 3] = w & 0xff;
    };
    this.orientation!.forEach((c, i) => put32(i * 4, clamp(c, -1, 1) * 2 ** 30));
    gyro.forEach((g, i) => put32(16 + i * 4, toInt16(g * DMP_GYRO_LSB_PER_DPS) * 65536));
    accel.forEach((a, i) => put32(28 + i * 4, toInt16(a * DMP_ACCEL_LSB_PER_G) * 65536));
    return out;
  }

  private integrateOrientation(accel: readonly number[], gyro: readonly number[], dt: number): void {
    if (!this.orientation) {
      this.orientation = quatFromGravity(accel[0], accel[1], accel[2]);
      return;
    }
    const [w, x, y, z] = this.orientation;
    const norm = Math.hypot(accel[0], accel[1], accel[2]);
    const rate = gyro.map((g) => (g * Math.PI) / 180);
    if (norm > 0.3) {
      // Mahony-style correction: rotate toward the measured gravity direction.
      const m = accel.map((a) => a / norm);
      const v = [2 * (x * z - w * y), 2 * (w * x + y * z), w * w - x * x - y * y + z * z];
      rate[0] += TILT_CORRECTION_GAIN * (m[1] * v[2] - m[2] * v[1]);
      rate[1] += TILT_CORRECTION_GAIN * (m[2] * v[0] - m[0] * v[2]);
      rate[2] += TILT_CORRECTION_GAIN * (m[0] * v[1] - m[1] * v[0]);
    }
    const dq = quatMultiply(this.orientation, [0, rate[0], rate[1], rate[2]]);
    this.orientation = quatNormalize([w + 0.5 * dq[0] * dt, x + 0.5 * dq[1] * dt, y + 0.5 * dq[2] * dt, z + 0.5 * dq[3] * dt]);
  }

  /** Pulses (or latches) the INT pin when one of the `status` bits is enabled in INT_ENABLE. */
  private raiseInt(status: number): void {
    if (!(this.regs[REG_INT_ENABLE] & status)) return;
    this.driveInt(true);
    if (!(this.regs[REG_INT_PIN_CFG] & 0x20)) {
      this.sim.cancel(this.pulseTimer);
      this.pulseTimer = this.sim.schedule(INT_PULSE, () => this.driveInt(false));
    }
  }

  private get samplePeriod(): number {
    const dlpf = this.regs[REG_CONFIG] & 7;
    const gyroRate = dlpf === 0 || dlpf === 7 ? 8000 : 1000;
    return Math.max(MIN_SAMPLE_PERIOD, 1e9 / (gyroRate / (1 + this.regs[REG_SMPLRT_DIV])));
  }

  /** Data-ready interrupt: a sample every period while awake and INT_ENABLE.DATA_RDY_EN is set. */
  private updateSampling(): void {
    this.sim.cancel(this.sampleTimer);
    this.sampleTimer = null;
    if (this.sleeping || !(this.regs[REG_INT_ENABLE] & (INT_DATA_READY | INT_DMP | INT_FIFO_OVERFLOW))) {
      this.int.release();
      return;
    }
    this.driveInt(false);
    if (!(this.regs[REG_INT_ENABLE] & INT_DATA_READY)) return;
    const tick = (): void => {
      this.dataReady = true;
      this.raiseInt(INT_DATA_READY);
      this.sampleTimer = this.sim.schedule(this.samplePeriod, tick);
    };
    this.sampleTimer = this.sim.schedule(this.samplePeriod, tick);
  }

  private clearLatchedInt(): void {
    if (this.regs[REG_INT_PIN_CFG] & 0x20 && this.regs[REG_INT_ENABLE]) this.driveInt(false);
  }

  private driveInt(active: boolean): void {
    const cfg = this.regs[REG_INT_PIN_CFG];
    const high = cfg & 0x80 ? !active : active;
    if (cfg & 0x40 && high) this.int.release();
    else this.int.drive(high ? this.vcc.voltage || 3.3 : 0, 100);
  }
}
