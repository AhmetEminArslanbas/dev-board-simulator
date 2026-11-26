import type { Simulation } from './simulation';

/** Canvas scale: 1 px = 1 cm, so 100 px = 1 m. */
export const RADIO_PX_PER_METER = 100;

/**
 * Indoor log-distance path loss at 2.4 GHz: PL(d) = PL0 + 10 * n * log10(d / 1 m).
 * PL0 = 40 dB is the free-space loss at 1 m (20 * log10(4 * pi / lambda), lambda = 12.5 cm);
 * n = 2.7 models walls and furniture (free space is 2.0, dense office 3-4).
 */
export const PATH_LOSS_AT_1M_DB = 40;
export const PATH_LOSS_EXPONENT = 2.7;
/** Closer than this the formula is meaningless (near field); distances are clamped. */
const MIN_DISTANCE_M = 0.01;
/** Above sensitivity + this margin every frame arrives; below it the success chance falls linearly to 0 at sensitivity. */
export const FADE_MARGIN_DB = 6;
/** Path loss exponent below 2 GHz (433/868 MHz, open terrain: 2.2-2.5; free space is 2.0). */
export const SUBGHZ_PATH_LOSS_EXPONENT = 2.4;
/** Carrier detect threshold of the nRF24 RPD register. */
export const CARRIER_DETECT_DBM = -64;

/** Log-distance path loss; below 2 GHz the 1 m reference is the free-space loss at that frequency. */
export function pathLossDb(freqMHz: number, distanceM: number): number {
  if (freqMHz >= 2000) return PATH_LOSS_AT_1M_DB + 10 * PATH_LOSS_EXPONENT * Math.log10(distanceM);
  return 20 * Math.log10(freqMHz) - 27.55 + 10 * SUBGHZ_PATH_LOSS_EXPONENT * Math.log10(distanceM);
}

export interface RadioPosition {
  /** Canvas px (1 px = 1 cm). */
  x: number;
  y: number;
}

/** What goes through the air. `payload` is opaque to the medium (each radio chip defines its own packet). */
export interface RadioFrame {
  /** Centre frequency in MHz; only exactly equal frequencies hear or disturb each other. */
  freqMHz: number;
  dataRateBps: number;
  txPowerDbm: number;
  payload: unknown;
}

export interface RadioNode {
  readonly id: string;
  readonly canvasPosition: RadioPosition;
  /** Extra virtual distance in metres added on top of the canvas distance (long-range experiments). */
  readonly extraDistanceM: number;
  /** Weakest signal the receiver can still decode with its current settings. */
  readonly rxSensitivityDbm: number;
  /** True when the radio is in RX mode, tuned to the frame's frequency/rate and willing to take this kind of frame. */
  canReceive(frame: RadioFrame): boolean;
  /** A frame arrived intact at the end of its airtime. */
  receive(frame: RadioFrame, rssiDbm: number): void;
  /** A frame this node can receive just started on the air (preamble lock); `rssiDbm` is its strength here. */
  onFrameStart?(frame: RadioFrame, rssiDbm: number): void;
  /** A continuous carrier (see `RadioMedium.setCarrier`) started, stopped or changed somewhere. */
  carrierChanged?(): void;
}

/** A transmitter that keeps its carrier on until switched off (OOK: the data is the carrier on/off pattern). */
export interface Carrier {
  freqMHz: number;
  txPowerDbm: number;
}

export interface RadioStats {
  /** Frames this node transmitted. */
  sent: number;
  /** Frames delivered to this node. */
  received: number;
  /** Frames this node was listening for that arrived too weak. */
  lost: number;
  /** Frames this node transmitted that overlapped another transmission on the same frequency. */
  collided: number;
  lastRssiDbm: number | null;
}

interface Transmission {
  sender: RadioNode;
  frame: RadioFrame;
  start: number;
  end: number;
  collided: boolean;
  listeners: Set<RadioNode>;
}

/** Deterministic PRNG (mulberry32) so lossy-link tests are repeatable. */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Shared air between all radios of one simulation. A frame is delivered when its airtime ends (propagation delay is
 * negligible: 300 m = 1 us). Receivers must listen on the same frequency and data rate both when the frame starts and
 * when it ends. Two overlapping frames on one frequency destroy each other everywhere (no capture effect).
 * Other chips (HC-05, LoRa, 433 MHz) implement `RadioNode` and use their own `freqMHz` / `payload`.
 */
