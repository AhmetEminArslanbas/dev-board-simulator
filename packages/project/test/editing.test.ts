import { describe, expect, it } from 'vitest';
import { addPart, addWire, buildSimulation, newProject, removePart, removeWire, renamePart, rotatePart } from '@sim/project';

describe('project editing', () => {
  it('creates a project with a board and a blank sketch', () => {
    const p = newProject('arduino-uno');
    expect(p.parts).toEqual([{ id: 'uno', type: 'arduino-uno', x: 0, y: 0 }]);
    expect(p.sketches.uno).toContain('void setup()');
  });

  it('numbers part ids per type and gives a second board its own sketch', () => {
    let p = newProject('arduino-uno');
    p = addPart(p, { type: 'led', x: 10, y: 10 });
    p = addPart(p, { type: 'led', x: 20, y: 10 });
    p = addPart(p, { type: 'arduino-uno', x: 400, y: 0 });
    expect(p.parts.map((x) => x.id)).toEqual(['uno', 'led1', 'led2', 'uno1']);
    expect(Object.keys(p.sketches)).toEqual(['uno', 'uno1']);
  });

  it('auto-colours wires, rejects duplicates and self-loops', () => {
    let p = addPart(newProject('arduino-uno'), { type: 'led' });
    p = addWire(p, { from: 'led1.C', to: 'uno.GND.1' });
    p = addWire(p, { from: 'uno.GND.1', to: 'led1.C' });
    p = addWire(p, { from: 'led1.A', to: 'led1.A' });
    p = addWire(p, { from: 'uno.5V', to: 'led1.A' });
    expect(p.wires).toHaveLength(2);
    expect(p.wires[0].color).toBe('#222222');
    expect(p.wires[1].color).toBe('#d62828');
  });

  it('removing a part drops its wires and sketch; result still simulates', () => {
    let p = addPart(newProject('arduino-uno'), { type: 'led' });
    p = addPart(p, { type: 'resistor' });
    p = addWire(p, { from: 'uno.13', to: 'r1.1' });
    p = addWire(p, { from: 'r1.2', to: 'led1.A' });
    p = removePart(p, 'r1');
    expect(p.wires).toHaveLength(0);
    p = rotatePart(p, 'led1');
    expect(p.parts.find((x) => x.id === 'led1')?.rotate).toBe(90);
    expect(() => buildSimulation(p)).not.toThrow();
    p = removePart(p, 'uno');
    expect(p.sketches).toEqual({});
    expect(removeWire(addWire(p, { from: 'led1.A', to: 'led1.C' }), 0).wires).toHaveLength(0);
  });
});

describe('renamePart', () => {
  it('moves wires and the sketch to the new id', () => {
    let p = newProject('arduino-uno');
    p = addPart(p, { type: 'led', x: 0, y: 0 });
    p = addWire(p, { from: 'uno.13', to: 'led1.A' });
    p = renamePart(p, 'uno', 'tx');
    expect(p.parts.map((x) => x.id)).toEqual(['tx', 'led1']);
    expect(p.wires[0]).toMatchObject({ from: 'tx.13', to: 'led1.A' });
    expect(Object.keys(p.sketches)).toEqual(['tx']);
  });

  it('rejects invalid or duplicate names', () => {
    let p = addPart(newProject('arduino-uno'), { type: 'led', x: 0, y: 0 });
    for (const bad of ['led1', '1abc', 'a b', 'a.b', '']) expect(renamePart(p, 'uno', bad)).toBe(p);
  });
});
describe('multi-board slice', () => {
  const twoUnos = (wires: [string, string][]) => {
    let p = newProject('arduino-uno');
    p = addPart(p, { type: 'arduino-uno', x: 300, y: 0 });
    for (const [from, to] of wires) p = addWire(p, { from, to });
    return buildSimulation(p);
  };

  it('uses the short slice only when GPIO pins of two boards share a net', () => {
    expect(twoUnos([['uno.GND.1', 'uno1.GND.1'], ['uno.5V', 'uno1.5V']]).devicesLinked()).toBe(false);
    expect(twoUnos([['uno.GND.1', 'uno1.GND.1'], ['uno.10', 'uno1.11']]).devicesLinked()).toBe(true);
  });
});