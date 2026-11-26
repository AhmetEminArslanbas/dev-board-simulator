"""Writes validation scenario folders (diagram.json + scenario.json) from the SPECS table below."""
import json
import os
import sys

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'validation')
UNO = {'id': 'uno', 'type': 'arduino-uno', 'x': 0, 'y': 0}


def w(a, b):
    return {'from': a, 'to': b}


def power(part, vcc='VCC', gnd='GND'):
    return [w('uno.5V', f'{part}.{vcc}'), w('uno.GND.1', f'{part}.{gnd}')]


def i2c(part):
    return [w('uno.A4', f'{part}.SDA'), w('uno.A5', f'{part}.SCL')]


def part(pid, ptype, **props):
    d = {'id': pid, 'type': ptype, 'x': 320, 'y': 0}
    if props:
        d['props'] = props
    return d


SPECS = {}


def spec(name, parts, wires, scenario, boards=None):
    SPECS[name] = ({'version': 1, 'parts': [*(boards or [UNO]), *parts], 'wires': wires, 'sketches': {}}, scenario)


exec(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'validation-specs.py'), encoding='utf8').read())

only = sys.argv[1:]
for name, (diagram, scenario) in SPECS.items():
    if only and name not in only:
        continue
    folder = os.path.join(ROOT, name)
    os.makedirs(folder, exist_ok=True)
    with open(os.path.join(folder, 'diagram.json'), 'w', encoding='utf8') as f:
        json.dump(diagram, f, indent=2, ensure_ascii=False)
        f.write('\n')
    with open(os.path.join(folder, 'scenario.json'), 'w', encoding='utf8') as f:
        json.dump(scenario, f, indent=2, ensure_ascii=False)
        f.write('\n')
    print('yazıldı', name)
