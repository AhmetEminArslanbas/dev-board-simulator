/**
 * Peripheral bridge between the patched QEMU (`tools/qemu-patches/0001-sim-bridge.patch`) and the simulator.
 * Mirror of `include/hw/gpio/esp_sim_bridge.h` on the QEMU side; keep both in sync.
 *
 * A byte stream of fixed 16-byte little-endian frames:
 *   0 u8 type · 1 u8 pin · 2 u8 flags · 3 u8 extra · 4 u32 arg · 8 u64 time (QEMU virtual ns)
 *
 * QEMU -> simulator: HELLO (arg = version, pin = GPIO count), PIN (pad state changed at `time`; with PIN_PERIPH
 * `arg` is the GPIO matrix output signal), SYNC (all frames up to `time` sent; one per quantum),
 * LEDC (channel `pin`: arg = period ns or 0 for a constant level, bytes 2–3 = u16 high fraction),
 * I2C (one step on controller `pin`: flags = op | I2C_ACK_CHECK, extra = command index, arg = byte;
 * EXEC ends a batch and QEMU waits for the answer),
 * ADC (oneshot conversion on pad `pin`: flags = attenuation 0..3, extra = unit 1/2, arg = channel; QEMU waits),
 * SPI (host `pin` 2/3: DATA = `extra` MOSI bytes in `arg`, low byte first; EXEC = end of a transaction, arg = byte
 * count, with SPI_REPLY QEMU waits for the MISO bytes), IN_ROUTE (pad `pin` feeds input signal `arg`; pin 0xff: none;
 * IO_MUX UART pads count as routed), UART (UART `pin` 1/2: arg = baud, flags carry the frame format (UART_PARITY…);
 * with UART_TX `extra` is a byte whose start bit begins at `time`, paced by QEMU; otherwise only the line settings
 * changed), RMT (channel `pin`: DATA = one RMT RAM word
 * in `arg`; SEND = the words since the previous SEND form a chunk that follows the previous chunk without a gap, the
 * first one at `time`; arg = tick in ps, extra = idle level, RMT_LAST: back to idle after it).
 * Simulator -> QEMU: INPUT (net level of a pin), GRANT (QEMU may run until `time`, then pauses itself),
 * I2C_DATA (one read byte in `arg`), I2C_DONE (flags = I2C_NACK, extra = command index of the NACK),
 * HOLD (flags = 1: user pause, grants no longer restart QEMU; 0: released), ADC_DATA (12-bit reading in `arg`),
 * SPI_DATA (`extra` MISO bytes in `arg`, one per byte sent), SPI_DONE (end of the MISO answer),
 * UART_RX (byte in `arg` received on the RX pad of UART `pin`).
 * Mailbox (firmware <-> simulator requests, see `mailbox.ts`): MBOX from QEMU (pin = operation; DATA: `extra` request
 * bytes in `arg`; CALL: end of the request, arg = length, QEMU waits); answers MBOX_DATA (`extra` bytes in `arg`) and
 * MBOX_DONE (arg = status, int32); MBOX_NOTIFY (arg = bits OR-ed into the firmware's PENDING register).
 */
export const BRIDGE_VERSION = 6;
export const FRAME_SIZE = 16;

export const MSG_HELLO = 0x01;
export const MSG_PIN = 0x02;
export const MSG_SYNC = 0x03;
export const MSG_LEDC = 0x04;
export const MSG_I2C = 0x05;
export const MSG_ADC = 0x06;
export const MSG_SPI = 0x07;
export const MSG_IN_ROUTE = 0x08;
export const MSG_UART = 0x09;
export const MSG_RMT = 0x0a;
export const MSG_MBOX = 0x0b;
export const MSG_INPUT = 0x81;
export const MSG_GRANT = 0x82;
export const MSG_I2C_DATA = 0x83;
export const MSG_I2C_DONE = 0x84;
export const MSG_HOLD = 0x85;
export const MSG_ADC_DATA = 0x86;
export const MSG_SPI_DATA = 0x87;
export const MSG_SPI_DONE = 0x88;
export const MSG_UART_RX = 0x89;
export const MSG_MBOX_DATA = 0x8a;
export const MSG_MBOX_DONE = 0x8b;
export const MSG_MBOX_NOTIFY = 0x8c;

/** PIN flags */
export const PIN_LEVEL = 1 << 0;
export const PIN_OUTPUT = 1 << 1;
export const PIN_PULLUP = 1 << 2;
export const PIN_PULLDOWN = 1 << 3;
export const PIN_OPEN_DRAIN = 1 << 4;
/** Output driven by the peripheral signal in `arg` (GPIO matrix). */
export const PIN_PERIPH = 1 << 5;
export const PIN_INVERT = 1 << 6;

/** INPUT flags */
export const IN_LEVEL = 1 << 0;
/** Answer to a PIN frame: the level already reflects the new pad configuration. */
export const IN_REPLY = 1 << 1;

