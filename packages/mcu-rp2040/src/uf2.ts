import { t } from '@sim/core';

const UF2_MAGIC_START0 = 0x0a324655;
const UF2_MAGIC_START1 = 0x9e5d5157;
const UF2_MAGIC_END = 0x0ab16f30;
const UF2_BLOCK_SIZE = 512;
const UF2_FLAG_NOT_MAIN_FLASH = 0x1;

export interface FlashSegment {
  address: number;
  data: Uint8Array;
}

/** Splits a UF2 image into its payload blocks (each carries the absolute target address). */
export function parseUf2(image: Uint8Array): FlashSegment[] {
  if (image.length % UF2_BLOCK_SIZE !== 0) {
    throw new Error(t('Geçersiz UF2 dosyası: boyut 512 baytın katı değil.', 'Invalid UF2 file: size is not a multiple of 512 bytes.'));
  }
  const view = new DataView(image.buffer, image.byteOffset, image.byteLength);
  const segments: FlashSegment[] = [];
  for (let offset = 0; offset < image.length; offset += UF2_BLOCK_SIZE) {
    const magicOk =
      view.getUint32(offset, true) === UF2_MAGIC_START0 &&
      view.getUint32(offset + 4, true) === UF2_MAGIC_START1 &&
      view.getUint32(offset + UF2_BLOCK_SIZE - 4, true) === UF2_MAGIC_END;
    if (!magicOk) throw new Error(t(`Geçersiz UF2 bloğu (ofset ${offset}).`, `Invalid UF2 block (offset ${offset}).`));
    if (view.getUint32(offset + 8, true) & UF2_FLAG_NOT_MAIN_FLASH) continue;
    const size = view.getUint32(offset + 16, true);
    segments.push({
      address: view.getUint32(offset + 12, true),
      data: image.slice(offset + 32, offset + 32 + size),
    });
  }
  return segments;
}
