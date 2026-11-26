import { Part, PartState, SpiTarget, ms, t } from '@sim/core';
import { hasSource, warnUnpowered, watchSupply } from './diagnostics';
import { SECTOR_SIZE, SdFileInfo, SparseDisk, formatFat16, listRootFiles } from './fat16';

const DISK_SECTORS = 65_536; // 32 MB
const MIN_SUPPLY = 2.7;
const R1_IDLE = 0x01;
const R1_ILLEGAL = 0x04;
const R1_PARAMETER = 0x40;
const TOKEN_BLOCK = 0xfe;
const TOKEN_MULTI_WRITE = 0xfc;
const TOKEN_STOP_TRAN = 0xfd;
const DATA_ACCEPTED = 0x05;
const INIT_TIME = ms(5);
const WRITE_BUSY = ms(1);
const OCR_SDHC = [0xc0, 0xff, 0x80, 0x00];

function crc16(data: ArrayLike<number>): number {
  let crc = 0;
  for (let i = 0; i < data.length; i++) {
    crc ^= data[i] << 8;
    for (let b = 0; b < 8; b++) crc = crc & 0x8000 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff;
  }
  return crc;
}

type Receive = 'command' | 'single-token' | 'multi-token' | 'data';

/**
 * microSD card module in SPI mode: CMD0/8/55/ACMD41/58/16, single block CMD17/CMD24, multi block CMD18/CMD25 with
 * CMD12 / stop token, CMD9/10/13/59. The card is SDHC (block addressing) with a 32 MB sparse FAT16 image kept in memory.
 * Command and data CRCs are not checked (CRC is optional in SPI mode); data CRC16 is sent. Not modelled: SD speed
 * classes, write protection, erase commands, other file systems. Contents are lost when the simulation restarts.
 */
export class SdCardModule extends Part implements SpiTarget {
  readonly cs = this.addPin('CS');
  readonly sck = this.addPin('SCK');
  readonly mosi = this.addPin('MOSI');
  readonly miso = this.addPin('MISO');
  readonly vcc = this.addPin('VCC');
  readonly gnd = this.addPin('GND');

  readonly disk = new SparseDisk(DISK_SECTORS);
  private idle = true;
  private firstInit = -1;
  private appCommand = false;
  private receive: Receive = 'command';
  private command: number[] = [];
  private out: number[] = [];
  private outPos = 0;
  private streamLba = -1;
  private writeLba = 0;
  private multiWrite = false;
  private dataBuffer: number[] = [];
  private busyUntil = 0;
  private filesCache: { version: number; files: SdFileInfo[] } | null = null;
  private reads = 0;
  private writes = 0;

  constructor(id: string) {
    super(id, 'sd-card');
    watchSupply(this, this.vcc, this.gnd, { name: t('SD kart modülü', 'SD card module'), max: Infinity, current: 0.02 });
    formatFat16(this.disk);
  }

  protected onAttach(): void {
    this.sim.schedule(ms(10), () => {
      if (!this.powered) warnUnpowered(this, t('SD kart modülünün', 'SD card module'), 'VCC', '5V');
    });
  }

  get powered(): boolean {
    const g = Number.isNaN(this.gnd.voltage) ? 0 : this.gnd.voltage;
    const v = this.vcc.voltage - g;
    return hasSource(this.vcc) && !this.gnd.floating && !Number.isNaN(v) && g < 0.8 && v > MIN_SUPPLY;
  }

  getState(): PartState {
    if (!this.filesCache || this.filesCache.version !== this.disk.version) {
      this.filesCache = { version: this.disk.version, files: listRootFiles(this.disk) };
    }
    return {
      powered: this.powered,
      initialized: !this.idle,
      files: this.filesCache.files,
      reads: this.reads,
      writes: this.writes,
      capacityMb: (DISK_SECTORS * SECTOR_SIZE) / 1_048_576,
    };
  }

  // --- SpiTarget ---

  spiSelect(): void {
    this.resetTransaction();
  }

  spiDeselect(): void {
    this.resetTransaction();
  }

  spiTransfer(byte: number): number {
    if (!this.powered) return 0xff;
    const out = this.nextOutput();
    this.consume(byte);
    return out;
  }

  private resetTransaction(): void {
    this.receive = 'command';
    this.command = [];
    this.out = [];
    this.outPos = 0;
    this.streamLba = -1;
  }

  private nextOutput(): number {
    if (this.outPos >= this.out.length && this.streamLba >= 0) this.queueStreamBlock();
    if (this.outPos < this.out.length) {
      const value = this.out[this.outPos++];
      if (this.outPos >= this.out.length) {
        this.out = [];
        this.outPos = 0;
      }
      return value;
    }
    return this.sim.now < this.busyUntil ? 0x00 : 0xff;
  }

  private queue(...bytes: number[]): void {
    this.out.push(...bytes);
  }

  private consume(byte: number): void {
    switch (this.receive) {
      case 'command':
        this.consumeCommand(byte);
        break;
      case 'single-token':
        if (byte === TOKEN_BLOCK) this.beginData('data');
        break;
      case 'multi-token':
        if (byte === TOKEN_MULTI_WRITE) this.beginData('data');
        else if (byte === TOKEN_STOP_TRAN) this.endMultiWrite();
        break;
      case 'data':
        this.dataBuffer.push(byte);
        if (this.dataBuffer.length === SECTOR_SIZE + 2) this.finishBlockWrite();
        break;
    }
  }

