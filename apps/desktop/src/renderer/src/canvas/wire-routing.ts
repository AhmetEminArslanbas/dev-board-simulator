/** Wire geometry: right-angled routes between pins, obstacle avoidance and segment editing. Pure functions (no DOM). */

export type Point = { x: number; y: number };
export type Dir = Point;
export type Axis = 'h' | 'v';

export interface Box {
  l: number;
  r: number;
  t: number;
  b: number;
}

/** Straight exit from a pin before the first bend. */
export const STUB = 12;
/** Clearance kept between a wire and the parts it avoids. */
export const CLEARANCE = 10;
const BEND_COST = 30;
const MAX_EXIT = 160;
const CORNER_R = 4;
const LANE = 5;

export const axisOf = (d: Dir | null | undefined): Axis | undefined => (d ? (d.x !== 0 ? 'h' : 'v') : undefined);

const inside = (p: Point, o: Box) => p.x > o.l && p.x < o.r && p.y > o.t && p.y < o.b;
const inflate = (o: Box, m: number): Box => ({ l: o.l - m, r: o.r + m, t: o.t - m, b: o.b + m });

/** Corner points that join p to q with horizontal/vertical segments, leaving p along `axis` and arriving along `endAxis`. */
function connect(p: Point, axis: Axis, q: Point, endAxis: Axis | undefined, out?: Dir): Point[] {
  if (p.x === q.x || p.y === q.y) return [];
  if (endAxis === axis) {
    if (axis === 'h') {
      let mx = (p.x + q.x) / 2;
      if (out && (mx - p.x) * out.x < 0) mx = p.x;
      return [{ x: mx, y: p.y }, { x: mx, y: q.y }];
    }
    let my = (p.y + q.y) / 2;
    if (out && (my - p.y) * out.y < 0) my = p.y;
    return [{ x: p.x, y: my }, { x: q.x, y: my }];
  }
  return [axis === 'h' ? { x: q.x, y: p.y } : { x: p.x, y: q.y }];
}

/** Drops repeated points and points in the middle of a straight run. */
export function simplify(pts: Point[]): Point[] {
  const same = (a: Point, b: Point) => Math.abs(a.x - b.x) < 1e-6 && Math.abs(a.y - b.y) < 1e-6;
  const out: Point[] = [];
  // Stack-based so that removing a back-and-forth spike cannot leave duplicate neighbours behind.
  for (const p of pts) {
    if (out.length && same(out[out.length - 1], p)) continue;
    while (out.length >= 2) {
      const a = out[out.length - 2];
      const m = out[out.length - 1];
      if (!((a.x === m.x && m.x === p.x) || (a.y === m.y && m.y === p.y))) break;
      out.pop();
    }
    if (out.length && same(out[out.length - 1], p)) continue;
    out.push(p);
  }
  return out;
}

/** Route through user-placed corner points (no obstacle avoidance: the user decided the path). */
export function manualRoute(a: Point, da: Dir | null, b: Point, db: Dir | null, user: [number, number][]): Point[] {
  const sa = da ? { x: a.x + da.x * STUB, y: a.y + da.y * STUB } : a;
  const sb = db ? { x: b.x + db.x * STUB, y: b.y + db.y * STUB } : b;
  const pts: Point[] = [a, sa];
  if (!user.length && da && db && da.x === db.x && da.y === db.y) {
    // Both pins face the same way: go around via the outermost stub.
    if (da.x) {
      const m = da.x > 0 ? Math.max(sa.x, sb.x) : Math.min(sa.x, sb.x);
      pts.push({ x: m, y: sa.y }, { x: m, y: sb.y });
    } else {
      const m = da.y > 0 ? Math.max(sa.y, sb.y) : Math.min(sa.y, sb.y);
      pts.push({ x: sa.x, y: m }, { x: sb.x, y: m });
    }
  } else {
    let axis = axisOf(da) ?? 'h';
    let cur = sa;
    const targets = [...user.map(([x, y]) => ({ x, y })), sb];
    targets.forEach((q, i) => {
      const last = i === targets.length - 1;
      pts.push(...connect(cur, axis, q, last ? axisOf(db) : undefined, i === 0 ? da ?? undefined : undefined), q);
      const prev = pts[pts.length - 2];
      if (prev.y === q.y && prev.x !== q.x) axis = 'h';
      else if (prev.x === q.x && prev.y !== q.y) axis = 'v';
      cur = q;
    });
  }
  pts.push(b);
  return simplify(pts);
}

