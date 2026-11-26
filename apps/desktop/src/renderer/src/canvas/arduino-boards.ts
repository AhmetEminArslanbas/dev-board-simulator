/**
 * SVG drawings of the Arduino Uno, Nano and Mega 2560. Same size and pin coordinates as the wokwi elements they
 * replace (pin names are the simulator's pin ids), plus readable pin silkscreen and on-board ON/L/TX/RX LEDs.
 * Drawn in millimetres on the wokwi viewBox; `pinInfo` is in CSS pixels (1 mm = 96/25.4 px).
 */
const PX = 96 / 25.4;

type LedId = 'on' | 'l' | 'tx' | 'rx';
const LED_IDS: LedId[] = ['on', 'l', 'tx', 'rx'];

interface Point {
  x: number;
  y: number;
}

interface BoardDef {
  viewBox: [number, number, number, number];
  /** `name:x,y` pairs in px, identical to the wokwi element's pinInfo. */
  pins: string;
  draw(at: (pin: string) => Point): string;
}

interface TextOptions {
  size?: number;
  anchor?: 'start' | 'middle' | 'end';
  rotate?: number;
  bold?: boolean;
  fill?: string;
}

const text = (x: number, y: number, s: string, { size = 2, anchor = 'start', rotate = 0, bold = false, fill = '#fff' }: TextOptions = {}): string =>
  `<text transform="translate(${x.toFixed(2)} ${y.toFixed(2)})${rotate ? ` rotate(${rotate})` : ''}" font-size="${size}" ` +
  `text-anchor="${anchor}" dominant-baseline="central" fill="${fill}"${bold ? ' font-weight="700"' : ''}>${s}</text>`;

const line = (x: number, y: number, w: number): string => `<rect x="${x}" y="${y}" width="${w}" height="0.16" fill="#fff"/>`;

/** Black female header with `cols` x `rows` sockets; (x, y) is its top-left corner. */
const header = (x: number, y: number, cols: number, rows = 1): string => {
  let out = `<rect x="${x}" y="${y}" width="${(0.38 + 2.54 * cols).toFixed(2)}" height="${(2.54 * rows).toFixed(2)}" rx="0.15" fill="#262626"/>`;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      out += `<rect x="${(x + 0.19 + 0.77 + 2.54 * c).toFixed(2)}" y="${(y + 0.77 + 2.54 * r).toFixed(2)}" width="1" height="1" fill="#000" stroke="#555" stroke-width="0.08"/>`;
    }
  }
  return out;
};

/** Gold male pins (Nano rows, ICSP blocks), centred on the given points. */
const maleDots = (pts: Point[]): string =>
  pts.map((p) => `<rect x="${(p.x - 0.5).toFixed(2)}" y="${(p.y - 0.5).toFixed(2)}" width="1" height="1" fill="#d9b44a" stroke="#8a6d1c" stroke-width="0.08"/>`).join('');

const led = (id: LedId, x: number, y: number, color: string): string =>
  `<g transform="translate(${x} ${y})"><rect width="2.6" height="1.3" fill="#c6c6c6"/>` +
  `<rect x="0.6" y="-0.1" width="1.4" height="1.5" fill="#e6e6e6" stroke="#aaa" stroke-width="0.05"/>` +
  `<g id="glow-${id}" opacity="0"><circle cx="1.3" cy="0.65" r="1.7" fill="${color}" filter="url(#glow)"/>` +
  `<circle cx="1.3" cy="0.65" r="0.6" fill="${color}"/></g></g>`;

const holes = (pts: [number, number][]): string =>
  pts.map(([x, y]) => `<circle cx="${x}" cy="${y}" r="1.55" fill="#0a0a0a" stroke="#d9d9d9" stroke-width="0.3"/>`).join('');

const usbB = (): string =>
  `<rect x="-4" y="9.37" width="14.46" height="11.85" fill="#b3b2b2"/>` +
  `<rect x="-4" y="9.61" width="14.05" height="11.37" fill="#706f6f"/>` +
  `<rect x="-4" y="9.71" width="13.95" height="11.17" fill="#9d9d9c"/>` +
  `<rect x="-4" y="11.4" width="1.6" height="8.1" fill="#1b1b1b"/>` +
  `<rect x="-2.4" y="12.3" width="0.5" height="6.3" fill="#444"/>` +
  `<rect x="6" y="10.2" width="3" height="0.5" fill="#6f6f6f"/><rect x="6" y="19.9" width="3" height="0.5" fill="#6f6f6f"/>`;

