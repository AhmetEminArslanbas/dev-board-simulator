import type { RP2040 } from 'rp2040js';
import { Part, Pin, Simulation, SpiTarget, SpiTracer, isSpiTarget, sameGround, t } from '@sim/core';

type Target = Part & SpiTarget;
type RPSPI = RP2040['spi'][number];

export interface SpiPins {
  mosi?: Pin;
  miso?: Pin;
  sck?: Pin;
}

/**
 * Connects an RP2040 SPI controller to targets wired to the nets of the pins the firmware routed to it. A target is
 * addressed while its CS pin is LOW; each frame completes after the time it takes on the wire.
 * One instance lives as long as the board, so CS edge listeners survive a reset.
 */
export class SpiBus {
  private readonly selected = new Set<Target>();
  private readonly watched = new Set<Target>();
  private readonly tracer: SpiTracer;

  constructor(
    private readonly sim: Simulation,
    private readonly pins: () => SpiPins,
    private readonly vcc: number,
    private readonly boardName: string,
  ) {
    this.tracer = new SpiTracer(sim, pins, vcc);
  }

  /** Routes the (re)created SPI controller's frames through this bus. */
  attach(rp2040: RP2040, spi: RPSPI): void {
    spi.onTransmit = (value) => {
      this.refresh();
      const targets = [...this.selected];
      if (targets.length > 1) this.warnConflict(targets);
      const bytes = Math.ceil(spi.dataBits / 8);
      // clockFrequency is 0 until the firmware programs the prescaler; assume 1 MHz instead of a frame that never ends.
      const frameNs = (spi.dataBits / (spi.clockFrequency || 1_000_000)) * 1e9;
      let received = 0;
      for (let i = bytes - 1; i >= 0; i--) {
        const byte = (value >> (8 * i)) & 0xff;
        let rx = 0xff;
        targets.forEach((t, n) => {
          const out = t.spiTransfer(byte) & 0xff;
          if (n === 0) rx = t.miso.net === this.pins().miso?.net ? out : 0xff;
        });
        received = (received << 8) | rx;
        this.tracer.byte(byte, rx, frameNs / bytes);
      }
      rp2040.clock.createAlarm(() => spi.completeTransmit(received)).schedule(frameNs);
    };
  }

  /** Finds new targets on the bus, starts watching their CS pins and syncs the selected set. */
  private refresh(): void {
    for (const part of this.sim.parts.values()) {
      if (!isSpiTarget(part) || !this.onBus(part)) continue;
      if (!this.watched.has(part)) {
        this.watched.add(part);
        part.cs.onChange(() => this.syncSelection(part));
      }
    }
    for (const t of this.watched) this.syncSelection(t);
  }

  private onBus(t: Target): boolean {
    const { mosi, sck } = this.pins();
    return !!mosi && !!sck && t.mosi.net === mosi.net && t.sck.net === sck.net && sameGround(t.sck, sck);
  }

  private syncSelection(t: Target): void {
    const active = this.onBus(t) && !t.cs.isHigh(this.vcc, true);
    if (active && !this.selected.has(t)) {
      this.selected.add(t);
      t.spiSelect();
    } else if (!active && this.selected.has(t)) {
      this.selected.delete(t);
      t.spiDeselect();
    }
  }

  private warnConflict(targets: Target[]): void {
    this.sim.circuit.warn(
      `${this.boardName}:spi-conflict`,
      t(
        `SPI çakışması: aynı anda birden fazla cihazın CS pini LOW (${targets.map((t) => t.id).join(', ')}); hepsi aynı baytı alıyor ve MISO hattında çakışma var.`,
        `SPI bus conflict: multiple devices have CS LOW at the same time (${targets.map((t) => t.id).join(', ')}); all receive the same byte and contend on MISO.`,
      ),
      'warning',
      {
        partId: targets[1].id,
        hint: t(
          "Her SPI cihazının CS pini ayrı bir GPIO'ya bağlanmalı. Başlangıçta digitalWrite(csPin, HIGH) ile hepsini kapat " +
            've yalnızca konuşacağın cihazın CS pinini LOW yap.',
          'Each SPI device must have its CS pin wired to a separate GPIO. Deselect all with digitalWrite(csPin, HIGH) at startup ' +
            'and pull only the active device CS pin LOW.',
        ),
      },
    );
  }
}