/** I2C ops (low bits of the flags) */
export const I2C_OP_START = 1;
export const I2C_OP_WRITE = 2;
export const I2C_OP_READ = 3;
export const I2C_OP_STOP = 4;
export const I2C_OP_EXEC = 5;
export const I2C_OP_MASK = 0x7f;
/** The step stops the command list when not acknowledged. */
export const I2C_ACK_CHECK = 1 << 7;
/** I2C_DONE flag */
export const I2C_NACK = 1 << 0;

/** SPI ops (low bits of the flags) */
export const SPI_OP_DATA = 1;
export const SPI_OP_EXEC = 2;
export const SPI_OP_MASK = 0x7f;
/** EXEC: QEMU waits for the MISO bytes. */
export const SPI_REPLY = 1 << 7;
/** IN_ROUTE pin of a signal no pad feeds. */
export const IN_ROUTE_NONE = 0xff;

/** UART flag: `extra` carries a TX byte. */
export const UART_TX = 1 << 0;
/** UART frame format flags, sent with every UART frame (8 data bits always). */
export const UART_PARITY = 1 << 1;
export const UART_PARITY_ODD = 1 << 2;
export const UART_STOP2 = 1 << 3;
export const UART_RX_INV = 1 << 4;
export const UART_TX_INV = 1 << 5;

/** RMT ops (low bits of the flags) */
export const RMT_OP_DATA = 1;
export const RMT_OP_SEND = 2;
export const RMT_OP_MASK = 0x7f;
/** SEND: the transmission ends after this chunk. */
export const RMT_LAST = 1 << 7;

/** MBOX ops (flags) */
export const MBOX_OP_DATA = 1;
export const MBOX_OP_CALL = 2;

/** ESP32 GPIO matrix output signals (soc/gpio_sig_map.h). */
export const SIG_LEDC_HS0 = 71;
export const SIG_LEDC_LS7 = 86;
export const SIG_I2C = [
  { scl: 29, sda: 30 },
  { scl: 95, sda: 96 },
];
/** SPI hosts by number (2 = HSPI, 3 = VSPI): CLK and MOSI are output signals, MISO an input signal. */
export const SIG_SPI: Record<number, { sck: number; mosi: number; miso: number }> = {
  2: { sck: 8, miso: 9, mosi: 10 },
  3: { sck: 63, miso: 64, mosi: 65 },
};
/** UART1/UART2: the TX output and RX input signals share one number. */
export const SIG_UART: Record<number, number> = { 1: 17, 2: 198 };
/** RMT channel n drives output signal SIG_RMT_OUT0 + n. */
export const SIG_RMT_OUT0 = 87;
export const RMT_CHANNELS = 8;

export interface BridgeFrame {
  type: number;
  pin: number;
  flags: number;
  extra: number;
  arg: number;
  /** QEMU_CLOCK_VIRTUAL in ns. */
  time: number;
}

export function encodeFrame(type: number, pin: number, flags: number, time: number, arg = 0, extra = 0): Uint8Array {
  const bytes = new Uint8Array(FRAME_SIZE);
  const view = new DataView(bytes.buffer);
  view.setUint8(0, type);
  view.setUint8(1, pin);
  view.setUint8(2, flags);
  view.setUint8(3, extra);
  view.setUint32(4, arg, true);
  view.setBigUint64(8, BigInt(Math.max(0, Math.floor(time))), true);
  return bytes;
}

/** Splits the incoming byte stream (arbitrary chunking) into frames. */
export class FrameDecoder {
  private readonly partial = new Uint8Array(FRAME_SIZE);
  private partialLength = 0;

  push(chunk: Uint8Array, onFrame: (frame: BridgeFrame) => void): void {
    let offset = 0;
    if (this.partialLength) {
      const n = Math.min(FRAME_SIZE - this.partialLength, chunk.length);
      this.partial.set(chunk.subarray(0, n), this.partialLength);
      this.partialLength += n;
      offset = n;
      if (this.partialLength < FRAME_SIZE) return;
      this.partialLength = 0;
      onFrame(decode(this.partial, 0));
    }
    for (; offset + FRAME_SIZE <= chunk.length; offset += FRAME_SIZE) onFrame(decode(chunk, offset));
    if (offset < chunk.length) {
      this.partial.set(chunk.subarray(offset));
      this.partialLength = chunk.length - offset;
    }
  }
}

function decode(bytes: Uint8Array, offset: number): BridgeFrame {
  const view = new DataView(bytes.buffer, bytes.byteOffset + offset, FRAME_SIZE);
  return {
    type: view.getUint8(0),
    pin: view.getUint8(1),
    flags: view.getUint8(2),
    extra: view.getUint8(3),
    arg: view.getUint32(4, true),
    time: Number(view.getBigUint64(8, true)),
  };
}