const powerJack = (y: number): string =>
  `<rect x="-2.6" y="${y}" width="13.9" height="8.4" rx="0.7" fill="#1d1d1d"/>` +
  `<rect x="-2.6" y="${y + 1.5}" width="3.4" height="5.4" fill="#000"/>` +
  `<circle cx="0.2" cy="${y + 4.2}" r="0.9" fill="#555"/>` +
  `<rect x="10.1" y="${y}" width="0.25" height="8.4" fill="#fff" opacity="0.2"/>`;

const resetButton = (x: number, y: number): string =>
  `<rect x="${x - 3.1}" y="${y - 3.1}" width="6.2" height="6.2" fill="#9b9b9b"/>` +
  `<g fill="#e6e6e6"><rect x="${x - 4.8}" y="${y - 2.6}" width="1.7" height="0.85"/><rect x="${x - 4.8}" y="${y + 1.8}" width="1.7" height="0.85"/>` +
  `<rect x="${x + 3.1}" y="${y - 2.6}" width="1.7" height="0.85"/><rect x="${x + 3.1}" y="${y + 1.8}" width="1.7" height="0.85"/></g>` +
  `<circle id="reset-button" cx="${x}" cy="${y}" r="1.55" fill="#960000" stroke="#777" stroke-width="0.15" tabindex="0" style="cursor:pointer"/>`;

const crystal = (x: number, y: number, w = 7, h = 3): string =>
  `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${h / 2}" fill="#d0d0d0" stroke="#8a8a8a" stroke-width="0.2"/>` +
  `<rect x="${x + 0.6}" y="${y + 0.6}" width="${w - 1.2}" height="${h - 1.2}" rx="${(h - 1.2) / 2}" fill="#e8e8e8"/>`;

const smdChip = (x: number, y: number, size: number): string =>
  `<rect x="${x}" y="${y}" width="${size}" height="${size}" fill="#2a2d2e" stroke="#555" stroke-width="0.2"/>` +
  `<circle cx="${x + 0.9}" cy="${y + 0.9}" r="0.4" fill="#777"/>`;

/** Rows of leads along a DIP package's long sides. */
const dipLeads = (x: number, y: number, pinsPerSide: number, bodyHeight: number): string => {
  let out = '';
  for (let i = 0; i < pinsPerSide; i++) {
    out += `<rect x="${(x + 2.54 * i).toFixed(2)}" y="${y - 0.7}" width="1.5" height="0.9" fill="#d4d4d4"/>`;
    out += `<rect x="${(x + 2.54 * i).toFixed(2)}" y="${y + bodyHeight - 0.2}" width="1.5" height="0.9" fill="#d4d4d4"/>`;
  }
  return out;
};

/** Silkscreen labels under (rotate=-90, end-anchored at `y`) or above a header row. */
const rowLabels = (labels: [Point, string][], y: number, below: boolean, size = 2): string =>
  labels.map(([p, s]) => text(p.x, y, s, { size, rotate: -90, anchor: below ? 'end' : 'start' })).join('');

const UNO_PWM = new Set(['3', '5', '6', '9', '10', '11']);
const MEGA_PWM = new Set([...Array.from({ length: 12 }, (_, i) => String(i + 2)), '44', '45', '46']);

const digitalLabel = (n: string, pwm: Set<string>): string => (pwm.has(n) ? `~${n}` : n);

