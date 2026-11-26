import { describe, expect, it } from 'vitest';
import { buildSimulation, type ProjectDef } from '@sim/project';

type Wire = [string, string];

function build(board: string, parts: [string, string][], wires: Wire[]) {
  const project: ProjectDef = {
    version: 1,
    parts: [{ id: 'mcu', type: board, x: 0, y: 0 }, ...parts.map(([id, type]) => ({ id, type, x: 0, y: 0 }))],
    wires: wires.map(([from, to]) => ({ from, to })),
    sketches: {},
  };
  return buildSimulation(project).circuit.getDiagnostics();
}

const keys = (diagnostics: { key: string }[]) => diagnostics.map((d) => d.key);

describe('lintCircuit: 5 V module on a 3.3 V pin', () => {
  it('warns for a servo whose V+ sits on the Uno 3.3V pin', () => {
    const d = build('arduino-uno', [['s', 'servo']], [['mcu.3.3V', 's.V+'], ['mcu.GND.1', 's.GND'], ['mcu.9', 's.PWM']]);
    const warning = d.find((x) => x.key === 's:supply-3v3');
    expect(warning).toMatchObject({ level: 'warning', partId: 's' });
    expect(warning!.message).toContain('3.3 V');
    expect(warning!.hint).toContain('5V');
  });

  it('warns for an HC-SR04 on the ESP32 3V3 pin but not on VIN', () => {
    const wrong = build('esp32-devkit', [['u', 'hc-sr04']], [['mcu.3V3', 'u.VCC'], ['mcu.GND.1', 'u.GND']]);
    expect(keys(wrong)).toContain('u:supply-3v3');
    const right = build('esp32-devkit', [['u', 'hc-sr04']], [['mcu.VIN', 'u.VCC'], ['mcu.GND.1', 'u.GND']]);
    expect(keys(right)).not.toContain('u:supply-3v3');
  });

  it('stays quiet for a servo on the 5V pin', () => {
    const d = build('arduino-uno', [['s', 'servo']], [['mcu.5V', 's.V+'], ['mcu.GND.1', 's.GND'], ['mcu.9', 's.PWM']]);
    expect(d).toEqual([]);
  });
});

describe('lintCircuit: motors powered from the board', () => {
  const servo = (id: string): Wire[] => [['mcu.5V', `${id}.V+`], ['mcu.GND.1', `${id}.GND`]];

  it('warns when two servos share the 5V pin', () => {
    const d = build('arduino-uno', [['s1', 'servo'], ['s2', 'servo']], [...servo('s1'), ...servo('s2')]);
    const warning = d.find((x) => x.key.endsWith(':motor-supply'));
    expect(warning).toMatchObject({ level: 'warning' });
    expect(warning!.message).toContain('s1, s2');
    expect(warning!.message).toContain('500 mA');
    expect(warning!.hint).toContain('harici');
  });

  it('does not warn for a single servo', () => {
    const d = build('arduino-uno', [['s1', 'servo']], servo('s1'));
    expect(keys(d)).not.toContain('mcu.5V:motor-supply');
  });

  it('does not warn when the motors have their own supply', () => {
    const d = build('arduino-uno', [['s1', 'servo'], ['s2', 'servo'], ['b', 'battery']], [
      ['b.+', 's1.V+'], ['b.+', 's2.V+'], ['b.-', 's1.GND'], ['b.-', 's2.GND'], ['b.-', 'mcu.GND.1'],
    ]);
    expect(keys(d)).not.toContain('mcu.5V:motor-supply');
  });
});

describe('powered TM1637 at build time', () => {
  it('raises no "unpowered" warning while the nets are still settling', () => {
    const d = build('arduino-uno', [['tm', 'tm1637']], [['mcu.GND.2', 'tm.GND'], ['mcu.5V', 'tm.VCC'], ['mcu.2', 'tm.CLK'], ['mcu.3', 'tm.DIO']]);
    expect(d).toEqual([]);
  });
});
