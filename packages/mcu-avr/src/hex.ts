/** Loads an Intel HEX image into `target` (byte-addressed flash). */
export function loadHex(source: string, target: Uint8Array): void {
  let base = 0;
  for (const raw of source.split('\n')) {
    const line = raw.trim();
    if (!line.startsWith(':')) continue;
    const bytes = Uint8Array.from(line.slice(1).match(/../g)!.map((h) => parseInt(h, 16)));
    const count = bytes[0];
    const address = (bytes[1] << 8) | bytes[2];
    const type = bytes[3];
    let checksum = 0;
    for (const b of bytes) checksum = (checksum + b) & 0xff;
    if (checksum !== 0) throw new Error(`HEX checksum error: ${line}`);
    switch (type) {
      case 0x00:
        target.set(bytes.subarray(4, 4 + count), base + address);
        break;
      case 0x01:
        return;
      case 0x02:
        base = ((bytes[4] << 8) | bytes[5]) << 4;
        break;
      case 0x04:
        base = ((bytes[4] << 8) | bytes[5]) << 16;
        break;
      default:
        break; // start address records are irrelevant for AVR
    }
  }
}
