import { type Net, type Part, type Pin, type Simulation, t } from '@sim/core';

const SUPPLY_PIN = /^(5V|3\.3V|3V3|VIN|VBUS|VSYS)(\.\d+)?$/;
/** Typical running current per load (mA) and the USB limit the board's 5 V pin shares. */
const USB_LIMIT_MA = 500;

interface LoadSpec {
  /** Pin that takes the supply. */
  pin: string;
  label: string;
  /** Current (mA) the load draws while working. */
  milliamps: number;
  /** Needs a real 5 V supply (does not work from a 3.3 V pin). */
  needs5V: boolean;
}

const LOADS: Record<string, LoadSpec> = {
  servo: { pin: 'V+', label: 'Servo', milliamps: 250, needs5V: true },
  'stepper-28byj': {
    pin: '+',
    get label() {
      return t('28BYJ-48 step motoru', '28BYJ-48 stepper motor');
    },
    milliamps: 240,
    needs5V: true,
  },
  'dc-motor': { pin: 'M+', label: 'DC motor', milliamps: 250, needs5V: false },
  'hc-sr04': { pin: 'VCC', label: 'HC-SR04', milliamps: 15, needs5V: true },
  'relay-module': {
    pin: 'VCC',
    get label() {
      return t('Röle modülü', 'Relay module');
    },
    milliamps: 70,
    needs5V: true,
  },
};

const MOTOR_TYPES = new Set(['servo', 'stepper-28byj', 'dc-motor']);

/** Board supply pin sharing `net` (a rail the board itself drives), if any. */
function boardSupply(net: Net, isBoard: (part: Part) => boolean): Pin | undefined {
  return net.pins.find((p) => isBoard(p.owner as Part) && SUPPLY_PIN.test(p.name) && p.thevenin !== null);
}

/**
 * Static wiring checks run once after the circuit is built; they only look at what is wired to what, never at
 * firmware behaviour, so they cannot fire spuriously mid-run.
 */
export function lintCircuit(sim: Simulation, isBoard: (part: Part) => boolean): void {
  // Summed per board: a board's 5 V pins (5V.1/5V.2, VBUS/VSYS) share one USB supply.
  const motorLoad = new Map<Part, { source: Pin; total: number; parts: string[] }>();
  for (const part of sim.parts.values()) {
    const spec = LOADS[part.type];
    const supplyPin = spec ? part.pins.get(spec.pin) : undefined;
    if (!spec || !supplyPin?.net) continue;
    const source = boardSupply(supplyPin.net, isBoard);
    if (!source) continue;
    const volts = source.thevenin!.voltage;

    if (spec.needs5V && volts < 4.5) {
      sim.circuit.warn(
        `${part.id}:supply-3v3`,
        t(
          `${part.id}: ${spec.label} 5 V ister ama kartın ${volts} V pinine (${source.id}) bağlı.`,
          `${part.id}: ${spec.label} requires 5 V but is wired to the board's ${volts} V pin (${source.id}).`,
        ),
        'warning',
        {
          partId: part.id,
          hint: t(
            `${spec.pin} pinini kartın 5V pinine bağla (ESP32'de VIN, Pico'da VBUS). 3,3 V ile modül çalışmaz ya da güvenilmez çalışır; ` +
              'sinyal pinleri 3,3 V mantıkla sürülmeye devam edebilir.',
            `Connect ${spec.pin} to the board's 5V pin (VIN on ESP32, VBUS on Pico). At 3.3 V the module will not work or will be unreliable; ` +
              'signal pins can still be driven with 3.3 V logic.',
          ),
        },
      );
    }
    if (MOTOR_TYPES.has(part.type)) {
      const entry = motorLoad.get(source.owner as Part) ?? { source, total: 0, parts: [] };
      entry.total += spec.milliamps;
      entry.parts.push(part.id);
      motorLoad.set(source.owner as Part, entry);
    }
  }

  for (const { source, total, parts } of motorLoad.values()) {
    if (source.thevenin!.voltage < 4.5 || total < USB_LIMIT_MA) continue;
    sim.circuit.warn(
      `${source.id}:motor-supply`,
      t(
        `${source.id} pininden ${parts.join(', ')} besleniyor: toplam ~${total} mA çekerler (USB sınırı ${USB_LIMIT_MA} mA).`,
        `${parts.join(', ')} powered from ${source.id}: total draw ~${total} mA (USB limit ${USB_LIMIT_MA} mA).`,
      ),
      'warning',
      {
        partId: parts[0],
        hint: t(
          'Servo ve motorlar kalkış/yük altında kartın 5V pininin verebileceğinden fazla akım çeker; kart resetlenir ya da sensörler bozuk okur. ' +
            "Motorları harici bir 5 V kaynaktan (4×AA pil, adaptör) besle ve o kaynağın GND'sini kartın GND'sine bağla.",
          'Servos and motors draw more current at startup or under load than the board 5V pin can supply, causing resets or noisy sensor readings. ' +
            "Power motors from an external 5 V supply (4×AA battery, adapter) and connect its GND to the board's GND.",
        ),
      },
    );
  }
}