  private consumeCommand(byte: number): void {
    if (this.command.length === 0 && (byte & 0xc0) !== 0x40) return;
    this.command.push(byte);
    if (this.command.length < 6) return;
    const [first, a, b, c, d] = this.command;
    this.command = [];
    this.execute(first & 0x3f, ((a << 24) | (b << 16) | (c << 8) | d) >>> 0);
  }

  private beginData(next: Receive): void {
    this.receive = next;
    this.dataBuffer = [];
  }

  private r1(): number {
    return this.idle ? R1_IDLE : 0;
  }

  private respond(...bytes: number[]): void {
    this.out = [0xff, ...bytes];
    this.outPos = 0;
  }

  // --- commands ---

  private execute(cmd: number, arg: number): void {
    const wasApp = this.appCommand;
    this.appCommand = false;
    this.streamLba = -1;
    if (wasApp && cmd === 41) return this.acmd41();
    switch (cmd) {
      case 0:
        this.idle = true;
        this.firstInit = -1;
        return this.respond(R1_IDLE);
      case 8:
        return this.respond(this.r1(), 0x00, 0x00, (arg >> 8) & 0x0f, arg & 0xff);
      case 9:
      case 10:
        return this.registerBlock(cmd);
      case 12:
        return this.respond(0x00, 0x00);
      case 13:
        return this.respond(this.r1(), 0x00);
      case 16:
        return this.respond(this.r1() | (arg === SECTOR_SIZE ? 0 : R1_PARAMETER));
      case 17:
      case 18:
        return this.startRead(cmd, arg);
      case 23:
      case 59:
        return this.respond(this.r1());
      case 24:
      case 25:
        return this.startWrite(cmd, arg);
      case 55:
        this.appCommand = true;
        return this.respond(this.r1());
      case 58:
        return this.respond(this.r1(), ...OCR_SDHC);
      default:
        if (wasApp && (cmd === 22 || cmd === 23)) return this.respond(this.r1());
        return this.respond(this.r1() | R1_ILLEGAL);
    }
  }

  private acmd41(): void {
    if (this.firstInit < 0) this.firstInit = this.sim.now;
    if (this.sim.now - this.firstInit >= INIT_TIME) this.idle = false;
    this.respond(this.r1());
  }

  private registerBlock(cmd: number): void {
    if (this.idle && cmd === 9) return this.respond(this.r1() | R1_ILLEGAL);
    const sectors = DISK_SECTORS / 1024 - 1; // CSD v2: capacity = (C_SIZE + 1) * 512 KB
    const data =
      cmd === 9
        ? [0x40, 0x0e, 0x00, 0x32, 0x5b, 0x59, 0x00, (sectors >> 16) & 0x3f, (sectors >> 8) & 0xff, sectors & 0xff, 0x7f, 0x80, 0x0a, 0x40, 0x00, 0x01]
        : [0x03, 0x53, 0x44, 0x53, 0x49, 0x4d, 0x30, 0x10, 0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x0a, 0x01];
    const crc = crc16(data);
    this.respond(this.r1(), 0xff, TOKEN_BLOCK, ...data, crc >> 8, crc & 0xff);
  }

  private validBlock(lba: number): boolean {
    return !this.idle && lba < this.disk.sectorCount;
  }

  private startRead(cmd: number, lba: number): void {
    if (!this.validBlock(lba)) return this.respond(this.idle ? this.r1() | R1_ILLEGAL : R1_PARAMETER);
    this.respond(0x00);
    if (cmd === 17) this.queueBlock(lba);
    else this.streamLba = lba;
  }

  private queueBlock(lba: number): void {
    const sector = this.disk.read(lba);
    const crc = crc16(sector);
    this.queue(0xff, TOKEN_BLOCK, ...sector, crc >> 8, crc & 0xff);
    this.reads++;
  }

  private queueStreamBlock(): void {
    if (this.streamLba >= this.disk.sectorCount) {
      this.streamLba = -1;
      return;
    }
    this.queueBlock(this.streamLba++);
  }

  private startWrite(cmd: number, lba: number): void {
    if (!this.validBlock(lba)) return this.respond(this.idle ? this.r1() | R1_ILLEGAL : R1_PARAMETER);
    this.writeLba = lba;
    this.respond(0x00);
    this.multiWrite = cmd === 25;
    this.receive = this.multiWrite ? 'multi-token' : 'single-token';
  }

  private finishBlockWrite(): void {
    const accepted = this.writeLba < this.disk.sectorCount;
    if (accepted) {
      this.disk.write(this.writeLba, this.dataBuffer.slice(0, SECTOR_SIZE));
      this.writes++;
    }
    this.writeLba++;
    this.dataBuffer = [];
    this.out = [DATA_ACCEPTED];
    this.outPos = 0;
    this.busyUntil = this.sim.now + WRITE_BUSY;
    this.receive = this.multiWrite ? 'multi-token' : 'command';
  }

  private endMultiWrite(): void {
    this.busyUntil = this.sim.now + WRITE_BUSY;
    this.receive = 'command';
  }
}
