import { t, type Part, type Pin } from '@sim/core';

/**
 * Motor driver output stage limits: above `continuous` amps the chip overheats (warning), above `peak` it is
 * destroyed or its thermal shutdown trips (error). Typical causes: outputs shorted together or to GND, a load too big.
 */
export function watchDriverCurrent(part: Part, outputs: readonly Pin[], chip: string, continuous: number, peak: number): void {
  const check = (pin: Pin) => {
    const amps = Math.abs(pin.current);
    if (amps <= continuous) return;
    const burn = amps > peak;
    part.sim.circuit.warn(
      `${part.id}:${pin.name}:${burn ? 'overcurrent' : 'hot'}`,
      t(
        `${part.id} ${pin.name}: ${amps.toFixed(1)} A çekiliyor; ${chip} kanal başına ${continuous} A sürekli, ` +
          `${peak} A tepe verir.${burn ? ' Sürücü yanar ya da ısıl korumaya girer.' : ' Sürücü aşırı ısınır.'}`,
        `${part.id} ${pin.name}: drawing ${amps.toFixed(1)} A; ${chip} is rated for ${continuous} A continuous, ` +
          `${peak} A peak per channel.${burn ? ' Driver burns out or enters thermal shutdown.' : ' Driver overheats.'}`,
      ),
      burn ? 'error' : 'warning',
      {
        partId: part.id,
        hint: t(
          'Çıkış uçlarının birbirine ya da GND/besleme hattına doğrudan bağlanmadığını kontrol et. Motor bu sürücü için ' +
            'fazla akım çekiyorsa daha güçlü bir sürücü (ör. BTS7960) kullan ya da PWM ile yavaşlat.',
          'Check that the output pins are not shorted together or directly to GND/supply. If the motor draws too much ' +
            'current for this driver, use a higher-rated driver (e.g. BTS7960) or slow it down with PWM.',
        ),
      },
    );
  };
  for (const pin of outputs) pin.onChange(check);
}

/**
 * Supply pin limits: reversed polarity and anything above the datasheet absolute maximum destroy the module (error);
 * above `recommended` it only runs out of spec (warning). Silent while either pin is unconnected.
 * `current` is the module's typical own consumption (A, datasheet value), shown by the pin meter on VCC/GND and on
 * the rail feeding it; leave it out when the supply current is already modelled by circuit elements (relay coil).
 */
export function watchSupply(
  part: Part,
  vcc: Pin,
  gnd: Pin,
  opts: { name: string; max: number; recommended?: number; current?: number | (() => number); minVolts?: number },
): void {
  if (opts.current !== undefined) {
    const load = { vcc, gnd, amps: opts.current, minVolts: opts.minVolts };
    part.whenAttached(() => part.sim.circuit.addSupplyLoad(load));
  }
  const label = `${part.id} ${vcc.name}`;
  const check = () => {
    if (vcc.floating || gnd.floating) return;
    const v = vcc.voltage - gnd.voltage;
    if (v < -0.5) {
      part.sim.circuit.warn(
        `${part.id}:${vcc.name}:reverse-polarity`,
        t(
          `${label}: ${opts.name} ters bağlı (besleme ${v.toFixed(1)} V); modül zarar görür.`,
          `${label}: ${opts.name} has reversed polarity (supply ${v.toFixed(1)} V); module will be damaged.`,
        ),
        'error',
        {
          partId: part.id,
          hint: t(
            `${vcc.name} ile ${gnd.name} pinlerinin yerini değiştir: ${vcc.name} artı (+) uca, ${gnd.name} eksi (-) uca gitmeli.`,
            `Swap the ${vcc.name} and ${gnd.name} pins: ${vcc.name} must go to positive (+), ${gnd.name} to negative (-).`,
          ),
        },
      );
    } else if (v > opts.max) {
      part.sim.circuit.warn(
        `${part.id}:${vcc.name}:supply-max`,
        t(
          `${label}: ${opts.name} ${v.toFixed(1)} V alıyor; mutlak maksimum ${opts.max} V, modül yanar.`,
          `${label}: ${opts.name} receives ${v.toFixed(1)} V; absolute maximum is ${opts.max} V, module burns out.`,
        ),
        'error',
        {
          partId: part.id,
          hint: t(
            `${vcc.name} pinini en çok ${opts.recommended ?? opts.max} V veren bir hatta bağla (gerekirse regülatör ya da gerilim bölücü kullan).`,
            `Connect ${vcc.name} to a rail supplying at most ${opts.recommended ?? opts.max} V (use a regulator or voltage divider if needed).`,
          ),
        },
      );
    } else if (opts.recommended !== undefined && v > opts.recommended) {
      part.sim.circuit.warn(
        `${part.id}:${vcc.name}:supply-high`,
        t(
          `${label}: ${opts.name} ${v.toFixed(1)} V alıyor; önerilen en çok ${opts.recommended} V.`,
          `${label}: ${opts.name} receives ${v.toFixed(1)} V; recommended maximum is ${opts.recommended} V.`,
        ),
        'warning',
        {
          partId: part.id,
          hint: t(
            `${vcc.name} pinini ${opts.recommended} V altında bir hatta bağla.`,
            `Connect ${vcc.name} to a rail below ${opts.recommended} V.`,
          ),
        },
      );
    }
  };
  vcc.onChange(check);
  gnd.onChange(check);
}

