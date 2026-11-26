import { describe, expect, it } from 'vitest';
import {
  Box,
  Point,
  autoRoute,
  removeTinyJogs,
  crossesBox,
  dragSegment,
  editableRoute,
  nearestSegment,
  routeWire,
  simplify,
} from './wire-routing';

const isOrthogonal = (pts: Point[]) =>
  pts.every((p, i) => i === 0 || p.x === pts[i - 1].x || p.y === pts[i - 1].y);

describe('autoRoute', () => {
  it('goes around a part sitting between the two pins', () => {
    const obstacle: Box = { l: 80, r: 160, t: -40, b: 40 };
    const a = { x: 0, y: 0 };
    const b = { x: 240, y: 0 };
    const route = autoRoute(a, { x: 1, y: 0 }, b, { x: -1, y: 0 }, [obstacle]);
    expect(route).not.toBeNull();
    expect(route![0]).toEqual(a);
    expect(route!.at(-1)).toEqual(b);
    expect(isOrthogonal(route!)).toBe(true);
    expect(crossesBox(route!, obstacle)).toBe(false);
  });

  it('draws a straight line when nothing is in the way', () => {
    const route = autoRoute({ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 200, y: 0 }, { x: -1, y: 0 }, []);
    expect(simplify(route!)).toEqual([
      { x: 0, y: 0 },
      { x: 200, y: 0 },
    ]);
  });

  it('leaves the pins along their own direction', () => {
    const route = autoRoute({ x: 0, y: 0 }, { x: 0, y: 1 }, { x: 200, y: 100 }, { x: 0, y: -1 }, [])!;
    expect(route[1].x).toBe(0);
    expect(route[1].y).toBeGreaterThan(0);
    expect(route.at(-2)!.x).toBe(200);
    expect(route.at(-2)!.y).toBeLessThan(100);
  });
});

describe('simplify', () => {
  it('drops collinear points and back-and-forth spikes without leaving duplicates', () => {
    const pts = [
      { x: 0, y: 0 },
      { x: 50, y: 0 },
      { x: 120, y: 0 },
      { x: 120, y: 80 },
      { x: 120, y: 0 },
      { x: 240, y: 0 },
    ];
    expect(simplify(pts)).toEqual([
      { x: 0, y: 0 },
      { x: 240, y: 0 },
    ]);
  });
});

describe('routeWire', () => {
  it('uses the stored points instead of auto routing', () => {
    const obstacle: Box = { l: 80, r: 160, t: -40, b: 40 };
    const route = routeWire({ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 240, y: 0 }, { x: -1, y: 0 }, [[40, 80], [200, 80]], [obstacle]);
    expect(route.filter((p) => p.y === 80).length).toBe(2);
  });
});

describe('segment editing', () => {
  const route = [
    { x: 0, y: 0 },
    { x: 100, y: 0 },
    { x: 100, y: 100 },
    { x: 200, y: 100 },
  ];

  it('editableRoute keeps the ends and adds short stubs at the pins', () => {
    const r = editableRoute(route);
    expect(r[0]).toEqual(route[0]);
    expect(r.at(-1)).toEqual(route.at(-1));
    expect(r.length).toBe(route.length + 2);
  });

  it('dragSegment moves the middle vertical leg and keeps the wire orthogonal', () => {
    const r = editableRoute(route);
    const k = nearestSegment(r, { x: 101, y: 50 }, 10);
    expect(k).toBeGreaterThan(0);
    const pts = dragSegment(r, k, 150);
    const full = [route[0], ...pts.map(([x, y]) => ({ x, y })), route.at(-1)!];
    expect(isOrthogonal(full)).toBe(true);
    expect(full.some((p) => p.x === 150 && p.y === 0)).toBe(true);
    expect(full.some((p) => p.x === 150 && p.y === 100)).toBe(true);
  });

  it('nearestSegment returns -1 far from the wire', () => {
    expect(nearestSegment(editableRoute(route), { x: 500, y: 500 }, 10)).toBe(-1);
  });
});

describe('crossesBox', () => {
  it('ignores the stub next to a pin inside the box', () => {
    const box: Box = { l: -10, r: 10, t: -10, b: 10 };
    expect(crossesBox([{ x: 0, y: 0 }, { x: 0, y: 200 }], box)).toBe(false);
    expect(crossesBox([{ x: -50, y: 0 }, { x: 50, y: 0 }], box)).toBe(true);
  });
});

describe('removeTinyJogs', () => {
  it('folds a pin-offset kink into the longer run', () => {
    const route = [
      { x: 0, y: 103 },
      { x: 100, y: 103 },
      { x: 100, y: 100 },
      { x: 300, y: 100 },
    ];
    expect(removeTinyJogs(route)).toEqual([
      { x: 0, y: 103 },
      { x: 100, y: 103 },
      { x: 300, y: 100 },
    ]);
  });

  it('keeps real bends', () => {
    const route = [
      { x: 0, y: 0 },
      { x: 50, y: 0 },
      { x: 50, y: 20 },
      { x: 100, y: 20 },
    ];
    expect(removeTinyJogs(route)).toEqual(route);
  });
});