/** First point along the pin direction that is clear of every obstacle (null when none within reach). */
function exitPoint(p: Point, d: Dir, obstacles: Box[]): Point | null {
  for (let t = STUB; t <= MAX_EXIT; t += 2) {
    const q = { x: p.x + d.x * t, y: p.y + d.y * t };
    if (!obstacles.some((o) => inside(q, o))) return q;
  }
  return null;
}

class MinHeap {
  private readonly keys: number[] = [];
  private readonly vals: number[] = [];
  get size(): number {
    return this.keys.length;
  }
  push(key: number, val: number): void {
    const k = this.keys;
    const v = this.vals;
    let i = k.length;
    k.push(key);
    v.push(val);
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (k[p] <= key) break;
      k[i] = k[p];
      v[i] = v[p];
      i = p;
    }
    k[i] = key;
    v[i] = val;
  }
  pop(): number {
    const k = this.keys;
    const v = this.vals;
    const top = v[0];
    const lastK = k.pop()!;
    const lastV = v.pop()!;
    if (k.length) {
      let i = 0;
      for (;;) {
        const l = 2 * i + 1;
        if (l >= k.length) break;
        const c = l + 1 < k.length && k[l + 1] < k[l] ? l + 1 : l;
        if (k[c] >= lastK) break;
        k[i] = k[c];
        v[i] = v[c];
        i = c;
      }
      k[i] = lastK;
      v[i] = lastV;
    }
    return top;
  }
}

const DIRS: Dir[] = [
  { x: 1, y: 0 },
  { x: -1, y: 0 },
  { x: 0, y: 1 },
  { x: 0, y: -1 },
];
const dirIndex = (d: Dir) => (d.x > 0 ? 0 : d.x < 0 ? 1 : d.y > 0 ? 2 : 3);

function uniqueSorted(values: number[]): number[] {
  const s = [...values].sort((x, y) => x - y);
  return s.filter((v, i) => i === 0 || v - s[i - 1] > 1e-6);
}

/**
 * Right-angled route that keeps clear of the given part boxes.
 * Searches the grid formed by the obstacle edges (plus the channels between them) with A*, penalising bends.
 * Returns null when the pins are boxed in; callers then fall back to `manualRoute`.
 */