/**
 * 3.3 V logic inputs tolerate 5 V only briefly: above 3.8 V the module ages and eventually fails. Besides the live
 * voltage, the wiring itself is checked at start: an input sharing a net with a 5 V board GPIO has no divider, even
 * if the sketch never drives that pin high.
 */
export function watchLogicInputs(part: Part, pins: readonly Pin[], name: string): void {
  // Without its GND wired the module offers no return path: an overdriven input carries no current.
  const gnd = part.pins.get('GND');
  const grounded = () => !gnd || (!gnd.floating && Math.abs(gnd.voltage) < 0.8);
  const hint = (pin: Pin) =>
    t(
      `5 V kartın çıkışını 1 kΩ + 2 kΩ gerilim bölücü (çıkış → 1 kΩ → ${pin.name}, ${pin.name} → 2 kΩ → GND) ya da seviye çevirici üzerinden bağla.`,
      `Connect the 5 V board output through a 1 kΩ + 2 kΩ voltage divider (output → 1 kΩ → ${pin.name}, ${pin.name} → 2 kΩ → GND) or a level shifter.`,
    );
  const check = (pin: Pin) => {
    const v = pin.voltage;
    if (!(v > 3.8) || !grounded()) return;
    part.sim.circuit.warn(
      `${part.id}:${pin.name}:logic-voltage`,
      t(
        `${part.id} ${pin.name}: ${name} girişi ${v.toFixed(1)} V görüyor; giriş 3,3 V mantıktır, uzun sürede zarar görür.`,
        `${part.id} ${pin.name}: ${name} input sees ${v.toFixed(1)} V; input is 3.3 V logic and will be damaged over time.`,
      ),
      'warning',
      { partId: part.id, hint: hint(pin) },
    );
  };
  for (const pin of pins) pin.onChange(() => check(pin));
  gnd?.onChange(() => pins.forEach(check));
  part.whenAttached(() =>
    part.sim.schedule(0, () => {
      if (!grounded()) return;
      for (const pin of pins) {
        const driver = pin.net?.pins.find((p) => p.owner !== part && (p.owner.logicLevel?.(p) ?? 0) > 3.6);
        if (!driver) continue;
        part.sim.circuit.warn(
          `${part.id}:${pin.name}:logic-voltage`,
          t(
            `${part.id} ${pin.name}: ${name} girişi doğrudan ${driver.id} pinine bağlı (5 V mantık), arada gerilim bölücü yok; giriş 3,3 V mantıktır, HIGH gelince zarar görür.`,
            `${part.id} ${pin.name}: ${name} input is connected directly to ${driver.id} (5 V logic) without a voltage divider; input is 3.3 V logic and will be damaged when driven HIGH.`,
          ),
          'warning',
          { partId: part.id, hint: hint(pin) },
        );
      }
    }),
  );
}

/** Typical LED reverse breakdown is ~5 V; beyond that the junction is damaged. */
export function warnLedReverse(part: Part, key: string, label: string, reverse: number): void {
  if (!(reverse > 5.5)) return;
  part.sim.circuit.warn(
    `${key}:reverse-breakdown`,
    t(
      `${label}: ters yönde ${reverse.toFixed(1)} V görüyor; LED ters kırılma gerilimini (~5 V) aşıyor, bozulur.`,
      `${label}: sees ${reverse.toFixed(1)} V in reverse; exceeds LED reverse breakdown voltage (~5 V) and will fail.`,
    ),
    'error',
    {
      partId: part.id,
      hint: t(
        "LED'in yönünü çevir: anot (A, uzun bacak) artı tarafa, katot (C, kısa bacak) eksi tarafa gelmeli.",
        'Reverse the LED orientation: anode (A, long leg) must go to positive, cathode (C, short leg) to negative.',
      ),
    },
  );
}

/** Pull-up resistance fitted on typical I2C breakout boards (LCD backpack, OLED). */
export const I2C_MODULE_PULLUP = 4_700;

/** Shared "module has no supply" diagnostic with wiring advice. */
export function warnUnpowered(part: Part, name: string, vccPin = 'VCC', supply = '5V'): void {
  part.sim.circuit.warn(
    `${part.id}:unpowered`,
    t(`${part.id}: ${name} beslemesi yok, modül çalışmıyor.`, `${part.id}: ${name} has no power, module is not working.`),
    'warning',
    {
      partId: part.id,
      hint: t(
        `${vccPin} pinini kartın ${supply} pinine, GND pinini kartın GND pinine bağla. ` +
          "Sinyal teli tek başına modülü beslemez; modül ve kart ortak GND'de buluşmalı.",
        `Connect ${vccPin} to the board's ${supply} pin and GND to the board's GND pin. ` +
          'A signal wire alone does not power the module; the module and board must share a common GND.',
      ),
    },
  );
}

/** Terminals of floating supplies (batteries); they count as a source once their net has a voltage. */
export const supplyPins = new WeakSet<Pin>();

/** A supply pin is only live when its net contains a real source (rail or driven pin), not just back-feed through pull-ups. */
export const hasSource = (pin: Pin): boolean =>
  !!pin.net && pin.net.pins.some((p) => p.thevenin !== null || (supplyPins.has(p) && !Number.isNaN(p.voltage)));