export class RadioMedium {
  private readonly nodes = new Map<string, RadioNode>();
  private readonly stats = new Map<string, RadioStats>();
  private readonly active = new Set<Transmission>();
  private readonly carriers = new Map<RadioNode, Carrier>();
  private readonly random: () => number;

  constructor(
    private readonly sim: Simulation,
    seed = 1,
  ) {
    this.random = mulberry32(seed);
  }

  register(node: RadioNode): void {
    this.nodes.set(node.id, node);
    this.stats.set(node.id, { sent: 0, received: 0, lost: 0, collided: 0, lastRssiDbm: null });
  }

  getStats(node: RadioNode): RadioStats {
    return this.stats.get(node.id) ?? { sent: 0, received: 0, lost: 0, collided: 0, lastRssiDbm: null };
  }

  distanceM(a: RadioNode, b: RadioNode): number {
    const px = Math.hypot(a.canvasPosition.x - b.canvasPosition.x, a.canvasPosition.y - b.canvasPosition.y);
    return Math.max(MIN_DISTANCE_M, px / RADIO_PX_PER_METER + a.extraDistanceM + b.extraDistanceM);
  }

  rssiDbm(from: RadioNode, to: RadioNode, txPowerDbm: number, freqMHz = 2400): number {
    return txPowerDbm - pathLossDb(freqMHz, this.distanceM(from, to));
  }

  /** Strongest signal (dBm) of transmissions currently on `freqMHz` as heard by `node`; -Infinity when quiet. */
  carrierDbm(node: RadioNode, freqMHz: number): number {
    let best = Number.NEGATIVE_INFINITY;
    for (const tx of this.active) {
      if (tx.sender === node || tx.frame.freqMHz !== freqMHz) continue;
      best = Math.max(best, this.rssiDbm(tx.sender, node, tx.frame.txPowerDbm, freqMHz));
    }
    for (const [sender, carrier] of this.carriers) {
      if (sender === node || carrier.freqMHz !== freqMHz) continue;
      best = Math.max(best, this.rssiDbm(sender, node, carrier.txPowerDbm, freqMHz));
    }
    return best;
  }

  /** Switches the continuous carrier of `sender` on (or off with `null`) and tells every other node. */
  setCarrier(sender: RadioNode, carrier: Carrier | null): void {
    if (carrier) this.carriers.set(sender, carrier);
    else if (!this.carriers.delete(sender)) return;
    for (const node of this.nodes.values()) if (node !== sender) node.carrierChanged?.();
  }

  /** Puts a frame on the air now; `onDone` runs after the frame was delivered (or lost) at the end of its airtime. */
  transmit(sender: RadioNode, frame: RadioFrame, airtimeNs: number, onDone?: () => void): void {
    const start = this.sim.now;
    const tx: Transmission = { sender, frame, start, end: start + airtimeNs, collided: false, listeners: new Set() };
    for (const other of this.active) {
      if (other.frame.freqMHz === frame.freqMHz && other.end > start) {
        other.collided = true;
        tx.collided = true;
      }
    }
    for (const node of this.nodes.values()) {
      if (node === sender || !node.canReceive(frame)) continue;
      tx.listeners.add(node);
      node.onFrameStart?.(frame, this.rssiDbm(sender, node, frame.txPowerDbm, frame.freqMHz));
    }
    this.active.add(tx);
    this.stats.get(sender.id)!.sent++;
    this.sim.scheduleAt(tx.end, () => {
      this.active.delete(tx);
      this.deliver(tx);
      onDone?.();
    });
  }

  private deliver(tx: Transmission): void {
    if (tx.collided) {
      this.stats.get(tx.sender.id)!.collided++;
      return;
    }
    for (const node of tx.listeners) {
      if (!node.canReceive(tx.frame)) continue;
      const stats = this.stats.get(node.id)!;
      const rssi = this.rssiDbm(tx.sender, node, tx.frame.txPowerDbm, tx.frame.freqMHz);
      stats.lastRssiDbm = rssi;
      const margin = rssi - node.rxSensitivityDbm;
      if (margin < 0 || this.random() >= Math.min(1, margin / FADE_MARGIN_DB)) {
        stats.lost++;
        continue;
      }
      stats.received++;
      node.receive(tx.frame, rssi);
    }
  }
}