export function autoRoute(a: Point, da: Dir, b: Point, db: Dir, parts: Box[]): Point[] | null {
  let obstacles = parts.map((o) => inflate(o, CLEARANCE));
  // Parts that hold a pin but cannot be left along the pin direction (pin buried in the middle) are ignored.
  let ea = exitPoint(a, da, obstacles);
  let eb = exitPoint(b, db, obstacles);
  if (!ea || !eb) {
    const near = (p: Point, d: Dir) => ({ x: p.x + d.x * STUB, y: p.y + d.y * STUB });
    const pa = near(a, da);
    const pb = near(b, db);
    obstacles = obstacles.filter((o) => !inside(pa, o) && !inside(pb, o) && !inside(a, o) && !inside(b, o));
    ea = exitPoint(a, da, obstacles);
    eb = exitPoint(b, db, obstacles);
    if (!ea || !eb) return null;
  }

  const xs0 = [ea.x, eb.x];
  const ys0 = [ea.y, eb.y];
  let minX = Math.min(ea.x, eb.x);
  let maxX = Math.max(ea.x, eb.x);
  let minY = Math.min(ea.y, eb.y);
  let maxY = Math.max(ea.y, eb.y);
  for (const o of obstacles) {
    xs0.push(o.l, o.r);
    ys0.push(o.t, o.b);
    minX = Math.min(minX, o.l);
    maxX = Math.max(maxX, o.r);
    minY = Math.min(minY, o.t);
    maxY = Math.max(maxY, o.b);
  }
  xs0.push(minX - CLEARANCE * 2, maxX + CLEARANCE * 2);
  ys0.push(minY - CLEARANCE * 2, maxY + CLEARANCE * 2);
  const withChannels = (v: number[]) => {
    const s = uniqueSorted(v);
    const mids = s.slice(1).map((x, i) => (x + s[i]) / 2);
    return uniqueSorted([...s, ...mids]);
  };
  const xs = withChannels(xs0);
  const ys = withChannels(ys0);
  const nx = xs.length;
  const ny = ys.length;
  const node = (i: number, j: number) => j * nx + i;
  const free = new Uint8Array(nx * ny);
  for (let j = 0; j < ny; j++) {
    for (let i = 0; i < nx; i++) {
      const p = { x: xs[i], y: ys[j] };
      free[node(i, j)] = obstacles.some((o) => inside(p, o)) ? 0 : 1;
    }
  }
  const blocked = (p: Point) => obstacles.some((o) => inside(p, o));
  const si = xs.indexOf(ea.x);
  const sj = ys.indexOf(ea.y);
  const gi = xs.indexOf(eb.x);
  const gj = ys.indexOf(eb.y);
  const arrive = dirIndex({ x: -db.x, y: -db.y });

  // State = node * 4 + direction of travel.
  const states = nx * ny * 4;
  const cost = new Float64Array(states).fill(Infinity);
  const from = new Int32Array(states).fill(-1);
  const heap = new MinHeap();
  const h = (i: number, j: number) => Math.abs(xs[i] - xs[gi]) + Math.abs(ys[j] - ys[gj]);
  const start = node(si, sj) * 4 + dirIndex(da);
  cost[start] = 0;
  heap.push(h(si, sj), start);
  let goal = -1;
  while (heap.size) {
    const s = heap.pop();
    const n = s >> 2;
    const d = s & 3;
    const i = n % nx;
    const j = (n - i) / nx;
    const c = cost[s];
    if (i === gi && j === gj) {
      goal = s;
      break;
    }
    for (let nd = 0; nd < 4; nd++) {
      const dir = DIRS[nd];
      if (dir.x === -DIRS[d].x && dir.y === -DIRS[d].y) continue;
      const ni = i + dir.x;
      const nj = j + dir.y;
      if (ni < 0 || nj < 0 || ni >= nx || nj >= ny || !free[node(ni, nj)]) continue;
      if (blocked({ x: (xs[i] + xs[ni]) / 2, y: (ys[j] + ys[nj]) / 2 })) continue;
      let step = Math.abs(xs[ni] - xs[i]) + Math.abs(ys[nj] - ys[j]) + (nd !== d ? BEND_COST : 0);
      if (ni === gi && nj === gj && nd !== arrive) step += BEND_COST;
      const ns = node(ni, nj) * 4 + nd;
      if (c + step < cost[ns]) {
        cost[ns] = c + step;
        from[ns] = s;
        heap.push(c + step + h(ni, nj), ns);
      }
    }
  }
  if (goal < 0) return null;
  const path: Point[] = [];
  for (let s = goal; s >= 0; s = from[s]) {
    const n = s >> 2;
    const i = n % nx;
    path.push({ x: xs[i], y: ys[(n - i) / nx] });
  }
  path.reverse();
  return simplify([a, ...path, b]);
}

const ALL_DIRS: Dir[] = [
  { x: 1, y: 0 },
  { x: -1, y: 0 },
  { x: 0, y: 1 },
  { x: 0, y: -1 },
];

/** Length plus a penalty per bend: how "nice" a route looks. */
export function routeCost(pts: Point[]): number {
  let cost = 0;
  for (let i = 1; i < pts.length; i++) cost += Math.abs(pts[i].x - pts[i - 1].x) + Math.abs(pts[i].y - pts[i - 1].y);
  return cost + Math.max(0, pts.length - 2) * BEND_COST;
}

/**
 * Wire route: user corner points win; otherwise avoid the parts, falling back to the plain route when boxed in.
 * A `free` end (a breadboard hole: a wire can come in from any side) tries every direction, preferring the given one.
 */
export function routeWire(
  a: Point,
  da: Dir | null,
  b: Point,
  db: Dir | null,
  user: [number, number][],
  obstacles: Box[] | null,
  free: { a?: boolean; b?: boolean } = {},
): Point[] {
  if (!user.length && da && db && obstacles) {
    const das = free.a ? [da, ...ALL_DIRS.filter((d) => d.x !== da.x || d.y !== da.y)] : [da];
    const dbs = free.b ? [db, ...ALL_DIRS.filter((d) => d.x !== db.x || d.y !== db.y)] : [db];
    let best: Point[] | null = null;
    let bestCost = Infinity;
    for (const x of das)
      for (const y of dbs) {
        const r = autoRoute(a, x, b, y, obstacles);
        const c = r ? routeCost(r) : Infinity;
        if (c < bestCost - 1e-6) {
          best = r;
          bestCost = c;
        }
      }
    if (best) return best;
  }
  return manualRoute(a, da, b, db, user);
}

/** Jogs shorter than this come from pins that sit a few pixels off the grid; they are drawn as a straight line. */
const JOG = 4;

/**
 * Display-only: folds tiny Z-jogs (a short step between two parallel runs) into the longer neighbouring run,
 * which then leans by a few pixels instead of showing a kink. Routes used for editing stay orthogonal.
 */