const UNO: BoardDef = {
  viewBox: [-4, 0, 72.58, 53.34],
  pins:
    'A5.2:87,9 A4.2:97,9 AREF:106,9 GND.1:115.5,9 13:125,9 12:134.5,9 11:144,9 10:153.5,9 9:163,9 8:173,9 7:189,9 6:198.5,9 5:208,9 4:217.5,9 3:227,9 2:236.5,9 1:246,9 0:255.5,9 ' +
    'IOREF:131,191.5 RESET:140.5,191.5 3.3V:150,191.5 5V:160,191.5 GND.2:169.5,191.5 GND.3:179,191.5 VIN:188.5,191.5 A0:208,191.5 A1:217.5,191.5 A2:227,191.5 A3:236.5,191.5 A4:246,191.5 A5:255.5,191.5',
  draw: (at) => {
    const top: [string, string][] = [
      ['A5.2', 'SCL'], ['A4.2', 'SDA'], ['AREF', 'AREF'], ['GND.1', 'GND'],
      ...['13', '12', '11', '10', '9', '8', '7', '6', '5', '4', '3', '2'].map((n): [string, string] => [n, digitalLabel(n, UNO_PWM)]),
      ['1', 'TX→1'], ['0', 'RX←0'],
    ];
    const power: [string, string][] = [['IOREF', 'IOREF'], ['RESET', 'RESET'], ['3.3V', '3.3V'], ['5V', '5V'], ['GND.2', 'GND'], ['GND.3', 'GND'], ['VIN', 'VIN']];
    const analog: [string, string][] = ['A0', 'A1', 'A2', 'A3', 'A4', 'A5'].map((n): [string, string] => [n, n]);
    const pos = (list: [string, string][]): [Point, string][] => list.map(([n, s]) => [at(n), s]);
    const icsp: Point[] = [0, 1].flatMap((r) => [0, 1, 2].map((c) => ({ x: 64.2 - r * 2.54, y: 21.4 + c * 2.54 })));
    return `
<path d="M0.999 0a1 1 0 0 0-0.999 0.999v51.34a1 1 0 0 0 0.999 0.999h64.04a1 1 0 0 0 0.999-0.999v-1.54l2.539-2.539v-32.766l-2.539-2.539v-11.43l-1.524-1.523z" fill="#0b7f8a"/>
${holes([[15.2, 2.6], [14, 50.8], [66, 45.7], [66, 17.8]])}
${usbB()}
${powerJack(41.4)}
<circle cx="17.2" cy="44" r="2.6" fill="#b9b9b9" stroke="#777" stroke-width="0.2"/><rect x="20.8" y="42.2" width="4.4" height="3.6" fill="#1f1f1f"/>
${resetButton(6.96, 4.53)}
${header(17.497, 1.27, 10)}${header(44.421, 1.27, 8)}${header(26.641, 49.53, 8)}${header(49.501, 49.53, 6)}
${smdChip(14.6, 23.2, 5.4)}${crystal(22, 24.2, 4.6, 2.4)}${crystal(19.5, 33.6, 7.5, 3.2)}
<rect x="28.4" y="29.2" width="36.6" height="10.2" rx="0.5" fill="#1f2224"/>
${dipLeads(29.4, 29.3, 14, 9.1)}
<rect x="29.4" y="30.4" width="34.6" height="7.8" rx="0.4" fill="#3a3f42"/>
<circle cx="30.6" cy="34.3" r="0.9" fill="#1f2224"/>
${text(47, 33.2, 'ATMEGA328P-PU', { size: 1.9, anchor: 'middle', fill: '#c9ced1' })}
${text(47, 35.8, 'ARDUINO UNO R3', { size: 1.3, anchor: 'middle', fill: '#8c9397' })}
<g fill="#262626"><rect x="62.6" y="20.1" width="5.4" height="7.9"/></g>${maleDots(icsp)}
${led('on', 57.3, 16.21, '#4dff4d')}${text(60.8, 16.85, 'ON', { size: 1.6 })}
${led('l', 26.87, 11.69, '#ff6a3d')}${led('tx', 26.9, 16.2, '#ffe100')}${led('rx', 26.9, 18.5, '#ffe100')}
${text(26.4, 12.35, 'L', { size: 1.6, anchor: 'end' })}${text(26.4, 16.85, 'TX', { size: 1.6, anchor: 'end' })}${text(26.4, 19.15, 'RX', { size: 1.6, anchor: 'end' })}
${line(28.3, 10.4, 36.5)}${text(46.5, 12, 'DIGITAL (PWM ~)', { size: 1.5, anchor: 'middle', bold: true })}
${rowLabels(pos(top), 4.5, true)}
${line(33.9, 42.2, 12.84)}${line(49.48, 42.2, 14.37)}
${text(40.3, 41.3, 'POWER', { size: 1.5, anchor: 'middle', bold: true })}${text(56.6, 41.3, 'ANALOG IN', { size: 1.5, anchor: 'middle', bold: true })}
${rowLabels(pos(power), 48.9, false)}${rowLabels(pos(analog), 48.9, false)}
${text(30.5, 21.6, 'ARDUINO', { size: 2.4, bold: true })}
<rect x="44" y="14.6" width="11.4" height="5.8" rx="1" fill="none" stroke="#fff" stroke-width="0.1" stroke-dasharray="0.3 0.2"/>
${text(45.4, 17.7, 'UNO', { size: 4.6, bold: true })}`;
  },
};

