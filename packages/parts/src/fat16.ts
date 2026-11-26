export const SECTOR_SIZE = 512;

/** Sector store that only keeps written sectors; everything else reads as zeros. */
export class SparseDisk {
  private readonly sectors = new Map<number, Uint8Array>();
  /** Bumped on every write so callers can cache derived data. */
  version = 0;

  constructor(readonly sectorCount: number) {}

  read(lba: number): Uint8Array {
    return this.sectors.get(lba) ?? new Uint8Array(SECTOR_SIZE);
  }

  write(lba: number, data: ArrayLike<number>): void {
    const sector = new Uint8Array(SECTOR_SIZE);
    sector.set(Array.from(data).slice(0, SECTOR_SIZE));
    this.sectors.set(lba, sector);
    this.version++;
  }

  get usedSectors(): number {
    return this.sectors.size;
  }
}

const PARTITION_START = 2048;
const SECTORS_PER_CLUSTER = 4;
const ROOT_ENTRIES = 512;
const FAT_COUNT = 2;
const RESERVED_SECTORS = 1;
const ROOT_SECTORS = (ROOT_ENTRIES * 32) / SECTOR_SIZE;

const put16 = (buf: Uint8Array, offset: number, value: number): void => {
  buf[offset] = value & 0xff;
  buf[offset + 1] = (value >> 8) & 0xff;
};

const put32 = (buf: Uint8Array, offset: number, value: number): void => {
  put16(buf, offset, value & 0xffff);
  put16(buf, offset + 2, value >>> 16);
};

const putText = (buf: Uint8Array, offset: number, text: string): void => {
  for (let i = 0; i < text.length; i++) buf[offset + i] = text.charCodeAt(i);
};

const get16 = (buf: Uint8Array, offset: number): number => buf[offset] | (buf[offset + 1] << 8);
const get32 = (buf: Uint8Array, offset: number): number => (get16(buf, offset) | (get16(buf, offset + 2) << 16)) >>> 0;

/** Writes an MBR with one FAT16 partition and an empty FAT16 volume (2 KB clusters). Fits cards of ~32 MB. */
export function formatFat16(disk: SparseDisk, volumeLabel = 'NO NAME'): void {
  const partitionSectors = disk.sectorCount - PARTITION_START;
  let fatSectors = 1;
  let clusters = 0;
  for (let i = 0; i < 4; i++) {
    clusters = Math.floor((partitionSectors - RESERVED_SECTORS - ROOT_SECTORS - FAT_COUNT * fatSectors) / SECTORS_PER_CLUSTER);
    fatSectors = Math.ceil(((clusters + 2) * 2) / SECTOR_SIZE);
  }
  if (clusters < 4085 || clusters > 65524) throw new Error(`Disk size ${disk.sectorCount} sectors is not suited for FAT16`);

  const mbr = new Uint8Array(SECTOR_SIZE);
  mbr.set([0x00, 0xfe, 0xff, 0xff, 0x06, 0xfe, 0xff, 0xff], 0x1be);
  put32(mbr, 0x1be + 8, PARTITION_START);
  put32(mbr, 0x1be + 12, partitionSectors);
  mbr.set([0x55, 0xaa], 510);
  disk.write(0, mbr);

  const vbr = new Uint8Array(SECTOR_SIZE);
  vbr.set([0xeb, 0x3c, 0x90]);
  putText(vbr, 3, 'MSDOS5.0');
  put16(vbr, 11, SECTOR_SIZE);
  vbr[13] = SECTORS_PER_CLUSTER;
  put16(vbr, 14, RESERVED_SECTORS);
  vbr[16] = FAT_COUNT;
  put16(vbr, 17, ROOT_ENTRIES);
  put16(vbr, 19, partitionSectors < 65536 ? partitionSectors : 0);
  vbr[21] = 0xf8;
  put16(vbr, 22, fatSectors);
  put16(vbr, 24, 63);
  put16(vbr, 26, 255);
  put32(vbr, 28, PARTITION_START);
  put32(vbr, 32, partitionSectors < 65536 ? 0 : partitionSectors);
  vbr[36] = 0x80;
  vbr[38] = 0x29;
  put32(vbr, 39, 0x51d0a7e3);
  putText(vbr, 43, volumeLabel.padEnd(11, ' ').slice(0, 11));
  putText(vbr, 54, 'FAT16   ');
  vbr.set([0x55, 0xaa], 510);
  disk.write(PARTITION_START, vbr);

  const fatStart = PARTITION_START + RESERVED_SECTORS;
  const fatHead = new Uint8Array(SECTOR_SIZE);
  fatHead.set([0xf8, 0xff, 0xff, 0xff]);
  for (let f = 0; f < FAT_COUNT; f++) disk.write(fatStart + f * fatSectors, fatHead);
  disk.version = 0;
}

export interface SdFileInfo {
  name: string;
  size: number;
}

/** Files (not directories) in the root directory of the first FAT16 partition. */
export function listRootFiles(disk: SparseDisk): SdFileInfo[] {
  const mbr = disk.read(0);
  const start = get32(mbr, 0x1be + 8);
  if (start === 0) return [];
  const vbr = disk.read(start);
  const rootEntries = get16(vbr, 17);
  const rootStart = start + get16(vbr, 14) + vbr[16] * get16(vbr, 22);
  const files: SdFileInfo[] = [];
  for (let s = 0; s < (rootEntries * 32) / SECTOR_SIZE; s++) {
    const sector = disk.read(rootStart + s);
    for (let e = 0; e < SECTOR_SIZE; e += 32) {
      if (sector[e] === 0x00) return files;
      const attr = sector[e + 11];
      if (sector[e] === 0xe5 || (attr & 0x0f) === 0x0f || attr & 0x18) continue;
      files.push({ name: shortName(sector, e), size: get32(sector, e + 28) });
    }
  }
  return files;
}

function shortName(entry: Uint8Array, offset: number): string {
  const part = (from: number, length: number, lower: boolean): string => {
    const text = String.fromCharCode(...entry.subarray(offset + from, offset + from + length)).trimEnd();
    return lower ? text.toLowerCase() : text;
  };
  const flags = entry[offset + 12];
  const base = part(0, 8, (flags & 0x08) !== 0);
  const ext = part(8, 3, (flags & 0x10) !== 0);
  return ext ? `${base}.${ext}` : base;
}
