import { Part, PartState } from '@sim/core';

export const BREADBOARD_COLUMNS = 63;
export const BREADBOARD_RAIL_HOLES = 50;
/** Top half rows a–e, bottom half rows f–j; every column of a half is one net. */
export const BREADBOARD_ROWS_TOP = ['a', 'b', 'c', 'd', 'e'] as const;
export const BREADBOARD_ROWS_BOTTOM = ['f', 'g', 'h', 'i', 'j'] as const;
/** Power rails: tp/tn on top (+/−), bp/bn at the bottom; each rail is one net along its whole length. */
export const BREADBOARD_RAILS = ['tp', 'tn', 'bp', 'bn'] as const;

/** 830-point solderless breadboard: only ideal internal strips, no electronics. */
export class Breadboard extends Part {
  constructor(id: string) {
    super(id, 'breadboard');
    for (let c = 1; c <= BREADBOARD_COLUMNS; c++) {
      for (const half of [BREADBOARD_ROWS_TOP, BREADBOARD_ROWS_BOTTOM]) {
        let prev = this.addPin(`${half[0]}${c}`);
        for (const row of half.slice(1)) {
          const pin = this.addPin(`${row}${c}`);
          this.link(prev, pin);
          prev = pin;
        }
      }
    }
    for (const rail of BREADBOARD_RAILS) {
      let prev = this.addPin(`${rail}1`);
      for (let i = 2; i <= BREADBOARD_RAIL_HOLES; i++) {
        const pin = this.addPin(`${rail}${i}`);
        this.link(prev, pin);
        prev = pin;
      }
    }
  }

  getState(): PartState {
    return {};
  }
}