export function removeTinyJogs(pts: Point[]): Point[] {
  const out = pts.slice();
  const axis = (p: Point, q: Point): Axis | null => (p.y === q.y && p.x !== q.x ? 'h' : p.x === q.x && p.y !== q.y ? 'v' : null);
  for (let i = 1; i + 2 < out.length; ) {
    const [p, a, b, q] = [out[i - 1], out[i], out[i + 1], out[i + 2]];
    const jog = axis(a, b);
    const run = axis(p, a);
    if (jog && run && run === axis(b, q) && jog !== run && Math.hypot(b.x - a.x, b.y - a.y) < JOG) {
      const before = Math.hypot(a.x - p.x, a.y - p.y);
      const after = Math.hypot(q.x - b.x, q.y - b.y);
      out.splice(before >= after ? i : i + 1, 1);
      i = Math.max(1, i - 1);
      continue;
    }
    i++;
  }
  return out;
}

export function roundedPath(route: Point[]): string {
  const pts = removeTinyJogs(route);
  let d = `M ${pts[0].x} ${pts[0].y}`;
  for (let i = 1; i < pts.length - 1; i++) {
    const prev = pts[i - 1];
    const cur = pts[i];
    const next = pts[i + 1];
    const l1 = Math.hypot(prev.x - cur.x, prev.y - cur.y);
    const l2 = Math.hypot(next.x - cur.x, next.y - cur.y);
    if (!l1 || !l2) {
      d += ` L ${cur.x} ${cur.y}`;
      continue;
    }
    const r = Math.min(CORNER_R, l1 / 2, l2 / 2);
    d += ` L ${cur.x + ((prev.x - cur.x) / l1) * r} ${cur.y + ((prev.y - cur.y) / l1) * r}`;
    d += ` Q ${cur.x} ${cur.y} ${cur.x + ((next.x - cur.x) / l2) * r} ${cur.y + ((next.y - cur.y) / l2) * r}`;
  }
  const end = pts[pts.length - 1];
  return `${d} L ${end.x} ${end.y}`;
}

/**
 * Wires that run along the same line on top of each other are pushed apart into parallel lanes.
 * Only inner segments move (the pin stubs and the first/last segment stay), so every wire keeps its pins.
 */
export function spreadOverlaps(routes: (Point[] | null)[], obstacles: Box[] = []): void {
  interface Seg { route: Point[]; i: number; horizontal: boolean; at: number; lo: number; hi: number }
  const segs: Seg[] = [];
  for (const route of routes) {
    if (!route) continue;
    for (let i = 1; i + 1 <= route.length - 2; i++) {
      const p = route[i];
      const q = route[i + 1];
      if (p.y === q.y && p.x !== q.x) segs.push({ route, i, horizontal: true, at: p.y, lo: Math.min(p.x, q.x), hi: Math.max(p.x, q.x) });
      else if (p.x === q.x && p.y !== q.y) segs.push({ route, i, horizontal: false, at: p.x, lo: Math.min(p.y, q.y), hi: Math.max(p.y, q.y) });
    }
  }
  const parent = segs.map((_, i) => i);
  const find = (x: number): number => (parent[x] === x ? x : (parent[x] = find(parent[x])));
  for (let a = 0; a < segs.length; a++) {
    for (let b = a + 1; b < segs.length; b++) {
      const A = segs[a];
      const B = segs[b];
      if (A.route === B.route || A.horizontal !== B.horizontal || Math.abs(A.at - B.at) > 1) continue;
      if (Math.min(A.hi, B.hi) - Math.max(A.lo, B.lo) > 1) parent[find(a)] = find(b);
    }
  }
  const groups = new Map<number, Seg[]>();
  segs.forEach((seg, i) => groups.set(find(i), [...(groups.get(find(i)) ?? []), seg]));
  const blocked = (seg: Seg, at: number) =>
    obstacles.some((o) =>
      seg.horizontal
        ? at > o.t && at < o.b && seg.hi > o.l && seg.lo < o.r
        : at > o.l && at < o.r && seg.hi > o.t && seg.lo < o.b,
    );
  for (const group of groups.values()) {
    if (group.length < 2) continue;
    const n = group.length;
    // Centred lanes first; when one would run over a part, lean the whole bundle to the free side.
    const bases = [-(n - 1) / 2, 0, -(n - 1)].map((b) => b * LANE);
    const base = bases.find((b) => group.every((seg, k) => !blocked(seg, seg.at + b + k * LANE))) ?? bases[0];
    group.forEach((seg, k) => {
      const shift = base + k * LANE;
      for (const point of [seg.route[seg.i], seg.route[seg.i + 1]]) {
        if (seg.horizontal) point.y += shift;
        else point.x += shift;
      }
    });
  }
}