const NANO_PWM = new Set(['3', '5', '6', '9', '10', '11']);

const NANO: BoardDef = {
  viewBox: [-1.4, 0, 44.9, 17.8],
  pins:
    '12:19.7,4.8 11:29.3,4.8 10:38.9,4.8 9:48.5,4.8 8:58.1,4.8 7:67.7,4.8 6:77.3,4.8 5:86.9,4.8 4:96.5,4.8 3:106.1,4.8 2:115.7,4.8 GND.2:125.3,4.8 RESET.2:134.9,4.8 0:144.5,4.8 1:154.1,4.8 ' +
    '13:19.7,62.4 3.3V:29.3,62.4 AREF:38.9,62.4 A0:48.5,62.4 A1:58.1,62.4 A2:67.7,62.4 A3:77.3,62.4 A4:86.9,62.4 A5:96.5,62.4 A6:106.1,62.4 A7:115.7,62.4 5V:125.3,62.4 RESET:134.9,62.4 GND.1:144.5,62.4 VIN:154.1,62.4 ' +
    '12.2:163.7,43.2 5V.2:154.1,43.2 13.2:163.7,33.6 11.2:154.1,33.6 RESET.3:163.7,24 GND.3:154.1,24',
  draw: (at) => {
    const dl = (n: string): string => `D${digitalLabel(n, NANO_PWM)}`.replace('D~', '~D');
    const top: [string, string][] = [
      ...['12', '11', '10', '9', '8', '7', '6', '5', '4', '3', '2'].map((n): [string, string] => [n, dl(n)]),
      ['GND.2', 'GND'], ['RESET.2', 'RST'], ['0', 'RX0'], ['1', 'TX1'],
    ];
    const bottom: [string, string][] = [
      ['13', 'D13'], ['3.3V', '3V3'], ['AREF', 'REF'],
      ...['A0', 'A1', 'A2', 'A3', 'A4', 'A5', 'A6', 'A7'].map((n): [string, string] => [n, n]),
      ['5V', '5V'], ['RESET', 'RST'], ['GND.1', 'GND'], ['VIN', 'VIN'],
    ];
    const pos = (list: [string, string][]): [Point, string][] => list.map(([n, s]) => [at(n), s]);
    const rowStrip = (y: number): string => `<rect x="2.54" y="${y}" width="38.1" height="2.54" fill="#1d1d1d"/>`;
    const rowPins = (list: [string, string][]): string => maleDots(list.map(([n]) => at(n)));
    const icspPins = maleDots(['12.2', '5V.2', '13.2', '11.2', 'RESET.3', 'GND.3'].map(at));
    return `
<rect x="0" y="0" width="43.5" height="17.8" rx="0.4" fill="#1b5fa6"/>
${holes([[1, 1], [42.42, 1], [42.42, 16.6], [1, 16.6]]).replace(/r="1.55"/g, 'r="0.7"')}
<rect x="-1.4" y="5.4" width="7" height="6.8" fill="#8f8f8f"/><rect x="-1.3" y="5.55" width="6.8" height="6.5" fill="#cfcfcf" stroke="#aaa" stroke-width="0.15"/>
<rect x="-1.3" y="7.2" width="1.1" height="3.4" fill="#222"/><rect x="4.4" y="5.55" width="1.1" height="6.5" fill="#9a9a9a"/>
<rect x="7.9" y="7.2" width="3.4" height="3.4" fill="#bbb" stroke="#777" stroke-width="0.15"/>
<circle id="reset-button" cx="9.6" cy="8.9" r="1.1" fill="#222" stroke="#999" stroke-width="0.15" tabindex="0" style="cursor:pointer"/>
<rect x="12.5" y="7.7" width="3.2" height="2.4" fill="#cfcfcf" stroke="#777" stroke-width="0.15"/>
${smdChip(22.5, 5.9, 6)}
<rect x="36.7" y="5.1" width="6" height="7.6" fill="#1d1d1d"/>${icspPins}
${rowStrip(0)}${rowStrip(15.24)}${rowPins(top)}${rowPins(bottom)}
${led('l', 30.2, 5.7, '#ff6a3d')}${led('on', 30.2, 7.4, '#4dff4d')}${led('tx', 30.2, 9.1, '#ffe100')}${led('rx', 30.2, 10.8, '#ffe100')}
${text(33.1, 6.35, 'L', { size: 1.1 })}${text(33.1, 8.05, 'PWR', { size: 1.1 })}${text(33.1, 9.75, 'TX', { size: 1.1 })}${text(33.1, 11.45, 'RX', { size: 1.1 })}
${text(17.1, 8.9, 'NANO', { size: 1.7, bold: true })}
${rowLabels(pos(top), 2.9, true, 1.4)}${rowLabels(pos(bottom), 14.8, false, 1.4)}`;
  },
};

