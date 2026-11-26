import type { AVRSPI, CPU } from 'avr8js';
import { Part, Pin, Simulation, SpiTarget, SpiTracer, isSpiTarget, sameGround, t } from '@sim/core';

type Target = Part & SpiTarget;

/**
 * Connects the AVR hardware SPI to targets wired to the board's MOSI/SCK nets. A target is addressed while its CS
 * pin is LOW; each byte completes after the time it takes on the wire (8 SCK cycles at the configured clock).
 * One instance lives as long as the board, so CS edge listeners survive a reset.
 */
export class SpiBus {
  private readonly selected = new Set<Target>();
  private readonly watched = new Set<Target>();
  private readonly tracer: SpiTracer;

  constructor(
    private readonly sim: Simulation,
    private readonly mosi: Pin,
    private readonly miso: Pin,
    private readonly sck: Pin,
    private readonly vcc: number,
    private readonly boardName: string,
  ) {
    this.tracer = new SpiTracer(sim, () => ({ mosi, miso, sck }), vcc);
    sim.schedule(0, () => this.refresh());
  }

  /** Routes the (re)created SPI peripheral's bytes through this bus. */
  attach(cpu: CPU, spi: AVRSPI, cpuHz: number): void {
    spi.onByte = (value) => {
      this.refresh();
      const targets = [...this.selected];
      if (targets.length > 1) this.warnConflict(targets);
      let received = 0xff;
      targets.forEach((t, i) => {
        const out = t.spiTransfer(value) & 0xff;
        if (i === 0) received = t.miso.net === this.miso.net ? out : 0xff;
      });
      this.tracer.byte(value, received, (spi.transferCycles / cpuHz) * 1e9);
      cpu.addClockEvent(() => spi.completeTransfer(received), spi.transferCycles);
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
    return t.mosi.net === this.mosi.net && t.sck.net === this.sck.net && sameGround(t.sck, this.sck);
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
          'Her SPI cihazının CS (SS) pini ayrı bir dijital pine bağlanmalı. Koddaki her cihaz için pinMode(csPin, OUTPUT) yap, ' +
            'başlangıçta digitalWrite(csPin, HIGH) ile hepsini kapat ve yalnızca konuşacağın cihazın CS pinini LOW yap.',
          'Each SPI device must have its CS (SS) pin wired to a separate digital pin. Call pinMode(csPin, OUTPUT) for each device, ' +
            'deselect all with digitalWrite(csPin, HIGH) at startup, and pull only the active device CS pin LOW.',
        ),
      },
    );
  }
}
