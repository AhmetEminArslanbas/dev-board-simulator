import '@wokwi/elements';
import { MutableRefObject, memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { t } from '@sim/core';
import { isBoardType } from '@sim/project';
import type { PartDef, WireDef } from '@sim/project';
import type { StateBus } from '../sim/state-bus';
import { describePin } from './pin-info';
import { ElementHandle, InputSender, liveKeys, visualFor } from './visuals';
import {
  Axis,
  Box as RouteBox,
  Dir,
  Point,
  STUB,
  dragSegment,
  editableRoute,
  elbow,
  isDraggableSegment,
  manualRoute,
  nearestSegment,
  roundedPath,
  routeWire,
  spreadOverlaps,
} from './wire-routing';

export type { Point };
type PinMap = Record<string, Record<string, Point>>;
type Size = { w: number; h: number };

export type Selection = { kind: 'part'; id: string } | { kind: 'wire'; index: number };

export interface CanvasApi {
  /** World coordinates of the visible centre (where palette parts are dropped). */
  centerWorld(): Point;
  fit(): void;
  /** Wires between pins of `id` (or the pins on it, for a breadboard) and the breadboard holes they sit on. */
  autoWires(id: string): [string, string][];
}

interface Props {
  parts: PartDef[];
  wires: WireDef[];
  bus: StateBus;
  /** Edit mode: parts can be moved/selected and wired; otherwise clicks go to the parts (buttons, knobs). */
  editable: boolean;
  /** Changes whenever a different project is opened; triggers an automatic fit. */
  fitKey: number;
  selection: Selection | null;
  /** Board whose code tab is open; highlighted on the canvas. */
  activeBoard?: string;
  apiRef: MutableRefObject<CanvasApi | null>;
  onSelect(selection: Selection | null): void;
  onMovePart(id: string, x: number, y: number, commit: boolean): void;
  onAddWire(from: string, to: string, points: [number, number][]): void;
  onMoveWireEnd(index: number, end: 'from' | 'to', pin: string): void;
  onDeleteWire(index: number): void;
  /** New corner points for a wire (empty: back to automatic routing). */
  onSetWirePoints(index: number, points: [number, number][]): void;
  onInput(partId: string, action: Parameters<InputSender>[0], value?: number, key?: string): void;
  /** While running: a pin was clicked (multimeter / scope). */
  onMeterPin?(ref: string): void;
}

interface WokwiPin {
  name: string;
  x: number;
  y: number;
}

type DragState =
  | { kind: 'pan'; x: number; y: number; vx: number; vy: number }
  | { kind: 'part'; id: string; start: Point; origin: Point; moved: boolean; last: Point }
  | { kind: 'wireEnd'; index: number; end: 'from' | 'to'; target: string | null }
  | { kind: 'wireSeg'; index: number; route: Point[]; seg: number; start: Point; points: [number, number][] | null };

interface Guide {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

const GRID = 5;
const snap = (v: number) => Math.round(v / GRID) * GRID;
/** Snaps to the nearest of `lines` within one grid step (pins sit off the grid), else to the grid. */
const snapTo = (v: number, lines: number[]): number => {
  let best = snap(v);
  let dist = GRID;
  for (const l of lines) if (Math.abs(l - v) <= dist) [best, dist] = [l, Math.abs(l - v)];
  return best;
};
const ALIGN_PX = 6;
const PIN_PICK_PX = 7;
const HOLE_SNAP_PX = 3.5;
const HOLE_REACH_PX = 6;
/** Screen pixels the cursor must travel from the last corner before the free-hand leg picks its direction. */
const AXIS_LOCK_PX = 10;

export function CircuitCanvas(props: Props) {
  const { parts, wires, bus, editable, fitKey, selection, activeBoard, apiRef, onSelect, onMovePart, onAddWire, onMoveWireEnd, onDeleteWire, onSetWirePoints, onInput, onMeterPin } =
    props;
  const elements = useRef(new Map<string, ElementHandle>());
  const viewport = useRef<HTMLDivElement>(null);
  const [pins, setPins] = useState<PinMap>({});
  const [sizes, setSizes] = useState<Record<string, Size>>({});
  const [view, setView] = useState({ x: 40, y: 40, zoom: 1 });
  const [drawing, setDrawing] = useState<{ from: string; points: Point[] } | null>(null);
  const [cursor, setCursor] = useState<Point>({ x: 0, y: 0 });
  const [hoverPin, setHoverPin] = useState<string | null>(null);
  const [guides, setGuides] = useState<Guide[]>([]);
  const [endDrag, setEndDrag] = useState<{ index: number; end: 'from' | 'to'; at: Point; pin: string | null } | null>(null);
  const drag = useRef<DragState | null>(null);
  /** Direction of the free-hand leg being drawn (null: not chosen yet, follows the cursor). */
  const [legAxis, setLegAxis] = useState<Axis | null>(null);
  /** Corner points of the wire whose segment is being dragged (live preview). */
  const [segPreview, setSegPreview] = useState<{ index: number; points: [number, number][] } | null>(null);
  /** While a part is dragged, wires keep their last automatic route (routing every frame would stutter). */
  const pendingFit = useRef(true);

  useEffect(() => {
    pendingFit.current = true;
  }, [fitKey]);

  // Forget measurements of removed parts.
  useEffect(() => {
    const ids = new Set(parts.map((p) => p.id));
    setPins((prev) => Object.fromEntries(Object.entries(prev).filter(([id]) => ids.has(id))));
    setSizes((prev) => Object.fromEntries(Object.entries(prev).filter(([id]) => ids.has(id))));
    for (const id of [...elements.current.keys()]) if (!ids.has(id)) elements.current.delete(id);
  }, [parts]);

  useEffect(() => {
    if (!editable) setDrawing(null);
  }, [editable]);

  useEffect(
    () =>
      bus.subscribe((frame) => {
        for (const [id, state] of Object.entries(frame.parts)) {
          const el = elements.current.get(id);
          const def = parts.find((p) => p.id === id);
          if (el && def) visualFor(def)?.applyState?.(el, state);
        }
      }),
    [bus, parts],
  );

  const onReady = useCallback((id: string, el: ElementHandle, host: HTMLElement) => {
    elements.current.set(id, el);
    const map: Record<string, Point> = {};
    for (const p of (el.pinInfo as WokwiPin[] | undefined) ?? []) map[p.name] = { x: p.x, y: p.y };
    requestAnimationFrame(() => {
      setPins((prev) => ({ ...prev, [id]: map }));
      setSizes((prev) => ({ ...prev, [id]: { w: host.offsetWidth, h: host.offsetHeight } }));
    });
  }, []);

  const fit = useCallback(() => {
    const vp = viewport.current;
    if (!vp || !parts.length) return;
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (const part of parts) {
      const s = sizes[part.id] ?? { w: 40, h: 40 };
      const swap = (part.rotate ?? 0) % 180 !== 0;
      const w = swap ? s.h : s.w;
      const h = swap ? s.w : s.h;
      const cx = (part.x ?? 0) + s.w / 2;
      const cy = (part.y ?? 0) + s.h / 2;
      minX = Math.min(minX, cx - w / 2);
      minY = Math.min(minY, cy - h / 2);
      maxX = Math.max(maxX, cx + w / 2);
      maxY = Math.max(maxY, cy + h / 2);
    }
    const pad = 50;
    const zoom = Math.min(
      2,
      Math.max(0.25, Math.min((vp.clientWidth - pad * 2) / (maxX - minX || 1), (vp.clientHeight - pad * 2) / (maxY - minY || 1))),
    );
    setView({
      zoom,
      x: (vp.clientWidth - (maxX - minX) * zoom) / 2 - minX * zoom,
      y: (vp.clientHeight - (maxY - minY) * zoom) / 2 - minY * zoom,
    });
  }, [parts, sizes]);

  useEffect(() => {
    if (pendingFit.current && parts.length && parts.every((p) => sizes[p.id])) {
      pendingFit.current = false;
      fit();
    }
  }, [parts, sizes, fit]);

  const toWorld = useCallback(
    (clientX: number, clientY: number): Point => {
      const rect = viewport.current!.getBoundingClientRect();
      return { x: (clientX - rect.left - view.x) / view.zoom, y: (clientY - rect.top - view.y) / view.zoom };
    },
    [view],
  );

  apiRef.current = {
    centerWorld: () => {
      const vp = viewport.current;
      return vp ? toWorld(vp.getBoundingClientRect().left + vp.clientWidth / 2, vp.getBoundingClientRect().top + vp.clientHeight / 2) : { x: 0, y: 0 };
    },
    fit,
    autoWires: (id) => {
      const me = parts.find((p) => p.id === id);
      if (!me) return [];
      const holes: { ref: string; p: Point }[] = [];
      for (const bb of parts) {
        if (bb.type !== 'breadboard' || (me.type === 'breadboard' && bb.id !== id)) continue;
        for (const name of Object.keys(pins[bb.id] ?? {})) {
          const p = pinWorld(`${bb.id}.${name}`);
          if (p) holes.push({ ref: `${bb.id}.${name}`, p });
        }
      }
      const pairs: [string, string][] = [];
      for (const part of parts) {
        if (part.type === 'breadboard' || (me.type !== 'breadboard' && part.id !== id)) continue;
        for (const name of Object.keys(pins[part.id] ?? {})) {
          const p = pinWorld(`${part.id}.${name}`);
          if (!p) continue;
          let best: string | null = null;
          let bestD = HOLE_SNAP_PX;
          for (const h of holes) {
            const d = Math.hypot(h.p.x - p.x, h.p.y - p.y);
            if (d <= bestD) {
              bestD = d;
              best = h.ref;
            }
          }
          if (best) pairs.push([`${part.id}.${name}`, best]);
        }
      }
      return pairs;
    },
  };

  // Breadboards are drawn first (underneath) and their holes lose ties against part pins when hovering.
  const ordered = useMemo(() => [...parts].sort((a, b) => Number(b.type === 'breadboard') - Number(a.type === 'breadboard')), [parts]);

  const pinWorld = useCallback(
    (ref: string): Point | null => {
      const dot = ref.indexOf('.');
      const part = parts.find((p) => p.id === ref.slice(0, dot));
      const local = pins[ref.slice(0, dot)]?.[ref.slice(dot + 1)];
      if (!part || !local) return null;
      return toPartWorld(part, local, sizes[part.id]);
    },
    [parts, pins, sizes],
  );

  const pinDirOf = useCallback(
    (ref: string): Dir => {
      const dot = ref.indexOf('.');
      const part = parts.find((p) => p.id === ref.slice(0, dot));
      const local = pins[ref.slice(0, dot)]?.[ref.slice(dot + 1)];
      return part && local ? pinDirection(part, local, sizes[part.id], Object.values(pins[part.id] ?? {})) : { x: 0, y: 1 };
    },
    [parts, pins, sizes],
  );

  /** Breadboard holes take a wire from any side, so the router may pick the direction. */
  const isFreeEnd = useCallback((ref: string) => parts.find((p) => p.id === ref.slice(0, ref.indexOf('.')))?.type === 'breadboard', [parts]);

  const allPins = useMemo(
    () =>
      ordered.flatMap((def) =>
        Object.keys(pins[def.id] ?? {}).flatMap((name) => {
          const ref = `${def.id}.${name}`;
          const p = pinWorld(ref);
          return p ? [{ ref, p }] : [];
        }),
      ),
    [ordered, pins, pinWorld],
  );

  const pinNear = useCallback(
    (w: Point): string | null => {
      let best: string | null = null;
      let bestD = PIN_PICK_PX / view.zoom;
      for (const { ref, p } of allPins) {
        const d = Math.hypot(p.x - w.x, p.y - w.y);
        if (d <= bestD) {
          bestD = d;
          best = ref;
        }
      }
      return best;
    },
    [allPins, view.zoom],
  );

  /** Part outlines wires steer around (breadboards are a surface to wire on, not an obstacle). */
  const obstacles = useMemo(
    () => parts.flatMap((p): RouteBox[] => (p.type === 'breadboard' || !sizes[p.id] ? [] : [partBox(p, sizes[p.id])])),
    [parts, sizes],
  );

  /** Last computed route per wire (key: from|to); reused while neither its ends nor the parts moved. */
  const routeCache = useRef(new Map<string, { key: string; obstacles: RouteBox[]; route: Point[] }>());

  /** Un-spread routes: what the user edits when dragging a segment. */
  const routes = useMemo(() => {
    return wires.map((w, i) => {
      if (w.auto) return null;
      const moving = endDrag?.index === i ? endDrag : null;
      const fromRef = moving?.end === 'from' && moving.pin ? moving.pin : w.from;
      const toRef = moving?.end === 'to' && moving.pin ? moving.pin : w.to;
      const a = moving?.end === 'from' && !moving.pin ? moving.at : pinWorld(fromRef);
      const b = moving?.end === 'to' && !moving.pin ? moving.at : pinWorld(toRef);
      if (!a || !b) return null;
      const da = moving?.end === 'from' && !moving.pin ? null : pinDirOf(fromRef);
      const db = moving?.end === 'to' && !moving.pin ? null : pinDirOf(toRef);
      const points = segPreview?.index === i ? segPreview.points : w.points ?? [];
      const id = `${w.from}|${w.to}`;
      const key = JSON.stringify([a, da, b, db, points]);
      const cached = routeCache.current.get(id);
      // A part drag routes exactly like the drop will, so the wires do not jump on release.
      if (cached && cached.key === key && cached.obstacles === obstacles) return cached.route;
      if (moving) return manualRoute(a, da, b, db, points);
      const route = routeWire(a, da, b, db, points, obstacles, { a: isFreeEnd(fromRef), b: isFreeEnd(toRef) });
      routeCache.current.set(id, { key, obstacles, route });
      return route;
    });
  }, [wires, pinWorld, pinDirOf, isFreeEnd, endDrag, segPreview, obstacles]);

  const wirePaths = useMemo(() => {
    const spread = routes.map((r) => (r ? r.map((p) => ({ ...p })) : null));
    spreadOverlaps(spread, obstacles);
    return spread.map((r) => (r ? roundedPath(r) : null));
  }, [routes, obstacles]);

  /** Drag handles on the inner segments of the selected wire. */
  const segHandles = useMemo(() => {
    if (!editable || selection?.kind !== 'wire' || drawing) return [];
    const r = routes[selection.index];
    if (!r) return [];
    const er = editableRoute(r);
    const out: { k: number; x: number; y: number; horizontal: boolean }[] = [];
    for (let k = 1; k <= er.length - 3; k++) {
      if (!isDraggableSegment(er, k)) continue;
      const a = er[k];
      const b = er[k + 1];
      if (Math.hypot(b.x - a.x, b.y - a.y) < 14) continue;
      out.push({ k, x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, horizontal: a.y === b.y });
    }
    return out;
  }, [editable, selection, drawing, routes]);

  const wireEnds = useMemo(() => {
    if (selection?.kind !== 'wire') return null;
    const w = wires[selection.index];
    if (!w) return null;
    const a = pinWorld(w.from);
    const b = pinWorld(w.to);
    return a && b ? { index: selection.index, from: a, to: b } : null;
  }, [selection, wires, pinWorld]);

  const boardBox = useMemo(() => {
    const board = parts.find((p) => p.id === activeBoard && isBoardType(p.type));
    const s = board && sizes[board.id];
    return board && s ? { board, s, multiple: parts.filter((p) => isBoardType(p.type)).length > 1 } : null;
  }, [parts, sizes, activeBoard]);

  // Cancel an unfinished wire with Esc.
  useEffect(() => {
    if (!drawing) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setDrawing(null);
      else if (e.key === ' ') {
        // Space flips which way the current leg bends.
        e.preventDefault();
        setLegAxis((a) => (a === 'h' ? 'v' : 'h'));
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [drawing]);

  const startPan = (e: React.PointerEvent) => {
    drag.current = { kind: 'pan', x: e.clientX, y: e.clientY, vx: view.x, vy: view.y };
    viewport.current?.setPointerCapture(e.pointerId);
  };

  // While running, a click on a pin opens the multimeter instead of pressing the part under it.
  const onMeterCapture = (e: React.PointerEvent) => {
    if (editable || e.button !== 0 || !onMeterPin) return;
    const near = pinNear(toWorld(e.clientX, e.clientY));
    if (!near) return;
    e.stopPropagation();
    e.preventDefault();
    onMeterPin(near);
  };

  const onBackgroundDown = (e: React.PointerEvent) => {
    // While running, presses on a part belong to that part (button, knob): no panning, no pointer capture.
    if (!editable && (e.target as Element).closest('.canvas-part')) return;
    window.getSelection()?.removeAllRanges();
    if (e.button === 2) {
      setDrawing(null);
      return;
    }
    if (drawing && e.button === 0) {
      addCorner(toWorld(e.clientX, e.clientY));
      return;
    }
    if (e.button === 0) onSelect(null);
    startPan(e);
  };

  /** Where the free-hand leg starts: the last corner, or the end of the start pin's stub. */
  const legAnchor = (): Point | null => {
    if (!drawing) return null;
    const last = drawing.points[drawing.points.length - 1];
    if (last) return last;
    const a = pinWorld(drawing.from);
    const d = pinDirOf(drawing.from);
    return a && { x: a.x + d.x * STUB, y: a.y + d.y * STUB };
  };

  /** The chosen direction, or (before the cursor has moved far enough) the dominant direction towards `to`. */
  const legAxisTo = (anchor: Point, to: Point): Axis => legAxis ?? (Math.abs(to.x - anchor.x) >= Math.abs(to.y - anchor.y) ? 'h' : 'v');

  /** Fixes the current free-hand leg: its bend and the clicked point become corners of the wire. */
  const addCorner = (w: Point) => {
    const anchor = legAnchor();
    if (!drawing || !anchor) return;
    // Stay in line with the leg (no kink when the click is a few pixels off) and line up with pins on the canvas.
    const pinPts = Object.entries(pins).flatMap(([id, map]) => Object.keys(map).map((name) => pinWorld(`${id}.${name}`))).filter((p): p is Point => !!p);
    const axis = legAxisTo(anchor, w);
    const q =
      axis === 'h'
        ? { x: snapTo(w.x, pinPts.map((p) => p.x)), y: snapTo(w.y, [anchor.y, ...pinPts.map((p) => p.y)]) }
        : { x: snapTo(w.x, [anchor.x, ...pinPts.map((p) => p.x)]), y: snapTo(w.y, pinPts.map((p) => p.y)) };
    setDrawing({ ...drawing, points: [...drawing.points, elbow(anchor, q, axis), q] });
    setLegAxis(null);
  };

  /** Corner points to store when the wire ends on `target`: none (automatic route) unless the user placed corners. */
  const finishPoints = (target: string): [number, number][] => {
    const anchor = legAnchor();
    if (!drawing || !drawing.points.length || !anchor) return [];
    const b = pinWorld(target);
    const db = pinDirOf(target);
    const sb = b ? { x: b.x + db.x * STUB, y: b.y + db.y * STUB } : anchor;
    const pts = drawing.points.map((p) => ({ ...p }));
    const axis = legAxisTo(anchor, sb);
    // A last corner a few pixels off the target pin's line would leave a small kink: move it onto the line.
    const key = axis === 'h' ? 'y' : 'x';
    const last = pts[pts.length - 1];
    const off = sb[key] - last[key];
    if (off !== 0 && Math.abs(off) <= GRID) {
      const prev = pts[pts.length - 2];
      if (prev && prev[key] === last[key]) prev[key] = sb[key];
      last[key] = sb[key];
    }
    return [...pts, elbow(pts[pts.length - 1], sb, axis)].map((p) => [p.x, p.y]);
  };

  const startSegDrag = (e: React.PointerEvent, index: number, seg?: number) => {
    const r = routes[index];
    if (!r) return;
    const route = editableRoute(r);
    const w = toWorld(e.clientX, e.clientY);
    const k = seg ?? nearestSegment(route, w, 10 / view.zoom);
    if (k < 0) return;
    drag.current = { kind: 'wireSeg', index, route, seg: k, start: w, points: null };
    viewport.current?.setPointerCapture(e.pointerId);
  };

  const onPartDown = (e: React.PointerEvent, part: PartDef) => {
    e.stopPropagation();
    if (e.button !== 0) return;
    if (drawing) {
      addCorner(toWorld(e.clientX, e.clientY));
      return;
    }
    onSelect({ kind: 'part', id: part.id });
    const origin = { x: part.x ?? 0, y: part.y ?? 0 };
    drag.current = { kind: 'part', id: part.id, start: toWorld(e.clientX, e.clientY), origin, moved: false, last: origin };
    viewport.current?.setPointerCapture(e.pointerId);
  };

  const onPinDown = (e: React.PointerEvent, ref: string) => {
    e.stopPropagation();
    if (e.button !== 0) return;
    if (!drawing) {
      setDrawing({ from: ref, points: [] });
      setLegAxis(null);
      setCursor(toWorld(e.clientX, e.clientY));
      return;
    }
    if (ref !== drawing.from) onAddWire(drawing.from, ref, finishPoints(ref));
    setDrawing(null);
  };

  /** Offset that moves the closest pin of a part onto a breadboard hole (when one is within reach). */
  const snapToHoles = (me: PartDef, pos: Point): Point | null => {
    if (me.type === 'breadboard') return null;
    const bbs = parts.filter((p) => p.type === 'breadboard' && sizes[p.id]);
    if (!bbs.length) return null;
    const moved = { ...me, x: pos.x, y: pos.y };
    let best: Point | null = null;
    let bestD = HOLE_REACH_PX;
    for (const local of Object.values(pins[me.id] ?? {})) {
      const p = toPartWorld(moved, local, sizes[me.id]);
      for (const bb of bbs) {
        for (const hole of Object.values(pins[bb.id] ?? {})) {
          const h = toPartWorld(bb, hole, sizes[bb.id]);
          const d = Math.hypot(h.x - p.x, h.y - p.y);
          if (d < bestD) {
            bestD = d;
            best = { x: h.x - p.x, y: h.y - p.y };
          }
        }
      }
    }
    return best;
  };

  /** Grid snap plus snapping to edges/centres of other parts; returns the alignment guides that apply. */
  const alignPart = (id: string, raw: Point): { pos: Point; guides: Guide[] } => {
    const me = parts.find((p) => p.id === id);
    const size = sizes[id];
    const snapped = { x: snap(raw.x), y: snap(raw.y) };
    if (!me || !size) return { pos: snapped, guides: [] };
    const boxAt = (pos: Point) => partBox({ ...me, x: pos.x, y: pos.y }, size);
    const mine = boxAt(raw);
    const threshold = ALIGN_PX / view.zoom;
    let bx: { d: number; line: number; other: Box } | null = null;
    let by: { d: number; line: number; other: Box } | null = null;
    for (const o of parts) {
      const os = sizes[o.id];
      if (o.id === id || !os) continue;
      const ob = partBox(o, os);
      for (const m of [mine.l, mine.cx, mine.r]) {
        for (const t of [ob.l, ob.cx, ob.r]) {
          if (Math.abs(t - m) <= threshold && (!bx || Math.abs(t - m) < Math.abs(bx.d))) bx = { d: t - m, line: t, other: ob };
        }
      }
      for (const m of [mine.t, mine.cy, mine.b]) {
        for (const t of [ob.t, ob.cy, ob.b]) {
          if (Math.abs(t - m) <= threshold && (!by || Math.abs(t - m) < Math.abs(by.d))) by = { d: t - m, line: t, other: ob };
        }
      }
    }
    const round = (v: number) => Math.round(v * 10) / 10;
    let pos = { x: bx ? round(raw.x + bx.d) : snapped.x, y: by ? round(raw.y + by.d) : snapped.y };
    const hole = snapToHoles(me, pos);
    if (hole) return { pos: { x: round(pos.x + hole.x), y: round(pos.y + hole.y) }, guides: [] };
    const nb = boxAt(pos);
    const list: Guide[] = [];
    if (bx) list.push({ x1: bx.line, x2: bx.line, y1: Math.min(nb.t, bx.other.t), y2: Math.max(nb.b, bx.other.b) });
    if (by) list.push({ y1: by.line, y2: by.line, x1: Math.min(nb.l, by.other.l), x2: Math.max(nb.r, by.other.r) });
    return { pos, guides: list };
  };

  const onPointerMove = (e: React.PointerEvent) => {
    const d = drag.current;
    const w = toWorld(e.clientX, e.clientY);
    if (drawing) {
      setCursor(w);
      // The leg follows the way the cursor first leaves the last corner; coming back near the corner frees it again.
      const anchor = legAnchor();
      if (anchor) {
        const dx = w.x - anchor.x;
        const dy = w.y - anchor.y;
        const dist = Math.hypot(dx, dy) * view.zoom;
        if (dist < AXIS_LOCK_PX / 2) setLegAxis(null);
        else if (dist >= AXIS_LOCK_PX && !legAxis) setLegAxis(Math.abs(dx) >= Math.abs(dy) ? 'h' : 'v');
      }
    }
    if (!d) {
      const near = pinNear(w);
      setHoverPin((h) => (h === near ? h : near));
      return;
    }
    if (d.kind === 'pan') {
      setView((v) => ({ ...v, x: d.vx + e.clientX - d.x, y: d.vy + e.clientY - d.y }));
      return;
    }
    if (d.kind === 'wireEnd') {
      d.target = pinNear(w);
      setHoverPin(d.target);
      setEndDrag({ index: d.index, end: d.end, at: w, pin: d.target });
      return;
    }
    if (d.kind === 'wireSeg') {
      const a = d.route[d.seg];
      const horizontal = a.y === d.route[d.seg + 1].y;
      // Lines up with the other corners and the pins of this wire, so a dragged run can be made straight.
      const lines = d.route.filter((_, i) => i !== d.seg && i !== d.seg + 1).map((p) => (horizontal ? p.y : p.x));
      const at = horizontal ? snapTo(a.y + w.y - d.start.y, lines) : snapTo(a.x + w.x - d.start.x, lines);
      if (!d.points && at === (horizontal ? a.y : a.x)) return;
      d.points = dragSegment(d.route, d.seg, at);
      setSegPreview({ index: d.index, points: d.points });
      return;
    }
    const { pos: next, guides: g } = alignPart(d.id, { x: d.origin.x + w.x - d.start.x, y: d.origin.y + w.y - d.start.y });
    setGuides(g);
    if (next.x === d.last.x && next.y === d.last.y) return;
    d.moved = true;
    d.last = next;
    onMovePart(d.id, next.x, next.y, false);
  };

  const onPointerUp = () => {
    const d = drag.current;
    drag.current = null;
    if (d?.kind === 'part') {
      setGuides([]);
      if (d.moved) onMovePart(d.id, d.last.x, d.last.y, true);
    }
    if (d?.kind === 'wireSeg') {
      setSegPreview(null);
      if (d.points) onSetWirePoints(d.index, d.points);
    }
    if (d?.kind === 'wireEnd') {
      setEndDrag(null);
      if (d.target) onMoveWireEnd(d.index, d.end, d.target);
    }
  };

  const onWireEndDown = (e: React.PointerEvent, index: number, end: 'from' | 'to', at: Point) => {
    e.stopPropagation();
    if (e.button !== 0 || drawing) return;
    drag.current = { kind: 'wireEnd', index, end, target: null };
    viewport.current?.setPointerCapture(e.pointerId);
    setEndDrag({ index, end, at, pin: null });
  };

  const onWheel = (e: React.WheelEvent) => {
    const rect = viewport.current!.getBoundingClientRect();
    const cx = e.clientX - rect.left;
    const cy = e.clientY - rect.top;
    setView((v) => {
      const zoom = Math.min(4, Math.max(0.2, v.zoom * (e.deltaY < 0 ? 1.1 : 1 / 1.1)));
      const k = zoom / v.zoom;
      return { zoom, x: cx - (cx - v.x) * k, y: cy - (cy - v.y) * k };
    });
  };

  const drawingPath = useMemo(() => {
    if (!drawing) return null;
    const start = pinWorld(drawing.from);
    if (!start) return null;
    const da = pinDirOf(drawing.from);
    const target = pinNear(cursor);
    const b = target && target !== drawing.from ? pinWorld(target) : null;
    if (b && !drawing.points.length) return roundedPath(routeWire(start, da, b, pinDirOf(target!), [], obstacles, { a: isFreeEnd(drawing.from), b: isFreeEnd(target!) }));
    const anchor = legAnchor();
    if (!anchor) return null;
    const db = b ? pinDirOf(target!) : null;
    const end = b ?? cursor;
    const legEnd = b && db ? { x: b.x + db.x * STUB, y: b.y + db.y * STUB } : end;
    const pts: [number, number][] = [...drawing.points, elbow(anchor, legEnd, legAxisTo(anchor, legEnd))].map((p) => [p.x, p.y]);
    return roundedPath(manualRoute(start, da, end, db, pts));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [drawing, cursor, legAxis, pinWorld, pinDirOf, pinNear, isFreeEnd, obstacles]);

  const gridStep = useMemo(() => {
    let step = 10;
    while (step * view.zoom < 9) step *= 2;
    return step * view.zoom;
  }, [view.zoom]);

  const hoverInfo = useMemo(() => {
    if (!hoverPin) return null;
    const p = pinWorld(hoverPin);
    const dot = hoverPin.indexOf('.');
    const part = parts.find((x) => x.id === hoverPin.slice(0, dot));
    if (!p || !part) return null;
    return { p, partId: part.id, ...describePin(part.type, hoverPin.slice(dot + 1)) };
  }, [hoverPin, pinWorld, parts]);

  return (
    <div
      ref={viewport}
      className={`canvas-viewport ${editable ? 'editing' : 'running'} ${drawing ? 'wiring' : ''}`}
      onPointerDown={onBackgroundDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerLeave={() => !drag.current && setHoverPin(null)}
      onPointerDownCapture={onMeterCapture}
      onContextMenu={(e) => e.preventDefault()}
      onWheel={onWheel}
      style={{
        backgroundSize: `${gridStep}px ${gridStep}px`,
        backgroundPosition: `${view.x - gridStep / 2}px ${view.y - gridStep / 2}px`,
      }}
    >
      <div className="canvas-world" style={{ transform: `translate(${view.x}px, ${view.y}px) scale(${view.zoom})` }}>
        {boardBox && (
          <div
            key={boardBox.board.id}
            className={`board-highlight ${boardBox.multiple ? 'multi' : ''}`}
            data-board={boardBox.board.id}
            style={{
              left: boardBox.board.x ?? 0,
              top: boardBox.board.y ?? 0,
              width: boardBox.s.w,
              height: boardBox.s.h,
              transform: boardBox.board.rotate ? `rotate(${boardBox.board.rotate}deg)` : undefined,
            }}
          >
            {boardBox.multiple && (
              <span className="board-highlight-tag" style={{ transform: `scale(${1 / view.zoom})` }}>
                {boardBox.board.id}.ino
              </span>
            )}
          </div>
        )}
        {ordered.map((def) => (
          <PartView key={def.id} def={def} onReady={onReady} onInput={onInput} onPick={editable ? undefined : onSelect} />
        ))}
        {editable &&
          ordered.map((def) => {
            const s = sizes[def.id];
            if (!s) return null;
            const selected = selection?.kind === 'part' && selection.id === def.id;
            return (
              <div
                key={def.id}
                className={`part-overlay ${selected ? 'selected' : ''}`}
                title={t(`${def.id} — sürükle: taşı · R: döndür · Delete: sil`, `${def.id} — drag: move · R: rotate · Delete: remove`)}
                style={{
                  left: def.x ?? 0,
                  top: def.y ?? 0,
                  width: s.w,
                  height: s.h,
                  transform: def.rotate ? `rotate(${def.rotate}deg)` : undefined,
                }}
                onPointerDown={(e) => onPartDown(e, def)}
              />
            );
          })}
        <svg className="canvas-wires" width="1" height="1">
          {wires.map((wire, i) => {
            const d = wirePaths[i];
            if (!d || wire.auto) return null;
            const selected = selection?.kind === 'wire' && selection.index === i;
            return (
              <g key={i} className={`wire-group ${selected ? 'selected' : ''}`}>
                <path d={d} className="wire-outline" />
                <path d={d} className="wire" style={{ stroke: wire.color ?? defaultWireColor(wire.from, wire.to) }} />
                {editable && (
                  // Wide invisible stroke: wires are easy to hit. Left click selects (drag moves the segment), right/double click deletes.
                  <path
                    d={d}
                    className="wire-hit"
                    data-wire={i}
                    onPointerDown={(e) => {
                      if (drawing) return;
                      e.stopPropagation();
                      if (e.button === 2) onDeleteWire(i);
                      else if (e.button === 0) {
                        onSelect({ kind: 'wire', index: i });
                        startSegDrag(e, i);
                      }
                    }}
                    onDoubleClick={(e) => {
                      e.stopPropagation();
                      onDeleteWire(i);
                    }}
                  >
                    <title>{t(`${wire.from} ↔ ${wire.to}\nSol tık: seç · Sürükle: hattı kaydır · Sağ tık / çift tık: sil`, `${wire.from} ↔ ${wire.to}\nLeft click: select · Drag: move segment · Right / double click: delete`)}</title>
                  </path>
                )}
              </g>
            );
          })}
          {drawingPath && <path d={drawingPath} className="wire drawing" />}
          {editable &&
            ordered.flatMap((def) =>
              Object.keys(pins[def.id] ?? {}).map((name) => {
                const ref = `${def.id}.${name}`;
                const p = pinWorld(ref);
                if (!p) return null;
                return (
                  <circle
                    key={ref}
                    cx={p.x}
                    cy={p.y}
                    r={3.2}
                    data-pin={ref}
                    className={`pin-dot ${drawing?.from === ref ? 'active' : ''}`}
                    onPointerDown={(e) => onPinDown(e, ref)}
                  />
                );
              }),
            )}
          {editable &&
            wireEnds &&
            !drawing &&
            (['from', 'to'] as const).map((end) => (
              <circle
                key={end}
                cx={wireEnds[end].x}
                cy={wireEnds[end].y}
                r={5 / Math.sqrt(view.zoom)}
                className="wire-handle"
                data-wire-end={end}
                onPointerDown={(e) => onWireEndDown(e, wireEnds.index, end, wireEnds[end])}
              >
                <title>{t('Ucu başka bir pine sürükle', 'Drag end to another pin')}</title>
              </circle>
            ))}
          {selection?.kind === 'wire' &&
            segHandles.map((h) => {
              const s = 7 / Math.sqrt(view.zoom);
              return (
                <rect
                  key={h.k}
                  x={h.x - (h.horizontal ? s : s / 2)}
                  y={h.y - (h.horizontal ? s / 2 : s)}
                  width={h.horizontal ? s * 2 : s}
                  height={h.horizontal ? s : s * 2}
                  rx={s / 3}
                  className={`wire-seg-handle ${h.horizontal ? 'h' : 'v'}`}
                  data-wire-seg={h.k}
                  onPointerDown={(e) => {
                    e.stopPropagation();
                    if (e.button === 0) startSegDrag(e, selection.index, h.k);
                  }}
                >
                  <title>{t('Sürükle: bu parçayı kaydır · R: otomatik yola döndür', 'Drag: move segment · R: reset to auto-route')}</title>
                </rect>
              );
            })}
          {guides.map((g, i) => (
            <line key={i} x1={g.x1} y1={g.y1} x2={g.x2} y2={g.y2} className="align-guide" />
          ))}
        </svg>
        {hoverInfo && (
          <div className="pin-tooltip" data-pin-ref={hoverPin} style={{ left: hoverInfo.p.x, top: hoverInfo.p.y - 14, transform: `scale(${1 / view.zoom}) translate(-50%, -100%)` }}>
            <b>{hoverInfo.title}</b> — {hoverInfo.desc}
            <span className="pin-tooltip-part">{hoverInfo.partId}</span>
          </div>
        )}
      </div>
      <div className="canvas-hint">
        {editable
          ? drawing
            ? t('Bir pine tıkla: teli bitir · Boş alana tıkla: köşe ekle · Fareyi gitmek istediğin yöne çek (Boşluk: yönü çevir) · Esc / sağ tık: iptal', 'Click a pin: finish wire · Click empty space: add corner · Move cursor in desired direction (Space: flip bend) · Esc / right click: cancel')
            : selection?.kind === 'wire'
              ? t('Teli sürükle: hattı kaydır · R: otomatik yola döndür · Uç noktayı başka pine sürükle · Delete: teli sil', 'Drag wire: move segment · R: reset to auto-route · Drag end to another pin · Delete: delete wire')
              : t('Pine tıkla: tel çek · Teli sürükle: hattı kaydır · Tele sağ tık: sil · Parçayı sürükle: taşı · R: döndür · Delete: seçileni sil', 'Click a pin: draw wire · Drag wire: move segment · Right click wire: delete · Drag part: move · R: rotate · Delete: delete selected')
          : t('Simülasyon çalışıyor: butonlara bas, düğmeleri çevir · Pine tıkla: voltaj/akım/osiloskop · Düzenlemek için durdur', 'Simulation running: press buttons, turn knobs · Click a pin: voltage/current/scope · Stop to edit')}
      </div>
    </div>
  );
}

const PartView = memo(function PartView({
  def,
  onReady,
  onInput,
  onPick,
}: {
  def: PartDef;
  onReady(id: string, el: ElementHandle, host: HTMLElement): void;
  onInput: Props['onInput'];
  /** While running: parts with live settings (sensors) can still be selected to adjust them. */
  onPick?: Props['onSelect'];
}) {
  const host = useRef<HTMLDivElement>(null);
  const element = useRef<ElementHandle | null>(null);
  const visual = visualFor(def);
  // Rebuild the web component only when its type or non-live properties change, not when it moves.
  const live = liveKeys(def);
  const fixedProps = Object.entries(def.props ?? {}).filter(([k]) => !live.has(k));
  const identity = `${def.type}|${JSON.stringify(fixedProps)}`;

  useEffect(() => {
    if (element.current) visual?.applyProps?.(element.current, def.props ?? {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [JSON.stringify(def.props ?? {})]);

  useEffect(() => {
    if (!visual || !host.current) return;
    const el = document.createElement(visual.tag) as ElementHandle;
    visual.applyProps?.(el, def.props ?? {});
    host.current.replaceChildren(el);
    element.current = el;
    const cleanup = visual.bindInput?.(el, (action, value, key) => onInput(def.id, action, value, key));
    let cancelled = false;
    customElements
      .whenDefined(visual.tag)
      .then(() => (el as unknown as { updateComplete?: Promise<unknown> }).updateComplete)
      .then(() => !cancelled && host.current && onReady(def.id, el, host.current));
    return () => {
      cancelled = true;
      cleanup?.();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [identity, def.id, visual, onReady, onInput]);

  return (
    <div
      ref={host}
      className="canvas-part"
      onPointerDown={() => onPick && live.size > 0 && onPick({ kind: 'part', id: def.id })}
      style={{ left: def.x ?? 0, top: def.y ?? 0, transform: def.rotate ? `rotate(${def.rotate}deg)` : undefined }}
    >
      {!visual && <div className="unknown-part">{def.type}</div>}
    </div>
  );
});

/** Pin position in world space, honouring rotation about the part's centre. */
function toPartWorld(part: PartDef, local: Point, size: Size | undefined): Point {
  const x0 = part.x ?? 0;
  const y0 = part.y ?? 0;
  const angle = ((part.rotate ?? 0) * Math.PI) / 180;
  if (!angle || !size) return { x: x0 + local.x, y: y0 + local.y };
  const cx = size.w / 2;
  const cy = size.h / 2;
  const dx = local.x - cx;
  const dy = local.y - cy;
  return {
    x: x0 + cx + dx * Math.cos(angle) - dy * Math.sin(angle),
    y: y0 + cy + dx * Math.sin(angle) + dy * Math.cos(angle),
  };
}

interface Box {
  l: number;
  r: number;
  t: number;
  b: number;
  cx: number;
  cy: number;
}

/** World-space bounding box of a part, honouring 90 degree rotations about its centre. */
function partBox(part: PartDef, size: Size): Box {
  const swap = (part.rotate ?? 0) % 180 !== 0;
  const w = swap ? size.h : size.w;
  const h = swap ? size.w : size.h;
  const cx = (part.x ?? 0) + size.w / 2;
  const cy = (part.y ?? 0) + size.h / 2;
  return { l: cx - w / 2, r: cx + w / 2, t: cy - h / 2, b: cy + h / 2, cx, cy };
}

/** Neighbouring pins closer than this belong to the same header. */
const HEADER_PITCH = 20;

/** Direction a wire leaves a pin: out through the nearest edge of the part, rotated with the part. */
function pinDirection(part: PartDef, local: Point, size: Size | undefined, siblings: Point[] = []): Dir {
  if (!size) return { x: 0, y: 1 };
  const horizontal: [number, Dir][] = [
    [local.x, { x: -1, y: 0 }],
    [size.w - local.x, { x: 1, y: 0 }],
  ];
  const vertical: [number, Dir][] = [
    [local.y, { x: 0, y: -1 }],
    [size.h - local.y, { x: 0, y: 1 }],
  ];
  // A pin in a header row is plugged perpendicular to the row, even when a side edge happens to be closer.
  const near = (a: number, b: number) => Math.abs(a - b) < 1;
  const close = siblings.filter((p) => Math.hypot(p.x - local.x, p.y - local.y) <= HEADER_PITCH && (p.x !== local.x || p.y !== local.y));
  const inRow = close.filter((p) => near(p.y, local.y)).length;
  const inColumn = close.filter((p) => near(p.x, local.x)).length;
  // Undecided (staggered legs such as an RGB LED's longer common pin): follow how the pin group is spread.
  const group = [local, ...close];
  const spreadX = Math.max(...group.map((p) => p.x)) - Math.min(...group.map((p) => p.x));
  const spreadY = Math.max(...group.map((p) => p.y)) - Math.min(...group.map((p) => p.y));
  const rowLike = inRow !== inColumn ? inRow > inColumn : close.length ? spreadX > spreadY : null;
  const edges = rowLike === null ? [...horizontal, ...vertical] : rowLike ? vertical : horizontal;
  let dir = edges.reduce((m, e) => (e[0] < m[0] ? e : m))[1];
  const turns = (((Math.round((part.rotate ?? 0) / 90) % 4) + 4) % 4);
  for (let i = 0; i < turns; i++) dir = { x: -dir.y, y: dir.x };
  return dir;
}

const SIGNAL_COLORS = ['#3fa34d', '#2f7fd8', '#e0a030', '#9b59b6', '#17a2b8', '#d9622b'];

/** Wires without an explicit color: ground black, supply red, signals a stable color per pin name. */
function defaultWireColor(from: string, to: string): string {
  const names = [from, to].map((ref) => ref.slice(ref.indexOf('.') + 1).toUpperCase());
  if (names.some((n) => /^(GND|VSS|AGND)/.test(n))) return '#222222';
  if (names.some((n) => /^(5V|3V3|3\.3V|VCC|VIN|VDD|VBUS|V\+)/.test(n))) return '#d63031';
  const signal = names.find((n) => !/^\d+$/.test(n)) ?? names[0];
  let hash = 0;
  for (const ch of signal) hash = (hash * 31 + ch.charCodeAt(0)) >>> 0;
  return SIGNAL_COLORS[hash % SIGNAL_COLORS.length];
}