const MEGA: BoardDef = {
  viewBox: [-4, 0, 102.66, 50.8],
  pins:
    'SCL:90,9 SDA:100,9 AREF:109,9 GND.1:119,9 13:129,9 12:138,9 11:148,9 10:157.5,9 9:167.5,9 8:177,9 7:190,9 6:200,9 5:209.5,9 4:219,9 3:228.5,9 2:238,9 1:247.5,9 0:257.5,9 14:270.5,9 15:280,9 16:289.5,9 17:299,9 18:308.5,9 19:318.5,9 20:328,9 21:337.5,9 ' +
    '5V.1:361,8 5V.2:371,8 22:361,17.5 23:371,17.5 24:361,27.25 25:371,27.25 26:361,36.75 27:371,36.75 28:361,46.25 29:371,46.25 30:361,56 31:371,56 32:361,65.5 33:371,65.5 34:361,75 35:371,75 36:361,84.5 37:371,84.5 38:361,94.25 39:371,94.25 40:361,103.75 41:371,103.75 42:361,113.5 43:371,113.5 44:361,123 45:371,123 46:361,132.75 47:371,132.75 48:361,142.25 49:371,142.25 50:361,152 51:371,152 52:361,161.5 53:371,161.5 GND.4:361,171.25 GND.5:371,171.25 ' +
    'IOREF:136,184.5 RESET:145.5,184.5 3.3V:155,184.5 5V:164.5,184.5 GND.2:174.25,184.5 GND.3:183.75,184.5 VIN:193.5,184.5 A0:208.5,184.5 A1:218,184.5 A2:227.5,184.5 A3:237.25,184.5 A4:246.75,184.5 A5:256.25,184.5 A6:266,184.5 A7:275.5,184.5 A8:290.25,184.5 A9:300,184.5 A10:309.5,184.5 A11:319.25,184.5 A12:328.75,184.5 A13:338.5,184.5 A14:348,184.5 A15:357.75,184.5',
  draw: (at) => {
    const digital = (from: number, to: number): [string, string][] =>
      Array.from({ length: to - from + 1 }, (_, i): [string, string] => [String(to - i), digitalLabel(String(to - i), MEGA_PWM)]);
    const top: [string, string][] = [
      ['SCL', 'SCL'], ['SDA', 'SDA'], ['AREF', 'AREF'], ['GND.1', 'GND'],
      ...digital(2, 13),
      ['1', 'TX0→1'], ['0', 'RX0←0'],
    ];
    const comm: [string, string][] = [['14', 'TX3'], ['15', 'RX3'], ['16', 'TX2'], ['17', 'RX2'], ['18', 'TX1'], ['19', 'RX1'], ['20', 'SDA'], ['21', 'SCL']];
    const power: [string, string][] = [['IOREF', 'IOREF'], ['RESET', 'RESET'], ['3.3V', '3.3V'], ['5V', '5V'], ['GND.2', 'GND'], ['GND.3', 'GND'], ['VIN', 'VIN']];
    const analog: [string, string][] = Array.from({ length: 16 }, (_, i): [string, string] => [`A${i}`, `A${i}`]);
    const pos = (list: [string, string][]): [Point, string][] => list.map(([n, s]) => [at(n), s]);
    // A13-A15 are shifted left so their labels clear the double header.
    const analogPos = pos(analog).map(([p, s]): [Point, string] => [{ ...p, x: p.x - ({ A13: 0.2, A14: 0.8, A15: 1.4 }[s] ?? 0) }, s]);
    let rows = '';
    for (let n = 22; n <= 50; n += 2) rows += text(89.8, at(String(n)).y, `${n} ${n + 1}`, { size: 1.3, anchor: 'end' });
    const icsp: Point[] = [0, 1].flatMap((r) => [0, 1, 2].map((c) => ({ x: 62.7 + r * 2.54, y: 22.2 + c * 2.54 })));
    return `
<path d="M2.105 0.075v50.653h94.068v-1.206l2.412-2.412V14.548l-2.412-2.413V2.487L93.785 0.075z" fill="#0b7f8a"/>
${holes([[16.5, 2.5], [17.8, 48.3], [68.1, 14.3], [68.1, 37.6], [94.3, 48.3]])}
${usbB()}
${powerJack(37.4)}
<circle cx="17.2" cy="41" r="2.6" fill="#b9b9b9" stroke="#777" stroke-width="0.2"/><rect x="20.8" y="39.4" width="4.4" height="3.6" fill="#1f1f1f"/>
${resetButton(7.1, 4.5)}
${header(18.4, 1.07, 10)}${header(44.81, 1.07, 8)}${header(66, 1.07, 8)}${header(27.93, 47.5, 8)}${header(49.63, 47.5, 8)}${header(71.34, 47.5, 8)}${header(90.1, 0.8, 2, 18)}
${smdChip(14.6, 23.2, 5.4)}${crystal(22, 24.2, 4.6, 2.4)}${crystal(18, 31.5, 7.5, 3.2)}
<rect x="43" y="17.5" width="13.5" height="13.5" rx="0.5" fill="#1f2224"/>
<rect x="44" y="18.5" width="11.5" height="11.5" rx="0.3" fill="#3a3f42"/>
<circle cx="45.6" cy="20.1" r="0.6" fill="#1f2224"/>
${text(49.75, 23.6, 'ATMEGA', { size: 1.5, anchor: 'middle', fill: '#c9ced1' })}${text(49.75, 25.4, '2560-16AU', { size: 1.5, anchor: 'middle', fill: '#c9ced1' })}
<rect x="61" y="20.4" width="6.4" height="8.1" fill="#262626"/>${maleDots(icsp)}
${led('on', 72.2, 15.58, '#4dff4d')}${text(75.2, 16.25, 'PWR', { size: 1.5 })}
${led('l', 26, 13.86, '#ff6a3d')}${led('tx', 26, 18.52, '#ffe100')}${led('rx', 26, 20.75, '#ffe100')}
${text(29.1, 14.5, 'L', { size: 1.5 })}${text(29.1, 19.15, 'TX', { size: 1.5 })}${text(29.1, 21.4, 'RX', { size: 1.5 })}
${line(18.8, 10.6, 46.2)}${text(41.9, 12.2, 'DIGITAL (PWM ~)', { size: 1.4, anchor: 'middle', bold: true })}
${line(66, 10.6, 20.6)}${text(76.3, 12.2, 'COMMUNICATION', { size: 1.4, anchor: 'middle', bold: true })}
${rowLabels(pos(top), 4.1, true, 1.8)}${rowLabels(pos(comm), 4.1, true, 1.8)}
${rows}
${line(27.9, 41, 19.5)}${line(49.6, 41, 20.5)}${line(71.3, 41, 13.5)}
${text(37.6, 40.1, 'POWER', { size: 1.4, anchor: 'middle', bold: true })}${text(59.9, 40.1, 'ANALOG IN', { size: 1.4, anchor: 'middle', bold: true })}${text(81.6, 40.1, 'ANALOG IN', { size: 1.4, anchor: 'middle', bold: true })}
${rowLabels(pos(power), 47, false, 1.8)}${rowLabels(analogPos, 47, false, 1.8)}
${text(27, 28.4, 'ARDUINO', { size: 2.4, bold: true })}
<rect x="27" y="30.2" width="22" height="5.4" rx="1" fill="none" stroke="#fff" stroke-width="0.1" stroke-dasharray="0.3 0.2"/>
${text(28.3, 33, 'MEGA 2560', { size: 3.3, bold: true })}`;
  },
};