/**
 * Route prepared for segment dragging: simplified, with the pin stubs as separate fixed segments.
 * Segment k (route[k] → route[k+1]) may be dragged when 1 ≤ k ≤ length - 3.
 */
export function editableRoute(route: Point[]): Point[] {
  const r = simplify(route.map((p) => ({ ...p })));
  if (r.length < 2) return r;
  const withStub = (p: Point, q: Point): Point | null => {
    const len = Math.hypot(q.x - p.x, q.y - p.y);
    if (len <= STUB + 1) return null;
    return { x: p.x + ((q.x - p.x) / len) * STUB, y: p.y + ((q.y - p.y) / len) * STUB };
  };
  const head = withStub(r[0], r[1]);
  if (head) r.splice(1, 0, head);
  const n = r.length;
  const tail = withStub(r[n - 1], r[n - 2]);
  if (tail) r.splice(n - 1, 0, tail);
  return r;
}

export const isDraggableSegment = (route: Point[], k: number): boolean =>
  k >= 1 && k <= route.length - 3 && (route[k].x === route[k + 1].x) !== (route[k].y === route[k + 1].y);

/**
 * Moves segment k of an editable route sideways to `at` (y for horizontal, x for vertical segments).
 * Pin stubs never move: a jog is inserted next to them instead. Returns the user corner points for the wire.
 */
export function dragSegment(route: Point[], k: number, at: number): [number, number][] {
  const horizontal = route[k].y === route[k + 1].y;
  const moved = (p: Point): Point => (horizontal ? { x: p.x, y: at } : { x: at, y: p.y });
  const last = route.length - 1;
  const out: Point[] = route.slice(0, k + 1).map((p) => ({ ...p }));
  if (k <= 1) out.push(moved(route[k]));
  else out[k] = moved(route[k]);
  out.push(moved(route[k + 1]));
  if (k + 1 >= last - 1) out.push(...route.slice(k + 1).map((p) => ({ ...p })));
  else out.push(...route.slice(k + 2).map((p) => ({ ...p })));
  const pts = simplify(out);
  return pts.slice(1, -1).map((p) => [round1(p.x), round1(p.y)]);
}

const round1 = (v: number) => Math.round(v * 10) / 10;

/** Nearest draggable segment to `p` within `maxDist` (index into the editable route), or -1. */
export function nearestSegment(route: Point[], p: Point, maxDist: number): number {
  let best = -1;
  let bestD = maxDist;
  for (let k = 1; k <= route.length - 3; k++) {
    if (!isDraggableSegment(route, k)) continue;
    const a = route[k];
    const b = route[k + 1];
    const cx = Math.max(Math.min(a.x, b.x), Math.min(Math.max(a.x, b.x), p.x));
    const cy = Math.max(Math.min(a.y, b.y), Math.min(Math.max(a.y, b.y), p.y));
    const d = Math.hypot(cx - p.x, cy - p.y);
    if (d <= bestD) {
      bestD = d;
      best = k;
    }
  }
  return best;
}

/** Corner where a free-hand leg from `from` towards `to` turns, going along `axis` first. */
export const elbow = (from: Point, to: Point, axis: Axis): Point => (axis === 'h' ? { x: to.x, y: from.y } : { x: from.x, y: to.y });

/** Does any route segment (beyond the pin stubs) pass through the interior of a box? Used by layout checks. */
export function crossesBox(route: Point[], box: Box, skip = STUB): boolean {
  for (let k = 0; k + 1 < route.length; k++) {
    let a = route[k];
    let b = route[k + 1];
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    if (!len) continue;
    const ux = (b.x - a.x) / len;
    const uy = (b.y - a.y) / len;
    if (k === 0) {
      if (len <= skip) continue;
      a = { x: a.x + ux * skip, y: a.y + uy * skip };
    }
    if (k + 2 === route.length) {
      if (len <= skip) continue;
      b = { x: b.x - ux * skip, y: b.y - uy * skip };
    }
    const segLen = Math.hypot(b.x - a.x, b.y - a.y);
    for (let t = 0; t <= segLen; t += 2) {
      if (inside({ x: a.x + ux * t, y: a.y + uy * t }, box)) return true;
    }
  }
  return false;
}
