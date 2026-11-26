import { Part, Pin, Simulation, SpiTarget, isSpiTarget, sameGround, t } from '@sim/core';
import { ESP32_VCC } from './boards';

type Target = Part & SpiTarget;

export interface SpiPins {
  sck?: Pin;
  mosi?: Pin;
  miso?: Pin;
}

/**
 * One SPI host of the ESP32 (SPI2/HSPI, SPI3/VSPI; driven by QEMU through the bridge) talking to SPI targets wired to
 * the pads the firmware routed to its CLK and MOSI signals. A target is addressed while its CS net is LOW (the sketch
 * drives CS as a plain GPIO). QEMU sends a whole transaction at once, so its bytes run at a single instant of
 * simulation time (no wire timing). One instance lives as long as the board, so CS listeners survive a reset.
 */
export class Esp32SpiBus {
  private readonly selected = new Set<Target>();
  private readonly watched = new Set<Target>();

  constructor(
    private readonly sim: Simulation,
    private readonly pins: () => SpiPins,
    private readonly boardName: string,
  ) {}

  /** Shifts `bytes` out on MOSI; returns the bytes shifted in on MISO (0xff where no target answers). */
  transfer(bytes: number[]): number[] {
    this.refresh();
    const targets = [...this.selected];
    if (targets.length > 1) this.warnConflict(targets);
    const { miso } = this.pins();
    const reader = targets[0] && miso?.net && targets[0].miso.net === miso.net ? targets[0] : null;
    return bytes.map((byte) => {
      let received = 0xff;
      for (const t of targets) {
        const out = t.spiTransfer(byte & 0xff) & 0xff;
        if (t === reader) received = out;
      }
      return received;
    });
  }

  /** Finds new targets on the bus, starts watching their CS pins and syncs the selected set. */
  private refresh(): void {
    for (const part of this.sim.parts.values()) {
      if (!isSpiTarget(part) || this.watched.has(part) || !this.onBus(part)) continue;
      this.watched.add(part);
      part.cs.onChange(() => this.syncSelection(part));
    }
    for (const t of this.watched) this.syncSelection(t);
  }

  private onBus(t: Target): boolean {
    const { sck, mosi } = this.pins();
    return !!sck?.net && !!mosi?.net && t.sck.net === sck.net && t.mosi.net === mosi.net && sameGround(t.sck, sck);
  }

  private syncSelection(t: Target): void {
    const active = this.onBus(t) && !t.cs.isHigh(ESP32_VCC, true);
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
          "Her SPI cihazının CS (SS) pini ayrı bir GPIO'ya bağlanmalı. Koddaki her cihaz için pinMode(csPin, OUTPUT) yap, " +
            'başlangıçta digitalWrite(csPin, HIGH) ile hepsini kapat ve yalnızca konuşacağın cihazın CS pinini LOW yap.',
          'Each SPI device must have its CS (SS) pin wired to a separate GPIO. Call pinMode(csPin, OUTPUT) for each device, ' +
            'deselect all with digitalWrite(csPin, HIGH) at startup, and pull only the active device CS pin LOW.',
        ),
      },
    );
  }
}