const parsePins = (spec: string) =>
  spec.split(' ').map((token) => {
    const [name, xy] = token.split(':');
    const [x, y] = xy.split(',').map(Number);
    return { name, x, y, signals: [] as never[] };
  });

function defineBoard(tag: string, def: BoardDef): void {
  const [vx, vy, vw, vh] = def.viewBox;
  const width = (vw * PX).toFixed(2);
  const height = (vh * PX).toFixed(2);
  const pinInfo = parsePins(def.pins);
  const at = (name: string): Point => {
    const p = pinInfo.find((q) => q.name === name);
    if (!p) throw new Error(`${tag}: unknown pin ${name}`);
    return { x: p.x / PX + vx, y: p.y / PX + vy };
  };

  class ArduinoBoardElement extends HTMLElement {
    resetPressed = false;
    readonly pinInfo = pinInfo;
    private readonly root = this.attachShadow({ mode: 'open' });
    private readonly lit: Record<LedId, boolean> = { on: false, l: false, tx: false, rx: false };
    private rendered = false;

    connectedCallback(): void {
      if (!this.rendered) this.render();
    }

    get ledPower(): boolean {
      return this.lit.on;
    }
    set ledPower(value: boolean) {
      this.setLed('on', !!value);
    }
    get led13(): boolean {
      return this.lit.l;
    }
    set led13(value: boolean) {
      this.setLed('l', !!value);
    }
    get ledTX(): boolean {
      return this.lit.tx;
    }
    set ledTX(value: boolean) {
      this.setLed('tx', !!value);
    }
    get ledRX(): boolean {
      return this.lit.rx;
    }
    set ledRX(value: boolean) {
      this.setLed('rx', !!value);
    }

    private setLed(id: LedId, value: boolean): void {
      if (this.lit[id] === value) return;
      this.lit[id] = value;
      this.root.getElementById(`glow-${id}`)?.setAttribute('opacity', value ? '1' : '0');
    }

    private render(): void {
      this.rendered = true;
      this.root.innerHTML = `
<style>:host{display:inline-block;width:${width}px;height:${height}px}svg{display:block}text{font-family:Consolas,'Courier New',monospace;user-select:none;pointer-events:none}#reset-button:hover,#reset-button:focus{stroke:#fff;outline:none}</style>
<svg width="${width}" height="${height}" viewBox="${vx} ${vy} ${vw} ${vh}" xmlns="http://www.w3.org/2000/svg">
<defs><filter id="glow" x="-1" y="-1" width="3" height="3"><feGaussianBlur stdDeviation="0.5"/></filter></defs>
${def.draw(at)}
</svg>`;
      for (const id of LED_IDS) if (this.lit[id]) this.root.getElementById(`glow-${id}`)?.setAttribute('opacity', '1');
      const button = this.root.getElementById('reset-button');
      const press = (): void => this.setReset(true);
      const release = (): void => this.setReset(false);
      button?.addEventListener('mousedown', press);
      button?.addEventListener('touchstart', press);
      button?.addEventListener('mouseup', release);
      button?.addEventListener('mouseleave', release);
      button?.addEventListener('touchend', release);
    }

    private setReset(pressed: boolean): void {
      if (this.resetPressed === pressed) return;
      this.resetPressed = pressed;
      this.root.getElementById('reset-button')?.setAttribute('stroke', pressed ? '#333' : '#777');
      this.dispatchEvent(new CustomEvent(pressed ? 'button-press' : 'button-release', { detail: 'reset' }));
    }
  }

  if (!customElements.get(tag)) customElements.define(tag, ArduinoBoardElement);
}

defineBoard('sim-arduino-uno', UNO);
defineBoard('sim-arduino-nano', NANO);
defineBoard('sim-arduino-mega', MEGA);
